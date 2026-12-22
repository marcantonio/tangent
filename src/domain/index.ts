import type { Anchor, Branch, Chat, Line, Merge, Message } from "../types.ts"

export function createChat(title: string): Chat {
  const root: Branch = {
    id: crypto.randomUUID(),
    name: "Main",
    messages: [],
    draft: { text: "" },
  }
  return {
    id: crypto.randomUUID(),
    title,
    branches: [root],
    active: root.id,
    tabs: [root.id],
  }
}

function conversation(chat: Chat, branch: Branch, through?: string) {
  const segments: Message[][] = []
  const branchPoints = new Set<string>()
  const visited = new Set<string>()
  let current: Branch | undefined = branch

  while (current && !visited.has(current.id)) {
    visited.add(current.id)
    const end =
      through === undefined
        ? current.messages.length
        : current.messages.findIndex((message) => message.id === through) + 1
    if (through !== undefined && end === 0) break
    segments.push(current.messages.slice(0, end))

    const parent: Anchor | undefined = current.parent
    if (!parent) break
    branchPoints.add(parent.message)
    through = parent.message
    current = chat.branches.find((candidate) => candidate.id === parent.branch)
  }

  return { messages: segments.reverse().flat(), branchPoints }
}

export function history(chat: Chat, branch: Branch): Message[] {
  return conversation(chat, branch).messages
}

export function branchFrom(
  chat: Chat,
  messageId: string,
  name: string,
  quote?: string,
  offset?: number,
): Branch {
  const owner = chat.branches.find((branch) =>
    branch.messages.some((message) => message.id === messageId),
  )
  if (!owner) throw new Error("The branch point could not be found.")

  const parent: Anchor = { branch: owner.id, message: messageId }
  if (quote !== undefined) parent.quote = quote
  if (offset !== undefined) parent.offset = offset

  const branch: Branch = {
    id: crypto.randomUUID(),
    name,
    parent,
    messages: [],
    draft: {
      text: quote
        ? quote
            .split("\n")
            .map((line) => `> ${line}`)
            .join("\n") + "\n\n"
        : "",
    },
  }
  chat.branches.push(branch)
  chat.tabs.push(branch.id)
  chat.active = branch.id
  return branch
}

export function mergeRange(chat: Chat, source: Branch, destination: Branch, all = false): Message[] {
  if (
    source.id === destination.id ||
    !chat.branches.some((branch) => branch.id === source.id) ||
    !chat.branches.some((branch) => branch.id === destination.id)
  )
    return []

  const from = history(chat, source)
  const to = history(chat, destination)
  let start = 0
  while (start < from.length && from[start].id === to[start]?.id) start += 1

  if (!all) {
    const last = destination.messages.findLast(
      ({ merge }) => merge && (merge.sourceBranch ?? merge.source.branch) === source.id,
    )?.merge
    if (last) {
      const lastIndex = from.findIndex((message) => message.id === last.source.message)
      start = Math.max(start, lastIndex + 1)
    }
  }

  return from.slice(start)
}

export function prepareMerge(
  chat: Chat,
  source: Branch,
  destination: Branch,
  mode: Merge["mode"],
  summary: string,
  all = false,
): Merge {
  const range = mergeRange(chat, source, destination, all)
  const end = range.at(-1)
  if (!end) throw new Error("There are no messages to merge.")
  const owner = chat.branches.find((branch) => branch.messages.some((message) => message.id === end.id))
  if (!owner) throw new Error("The merge source could not be found.")

  const merge: Merge = {
    source: { branch: owner.id, message: end.id },
    start: range[0].id,
    mode,
    text:
      mode === "full"
        ? range
            .map(
              (message) =>
                `${message.role === "user" ? "User" : "Assistant"}\n${renderMessage(message)}`,
            )
            .join("\n\n")
        : summary,
  }
  if (source.id !== owner.id) merge.sourceBranch = source.id
  return merge
}

export function send(branch: Branch): Message {
  const { text, merge } = branch.draft
  if (!text.trim() && !merge) throw new Error("Write a message or add a merge before sending.")

  const message: Message = { id: crypto.randomUUID(), role: "user", text, time: Date.now() }
  if (merge) message.merge = structuredClone(merge)
  branch.messages.push(message)
  branch.draft = { text: "" }
  return message
}

export function resubmit(chat: Chat, active: Branch, promptId: string) {
  const messages = history(chat, active)
  const prompt = messages.find((message) => message.id === promptId)
  if (!prompt || prompt.role !== "user" || prompt.context !== undefined)
    throw new Error("Select a sent prompt to resubmit.")

  const owner = chat.branches.find((branch) => branch.messages.includes(prompt))
  if (!owner) throw new Error("The prompt's branch could not be found.")

  const outgoing = lines(chat, owner, prompt.id)
  if (messages.at(-1) === prompt) return { branch: active, outgoing }

  const title = prompt.text.trim().replace(/\s+/g, " ").slice(0, 26).trimEnd() || "Merged prompt"
  const number = chat.branches.filter((branch) => branch.parent?.message === prompt.id).length + 2
  const branch = branchFrom(chat, prompt.id, `Reply ${number} · ${title}`)
  return { branch, outgoing }
}

export function renderMessage(message: Message): string {
  const parts = [message.text]
  if (message.merge?.text) {
    const label = message.merge.mode === "summary" ? "Merged summary" : "Merged conversation"
    parts.push(`${label}\n${message.merge.text}`)
  }
  if (message.context) parts.push(`Approved source context\n${message.context}`)
  return parts.filter(Boolean).join("\n\n")
}

export function lines(chat: Chat, branch: Branch, through?: string): Line[] {
  const { messages, branchPoints } = conversation(chat, branch, through)
  return messages.map((message) => {
    const links = new Set<string>()
    if (branchPoints.has(message.id)) links.add(message.id)
    if (message.merge) links.add(message.merge.source.message)
    return {
      role: message.role,
      text: [renderMessage(message), ...Array.from(links, (id) => `[source:${id}]`)]
        .filter(Boolean)
        .join("\n\n"),
    }
  })
}

export function sourceHistory(chat: Chat, anchor: Anchor): Message[] {
  const owner = chat.branches.find((branch) => branch.id === anchor.branch)
  return owner ? conversation(chat, owner, anchor.message).messages : []
}
