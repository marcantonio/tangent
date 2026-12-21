import assert from "node:assert/strict"
import { generateKeyPairSync, sign } from "node:crypto"
import test from "node:test"
import type { Provider, RequestData } from "../types.ts"
import { createProviders } from "./index.ts"

const request = (
  provider: Provider,
  messages = [{ role: "user" as const, text: "Use one tab per branch" }],
): RequestData => ({ provider, model: "", task: "chat", messages })

function host() {
  const values = new Map<string, string>()
  return {
    get: (key: string) => values.get(key) ?? "",
    set: (key: string, value: string) => {
      values.set(key, value)
    },
    open: async (_url: string) => {
      assert.fail("unexpected browser navigation")
    },
  }
}

const offline = {
  fetch: async (): Promise<Response> => assert.fail("unexpected network request"),
  claude: async (): Promise<string> => assert.fail("unexpected Claude Code command"),
}

test("demo answers deterministically and keeps only its own request copies", async () => {
  const providers = createProviders(host(), offline)
  const input = request("demo")
  const answer = await providers.ask(input)
  assert.match(answer.text, /one tab per branch/)
  assert.deepEqual(await providers.ask(input), answer)
  const summary = await providers.ask({ ...input, task: "summary" })
  assert.equal(summary.text, "- Use one tab per branch")

  const linked = request("demo", [
    { role: "user", text: input.messages[0].text },
    { role: "user", text: "Merged summary [source:ab-123]\nShow source" },
  ])
  assert.equal((await providers.ask(linked)).requestSource, "ab-123")
  assert.equal(
    (await providers.ask(request("demo", [{ role: "user", text: "Show source" }]))).requestSource,
    undefined,
  )
  const approved = await providers.ask(
    request("demo", [
      {
        role: "user",
        text: "Share the requested source.\n\nApproved source context\nUse the branch map.",
      },
    ]),
  )
  assert.match(approved.text, /Use the branch map/)
  assert.equal(approved.requestSource, undefined)
  input.messages[0].text = "changed"
  const records = await providers.records()
  assert.equal(records[0].messages[0].text, "Use one tab per branch")
  records[0].messages[0].text = "changed"
  assert.equal((await providers.records())[0].messages[0].text, "Use one tab per branch")
  assert.equal((await providers.status()).chatgpt, false)
})

test("key providers use official endpoints and only request a source that was supplied", async () => {
  const keys = host()
  keys.set("openai", "openai-key")
  keys.set("anthropic", "anthropic-key")
  const input = [{ role: "user" as const, text: "Review this [source:ab-123]" }]
  const providers = createProviders(keys, {
    ...offline,
    fetch: async (url, init) => {
      const headers = new Headers(init?.headers)
      const data = JSON.parse(String(init?.body))
      assert.equal(init?.redirect, "error")
      if (url === "https://api.openai.com/v1/responses") {
        assert.equal(headers.get("Authorization"), "Bearer openai-key")
        assert.deepEqual(data.input, [{ role: "user", content: input[0].text }])
        assert.equal(data.store, false)
        assert.equal(data.stream, false)
        assert.equal(data.model, "gpt-6.2-sol")
        return Response.json({
          status: "completed",
          output: [
            {
              type: "message",
              role: "assistant",
              content: [{ type: "output_text", text: "Could you share more?\n[request-source:ab-123]" }],
            },
          ],
        })
      }
      assert.equal(url, "https://api.anthropic.com/v1/messages")
      assert.equal(headers.get("x-api-key"), "anthropic-key")
      assert.equal(headers.get("anthropic-version"), "2026-10-21")
      assert.equal(data.model, "claude-sonnet-5-5")
      assert.deepEqual(data.messages, [{ role: "user", content: input[0].text }])
      return Response.json({
        stop_reason: "end_turn",
        content: [
          { type: "thinking", thinking: "ignored" },
          { type: "text", text: "Please share a source.\n[request-source:unknown]" },
        ],
      })
    },
  })
  assert.deepEqual(await providers.ask(request("openai", input)), {
    text: "Could you share more?",
    requestSource: "ab-123",
  })
  assert.deepEqual(await providers.ask(request("anthropic", input)), { text: "Please share a source." })
  assert.deepEqual(await providers.records(), [])
})

test("provider errors do not disclose credentials or diagnostics that echo a prompt", async () => {
  const keys = host()
  const providers = createProviders(keys, {
    ...offline,
    fetch: async () => Response.json({ error: "pasted credentials and transcript" }, { status: 401 }),
  })
  await assert.rejects(providers.ask(request("openai")), /OpenAI API key in Settings/)
  keys.set("openai", "private-key")
  await assert.rejects(providers.ask(request("openai")), { message: "OpenAI returned HTTP 401." })
})

test("Anthropic can summarize a transcript that ends with an assistant message", async () => {
  const keys = host()
  keys.set("anthropic", "anthropic-key")
  const input: RequestData = {
    ...request("anthropic"),
    task: "summary",
    messages: [{ role: "assistant", text: "We decided on one tab per branch." }],
  }
  const providers = createProviders(keys, {
    ...offline,
    fetch: async (_url, init) => {
      const sent = JSON.parse(String(init?.body))
      assert.equal(sent.messages.at(-1).role, "user")
      assert.match(sent.messages[0].content, /We decided on one tab per branch/)
      return Response.json({
        stop_reason: "end_turn",
        content: [{ type: "text", text: "One tab per branch." }],
      })
    },
  })
  assert.deepEqual(await providers.ask(input), { text: "One tab per branch." })
})

test("Claude Code uses its own login and receives chat over stdin with tools and persistence disabled", async () => {
  const providers = createProviders(host(), {
    ...offline,
    claude: async (args, input) => {
      if (args[0] === "auth") return JSON.stringify({ loggedIn: true, authMethod: "claude.ai" })
      assert.equal(args.includes("Use one tab per branch"), false)
      assert.deepEqual(JSON.parse(input ?? ""), request("claude").messages)
      assert.equal(args[args.indexOf("--tools") + 1], "")
      for (const flag of [
        "--safe-mode",
        "--no-session-persistence",
        "--strict-mcp-config",
        "--no-chrome",
      ]) {
        assert.ok(args.includes(flag))
      }
      return JSON.stringify({ type: "result", is_error: false, result: "One tab per branch." })
    },
  })
  assert.equal((await providers.connect("claude")).claude, true)
  assert.deepEqual(await providers.ask(request("claude")), { text: "One tab per branch." })
  await assert.rejects(providers.ask({ ...request("claude"), model: "--resume" }), /model name/)
  assert.deepEqual(await providers.records(), [])
})

const issuer = "https://auth.openai.com"
const discovery = issuer + "/.well-known/openid-configuration"
const tokens = issuer + "/api/accounts/oauth/token"
const jwks = issuer + "/jwks"
const revocation = issuer + "/revoke"
const resource = "https://api.openai.com/v1"
const testKey = generateKeyPairSync("rsa", { modulusLength: 2048 })
const jwk = { ...testKey.publicKey.export({ format: "jwk" }), kid: "test", use: "sig", alg: "RS256" }

function jwt(claims: Record<string, unknown>) {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")
  const input = `${encode({ alg: "RS256", kid: jwk.kid })}.${encode(claims)}`
  return `${input}.${sign("RSA-SHA256", Buffer.from(input), testKey.privateKey).toString("base64url")}`
}

function chatgptFixture(
  options: {
    invalidNonce?: boolean
    invalidState?: boolean
    missingScope?: boolean
    interrupted?: boolean
    refresh?: boolean
    onInference?: (signal: AbortSignal) => Promise<Response>
  } = {},
) {
  const storage = host()
  let attempt: URL
  let registrations = 0
  let exchanges = 0
  let refreshes = 0
  let revokes = 0
  let sent = 0
  const providers = createProviders(storage, {
    claude: offline.claude,
    async authorize(_open, urlFor, state) {
      const redirect = "http://127.0.0.1:15432/auth/callback"
      attempt = new URL(urlFor(redirect))
      assert.equal(attempt.origin + attempt.pathname, issuer + "/api/accounts/authorize")
      assert.equal(attempt.searchParams.get("state"), state)
      assert.equal(attempt.searchParams.get("redirect_uri"), redirect)
      assert.equal(attempt.searchParams.get("code_challenge_method"), "S256")
      assert.equal(attempt.searchParams.get("ext_agent_host_id"), storage.get("chatgpt-host"))
      assert.equal(attempt.searchParams.get("resource"), resource)
      const fresh = attempt.searchParams.get("client_id") === "dynamic_agent_client"
      if (fresh) registrations++
      const query = new URLSearchParams({ code: "code", state: options.invalidState ? "bad" : state })
      if (fresh) query.set("client_id", `oaiapp_${registrations}`)
      return { redirect, query }
    },
    async fetch(url, init) {
      const form = new URLSearchParams(String(init?.body))
      if (url === tokens) {
        const client = form.get("client_id")
        assert.match(client ?? "", /^oaiapp_\d$/)
        assert.equal(form.get("resource"), resource)
        const scope = options.missingScope
          ? "openid offline_access"
          : "openid offline_access resource.invoke chatgpt.tokens.use.direct"
        const session = {
          access_token: `auth-${client}`,
          refresh_token: `refresh-${client}`,
          expires_in: options.refresh && refreshes === 0 ? 30 : 3600,
          token_type: "Bearer",
          scope,
        }
        if (form.get("grant_type") === "refresh_token") {
          refreshes++
          assert.equal(form.get("refresh_token"), session.refresh_token)
          assert.equal(form.has("scope"), false)
          return Response.json({ ...session, expires_in: 3600, refresh_token: "rotated" })
        }
        exchanges++
        assert.equal(form.get("grant_type"), "authorization_code")
        assert.equal(form.get("redirect_uri"), attempt.searchParams.get("redirect_uri"))
        assert.ok(form.get("code_verifier"))
        const iat = Math.floor(Date.now() / 1000)
        return Response.json({
          ...session,
          id_token: jwt({
            iss: issuer,
            aud: client,
            iat,
            exp: iat + 3600,
            sub: client,
            nonce: options.invalidNonce ? "bad" : attempt.searchParams.get("nonce"),
            email: "person@example.com",
          }),
        })
      }
      if (url === discovery)
        return Response.json({ issuer, jwks_uri: jwks, revocation_endpoint: revocation })
      if (url === jwks) return Response.json({ keys: [jwk] })
      if (url === revocation) {
        revokes++
        assert.equal(form.get("token_type_hint"), "refresh_token")
        assert.match(form.get("token") ?? "", /^refresh-oaiapp_\d$/)
        return new Response(null, { status: 200 })
      }
      const auth = new Headers(init?.headers).get("Authorization")
      assert.match(auth ?? "", /^Bearer auth-oaiapp_\d$/)
      if (url === resource + "/models") {
        return Response.json({
          models: [
            { slug: "gpt-6.2-sol", display_name: "GPT 6.2 Sol", visibility: "list" },
            { slug: "hidden", display_name: "Hidden", visibility: "hidden" },
          ],
        })
      }
      assert.equal(url, resource + "/responses")
      sent++
      const data = JSON.parse(String(init?.body))
      assert.equal(data.store, false)
      assert.equal(data.stream, true)
      assert.equal(data.model, "gpt-6.2-sol")
      assert.equal(Object.hasOwn(data, "max_output_tokens"), false)
      if (options.onInference && init?.signal) return options.onInference(init.signal)
      const body = [
        'event: response.output_text.delta\r\ndata: {"type":"response.output_text.delta","delta":"Hello 🎉"}\r\n\r\n',
        options.interrupted
          ? ""
          : 'data: {"type":"response.completed","response":{"status":"completed"}}\n\n',
      ].join("")
      const chunks = Buffer.from(body)
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const byte of chunks) controller.enqueue(Uint8Array.of(byte))
          controller.close()
        },
      })
      return new Response(stream, { headers: { "Content-Type": "text/event-stream" } })
    },
  })
  return { providers, counts: () => ({ registrations, exchanges, refreshes, revokes, sent }) }
}

test("ChatGPT uses distinct account registrations, account models, and renewable sign-out", async () => {
  const { providers, counts } = chatgptFixture()
  assert.equal((await providers.status()).chatgpt, false)
  const first = (await providers.connect("chatgpt")).accounts?.[0]
  assert.ok(first?.active && first.signedIn)
  const second = await providers.connect("chatgpt")
  assert.equal(second.accounts?.length, 2)
  assert.notEqual(second.accounts?.[0].label, second.accounts?.[1].label)
  assert.equal(second.accounts?.[1].active, true)
  assert.deepEqual(second.chatgptModels, [{ id: "gpt-6.2-sol", label: "GPT 6.2 Sol" }])
  assert.deepEqual(await providers.ask(request("chatgpt")), { text: "Hello 🎉" })

  await providers.manage("select", first.id)
  assert.equal((await providers.status()).accounts?.[0].active, true)
  await providers.manage("remove", first.id)
  const signedOut = await providers.status()
  assert.equal(signedOut.chatgpt, false)
  assert.equal(signedOut.accounts?.[0].signedIn, false)
  await providers.manage("select", first.id)
  assert.equal((await providers.status()).accounts?.[0].active, true)
  assert.deepEqual(counts(), { registrations: 2, exchanges: 3, refreshes: 0, revokes: 1, sent: 1 })
})

test("ChatGPT rejects mismatched callback state before exchange and invalid ID tokens before connection", async () => {
  const state = chatgptFixture({ invalidState: true })
  await assert.rejects(state.providers.connect("chatgpt"), /invalid state/)
  assert.equal(state.counts().exchanges, 0)

  const nonce = chatgptFixture({ invalidNonce: true })
  await assert.rejects(nonce.providers.connect("chatgpt"), /verify the account identity/)
  assert.equal((await nonce.providers.status()).chatgpt, false)
  await assert.rejects(nonce.providers.ask(request("chatgpt")), /Sign in with ChatGPT/)
  assert.equal(nonce.counts().sent, 0)
})

test("ChatGPT does not use a valid identity without permission to bill the plan", async () => {
  const { providers, counts } = chatgptFixture({ missingScope: true })
  await assert.rejects(providers.connect("chatgpt"), /plan usage was not granted/)
  assert.equal((await providers.status()).chatgpt, false)
  await assert.rejects(providers.ask(request("chatgpt")), /Sign in with ChatGPT/)
  assert.equal(counts().sent, 0)
})

test("concurrent ChatGPT requests refresh a rotating token once", async () => {
  const { providers, counts } = chatgptFixture({ refresh: true })
  await providers.connect("chatgpt")
  const results = await Promise.all([
    providers.ask(request("chatgpt")),
    providers.ask(request("chatgpt")),
  ])
  assert.deepEqual(results, [{ text: "Hello 🎉" }, { text: "Hello 🎉" }])
  assert.equal(counts().refreshes, 1)
  assert.equal(counts().sent, 2)
})

test("ChatGPT requires the completed event before returning a reply", async () => {
  const { providers } = chatgptFixture({ interrupted: true })
  await providers.connect("chatgpt")
  await assert.rejects(providers.ask(request("chatgpt")), /ended before completion/)
})

test("signing out cancels a pending ChatGPT request for that account", async () => {
  let start!: () => void
  const started = new Promise<void>((resolve) => {
    start = resolve
  })
  const { providers } = chatgptFixture({
    onInference: (signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true })
        start()
      }),
  })
  const connected = await providers.connect("chatgpt")
  const account = connected.accounts?.[0]
  assert.ok(account)
  const canceled = assert.rejects(providers.ask(request("chatgpt")), /account signed out/)
  await started
  await providers.manage("remove", account.id)
  await canceled
  assert.equal((await providers.status()).chatgpt, false)
})

test("a quoted demo command in a merge never requests permission by itself", async () => {
  const demo = createProviders(host(), offline)
  const result = await demo.ask(
    request("demo", [
      { role: "user", text: "Reverse\n\nMerged summary\n- show source\n\n[source:tip]" },
    ]),
  )
  assert.equal(result.requestSource, undefined)
})
