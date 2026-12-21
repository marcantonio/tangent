import type { Reply, RequestData } from "../types.ts"

const sourceLink = /\[source:([\w-]+)\]/g
const sourceRequest = /(?:^|\n)\[request-source:([\w-]+)\]\s*$/

export function instructions(task: RequestData["task"]): string {
  if (task === "summary") {
    return "Write a concise, editable summary of the branch discussion for another conversation. Preserve decisions, rationale, and open questions. Return only the summary."
  }
  return "You are Tangent's chat assistant. [source:MESSAGE_ID] is a link to other discussion. If you need the original discussion, explain why and end your reply with [request-source:MESSAGE_ID] on its own line, using an exact ID already available to you. The user decides whether to share it."
}

export function reply(request: RequestData, response: string): Reply {
  let text = response.trim()
  if (!text) throw new Error("The provider returned an empty reply.")
  const requestMarker = request.task === "chat" && text.match(sourceRequest)
  if (!requestMarker) return { text }

  const [, id] = requestMarker
  text = text.slice(0, requestMarker.index).trim()
  const available = request.messages.some((line) =>
    Array.from(line.text.matchAll(sourceLink)).some(([, source]) => source === id),
  )
  if (!available) return { text: text || "I couldn't identify an available source." }
  return { text: text || "Could you share the source discussion?", requestSource: id }
}

function excerpt(text: string, length = 180): string {
  const plain = text.replace(sourceLink, "").replace(/\s+/g, " ").trim()
  return plain.length > length ? plain.slice(0, length).trimEnd() + "…" : plain
}

export function demoReply(request: RequestData): Reply {
  const { messages, task } = request
  if (task === "summary") {
    const points = messages
      .map((line) => excerpt(line.text))
      .filter(Boolean)
      .slice(-6)
    return {
      text: points.length
        ? points.map((point) => `- ${point}`).join("\n")
        : "The source branch contains no discussion to summarize.",
    }
  }

  const latest = messages.findLast((line) => line.role === "user")?.text ?? ""
  const shared = latest.split("\n\nApproved source context\n")[1]
  if (shared) return { text: `I received the approved source discussion: “${excerpt(shared, 240)}”` }

  const question = latest.split(
    /^(?:Merged summary|Merged conversation|Approved source context)$/m,
    1,
  )[0]
  if (/^show[ ]+(?:the[ ]+)?source[.!?]?$/im.test(question.trim())) {
    const source = messages.flatMap((line) => Array.from(line.text.matchAll(sourceLink))).at(-1)?.[1]
    return source
      ? { text: "Could you share the original discussion for this source?", requestSource: source }
      : {
          text: "There is no source link in this conversation yet. Try branching or merging a discussion.",
        }
  }

  const earlier = messages.slice(0, -1).findLast((line) => line.role === "user")
  const parts = [
    latest && `I received: “${excerpt(latest, 280)}”`,
    earlier && `The previous question in this conversation was: “${excerpt(earlier.text)}”`,
  ].filter(Boolean)
  return { text: parts.join("\n\n") || "Send a message to try the demo." }
}
