import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import type { Workspace } from "../types.ts"
import { credentialStore, workspaceStore } from "./storage.ts"

function testDirectory(t: TestContext): string {
  const directory = mkdtempSync(join(tmpdir(), "tangent-storage-"))
  t.after(() => rmSync(directory, { force: true, recursive: true }))
  return directory
}

const workspace: Workspace = {
  version: 1,
  active: "chat",
  settings: {
    provider: "demo",
    models: { demo: "", anthropic: "", chatgpt: "", claude: "", openai: "" },
  },
  chats: [
    {
      id: "chat",
      title: "A conversation",
      active: "child",
      tabs: ["root", "child"],
      branches: [
        {
          id: "root",
          name: "Root",
          draft: { text: "" },
          messages: [{ role: "user", id: "question", text: "Where to start?", time: 1 }],
        },
        {
          id: "child",
          name: "Side question",
          parent: { branch: "root", message: "question", quote: "start", offset: 9 },
          draft: {
            text: "Follow-up",
            merge: {
              source: { branch: "root", message: "question" },
              start: "question",
              mode: "summary",
              text: "A summary.",
            },
          },
          messages: [],
          scroll: 10.5,
        },
      ],
    },
  ],
}

test("a workspace restores chats, branch links, merge drafts and scroll after reopening", (t) => {
  const directory = testDirectory(t)
  const store = workspaceStore(directory)
  assert.equal(store.load(), null)
  store.save(workspace)
  assert.deepEqual(workspaceStore(directory).load(), workspace)
  assert.equal(statSync(join(directory, "workspace.json")).mode & 0o777, 0o600)
})

test("an unknown theme falls back to System and invalid saves preserve the workspace", (t) => {
  const directory = testDirectory(t)
  const path = join(directory, "workspace.json")
  const invalid = { ...workspace, settings: { ...workspace.settings, theme: "sepia" } }
  const encoded = JSON.stringify(invalid)
  writeFileSync(path, encoded)

  const store = workspaceStore(directory)
  const expected = { ...workspace, settings: { ...workspace.settings, theme: "system" } }
  assert.deepEqual(store.load(), expected)
  assert.throws(() => store.save(invalid), /invalid/)
  assert.equal(readFileSync(path, "utf8"), encoded)
})

test("an unreadable workspace surfaces an error and is preserved", (t) => {
  const directory = testDirectory(t)
  const path = join(directory, "workspace.json")
  writeFileSync(path, '{"version":1')
  const store = workspaceStore(directory)
  assert.throws(() => store.load(), /could not read/)
  assert.throws(() => store.save(workspace), /could not read/)
  assert.equal(readFileSync(path, "utf8"), '{"version":1')
})

test("saving before load cannot overwrite a workspace from an unsupported version", (t) => {
  const directory = testDirectory(t)
  const path = join(directory, "workspace.json")
  const future = JSON.stringify({ ...workspace, version: 2 })
  writeFileSync(path, future)
  assert.throws(() => workspaceStore(directory).save(workspace), /could not read/)
  assert.equal(readFileSync(path, "utf8"), future)
})

test("an invalid update leaves the last valid workspace available", (t) => {
  const directory = testDirectory(t)
  const store = workspaceStore(directory)
  store.save(workspace)
  const invalid = structuredClone(workspace)
  invalid.chats[0].branches[1].parent!.branch = "child"
  assert.throws(() => store.save(invalid), /invalid/)
  assert.deepEqual(workspaceStore(directory).load(), workspace)
})

function testKeyring() {
  const memory = new Map<string, string>()
  return {
    encryptString(value: string) {
      const reference = String(memory.size)
      memory.set(reference, value)
      return Buffer.from(reference)
    },
    decryptString(reference: Buffer) {
      const value = memory.get(reference.toString())
      if (value === undefined) throw new Error("Unavailable test credential")
      return value
    },
  }
}

test("a secure keyring restores credentials from its protected data", (t) => {
  const directory = testDirectory(t)
  const keyring = testKeyring()
  const store = credentialStore(directory, keyring)
  assert.equal(store.secure, true)
  store.set("chatgpt", "example-secret")
  assert.equal(credentialStore(directory, keyring).get("chatgpt"), "example-secret")
  const path = join(directory, "credentials.enc")
  assert.equal(readFileSync(path, "utf8").includes("example-secret"), false)
  assert.equal(statSync(path).mode & 0o777, 0o600)
  store.set("chatgpt", "")
  assert.equal(credentialStore(directory, keyring).get("chatgpt"), "")
})

test("without a secure keyring, credentials stay in the session and host identity survives", (t) => {
  const directory = testDirectory(t)
  const store = credentialStore(directory)
  assert.equal(store.secure, false)
  store.set("chatgpt", "session-secret")
  store.set("chatgpt-host", "1c290d11-dd25-485a-b150-afdf56c25430")
  assert.equal(store.get("chatgpt"), "session-secret")
  assert.equal(credentialStore(directory).get("chatgpt"), "")
  assert.equal(credentialStore(directory).get("chatgpt-host"), "1c290d11-dd25-485a-b150-afdf56c25430")
  assert.equal(existsSync(join(directory, "credentials.enc")), false)
})

test("environment API keys are fallbacks when no key is configured", (t) => {
  const existing = process.env.OPENAI_API_KEY
  t.after(() => {
    if (existing === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = existing
  })
  process.env.OPENAI_API_KEY = "from-environment"
  const store = credentialStore(testDirectory(t))
  assert.equal(store.get("openai"), "from-environment")
  store.set("openai", "configured")
  assert.equal(store.get("openai"), "configured")
  store.set("openai", "")
  assert.equal(store.get("openai"), "from-environment")
})

test("a failed credential write leaves the currently usable credential in place", (t) => {
  const directory = testDirectory(t)
  const keyring = testKeyring()
  credentialStore(directory, keyring).set("chatgpt", "original")
  const store = credentialStore(directory, {
    ...keyring,
    encryptString() {
      throw new Error("Locked test keyring")
    },
  })
  assert.throws(() => store.set("chatgpt", "replacement"), /could not write/)
  assert.equal(store.get("chatgpt"), "original")
  assert.equal(credentialStore(directory, keyring).get("chatgpt"), "original")
})

test("unreadable credentials cannot be replaced by adding a new provider key", (t) => {
  const directory = testDirectory(t)
  const path = join(directory, "credentials.enc")
  writeFileSync(path, "unreadable")
  assert.throws(
    () => credentialStore(directory, testKeyring()).set("openai", "new-key"),
    /could not read/,
  )
  assert.equal(readFileSync(path, "utf8"), "unreadable")
})

test("rejects disconnected branch trees and missing active tabs before opening the map", (t) => {
  const directory = testDirectory(t)
  const state = structuredClone(workspace)
  const chat = state.chats[0]
  delete chat.branches[1].parent
  const store = workspaceStore(directory)
  assert.throws(() => store.save(state), /invalid/)
  chat.branches[1].parent = workspace.chats[0].branches[1].parent
  chat.tabs = ["root"]
  assert.throws(() => store.save(state), /invalid/)
})
