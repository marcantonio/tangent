import type { Bridge, RequestData, Status } from "../types.ts"
import { createChatGPT } from "./chatgpt.ts"
import type { Host } from "./chatgpt.ts"
import { claudeStatus, claudeText, runClaude } from "./claude.ts"
import type { RunClaude } from "./claude.ts"
import { anthropicText, openaiText } from "./http.ts"
import type { Fetch } from "./http.ts"
import { authorize } from "./loopback.ts"
import type { Authorize } from "./loopback.ts"
import { demoReply, reply } from "./replies.ts"

type Transports = { fetch?: Fetch; claude?: RunClaude; authorize?: Authorize }
type ProviderStatus = Omit<Status, "secure">
type Providers = Pick<Bridge, "ask" | "records"> & {
  status(): Promise<ProviderStatus>
  manage(action: "select" | "remove", id: string): Promise<void>
  connect(provider: "claude" | "chatgpt"): Promise<ProviderStatus>
}

export function createProviders(host: Host, transports: Transports = {}): Providers {
  const demoRequests: RequestData[] = []
  const fetch = transports.fetch ?? globalThis.fetch
  const run = transports.claude ?? runClaude
  const chatgpt = createChatGPT(host, fetch, transports.authorize ?? authorize)
  let claude = false

  async function status(): Promise<ProviderStatus> {
    return {
      openai: !!host.get("openai").trim(),
      anthropic: !!host.get("anthropic").trim(),
      claude,
      ...chatgpt.status(),
    }
  }

  return {
    status,
    async connect(provider) {
      if (provider === "chatgpt") {
        await chatgpt.connect()
      } else {
        claude = await claudeStatus(run)
        if (!claude) {
          throw new Error(
            "Install Claude Code and run claude auth login in a terminal, then check the connection here.",
          )
        }
      }
      return status()
    },
    manage: chatgpt.manage,
    async records() {
      return structuredClone(demoRequests)
    },
    async ask(request) {
      if (request.provider === "demo") {
        demoRequests.push(structuredClone(request))
        return demoReply(request)
      }
      if (!request.messages.some((line) => line.text.trim())) throw new Error("Send a message first.")
      if (request.provider === "chatgpt") return reply(request, await chatgpt.ask(request))
      if (request.provider === "claude") return reply(request, await claudeText(run, request))

      const key = host.get(request.provider).trim()
      if (!key) {
        throw new Error(
          request.provider === "openai"
            ? "Add your OpenAI API key in Settings."
            : "Add your Anthropic API key in Settings.",
        )
      }
      const text =
        request.provider === "openai"
          ? await openaiText(fetch, key, request)
          : await anthropicText(fetch, key, request)
      return reply(request, text)
    },
  }
}
