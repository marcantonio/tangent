import { useEffect, useLayoutEffect, useRef, useState, memo } from "react"
import Markdown from "react-markdown"
import gfm from "remark-gfm"
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  GitBranch,
  GitMerge,
  RotateCw,
  SquarePen,
  X,
} from "lucide-react"
import { history, sourceHistory } from "../domain/index.ts"
import { findBranch, names } from "./workspace.ts"
import type { Anchor, Branch, Chat, Message, Provider } from "../types.ts"
import { Dialog, Usage } from "./Dialogs.tsx"
import { BranchIcon } from "./Map.tsx"

export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="var(--mark)" />
      <path
        d="M9 9H22M15.5 9V24M15.5 23C15.5 16 24 20 24 13"
        stroke="var(--on-accent)"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  )
}
const plugins = [gfm]
const RichText = memo(function RichText({ text }: { text: string }) {
  return (
    <div className="body">
      <Markdown
        remarkPlugins={plugins}
        components={{
          img: ({ alt }) => <span>{alt}</span>,
          a: ({ href, children }) => (
            <span className="url" title={href}>
              {children} {href}
            </span>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  )
})
export type Fork = (id: string, quote?: string, offset?: number) => void
type Events = {
  fork: Fork
  resubmit?: (id: string) => void
  link: (a: Anchor) => void
  select: (id: string) => void
  snapshot: (a: Anchor) => void
}
function Entry({ m, chat, b, events }: { m: Message; chat: Chat; b: Branch; events?: Events }) {
  const [copied, copy] = useState(false)
  const [sel, setSel] = useState<{ text: string; offset: number; left: number; top: number }>()
  useEffect(() => {
    if (!sel) return
    const dismiss = () => {
      if (getSelection()?.isCollapsed) setSel(undefined)
    }
    document.addEventListener("selectionchange", dismiss)
    return () => document.removeEventListener("selectionchange", dismiss)
  }, [sel])
  function capture(e: React.MouseEvent<HTMLDivElement>) {
    const s = getSelection()
    const element = e.currentTarget.querySelector(".body")
    if (!element || !s || s.isCollapsed || !s.rangeCount) return
    const r = s.getRangeAt(0)
    if (!element.contains(r.commonAncestorContainer) || !s.toString().trim()) return
    const pre = r.cloneRange()
    pre.selectNodeContents(element)
    pre.setEnd(r.startContainer, r.startOffset)
    const rect = r.getBoundingClientRect(),
      parent = e.currentTarget.getBoundingClientRect()
    setSel({
      text: s.toString(),
      offset: pre.toString().length,
      top: rect.top < 100 ? rect.bottom - parent.top + 3 : Math.max(-30, rect.top - parent.top - 39),
      left: Math.min(parent.width - 155, Math.max(0, rect.left - parent.left)),
    })
  }
  const children = chat.branches.filter((c) => c.parent?.message === m.id && c !== b)
  const merge = m.merge
  return (
    <article
      className={m.role}
      data-message={m.id}
      onMouseUp={events ? capture : undefined}
      onMouseDown={() => setSel(undefined)}
    >
      {m.role === "assistant" && (
        <div className="author">
          <Mark size={22} />
          Tangent
        </div>
      )}
      <div className="bubble">
        {merge && (
          <div className="attachment">
            <button disabled={!events} onClick={() => events?.snapshot(merge.source)}>
              <GitMerge />
              {merge.mode === "full" ? "Full context" : "Summary"} from{" "}
              {findBranch(chat, merge.sourceBranch ?? merge.source.branch).name}
              <ArrowUpRight />
            </button>
            <details>
              <summary>View merge</summary>
              <pre>{merge.text}</pre>
            </details>
          </div>
        )}
        {m.text && <RichText text={m.text} />}
        {m.context && (
          <details>
            <summary>Shared context</summary>
            <pre>{m.context}</pre>
          </details>
        )}
      </div>
      {events && (
        <div className="entry-tools">
          {children.map((c) => (
            <button
              className="child"
              key={c.id}
              title={"Open " + c.name}
              onClick={() => events.select(c.id)}
            >
              <BranchIcon chat={chat} b={c} size={14} />
              {c.name}
              <ArrowUpRight />
            </button>
          ))}
          <button title="Branch from this message" onClick={() => events.fork(m.id)}>
            <GitBranch />
            Branch
          </button>
          {m.role === "user" && m.context === undefined && (
            <button
              title="Send again with the current connection. If later messages exist, the reply opens in a new branch."
              disabled={!events.resubmit}
              onClick={() => events.resubmit?.(m.id)}
            >
              <RotateCw aria-hidden="true" />
              Resubmit
            </button>
          )}
          <button
            title="Copy message"
            onClick={async () => {
              await navigator.clipboard.writeText([merge?.text, m.text].filter(Boolean).join("\n"))
              copy(true)
              setTimeout(() => copy(false), 1600)
            }}
          >
            {copied ? <Check /> : <Copy />}
          </button>
        </div>
      )}
      {sel && events && (
        <button
          className="selection"
          style={{ left: sel.left, top: sel.top }}
          onMouseDown={(e) => {
            e.stopPropagation()
            e.preventDefault()
          }}
          onClick={() => {
            events.fork(m.id, sel.text, sel.offset)
            setSel(undefined)
          }}
        >
          <GitBranch />
          Branch selection
        </button>
      )}
    </article>
  )
}

function highlight(el: HTMLElement, a: Anchor) {
  el.animate([{ backgroundColor: "var(--passage-flash)" }, { backgroundColor: "transparent" }], {
    duration: 2200,
  })
  const body = el.querySelector(".body")
  if (!body || !a.quote) return
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  const r = new Range()
  let pos = 0,
    start = a.offset ?? 0,
    end = start + a.quote.length
  while (walker.nextNode()) {
    const n = walker.currentNode
    const next = pos + n.textContent!.length
    if (pos <= start && start < next) r.setStart(n, start - pos)
    if (pos < end && end <= next) {
      r.setEnd(n, end - pos)
      CSS.highlights.set("passage", new Highlight(r))
      break
    }
    pos = next
  }
}
export function Thread({
  chat,
  b,
  events,
  target,
  busy,
  save,
}: {
  chat: Chat
  b: Branch
  events: Events
  target?: Anchor
  busy: boolean
  save: () => void
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const all = history(chat, b),
    parent = b.parent
  const inherited = all.slice(0, all.length - b.messages.length)
  useLayoutEffect(() => {
    const el = viewport.current!
    CSS.highlights.clear()
    const entry =
      target && el.querySelector<HTMLElement>(`[data-message="${CSS.escape(target.message)}"]`)
    if (entry && target) {
      entry.scrollIntoView({ block: "center" })
      highlight(entry, target)
    } else el.scrollTop = b.scroll ?? el.scrollHeight
  }, [b.id, target])
  useLayoutEffect(() => {
    const el = viewport.current!
    if (b.scroll == null && !target) el.scrollTop = el.scrollHeight
  }, [all.length, busy, b.draft.merge?.source.message])
  useLayoutEffect(() => {
    const el = viewport.current!
    const resize = new ResizeObserver(() => {
      if (b.scroll == null && !target) el.scrollTop = el.scrollHeight
    })
    resize.observe(el)
    return () => resize.disconnect()
  }, [b.id, target])
  const show = (m: Message) => <Entry key={m.id} {...{ m, b, chat, events }} />
  return (
    <div
      ref={viewport}
      className="thread"
      onScroll={(e) => {
        if (target) return
        const el = e.currentTarget
        b.scroll =
          el.scrollHeight - el.scrollTop - el.clientHeight < 6 ? undefined : Math.max(0, el.scrollTop)
        save()
      }}
    >
      <div className="flow">
        {inherited.map(show)}
        <div className={parent && b.messages.length >= 4 ? "continuation" : ""}>
          {parent && (
            <div className="divider">
              <button onClick={() => events.link(parent)}>
                <GitBranch />
                Branched from <b>{findBranch(chat, parent.branch).name}</b>
                <ArrowUpRight />
              </button>
            </div>
          )}
          {b.messages.map(show)}
          {!all.length && (
            <div className="empty">
              <Mark size={42} />
              <h2>Start a conversation</h2>
              <p>Branch from a message or select a passage to explore a side question.</p>
            </div>
          )}
          {busy && (
            <div className="author">
              <Mark size={22} />
              Thinking…
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
export function Snapshot({ chat, a, close }: { chat: Chat; a: Anchor; close: () => void }) {
  const b = findBranch(chat, a.branch)
  const messages = sourceHistory(chat, a)
  return (
    <Dialog title={b.name + " · Merge source"} close={close}>
      <p>Conversation through the merged message.</p>
      {messages.map((m) => (
        <Entry key={m.id} {...{ chat, b, m }} />
      ))}
      <footer>
        <button onClick={close}>Back</button>
      </footer>
    </Dialog>
  )
}
export function Composer({
  chat,
  b,
  provider,
  busy,
  save,
  submit,
  settings,
  merge,
}: {
  chat: Chat
  b: Branch
  provider: Provider
  busy: boolean
  save: () => void
  submit: () => void
  settings: () => void
  merge: () => void
}) {
  const input = useRef<HTMLTextAreaElement>(null)
  const block = b.draft.merge
  const canSend = !busy && !!(block ? block.text : b.draft.text).trim()
  useLayoutEffect(() => {
    const t = input.current!
    t.focus()
    t.setSelectionRange(t.value.length, t.value.length)
  }, [b.id])
  useLayoutEffect(() => {
    const t = input.current!
    t.style.height = "0"
    t.style.height = Math.min(150, t.scrollHeight) + "px"
  }, [b.draft.text])
  return (
    <div className="composer-wrap">
      <div className="composer">
        {block && (
          <div className="block">
            <div>
              <GitMerge />
              <b>{findBranch(chat, block.sourceBranch ?? block.source.branch).name}</b> ·{" "}
              {block.mode === "full" ? "Full context" : "Summary"}
              <button title="Change merge" onClick={merge}>
                <SquarePen />
              </button>
              <button
                title="Remove merge"
                onClick={() => {
                  delete b.draft.merge
                  save()
                }}
              >
                <X />
              </button>
            </div>
            <textarea
              aria-label="Merge content"
              readOnly={block.mode === "full"}
              value={block.text}
              onChange={(e) => {
                block.text = e.target.value
                save()
              }}
            />
          </div>
        )}
        <textarea
          ref={input}
          aria-label="Message"
          placeholder={`Message ${b.name}…`}
          value={b.draft.text}
          onChange={(e) => {
            b.draft.text = e.target.value
            save()
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (canSend) submit()
            }
          }}
        />
        <div className="composer-bottom">
          <button className="picker" title="Choose connection" onClick={settings}>
            <span className="dot" />
            {provider === "chatgpt" ? "Using ChatGPT plan" : names[provider]}
            <ChevronDown />
          </button>
          {provider === "chatgpt" && <Usage />}
          <button disabled={!canSend} className="send" title="Send message" onClick={submit}>
            <ArrowUp />
          </button>
        </div>
      </div>
    </div>
  )
}
