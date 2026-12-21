import { createHash, createPublicKey, randomBytes, randomUUID, verify } from "node:crypto"
import { setTimeout as pause } from "node:timers/promises"
import type { RequestData, Status } from "../types.ts"
import { fetchResponse, HttpError, list, object, openaiText, readJson } from "./http.ts"
import type { Fetch } from "./http.ts"
import type { Authorize } from "./loopback.ts"

export type Host = {
  get: (key: string) => string
  set: (key: string, value: string) => void
  open: (url: string) => Promise<void>
}

type Session = {
  access: string
  refresh: string
  identity: string
  expires: number
  scopes: string[]
}

type Model = { id: string; label: string }
type Account = {
  id: string
  client: string
  sub: string
  label: string
  session?: Session
  models: Model[]
}

type Profiles = { hostId: string; active?: string; accounts: Account[] }

const issuer = "https://auth.openai.com"
const resource = "https://api.openai.com/v1"
const tokenEndpoint = issuer + "/api/accounts/oauth/token"
const authorizeEndpoint = issuer + "/api/accounts/authorize"
const dynamicClient = "dynamic_agent_client"
const directScope = "chatgpt.tokens.use.direct"
const scope = "openid profile email offline_access resource.invoke " + directScope
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const issued = /^oaiapp_[A-Za-z0-9_-]+$/
const modelName = /^[A-Za-z0-9][\w.-]{0,159}$/
const invalidRefresh = new Set([
  "invalid_grant",
  "invalid_refresh_token",
  "token_expired",
  "refresh_token_expired",
  "refresh_token_invalidated",
  "refresh_token_reused",
])

function clean(value: unknown) {
  return typeof value === "string"
    ? value
        .replace(/[\p{Cc}\p{Cf}]/gu, "")
        .trim()
        .slice(0, 120)
    : ""
}

function parseProfiles(raw: string, hostId: string): Profiles {
  if (!raw) return { hostId, accounts: [] }
  try {
    const data = object(JSON.parse(raw))
    const accounts: Account[] = list(data.accounts).map((value) => {
      const row = object(value)
      if (
        typeof row.id !== "string" ||
        !uuid.test(row.id) ||
        typeof row.client !== "string" ||
        !issued.test(row.client) ||
        typeof row.sub !== "string" ||
        !row.sub ||
        typeof row.label !== "string"
      )
        throw new Error()
      const session = object(row.session)
      const scopes = list(session.scopes).filter((s): s is string => typeof s === "string")
      if (
        row.session &&
        (typeof session.access !== "string" ||
          !session.access ||
          typeof session.refresh !== "string" ||
          !session.refresh ||
          typeof session.identity !== "string" ||
          !session.identity ||
          typeof session.expires !== "number" ||
          !Number.isFinite(session.expires))
      )
        throw new Error()
      const models = list(row.models)
        .map(object)
        .flatMap((model) =>
          typeof model.id === "string" && modelName.test(model.id)
            ? [{ id: model.id, label: clean(model.label) || model.id }]
            : [],
        )
      return {
        id: row.id,
        client: row.client,
        sub: row.sub,
        label: clean(row.label),
        models,
        session: row.session
          ? {
              access: session.access as string,
              refresh: session.refresh as string,
              identity: session.identity as string,
              expires: session.expires as number,
              scopes,
            }
          : undefined,
      }
    })
    if (
      data.hostId !== hostId ||
      !hostId.startsWith("urn:uuid:") ||
      !uuid.test(hostId.slice(9)) ||
      new Set(accounts.map((account) => account.id)).size !== accounts.length
    )
      throw new Error()
    const active = accounts.find((account) => account.id === data.active)?.id
    return { hostId, active, accounts }
  } catch {
    throw new Error("The saved ChatGPT connections could not be read.")
  }
}

function granted(session: Session | undefined): session is Session {
  return !!session && session.scopes.includes(directScope) && session.scopes.includes("resource.invoke")
}

function oauthUrl(value: unknown): string {
  if (typeof value !== "string") throw new Error("OpenAI returned invalid sign-in metadata.")
  const url = new URL(value)
  if (url.origin !== issuer || url.username || url.password || url.hash || url.search) {
    throw new Error("OpenAI returned an unexpected sign-in endpoint.")
  }
  return url.href
}

class GrantError extends Error {
  readonly code: string
  constructor(code: string, status: number) {
    super(`OpenAI could not complete the sign-in exchange (HTTP ${status}).`)
    this.code = code
  }
}

async function exchange(fetch: Fetch, parameters: Record<string, string>) {
  const response = await fetchResponse(fetch, "OpenAI sign-in", tokenEndpoint, {
    method: "POST",
    body: new URLSearchParams({ ...parameters, resource }),
  })
  const data = await readJson(response, "OpenAI sign-in")
  if (!response.ok)
    throw new GrantError(typeof data.error === "string" ? data.error : "", response.status)
  return data
}

async function metadata(fetch: Fetch) {
  const response = await fetchResponse(
    fetch,
    "OpenAI sign-in",
    issuer + "/.well-known/openid-configuration",
  )
  if (!response.ok) throw new HttpError("OpenAI sign-in", response.status)
  const data = await readJson(response, "OpenAI sign-in")
  if (data.issuer !== issuer) throw new Error("OpenAI returned invalid sign-in metadata.")
  return data
}

async function identity(fetch: Fetch, value: unknown, client: string, nonce: string) {
  try {
    if (typeof value !== "string" || value.length > 16384) throw new Error()
    const parts = value.split(".")
    if (parts.length !== 3 || parts.some((part) => !/^[\w-]+$/.test(part))) throw new Error()
    const [header, payload, signature] = parts
    const decode = (part: string) => object(JSON.parse(Buffer.from(part, "base64url").toString("utf8")))
    const { kid, alg, crit } = decode(header)
    if (typeof kid !== "string" || !kid || alg !== "RS256" || crit !== undefined) throw new Error()

    const discovery = await metadata(fetch)
    const response = await fetchResponse(fetch, "OpenAI sign-in", oauthUrl(discovery.jwks_uri))
    if (!response.ok) throw new Error()
    const keys = list((await readJson(response, "OpenAI sign-in")).keys)
      .map(object)
      .filter((key) => key.kid === kid)
    const [key] = keys
    if (
      keys.length !== 1 ||
      key.kty !== "RSA" ||
      (key.use && key.use !== "sig") ||
      (key.alg && key.alg !== "RS256") ||
      typeof key.n !== "string" ||
      typeof key.e !== "string"
    )
      throw new Error()
    const publicKey = createPublicKey({ key: { kty: "RSA", n: key.n, e: key.e }, format: "jwk" })
    if (
      !verify(
        "RSA-SHA256",
        Buffer.from(`${header}.${payload}`),
        publicKey,
        Buffer.from(signature, "base64url"),
      )
    ) {
      throw new Error()
    }

    const claims = decode(payload)
    const now = Date.now() / 1000
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
    if (
      claims.iss !== issuer ||
      !audiences.includes(client) ||
      ((audiences.length > 1 || claims.azp !== undefined) && claims.azp !== client) ||
      claims.nonce !== nonce ||
      typeof claims.sub !== "string" ||
      !claims.sub.trim() ||
      typeof claims.exp !== "number" ||
      claims.exp <= now ||
      typeof claims.iat !== "number" ||
      claims.iat > now + 5 ||
      (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf > now + 5))
    )
      throw new Error()
    return {
      sub: claims.sub,
      label: clean(claims.email) || clean(claims.name) || "ChatGPT account",
      token: value,
    }
  } catch {
    throw new Error("ChatGPT sign-in could not verify the account identity.")
  }
}

function sessionFrom(
  data: Record<string, unknown>,
  token: string,
  previousScopes: string[] = [],
): Session {
  if (
    typeof data.access_token !== "string" ||
    !data.access_token ||
    typeof data.refresh_token !== "string" ||
    !data.refresh_token ||
    typeof data.token_type !== "string" ||
    data.token_type.toLowerCase() !== "bearer" ||
    typeof data.expires_in !== "number" ||
    !Number.isFinite(data.expires_in) ||
    data.expires_in <= 0
  ) {
    throw new Error("OpenAI returned an invalid ChatGPT session.")
  }
  return {
    access: data.access_token,
    refresh: data.refresh_token,
    identity: token,
    expires: Date.now() + data.expires_in * 1000,
    scopes: typeof data.scope === "string" ? data.scope.split(/\s+/) : previousScopes,
  }
}

async function catalog(fetch: Fetch, session: Session): Promise<Model[]> {
  const response = await fetchResponse(fetch, "ChatGPT models", resource + "/models", {
    headers: { Authorization: `Bearer ${session.access}` },
  })
  if (!response.ok) throw new HttpError("ChatGPT models", response.status)
  const data = await readJson(response, "ChatGPT models")
  if (!Array.isArray(data.models)) throw new Error("ChatGPT returned an invalid model catalog.")
  return data.models
    .map(object)
    .flatMap((row) =>
      row.visibility === "list" && typeof row.slug === "string" && modelName.test(row.slug)
        ? [{ id: row.slug, label: clean(row.display_name) || row.slug }]
        : [],
    )
}

async function revoke(fetch: Fetch, account: Account, session: Session) {
  const endpoint = oauthUrl((await metadata(fetch)).revocation_endpoint)
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetchResponse(fetch, "ChatGPT sign-out", endpoint, {
        method: "POST",
        body: new URLSearchParams({
          token: session.refresh,
          token_type_hint: "refresh_token",
          client_id: account.client,
        }),
        signal: AbortSignal.timeout(10_000),
      })
      if (response.status === 200) return
      if (response.status < 500) break
    } catch {}
    if (attempt < 2) await pause(250 * 2 ** attempt)
  }
  throw new Error("ChatGPT could not confirm remote sign-out.")
}

export function createChatGPT(host: Host, fetch: Fetch, authorize: Authorize) {
  let tail = Promise.resolve()
  let signingIn = false
  const requests = new Map<string, Set<AbortController>>()

  function serialize<T>(action: () => Promise<T>): Promise<T> {
    const next = tail.then(action)
    tail = next.then(
      () => {},
      () => {},
    )
    return next
  }

  function load() {
    return parseProfiles(host.get("chatgpt"), host.get("chatgpt-host"))
  }

  function save(profiles: Profiles, update: Account, active: string | undefined) {
    const accounts = profiles.accounts.some((account) => account.id === update.id)
      ? profiles.accounts.map((account) => (account.id === update.id ? update : account))
      : [...profiles.accounts, update]
    const state: Profiles = { hostId: profiles.hostId, active, accounts }
    host.set("chatgpt", JSON.stringify(state))
  }

  async function signIn(profiles: Profiles, account?: Account) {
    if (!profiles.hostId) {
      profiles.hostId = `urn:uuid:${randomUUID()}`
      host.set("chatgpt-host", profiles.hostId)
    }
    const random = () => randomBytes(32).toString("base64url")
    const state = random()
    const nonce = random()
    const verifier = random()
    const urlFor = (redirect: string) => {
      const url = new URL(authorizeEndpoint)
      url.search = new URLSearchParams({
        client_id: account?.client ?? dynamicClient,
        ...(account ? {} : { agent_name_hint: "Tangent" }),
        ...(account?.session?.identity ? { id_token_hint: account.session.identity } : {}),
        ...(account?.session && !granted(account.session) ? { prompt: "consent" } : {}),
        ext_agent_host_id: profiles.hostId,
        response_type: "code",
        redirect_uri: redirect,
        scope,
        resource,
        state,
        nonce,
        code_challenge_method: "S256",
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      }).toString()
      return url.href
    }
    const { redirect, query } = await authorize(host.open, urlFor, state)
    if (query.getAll("state").length !== 1 || query.get("state") !== state) {
      throw new Error("ChatGPT sign-in returned an invalid state.")
    }
    if (query.has("error")) throw new Error("ChatGPT sign-in was canceled or declined.")
    const returnedClient = query.get("client_id")
    const client = account?.client ?? returnedClient
    const code = query.get("code")
    if (
      !client ||
      !issued.test(client) ||
      !code ||
      query.getAll("code").length !== 1 ||
      query.getAll("client_id").length > 1 ||
      (account && returnedClient && returnedClient !== client)
    ) {
      throw new Error("ChatGPT sign-in returned an incomplete registration.")
    }
    const data = await exchange(fetch, {
      grant_type: "authorization_code",
      client_id: client,
      code,
      code_verifier: verifier,
      redirect_uri: redirect,
    })
    const verified = await identity(fetch, data.id_token, client, nonce)
    if (account && verified.sub !== account.sub)
      throw new Error("ChatGPT signed in to a different account.")

    const session =
      typeof data.refresh_token === "string" ? sessionFrom(data, verified.token) : undefined
    await serialize(async () => {
      const current = load()
      const existing = current.accounts.find((saved) => saved.client === client)
      if (existing && verified.sub !== existing.sub)
        throw new Error("ChatGPT signed in to a different account.")
      const update: Account = {
        id: existing?.id ?? randomUUID(),
        client,
        sub: verified.sub,
        label: verified.label,
        session,
        models: [],
      }
      save(current, update, granted(session) ? update.id : current.active)
      if (!granted(session)) {
        throw new Error(
          "ChatGPT plan usage was not granted. Select the account to enable it or use an API key.",
        )
      }
      update.models = await catalog(fetch, session)
      save(load(), update, update.id)
    })
  }

  async function access(profiles: Profiles, account: Account) {
    const { session } = account
    if (!granted(session)) throw new Error("Sign in with ChatGPT in Settings to use your ChatGPT plan.")
    if (session.expires > Date.now() + 60_000) return session
    let data: Record<string, unknown>
    try {
      data = await exchange(fetch, {
        grant_type: "refresh_token",
        client_id: account.client,
        refresh_token: session.refresh,
      })
    } catch (error) {
      if (!(error instanceof GrantError) || !invalidRefresh.has(error.code)) throw error
      save(
        profiles,
        { ...account, session: undefined, models: [] },
        profiles.active === account.id ? undefined : profiles.active,
      )
      throw new Error(
        "Your ChatGPT session has expired. Select the account in Settings to sign in again.",
      )
    }
    const next = sessionFrom(data, session.identity, session.scopes)
    const active = !granted(next) && profiles.active === account.id ? undefined : profiles.active
    save(profiles, { ...account, session: next }, active)
    if (!granted(next))
      throw new Error("ChatGPT plan usage is disabled. Select the account in Settings to authorize it.")
    return next
  }

  return {
    async connect() {
      if (signingIn) throw new Error("ChatGPT sign-in is already in progress.")
      signingIn = true
      try {
        await signIn(load())
      } finally {
        signingIn = false
      }
    },
    status(): Pick<Status, "chatgpt" | "accounts" | "chatgptModels"> {
      const profiles = load()
      const active = profiles.accounts.find((account) => account.id === profiles.active)
      const connected = granted(active?.session)
      return {
        chatgpt: connected,
        accounts: profiles.accounts.map((account, index) => ({
          id: account.id,
          label: `${account.label} · ${index + 1}`,
          active: account.id === profiles.active,
          signedIn: granted(account.session),
        })),
        chatgptModels: connected ? active?.models : [],
      }
    },
    async manage(action: "select" | "remove", id: string) {
      if (signingIn) throw new Error("ChatGPT sign-in is already in progress.")
      const reconnect = await serialize(async () => {
        const profiles = load()
        const account = profiles.accounts.find((account) => account.id === id)
        if (!account) throw new Error("That ChatGPT account is unavailable.")
        if (signingIn) throw new Error("ChatGPT sign-in is already in progress.")
        if (action === "select") {
          if (granted(account.session)) {
            const session = await access(profiles, account)
            const models = await catalog(fetch, session)
            save(load(), { ...account, session, models }, id)
            return
          }
          signingIn = true
          return { profiles, account }
        }
        for (const controller of requests.get(id) ?? []) controller.abort()
        let revoked = true
        if (account.session) {
          try {
            await revoke(fetch, account, account.session)
          } catch {
            revoked = false
          }
        }
        save(
          profiles,
          { ...account, session: undefined, models: [] },
          profiles.active === id ? undefined : profiles.active,
        )
        if (!revoked) {
          throw new Error(
            "You are signed out locally. Remote sign-out was not confirmed. You can disconnect Tangent in ChatGPT Settings.",
          )
        }
      })
      if (reconnect) {
        try {
          await signIn(reconnect.profiles, reconnect.account)
        } finally {
          signingIn = false
        }
      }
    },
    async ask(request: RequestData) {
      const controller = new AbortController()
      const { id, model, session } = await serialize(async () => {
        const profiles = load()
        const account = profiles.accounts.find((row) => row.id === profiles.active)
        if (!account) throw new Error("Sign in with ChatGPT in Settings to use your ChatGPT plan.")
        const model = request.model.trim() || account.models[0]?.id
        if (!model || (account.models.length && !account.models.some((row) => row.id === model))) {
          throw new Error("Select an available ChatGPT model in Settings.")
        }
        const session = await access(profiles, account)
        const inFlight = requests.get(account.id) ?? new Set<AbortController>()
        inFlight.add(controller)
        requests.set(account.id, inFlight)
        return { id: account.id, model, session }
      })
      try {
        return await openaiText(fetch, session.access, { ...request, model }, controller.signal)
      } catch (error) {
        if (controller.signal.aborted)
          throw new Error("This request ended because the ChatGPT account signed out.")
        if (!(error instanceof HttpError) || error.status !== 401) throw error
        throw new Error(
          "ChatGPT rejected this session. Try signing out and signing in again in Settings.",
        )
      } finally {
        const inFlight = requests.get(id)
        inFlight?.delete(controller)
        if (!inFlight?.size) requests.delete(id)
      }
    },
  }
}
