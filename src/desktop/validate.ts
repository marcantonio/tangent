import type {
  Anchor,
  Branch,
  Chat,
  Line,
  Merge,
  Message,
  Provider,
  RequestData,
  Theme,
  Workspace,
} from "../types.ts"

const providers: Provider[] = ["demo", "openai", "anthropic", "claude", "chatgpt"]

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

export function isTheme(value: unknown): value is Theme {
  return value === "system" || value === "light" || value === "dark"
}

function isProvider(value: unknown): value is Provider {
  return providers.some((provider) => provider === value)
}

function isLine(value: unknown): value is Line {
  return (
    isRecord(value) &&
    (value.role === "user" || value.role === "assistant") &&
    typeof value.text === "string"
  )
}

export function isRequest(value: unknown): value is RequestData {
  return (
    isRecord(value) &&
    isProvider(value.provider) &&
    typeof value.model === "string" &&
    (value.task === "chat" || value.task === "summary") &&
    Array.isArray(value.messages) &&
    value.messages.every(isLine)
  )
}

function isAnchor(value: unknown): value is Anchor {
  return (
    isRecord(value) &&
    typeof value.branch === "string" &&
    typeof value.message === "string" &&
    (value.quote === undefined || typeof value.quote === "string") &&
    (value.offset === undefined || (Number.isInteger(value.offset) && Number(value.offset) >= 0))
  )
}

function isMerge(value: unknown): value is Merge {
  return (
    isRecord(value) &&
    isAnchor(value.source) &&
    (value.sourceBranch === undefined || typeof value.sourceBranch === "string") &&
    typeof value.start === "string" &&
    (value.mode === "summary" || value.mode === "full") &&
    typeof value.text === "string"
  )
}

function isMessage(value: unknown): value is Message {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    Number.isFinite(value.time) &&
    (value.merge === undefined || isMerge(value.merge)) &&
    (value.context === undefined || typeof value.context === "string") &&
    isLine(value)
  )
}

function isBranch(value: unknown): value is Branch {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    (value.parent === undefined || isAnchor(value.parent)) &&
    Array.isArray(value.messages) &&
    value.messages.every(isMessage) &&
    isRecord(value.draft) &&
    typeof value.draft.text === "string" &&
    (value.draft.merge === undefined || isMerge(value.draft.merge)) &&
    (value.scroll === undefined ||
      (typeof value.scroll === "number" && Number.isFinite(value.scroll) && value.scroll >= 0))
  )
}

function isChat(value: unknown): value is Chat {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.title !== "string" ||
    typeof value.active !== "string" ||
    !Array.isArray(value.tabs) ||
    !Array.isArray(value.branches) ||
    !value.branches.every(isBranch)
  )
    return false

  const branches = new Map(value.branches.map((branch) => [branch.id, branch]))
  if (
    branches.size !== value.branches.length ||
    value.branches.some((b, i) => (i === 0) !== (b.parent === undefined)) ||
    !value.tabs.includes(value.active) ||
    new Set(value.tabs).size !== value.tabs.length ||
    !value.tabs.every((tab) => typeof tab === "string" && branches.has(tab))
  )
    return false

  const owners = new Map<string, string>()
  for (const branch of branches.values()) {
    for (const message of branch.messages) {
      if (owners.has(message.id)) return false
      owners.set(message.id, branch.id)
    }
  }

  function validMerge(merge: Merge | undefined): boolean {
    return (
      !merge ||
      (owners.get(merge.source.message) === merge.source.branch &&
        owners.has(merge.start) &&
        (merge.sourceBranch === undefined || branches.has(merge.sourceBranch)))
    )
  }

  const checked = new Set<Branch>()
  for (const branch of branches.values()) {
    if (
      !validMerge(branch.draft.merge) ||
      !branch.messages.every((message) => validMerge(message.merge))
    )
      return false
    const path = new Set<Branch>()
    let current = branch
    while (current.parent && !checked.has(current)) {
      if (path.has(current) || owners.get(current.parent.message) !== current.parent.branch) return false
      path.add(current)
      current = branches.get(current.parent.branch)!
    }
    for (const member of path) checked.add(member)
  }
  return true
}

export function isWorkspace(value: unknown): value is Workspace {
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    typeof value.active !== "string" ||
    !Array.isArray(value.chats) ||
    !value.chats.every(isChat) ||
    !isRecord(value.settings) ||
    !isProvider(value.settings.provider)
  )
    return false

  const models = value.settings.models
  return (
    (value.settings.theme === undefined || isTheme(value.settings.theme)) &&
    isRecord(models) &&
    providers.every((provider) => typeof models[provider] === "string") &&
    new Set(value.chats.map((chat) => chat.id)).size === value.chats.length &&
    value.chats.some((chat) => chat.id === value.active)
  )
}
