import { useEffect, useRef, useState } from "react"
import { Check, ChevronRight, ExternalLink, GitMerge, Monitor, Moon, Sun, X } from "lucide-react"
import type { Branch, Chat, Provider, Settings, Status, RequestData, Merge, Theme } from "../types.ts"
import { mergeRange, prepareMerge, renderMessage } from "../domain/index.ts"
import { names, findBranch } from "./workspace.ts"
import { BranchIcon } from "./Map.tsx"

type Close = { close: () => void }
export function Dialog({
  title,
  close,
  children,
}: Close & { title: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current!.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onMouseDown={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <header>
          <h2>{title}</h2>
          <button className="icon" title="Close" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
export function NameDialog({
  title,
  initial,
  submit,
  close,
}: Close & { title: string; initial: string; submit: (s: string) => void }) {
  const [name, rename] = useState(initial)
  return (
    <Dialog title={title} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) submit(name.trim())
        }}
      >
        <input
          autoFocus
          aria-label="Name"
          placeholder="Name"
          value={name}
          onFocus={(e) => e.target.select()}
          maxLength={90}
          onChange={(e) => rename(e.target.value)}
        />
        <footer>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={!name.trim()}>
            Save
          </button>
        </footer>
      </form>
    </Dialog>
  )
}
export function MergeDialog({
  chat,
  b,
  settings,
  add,
  close,
}: Close & { chat: Chat; b: Branch; settings: Settings; add: (merge: Merge) => void }) {
  const sources = chat.branches.filter((c) => c !== b)
  const [id, choose] = useState(b.draft.merge?.sourceBranch ?? b.draft.merge?.source.branch ?? "")
  const [all, setAll] = useState(false)
  const [mode, setMode] = useState<Merge["mode"]>("summary")
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState("")
  const source = findBranch(chat, id)
  const range = source ? mergeRange(chat, source, b, all) : []
  const repeat =
    source && mergeRange(chat, source, b, true).length !== mergeRange(chat, source, b).length
  const { provider, models } = settings
  const canceled = useRef(false)
  useEffect(
    () => () => {
      canceled.current = true
    },
    [],
  )
  async function prepare() {
    setBusy(true)
    fail("")
    try {
      const merge = prepareMerge(chat, source, b, mode, "", all)
      if (mode === "summary") {
        const reply = await window.tangent.ask({
          provider,
          model: models[provider],
          task: "summary",
          messages: range.map((m) => ({ role: m.role, text: renderMessage(m) })),
        })
        merge.text = reply.text
      }
      if (!canceled.current) add(merge)
    } catch (e) {
      fail(String(e))
      setBusy(false)
    }
  }
  return (
    <Dialog title={`Merge into ${b.name}`} close={close}>
      <p>Choose a source branch. You can review the merge in your draft before sending.</p>
      <div className="choices">
        {sources.map((s) => (
          <button
            disabled={busy}
            className={s === source ? "chosen" : ""}
            key={s.id}
            onClick={() => {
              choose(s.id)
              setAll(false)
              fail("")
            }}
          >
            <BranchIcon chat={chat} b={s} />
            <span>{s.name}</span>
            {s === source ? <Check /> : <ChevronRight />}
          </button>
        ))}
      </div>
      {source && (
        <>
          <div className="segment">
            {(["summary", "full"] as const).map((v) => (
              <button
                key={v}
                disabled={busy}
                onClick={() => setMode(v)}
                className={mode === v ? "chosen" : ""}
              >
                {v === "summary" ? "Summary" : "Full context"}
              </button>
            ))}
          </div>
          {repeat && (
            <label>
              <input
                type="checkbox"
                disabled={busy}
                checked={all}
                onChange={(e) => setAll(e.target.checked)}
              />{" "}
              Include previously merged messages
            </label>
          )}
          <p>
            {range.length
              ? mode === "summary"
                ? `Send ${range.length} source messages to ${names[provider]} to prepare a summary.`
                : `Include ${range.length} source messages verbatim.`
              : "No new messages to merge."}
          </p>
        </>
      )}
      {error && <p className="error">{error}</p>}
      <footer>
        <button onClick={close}>Cancel</button>
        <button className="primary" disabled={busy || !range.length} onClick={prepare}>
          <GitMerge />
          {busy ? "Preparing…" : b.draft.merge ? "Replace merge" : "Add to draft"}
        </button>
      </footer>
    </Dialog>
  )
}
export function Usage() {
  return (
    <button className="subtle" onClick={() => window.tangent.usage()}>
      Manage usage
      <ExternalLink size={13} />
    </button>
  )
}
const appearances = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
] as const

export function Preferences({
  settings,
  setTheme,
  apply,
  close,
}: Close & {
  settings: Settings
  setTheme: (theme: Theme) => void
  apply: (connection: Pick<Settings, "provider" | "models">) => void
}) {
  const [status, update] = useState<Status>()
  const [provider, select] = useState(settings.provider)
  const [models, change] = useState(settings.models)
  const [key, setKey] = useState("")
  const [busy, wait] = useState(false)
  const [error, fail] = useState("")
  const [welcome, show] = useState(false)
  const [requests, inspect] = useState<RequestData[]>()
  const connected = provider === "demo" || status?.[provider]
  async function run(action: () => Promise<Status>, signIn = false) {
    wait(true)
    fail("")
    try {
      const result = await action()
      update(result)
      if (signIn && result.chatgpt && !localStorage.getItem("plan-notice")) {
        show(true)
        localStorage.setItem("plan-notice", "seen")
      }
      if (result.chatgptModels?.length && !result.chatgptModels.some((m) => m.id === models.chatgpt))
        change({ ...models, chatgpt: result.chatgptModels[0].id })
      setKey("")
    } catch (e) {
      fail(String(e))
      window.tangent
        .status()
        .then(update)
        .catch(() => {})
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    void run(() =>
      settings.provider === "claude" ? window.tangent.connect("claude") : window.tangent.status(),
    )
  }, [])
  if (welcome)
    return (
      <Dialog title="ChatGPT connected" close={() => show(false)}>
        <p>Eligible requests use your ChatGPT plan. Manage your usage in ChatGPT settings.</p>
        <Usage />
        <footer>
          <button className="primary" onClick={() => show(false)}>
            Continue
          </button>
        </footer>
      </Dialog>
    )
  if (requests)
    return (
      <Dialog key="requests" title="Demo requests" close={() => inspect(undefined)}>
        <p>Local demo requests from this session, newest first.</p>
        {!requests.length && <p>No requests yet.</p>}
        {requests
          .slice()
          .reverse()
          .map((r, i) => (
            <details key={i} open={i === 0}>
              <summary>
                {r.task} · {r.messages.length} messages
              </summary>
              <pre>{JSON.stringify(r.messages, null, 2)}</pre>
            </details>
          ))}
      </Dialog>
    )
  return (
    <Dialog title="Settings" close={close}>
      <fieldset className="appearance" role="radiogroup" aria-labelledby="appearance-title">
        <legend id="appearance-title">Appearance</legend>
        <div className="appearance-options">
          {appearances.map(({ value, label, Icon }) => (
            <label key={value}>
              <input
                type="radio"
                name="appearance"
                value={value}
                checked={(settings.theme ?? "system") === value}
                onChange={() => setTheme(value)}
              />
              <span>
                <Icon aria-hidden="true" size={16} />
                {label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <label>
        Connection
        <select
          aria-label="Connection"
          value={provider}
          disabled={busy}
          onChange={(e) => {
            select(e.target.value as Provider)
            fail("")
            setKey("")
          }}
        >
          {Object.entries(names).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {provider === "demo" ? (
        <>
          <p>
            Try branches and merges offline with scripted replies. Send “show source” to test a
            permission request.
          </p>
          <button className="outline" onClick={async () => inspect(await window.tangent.records())}>
            View demo requests
          </button>
        </>
      ) : (
        <>
          <p className="connection">
            {connected ? "Connected" : busy ? "Checking connection…" : "Not connected"}
          </p>
          {provider === "chatgpt" || provider === "claude" ? (
            <>
              <p>
                {provider === "claude"
                  ? "Run claude auth login in a terminal, then check the connection here."
                  : "Eligible requests use your ChatGPT plan or credits."}
              </p>
              {provider === "chatgpt" &&
                status?.accounts?.map((a) => (
                  <div className="account" key={a.id}>
                    {a.active && <Check />}
                    <span>{a.label}</span>
                    {!a.active && (
                      <button
                        disabled={busy}
                        onClick={() => run(() => window.tangent.manage("select", a.id), true)}
                      >
                        {a.signedIn ? "Use" : "Sign in"}
                      </button>
                    )}
                    {a.signedIn && (
                      <button
                        disabled={busy}
                        onClick={() => run(() => window.tangent.manage("remove", a.id))}
                      >
                        Sign out
                      </button>
                    )}
                  </div>
                ))}
              <button
                className="black"
                disabled={busy}
                onClick={() => run(() => window.tangent.connect(provider), provider === "chatgpt")}
              >
                {busy
                  ? "Connecting…"
                  : provider === "claude"
                    ? "Check Claude Code connection"
                    : "Continue with ChatGPT"}
              </button>
              {provider === "chatgpt" && <Usage />}
            </>
          ) : (
            <>
              <label>
                API key
                <input
                  type="password"
                  autoComplete="off"
                  placeholder={connected ? "Replace saved key" : "Paste API key"}
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                />
              </label>
              <div className="actions">
                <button
                  className="outline"
                  disabled={!key.trim() || busy}
                  onClick={() => run(() => window.tangent.setKey(provider, key.trim()))}
                >
                  Save key
                </button>
                {connected && (
                  <button disabled={busy} onClick={() => run(() => window.tangent.setKey(provider, ""))}>
                    Remove saved key
                  </button>
                )}
              </div>
            </>
          )}
          {provider !== "claude" && status && !status.secure && (
            <p>No secure keyring available. Credentials only last for this session.</p>
          )}
          <label>
            Model
            {provider === "chatgpt" && status?.chatgptModels?.length ? (
              <select
                value={models.chatgpt}
                onChange={(e) => change({ ...models, chatgpt: e.target.value })}
              >
                {status.chatgptModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={models[provider]}
                onChange={(e) => change({ ...models, [provider]: e.target.value })}
              />
            )}
          </label>
        </>
      )}
      {error && <p className="error">{error}</p>}
      <footer>
        <button onClick={close}>Close</button>
        <button
          className="primary"
          disabled={busy || !connected || !models[provider].trim()}
          onClick={() => apply({ provider, models })}
        >
          Use {names[provider]}
        </button>
      </footer>
    </Dialog>
  )
}
