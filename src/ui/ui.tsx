import { createRoot } from "react-dom/client"
import { useEffect, useReducer, useState } from "react"
import {
  ArrowLeft,
  Check,
  ChevronDown,
  GitMerge,
  MessageSquare,
  PanelLeft,
  PanelRightOpen,
  Pencil,
  Plus,
  Settings,
  SquarePen,
  X,
} from "lucide-react"
import {
  branchFrom,
  createChat,
  lines,
  renderMessage,
  resubmit,
  send,
  sourceHistory,
} from "../domain/index.ts"
import type { Anchor, Branch, Chat, Line, Workspace, Message, Theme } from "../types.ts"
import { BranchIcon, BranchMap } from "./Map.tsx"
import { Dialog, NameDialog, Preferences, MergeDialog } from "./Dialogs.tsx"
import { Thread, Snapshot, Composer, Mark } from "./Thread.tsx"
import { sample, findBranch, focus, getChat, promptLinks, message, names } from "./workspace.ts"
import "./ui.css"

type Modal = "settings" | "merge" | "rename" | "new" | "chats" | "title" | Anchor
type Visit = { id: string; scroll?: number; anchor: Anchor }
type Pending = { chat: Chat; branch: Branch; message: Message; text: string }
function applyTheme(theme: Theme) {
  document.documentElement.style.colorScheme = theme === "system" ? "" : theme
}

function App({ data }: { data: Workspace }) {
  const [, draw] = useReducer((n) => n + 1, 0)
  const [modal, open] = useState<Modal>()
  const [compact, compactMode] = useState(() => window.innerWidth < 940)
  const [drawer, openDrawer] = useState<"map" | "tabs">()
  const [wideMap, toggle] = useState(true)
  const map = compact ? drawer === "map" : wideMap
  function show(on: boolean) {
    if (compact) openDrawer(on ? "map" : undefined)
    else toggle(on)
  }
  useEffect(() => {
    const media = matchMedia("(max-width:939px)")
    const update = () => {
      compactMode(media.matches)
      openDrawer(undefined)
    }
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [])
  const [trail, remember] = useState<Visit[]>([])
  const [busy, wait] = useState<string>()
  const [failure, fail] = useState<{ text: string; retry?: () => void }>()
  const [pending, ask] = useState<Pending>()
  const chat = getChat(data),
    branch = findBranch(chat, chat.active)
  const close = () => {
    open(undefined)
    openDrawer(undefined)
  }
  const persist = () => window.tangent.save(data)
  const save = () => {
    persist()
    draw()
  }
  const jump = (id: string, path: Visit[] = []) => {
    focus(chat, id)
    remember(path)
    close()
    save()
  }
  const pick = (id: string) => {
    data.active = id
    remember([])
    close()
    save()
  }
  function leave(id: string) {
    const i = chat.tabs.indexOf(id)
    chat.tabs.splice(i, 1)
    if (chat.active === id) jump(chat.tabs[Math.max(0, i - 1)])
    else save()
  }
  function fork(id: string, quote?: string, offset?: number) {
    const name = quote?.trim().split("\n")[0].slice(0, 36) || "Branch " + chat.branches.length
    branchFrom(chat, id, name, quote, offset)
    remember([])
    save()
  }
  function link(a: Anchor) {
    jump(a.branch, [...trail, { id: branch.id, scroll: branch.scroll, anchor: a }])
  }
  function back() {
    const last = trail.at(-1)!
    findBranch(chat, last.id).scroll = last.scroll
    jump(last.id, trail.slice(0, -1))
  }
  async function respond(owner: Chat, b: Branch, outgoing: Line[], followUp = false) {
    const { provider, models } = data.settings
    wait(b.id)
    fail(undefined)
    try {
      const reply = await window.tangent.ask({
        provider,
        model: models[provider],
        messages: outgoing,
        task: "chat",
      })
      const answer = message("assistant", reply.text)
      b.messages.push(answer)
      const anchor = promptLinks(owner, b).find((a) => a.message === reply.requestSource)
      if (anchor && !followUp) {
        const text = sourceHistory(owner, anchor)
          .map((m) => (m.role === "user" ? "User" : "Assistant") + "\n" + renderMessage(m))
          .join("\n\n")
        ask({ chat: owner, branch: b, message: answer, text })
      }
      save()
    } catch (e) {
      const tail = b.messages.at(-1)
      fail({
        text: String(e),
        retry: () => {
          if (b.messages.at(-1) !== tail) {
            fail({ text: "The conversation has moved on. Send another message to continue." })
            return
          }
          void respond(owner, b, outgoing, followUp)
        },
      })
    } finally {
      wait(undefined)
    }
  }
  function submit() {
    send(branch)
    branch.scroll = undefined
    remember([])
    save()
    void respond(chat, branch, lines(chat, branch))
  }
  function resubmitPrompt(id: string) {
    const { branch: target, outgoing } = resubmit(chat, branch, id)
    target.scroll = undefined
    remember([])
    save()
    void respond(chat, target, outgoing)
  }
  function approve(p: Pending) {
    ask(undefined)
    const m = message("user", "Share the requested source.")
    m.context = p.text
    p.branch.messages.push(m)
    save()
    void respond(p.chat, p.branch, lines(p.chat, p.branch), true)
  }
  const settings = () => open("settings")
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (modal || pending) return
      if (e.key === "Escape") close()
      if (e.altKey && e.key === "ArrowLeft" && trail.length) back()
      if (!e.ctrlKey) return
      if (e.key === "n") open("new")
      else if (e.key === ",") settings()
      else if (e.key === "m") show(!map)
      else if (e.key === "w" && chat.tabs.length > 1) leave(branch.id)
      else return
      e.preventDefault()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  })
  return (
    <div className={"app " + (!map ? "no-map" : "")}>
      {drawer && <button className="scrim" title="Close sidebar" onClick={close} />}
      <aside className={"rail " + (drawer === "tabs" ? "revealed" : "")}>
        <div className="brand">
          <Mark size={29} />
          Tangent
          <button className="icon" title="New chat" onClick={() => open("new")}>
            <SquarePen />
          </button>
        </div>
        <button className="chat-picker" title="Switch chat" onClick={() => open("chats")}>
          <MessageSquare />
          <b>{chat.title}</b>
          <ChevronDown />
        </button>
        <div className="tabs-heading">
          Open tabs<span>{chat.tabs.length}</span>
        </div>
        <div className="tabs">
          {chat.tabs.map((id) => {
            const b = findBranch(chat, id)
            return (
              <div key={id} className={"tab " + (b === branch ? "active" : "")}>
                <button
                  className="tab-name"
                  title={b.name}
                  onClick={() => jump(b.id)}
                  onDoubleClick={() => open("rename")}
                >
                  <BranchIcon chat={chat} b={b} />
                  <span>{b.name}</span>
                  {busy === id && <i className="dot" />}
                </button>
                {chat.tabs.length > 1 && (
                  <button className="close" title={"Close " + b.name} onClick={() => leave(b.id)}>
                    <X size={14} />
                  </button>
                )}
              </div>
            )
          })}
        </div>
        <div className="rail-bottom">
          <button onClick={settings}>
            <Settings />
            Settings
          </button>
        </div>
      </aside>
      <main>
        <div className="bar">
          <button className="icon tab-toggle" title="Show tabs" onClick={() => openDrawer("tabs")}>
            <PanelLeft />
          </button>
          {trail.length > 0 && (
            <button className="outline" onClick={back}>
              <ArrowLeft />
              Back
            </button>
          )}
          <button className="title" title="Rename branch" onClick={() => open("rename")}>
            <BranchIcon chat={chat} b={branch} size={20} />
            <b>{branch.name}</b>
            <Pencil />
          </button>
          <button
            className="outline merge"
            title="Merge another branch into this one"
            disabled={chat.branches.length < 2}
            onClick={() => open("merge")}
          >
            <GitMerge />
            Merge
          </button>
          {!map && (
            <button className="icon" title="Show branch map" onClick={() => show(true)}>
              <PanelRightOpen />
            </button>
          )}
        </div>
        <Thread
          chat={chat}
          b={branch}
          events={{
            fork,
            resubmit: busy ? undefined : resubmitPrompt,
            link,
            select: jump,
            snapshot: open,
          }}
          target={trail.at(-1)?.anchor}
          busy={busy === branch.id}
          save={persist}
        />
        {failure && (
          <div className="notice">
            <span>{failure.text}</span>
            {failure.retry && (
              <button disabled={!!busy} onClick={failure.retry}>
                Retry
              </button>
            )}
            <button title="Dismiss" onClick={() => fail(undefined)}>
              <X />
            </button>
          </div>
        )}
        <Composer
          chat={chat}
          b={branch}
          provider={data.settings.provider}
          busy={!!busy}
          save={save}
          settings={settings}
          submit={submit}
          merge={() => open("merge")}
        />
      </main>
      {map && (
        <BranchMap
          key={chat.id}
          chat={chat}
          select={jump}
          hide={() => show(false)}
          visit={(b, m) => link({ branch: b.id, message: m.id })}
        />
      )}
      {modal === "settings" && (
        <Preferences
          settings={data.settings}
          setTheme={(theme) => {
            applyTheme(theme)
            data.settings = { ...data.settings, theme }
            save()
          }}
          apply={(connection) => {
            data.settings = { ...data.settings, ...connection }
            save()
            close()
          }}
          close={close}
        />
      )}
      {modal === "merge" && (
        <MergeDialog
          chat={chat}
          b={branch}
          settings={data.settings}
          add={(m) => {
            branch.draft.merge = m
            save()
            close()
          }}
          close={close}
        />
      )}
      {modal === "new" && (
        <NameDialog
          title="New chat"
          initial="Untitled chat"
          submit={(name) => {
            const c = createChat(name)
            data.chats.unshift(c)
            pick(c.id)
          }}
          close={close}
        />
      )}
      {modal === "rename" && (
        <NameDialog
          title="Rename branch"
          initial={branch.name}
          submit={(name) => {
            branch.name = name
            save()
            close()
          }}
          close={close}
        />
      )}
      {modal === "title" && (
        <NameDialog
          title="Rename chat"
          initial={chat.title}
          submit={(name) => {
            chat.title = name
            save()
            close()
          }}
          close={close}
        />
      )}
      {modal === "chats" && (
        <Dialog title="Chats" close={close}>
          <div className="choices">
            {data.chats.map((c) => (
              <button key={c.id} onClick={() => pick(c.id)}>
                <MessageSquare />
                <span>{c.title}</span>
                {c === chat && <Check />}
              </button>
            ))}
          </div>
          <footer>
            <button onClick={() => open("title")}>Rename chat</button>
            <button className="primary" onClick={() => open("new")}>
              <Plus />
              New chat
            </button>
          </footer>
        </Dialog>
      )}
      {typeof modal === "object" && <Snapshot chat={chat} a={modal} close={close} />}
      {pending && (
        <Dialog title="Share source context?" close={() => ask(undefined)}>
          <p>{pending.message.text}</p>
          <p>
            Share these messages with {names[data.settings.provider]} in {pending.chat.title} /{" "}
            {pending.branch.name}? They will become part of its history.
          </p>
          <pre>{pending.text}</pre>
          <footer>
            <button onClick={() => ask(undefined)}>Decline</button>
            <button className="primary" onClick={() => approve(pending)}>
              Share source
            </button>
          </footer>
        </Dialog>
      )}
    </div>
  )
}
const root = createRoot(document.getElementById("root")!)
async function start() {
  try {
    const state = await window.tangent.load()
    const data = state ? structuredClone(state) : sample()
    applyTheme(data.settings.theme ?? "system")
    if (!state) window.tangent.save(data)
    await document.fonts.load("15px Inter")
    root.render(<App data={data} />)
  } catch (e) {
    root.render(
      <div className="empty">
        <h2>Couldn’t open Tangent</h2>
        <p>{String(e)}</p>
      </div>,
    )
  }
}
void start()
