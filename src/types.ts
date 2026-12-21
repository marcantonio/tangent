export type Role = "user" | "assistant"
export type Line = { role: Role; text: string }
export type Anchor = { branch: string; message: string; quote?: string; offset?: number }
export type Merge = {
  source: Anchor
  sourceBranch?: string
  start: string
  mode: "summary" | "full"
  text: string
}
export type Message = Line & { id: string; time: number; merge?: Merge; context?: string }
export type Branch = {
  id: string
  name: string
  parent?: Anchor
  messages: Message[]
  draft: { text: string; merge?: Merge }
  scroll?: number
}
export type Chat = { id: string; title: string; branches: Branch[]; active: string; tabs: string[] }
export type Provider = "demo" | "openai" | "anthropic" | "claude" | "chatgpt"
export type Theme = "system" | "light" | "dark"
export type Settings = {
  provider: Provider
  models: Record<Provider, string>
  theme?: Theme
}
export type Workspace = { version: 1; chats: Chat[]; active: string; settings: Settings }
export type RequestData = {
  provider: Provider
  model: string
  task: "chat" | "summary"
  messages: Line[]
}
export type Reply = { text: string; requestSource?: string }
export type Status = {
  openai: boolean
  anthropic: boolean
  chatgpt: boolean
  claude: boolean
  secure: boolean
  accounts?: { id: string; label: string; active: boolean; signedIn: boolean }[]
  chatgptModels?: { id: string; label: string }[]
}
export interface Bridge {
  load(): Promise<Workspace | null>
  save(state: Workspace): void
  status(): Promise<Status>
  setKey(provider: "openai" | "anthropic", key: string): Promise<Status>
  connect(provider: "claude" | "chatgpt"): Promise<Status>
  usage(): Promise<void>
  manage(action: "select" | "remove", id: string): Promise<Status>
  ask(request: RequestData): Promise<Reply>
  records(): Promise<RequestData[]>
}
declare global {
  interface Window {
    tangent: Bridge
  }
}
