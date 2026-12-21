import type { Branch, Chat, Workspace, Provider, Message, Anchor } from "../types.ts"
import { createChat, branchFrom, history, prepareMerge, send } from "../domain/index.ts"

export const names: Record<Provider, string> = {
  demo: "Local demo",
  chatgpt: "ChatGPT",
  claude: "Claude Code",
  openai: "OpenAI API",
  anthropic: "Anthropic API",
}
export const findBranch = (chat: Chat, id: string) => chat.branches.find((b) => b.id === id)!
export const getChat = (w: Workspace) => w.chats.find((c) => c.id === w.active)!
export function focus(chat: Chat, id: string) {
  chat.active = id
  if (!chat.tabs.includes(id)) chat.tabs.push(id)
}

export function promptLinks(chat: Chat, b: Branch): Anchor[] {
  const anchors: Anchor[] = []
  for (let current = b; current.parent; current = findBranch(chat, current.parent.branch))
    anchors.push(current.parent)
  for (const m of history(chat, b)) if (m.merge) anchors.unshift(m.merge.source)
  return anchors
}
export function message(role: Message["role"], text: string): Message {
  return { role, text, id: crypto.randomUUID(), time: Date.now() }
}
export function sample(): Workspace {
  const chat = createChat("Designing Tangent")
  const root = chat.branches[0]
  root.name = "Product vision"
  function pair(b: Branch, question: string, answer: string) {
    const m = message("assistant", answer)
    b.messages.push(message("user", question), m)
    return m.id
  }
  const start = pair(
    root,
    "What’s the simplest version of Tangent we could build?",
    "A chat where you can take a detour, explore an idea, and pick up exactly where you left off. Start with the interface and the platform. We can explore each on its own branch.",
  )
  const ui = branchFrom(chat, start, "Interface")
  const platform = branchFrom(chat, start, "Platform")
  const fork = pair(
    ui,
    "How should we lay out the workspace so people can follow several ideas at once?",
    "I’d give each part of the workspace a clear job.\n\n- **On the left**, keep open branches in a vertical tab list.\n- **In the middle**, give the conversation room to breathe.\n- **On the right**, show how the branches connect on a map.\n\nThat keeps the current conversation in focus while the rest of the discussion stays within reach.",
  )
  const nav = branchFrom(chat, fork, "Navigation")
  pair(
    nav,
    "What happens when I click a source link?",
    "Jump to the exact passage and highlight it. A Back button should bring you to the place you were reading.",
  )
  pair(
    ui,
    "What if the map gets crowded?",
    "Keep the active branch easy to spot. Use **solid lines** for branches and **dotted arrows** for merges. Let people zoom out for the big picture, then fit the map back into view.",
  )
  const tech = pair(
    platform,
    "Which desktop stack should we start with?",
    "Electron and TypeScript let us build the Linux prototype around a single renderer and keep credentials in the desktop process.",
  )
  const providers = branchFrom(chat, tech, "Providers")
  pair(
    providers,
    "How can we test this offline?",
    "Use a local demo that records each request. Check that a summary merge leaves the original discussion in the source branch.",
  )
  platform.draft = {
    text: "How does the interface affect the platform choice?",
    merge: prepareMerge(
      chat,
      ui,
      platform,
      "summary",
      "Keep open tabs on the left, the conversation in the middle, and a zoomable branch map on the right.",
    ),
  }
  send(platform)
  platform.messages.push(
    message(
      "assistant",
      "Use one window with three resizable regions. Keep the map as a small vector drawing so it can scale independently.",
    ),
  )
  chat.active = ui.id
  chat.tabs = chat.branches.map((b) => b.id)
  return {
    version: 1,
    active: chat.id,
    chats: [chat],
    settings: {
      theme: "system",
      provider: "demo",
      models: {
        demo: "demo",
        openai: "gpt-6.2-sol",
        chatgpt: "gpt-6.2-sol",
        anthropic: "claude-sonnet-5-5",
        claude: "sonnet",
      },
    },
  }
}
