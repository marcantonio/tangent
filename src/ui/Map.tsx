import { useLayoutEffect, useRef, useState } from "react"
import { GitBranch, GitMerge, PanelRightClose, Minus, Plus, Scan, CircleDot } from "lucide-react"
import type { Chat, Branch, Message } from "../types.ts"
import { findBranch } from "./workspace.ts"

const colors = [
  "light-dark(#595d68, #bcc4d6)",
  "light-dark(#d55630, #f38f6c)",
  "light-dark(#6764be, #aaa4f2)",
  "light-dark(#218679, #72c9b8)",
  "light-dark(#3975c0, #87b7ee)",
  "light-dark(#b34a7c, #ed99bd)",
  "light-dark(#b0741f, #ddbb69)",
]
function color(chat: Chat, b: Branch) {
  const i = chat.branches.indexOf(b)
  return colors[i ? 1 + ((i - 1) % (colors.length - 1)) : 0]
}
export function BranchIcon({ chat, b, size = 17 }: { chat: Chat; b: Branch; size?: number }) {
  const Icon = b.parent ? GitBranch : CircleDot
  return <Icon color={color(chat, b)} size={size} strokeWidth={2} />
}

const width = 142,
  height = 64,
  gap = 62,
  step = 160
function layout(chat: Chat) {
  let x = 0,
    depth = 0
  const positions = new Map<string, { x: number; y: number }>()
  function place(b: Branch, level: number): number {
    depth = Math.max(depth, level)
    const children = chat.branches.filter((k) => k.parent?.branch === b.id)
    const xs = children.map((k) => place(k, level + 1))
    const center = xs.length ? (xs[0] + xs.at(-1)!) / 2 : x++ * (width + gap) + width / 2
    positions.set(b.id, { x: center, y: level * step + height / 2 })
    return center
  }
  place(chat.branches[0], 0)
  return { positions, w: x * (width + gap) - gap, h: step * depth + height }
}
type Props = {
  chat: Chat
  select: (id: string) => void
  hide: () => void
  visit: (b: Branch, m: Message) => void
}
export function BranchMap({ chat, select, hide, visit }: Props) {
  const { positions, w, h } = layout(chat)
  const viewport = useRef<HTMLDivElement>(null)
  const [size, resize] = useState({ w: 340, h: 600 })
  const [view, setView] = useState({ x: 0, y: 0, zoom: 1 })
  const down = useRef<{ x: number; y: number } | null>(null)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) =>
      resize({ w: e.contentRect.width, h: e.contentRect.height }),
    )
    observer.observe(viewport.current!)
    return () => observer.disconnect()
  }, [])
  const fit = Math.min(1.12, (size.w - 34) / w, (size.h - 70) / h)
  const scale = Math.max(0.12, fit) * view.zoom
  const reset = () => setView({ x: 0, y: 0, zoom: 1 })
  useLayoutEffect(() => {
    const { x, y } = positions.get(chat.active)!
    if (
      Math.abs((x - w / 2) * scale + view.x) + (width * scale) / 2 > size.w / 2 ||
      Math.abs((y - h / 2) * scale + view.y) + (height * scale) / 2 > size.h / 2
    )
      setView({ ...view, x: (w / 2 - x) * scale, y: (h / 2 - y) * scale })
  }, [chat.active])
  const zoom = (n: number) => setView((v) => ({ ...v, zoom: Math.max(0.4, Math.min(12, v.zoom * n)) }))
  const paths = chat.branches.map((b) => {
    if (!b.parent) return null
    const p = positions.get(b.parent.branch)!,
      end = positions.get(b.id)!
    const y1 = p.y + height / 2,
      y2 = end.y - height / 2,
      mid = (y1 + y2) / 2
    return (
      <g key={b.id} stroke="var(--map-branch)" strokeWidth="1.7">
        <path fill="none" d={`M${p.x} ${y1} C${p.x} ${mid + 14} ${end.x} ${mid - 14} ${end.x} ${y2}`} />
        <circle cx={p.x} cy={y1} fill="var(--card)" r="3.4" />
        <circle cx={end.x} cy={y2} fill="var(--card)" r="3.4" />
      </g>
    )
  })
  const edges = chat.branches.flatMap((to) =>
    to.messages.flatMap((m) =>
      m.merge ? [{ from: findBranch(chat, m.merge.sourceBranch ?? m.merge.source.branch), to, m }] : [],
    ),
  )
  const links = edges.map(({ from, to, m }, i) => {
    const a = positions.get(from.id)!,
      b = positions.get(to.id)!
    const horizontal = a.y === b.y
    const sign = Math.sign(b.x - a.x) || Math.sign(b.y - a.y) || 1
    const x = a.x + (sign * width) / 2,
      x2 = b.x + ((horizontal ? -sign : a.x === b.x ? sign : -sign) * width) / 2
    const lane = horizontal && edges.some((e) => e.to === from && e.from === to) ? -sign * 15 : 0
    const y = a.y + lane,
      y2 = b.y + lane
    const direct = horizontal && Math.abs(b.x - a.x) <= width + gap
    const pinX = (a.x + b.x) / 2 + (a.x === b.x ? sign * (width / 2 + 31) : 0)
    const pinY = (y + y2) / 2 - (horizontal && !direct ? 71 : 0)
    const d = direct
      ? `M${x} ${y}L${x2 - sign * 4} ${y2}`
      : `M${x} ${y} C${x + sign * 42} ${horizontal ? y - 95 : y} ${x2 + (a.x === b.x ? sign : -sign) * 42} ${horizontal ? y - 95 : y2} ${x2 + (a.x === b.x ? sign : -sign) * 5} ${y2}`
    return { d, from, to, m, i, pinX, pinY }
  })
  return (
    <aside className="map">
      <div className="bar">
        <span>Branch map</span>
        <button className="icon" title="Hide branch map" onClick={hide}>
          <PanelRightClose />
        </button>
      </div>
      <div
        className="canvas"
        ref={viewport}
        onWheel={(e) => zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1)}
        onPointerDown={(e) => {
          if ((e.target as Element).closest("button")) return
          down.current = { x: e.clientX - view.x, y: e.clientY - view.y }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerUp={() => (down.current = null)}
        onLostPointerCapture={() => (down.current = null)}
        onPointerMove={(e) => {
          if (down.current)
            setView({ ...view, x: e.clientX - down.current.x, y: e.clientY - down.current.y })
        }}
      >
        <div
          className="graph"
          style={{
            width: w,
            height: h,
            transform: `translate(-50%,-50%) translate(${view.x}px,${view.y}px) scale(${scale})`,
          }}
        >
          <svg width={w} height={h} style={{ overflow: "visible", position: "absolute" }}>
            <defs>
              <marker id="arrow" markerWidth="6" markerHeight="7" refX="5" refY="3.5" orient="auto">
                <path d="M0 0 L6 3.5 L0 7Z" fill="var(--map-merge)" />
              </marker>
            </defs>
            {paths}
            {links.map(({ d, m }) => (
              <path
                key={m.id}
                d={d}
                stroke="var(--map-merge)"
                strokeWidth="1.8"
                strokeDasharray="3 4"
                fill="none"
                markerEnd="url(#arrow)"
              />
            ))}
          </svg>
          {chat.branches.map((b) => {
            const p = positions.get(b.id)!,
              c = color(chat, b)
            return (
              <button
                key={b.id}
                className={"node " + (b.id === chat.active ? "current" : "")}
                title={b.name}
                onClick={() => select(b.id)}
                style={
                  {
                    left: p.x - width / 2,
                    top: p.y - height / 2,
                    width,
                    height,
                    "--node": c,
                  } as React.CSSProperties
                }
              >
                <span>
                  <BranchIcon chat={chat} b={b} size={15} />
                  <b>{b.name}</b>
                </span>
                <small>
                  {b.messages.length} {b.messages.length === 1 ? "message" : "messages"}
                </small>
              </button>
            )
          })}
          {links.map(({ from, to, m, i, pinX, pinY }) => {
            if (links.some((l) => l.i > i && l.from === from && l.to === to)) return null
            return (
              <button
                key={m.id}
                className="merge-pin"
                onClick={() => visit(to, m)}
                title={`View merge from ${from.name} into ${to.name}`}
                style={{
                  left: pinX,
                  top: pinY,
                }}
              >
                <GitMerge size={13} />
              </button>
            )
          })}
        </div>
      </div>
      <div className="map-foot">
        <div className="zoom">
          <button title="Zoom out" onClick={() => zoom(0.83)}>
            <Minus />
          </button>
          <button title="Fit map" onClick={reset}>
            <Scan />
          </button>
          <button title="Zoom in" onClick={() => zoom(1.2)}>
            <Plus />
          </button>
        </div>
        <div className="legend">
          <i />
          Branch
          <i />
          Merge
        </div>
      </div>
    </aside>
  )
}
