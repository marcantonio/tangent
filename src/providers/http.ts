import type { RequestData } from "../types.ts"
import { instructions } from "./replies.ts"

export type Fetch = typeof fetch

export class HttpError extends Error {
  readonly status: number
  constructor(label: string, status: number) {
    super(`${label} returned HTTP ${status}.`)
    this.status = status
  }
}

export function object(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

export async function fetchResponse(fetch: Fetch, label: string, url: string, init?: RequestInit) {
  try {
    return await fetch(url, {
      ...init,
      redirect: "error",
      signal: init?.signal ?? AbortSignal.timeout(120_000),
    })
  } catch {
    throw new Error(`${label} could not be reached. Try again.`)
  }
}

export async function readJson(response: Response, label: string) {
  try {
    return object(await response.json())
  } catch {
    throw new Error(`${label} returned an invalid response.`)
  }
}

function textBlocks(content: unknown, type: string): string {
  return list(content)
    .map(object)
    .flatMap((block) => (block.type === type && typeof block.text === "string" ? [block.text] : []))
    .join("\n")
}

function inputMessages(request: RequestData) {
  if (request.task === "summary") {
    return [
      { role: "user", content: `Summarize this conversation log:\n${JSON.stringify(request.messages)}` },
    ]
  }
  return request.messages.map((line) => ({ role: line.role, content: line.text }))
}

function completedOpenAI(data: Record<string, unknown>): string {
  if (data.status !== "completed") throw new Error("OpenAI did not complete the response.")
  return list(data.output)
    .map(object)
    .filter((item) => item.type === "message" && item.role === "assistant")
    .map(
      (item) =>
        textBlocks(item.content, "output_text") ||
        list(item.content)
          .map(object)
          .find((block) => block.type === "refusal" && typeof block.refusal === "string")?.refusal,
    )
    .filter(Boolean)
    .join("\n")
}

async function streamOpenAI(response: Response): Promise<string> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error("ChatGPT returned an empty response stream.")

  const decoder = new TextDecoder()
  let pending = ""
  let answer = ""
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) throw new Error("ChatGPT's response ended before completion.")
      pending += decoder.decode(value, { stream: true })
      let separator = /\r?\n\r?\n/.exec(pending)
      while (separator) {
        const event = pending.slice(0, separator.index)
        pending = pending.slice(separator.index + separator[0].length)
        const json = event
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n")
        if (json && json !== "[DONE]") {
          const data = object(JSON.parse(json))
          if (data.type === "response.output_text.delta" && typeof data.delta === "string") {
            answer += data.delta
          }
          if (data.type === "response.completed") {
            return completedOpenAI(object(data.response)) || answer
          }
          if (["response.failed", "response.incomplete", "error"].includes(String(data.type))) {
            const code = object(object(data.response).error).code ?? data.code
            if (code === "subscription_sharing_usage_limit_exceeded") {
              throw new Error("Your ChatGPT plan usage limit was reached.")
            }
            if (code === "subscription_sharing_usage_unavailable") {
              throw new Error("ChatGPT plan usage is unavailable for this account.")
            }
            throw new Error("ChatGPT did not complete the response.")
          }
        }
        separator = /\r?\n\r?\n/.exec(pending)
      }
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("ChatGPT")) throw error
    if (error instanceof Error && error.message === "Your ChatGPT plan usage limit was reached.")
      throw error
    throw new Error("ChatGPT's response stream could not be read.")
  } finally {
    await reader.cancel().catch(() => {})
  }
}

export async function openaiText(
  fetch: Fetch,
  credential: string,
  request: RequestData,
  sessionSignal?: AbortSignal,
) {
  const stream = sessionSignal !== undefined
  const label = stream ? "ChatGPT" : "OpenAI"
  const response = await fetchResponse(fetch, label, "https://api.openai.com/v1/responses", {
    method: "POST",
    signal: sessionSignal && AbortSignal.any([sessionSignal, AbortSignal.timeout(120_000)]),
    headers: { Authorization: `Bearer ${credential}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: request.model.trim() || "gpt-6.2-sol",
      input: inputMessages(request),
      instructions: instructions(request.task),
      store: false,
      stream,
      ...(!stream && { max_output_tokens: 8192 }),
    }),
  })
  if (!response.ok) throw new HttpError(label, response.status)
  return stream ? streamOpenAI(response) : completedOpenAI(await readJson(response, label))
}

export async function anthropicText(fetch: Fetch, key: string, request: RequestData) {
  const response = await fetchResponse(fetch, "Anthropic", "https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2026-10-21",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: request.model.trim() || "claude-sonnet-5-5",
      messages: inputMessages(request),
      system: instructions(request.task),
      max_tokens: 4096,
    }),
  })
  if (!response.ok) throw new HttpError("Anthropic", response.status)
  const data = await readJson(response, "Anthropic")
  if (
    ["max_tokens", "model_context_window_exceeded", "tool_use", "pause_turn"].includes(
      String(data.stop_reason),
    )
  ) {
    throw new Error("Anthropic did not complete the response.")
  }
  return textBlocks(data.content, "text")
}
