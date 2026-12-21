import { randomUUID } from "node:crypto"
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { dirname, join } from "node:path"
import type { Workspace } from "../types.ts"
import { isRecord, isTheme, isWorkspace } from "./validate.ts"

function read(path: string): Buffer | null {
  try {
    return readFileSync(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null
    throw error
  }
}

function writeAtomic(path: string, value: string | Buffer): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const temporary = `${path}.${randomUUID()}.tmp`
  const fd = openSync(temporary, "wx", 0o600)
  try {
    try {
      writeFileSync(fd, value)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(temporary, path)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

export function workspaceStore(directory: string) {
  const path = join(directory, "workspace.json")
  let opened = false
  let openError: Error | undefined

  function load(): Workspace | null {
    if (openError) throw openError

    try {
      const encoded = read(path)
      if (encoded === null) {
        opened = true
        return null
      }
      const data: unknown = JSON.parse(encoded.toString("utf8"))
      if (
        isRecord(data) &&
        isRecord(data.settings) &&
        data.settings.theme !== undefined &&
        !isTheme(data.settings.theme)
      )
        data.settings.theme = "system"
      if (!isWorkspace(data)) throw new Error("Invalid workspace data")
      opened = true
      return data
    } catch (cause) {
      openError = new Error(
        `Tangent could not read ${path}. Restore a readable workspace file or move it aside, then restart Tangent.`,
        { cause },
      )
      throw openError
    }
  }

  function save(value: unknown): void {
    if (openError) throw openError
    if (!opened) load()
    if (!isWorkspace(value))
      throw new Error("Tangent could not save because the workspace data was invalid.")

    try {
      writeAtomic(path, JSON.stringify(value))
    } catch (cause) {
      throw new Error(
        `Tangent could not write ${path}. Check the directory's available space and permissions.`,
        { cause },
      )
    }
  }

  return { load, save }
}

const secretNames = ["openai", "anthropic", "chatgpt"] as const
type Secret = (typeof secretNames)[number]
type Keyring = {
  encryptString(value: string): Buffer
  decryptString(value: Buffer): string
}

function secretName(value: string): Secret {
  const name = secretNames.find((name) => name === value)
  if (!name) throw new Error("Unknown credential.")
  return name
}

export function credentialStore(directory: string, keyring?: Keyring) {
  const path = join(directory, "credentials.enc")
  const hostPath = join(directory, "chatgpt-host")
  let secrets: Partial<Record<Secret, string>> | undefined

  function current() {
    if (secrets) return secrets

    try {
      const encrypted = keyring && read(path)
      const data: unknown = keyring && encrypted ? JSON.parse(keyring.decryptString(encrypted)) : {}
      if (!isRecord(data)) throw new Error("Invalid credentials.")
      const loaded: Partial<Record<Secret, string>> = {}
      for (const name of secretNames) {
        const value = data[name]
        if (value === undefined) continue
        if (typeof value !== "string") throw new Error("Invalid credentials.")
        loaded[name] = value
      }
      secrets = loaded
      return secrets
    } catch (cause) {
      throw new Error(
        `Tangent could not read ${path}. Unlock the system keyring or restore the credentials file.`,
        { cause },
      )
    }
  }

  function get(name: string): string {
    if (name === "chatgpt-host") {
      try {
        return read(hostPath)?.toString("utf8") ?? ""
      } catch (cause) {
        throw new Error(`Tangent could not read ${hostPath}.`, { cause })
      }
    }
    const secret = secretName(name)
    const environment =
      secret === "openai"
        ? process.env.OPENAI_API_KEY
        : secret === "anthropic"
          ? process.env.ANTHROPIC_API_KEY
          : undefined
    return current()[secret] || environment?.trim() || ""
  }

  function set(name: string, value: string): void {
    if (name === "chatgpt-host") {
      try {
        writeAtomic(hostPath, value)
      } catch (cause) {
        throw new Error(`Tangent could not write ${hostPath}.`, { cause })
      }
      return
    }

    const secret = secretName(name)
    const next = { ...current() }
    if (value === "") delete next[secret]
    else next[secret] = value
    if (keyring) {
      try {
        writeAtomic(path, keyring.encryptString(JSON.stringify(next)))
      } catch (cause) {
        throw new Error(
          `Tangent could not write ${path}. Check the system keyring and directory permissions.`,
          { cause },
        )
      }
    }
    secrets = next
  }

  return { get, set, secure: keyring !== undefined }
}
