import assert from "node:assert/strict"
import test from "node:test"
import type { Branch, Merge, Message } from "../types.ts"
import {
  branchFrom,
  createChat,
  history,
  lines,
  mergeRange,
  prepareMerge,
  renderMessage,
  send,
  sourceHistory,
} from "./index.ts"

function write(branch: Branch, text: string): Message {
  branch.draft.text = text
  return send(branch)
}

function sendMerge(destination: Branch, merge: Merge): Message {
  destination.draft.merge = merge
  return send(destination)
}

function discussions() {
  const chat = createChat("Tangent design")
  const main = chat.branches[0]
  const shared = write(main, "Design Tangent")
  const source = branchFrom(chat, shared.id, "Interface")
  const destination = branchFrom(chat, shared.id, "Platform")
  return { chat, main, shared, source, destination }
}

test("a chat starts with one active root tab and an empty draft", () => {
  const chat = createChat("Tangent design")
  const [main] = chat.branches

  assert.equal(chat.title, "Tangent design")
  assert.equal(chat.branches.length, 1)
  assert.equal(main.parent, undefined)
  assert.equal(chat.active, main.id)
  assert.deepEqual(chat.tabs, [main.id])
  assert.deepEqual(main.draft, { text: "" })
  assert.deepEqual(history(chat, main), [])
  assert.notEqual(createChat(chat.title).id, chat.id)
})

test("a quoted passage opens a branch with its full containing message and an unsent quote", () => {
  const chat = createChat("Tangent design")
  const main = chat.branches[0]
  const first = write(main, "Design Tangent")
  const point = write(main, "One tab per branch.\nA map beside it.\nOne window per workspace.")
  const later = write(main, "This point stays in Main")
  const quote = "One tab per branch.\nA map beside it."
  const child = branchFrom(chat, point.id, "Interface", quote, 0)
  const original = { branch: main.id, message: point.id, quote, offset: 0 }

  assert.deepEqual(child.parent, original)
  assert.deepEqual(child.messages, [])
  assert.equal(child.draft.text, "> One tab per branch.\n> A map beside it.\n\n")
  assert.equal(chat.active, child.id)
  assert.deepEqual(chat.tabs, [main.id, child.id])
  assert.deepEqual(history(chat, child), [first, point])
  assert.deepEqual(history(chat, main), [first, point, later])
  assert.deepEqual(sourceHistory(chat, original), [first, point])
  assert.deepEqual(lines(chat, child), [
    { role: "user", text: first.text },
    { role: "user", text: `${point.text}\n\n[source:${point.id}]` },
  ])
})

test("nested branches inherit each parent only through its branch point", () => {
  const { chat, main, shared, source } = discussions()
  const decision = write(source, "Use tabs for branches")
  const nested = branchFrom(chat, decision.id, "Tab order")
  const nestedMessage = write(nested, "Keep tabs in opening order")
  write(main, "Main continues")
  write(source, "Interface continues")
  const fromInherited = branchFrom(chat, shared.id, "Other approach")

  assert.deepEqual(nested.parent, { branch: source.id, message: decision.id })
  assert.deepEqual(history(chat, nested), [shared, decision, nestedMessage])
  assert.deepEqual(sourceHistory(chat, nested.parent!), [shared, decision])
  assert.deepEqual(lines(chat, nested), [
    { role: "user", text: `${shared.text}\n\n[source:${shared.id}]` },
    { role: "user", text: `${decision.text}\n\n[source:${decision.id}]` },
    { role: "user", text: nestedMessage.text },
  ])
  assert.deepEqual(fromInherited.parent, { branch: main.id, message: shared.id })
  assert.deepEqual(history(chat, fromInherited), [shared])
})

test("preparing, editing, canceling, and sending a summary preserves the user's draft", () => {
  const { chat, shared, source, destination } = discussions()
  const discussion = write(source, "Use one tab per branch and a map beside it")
  destination.draft.text = "  How does that influence the platform choice?  "
  const before = structuredClone(chat)
  const summary = prepareMerge(chat, source, destination, "summary", "Original summary")

  assert.deepEqual(chat, before)
  assert.deepEqual(summary, {
    source: { branch: source.id, message: discussion.id },
    start: discussion.id,
    mode: "summary",
    text: "Original summary",
  })
  destination.draft.merge = summary
  summary.text = "Edited summary"
  assert.equal(lines(chat, destination).length, 1)
  assert.deepEqual(mergeRange(chat, source, destination), [discussion])
  delete destination.draft.merge
  assert.deepEqual(chat, before)

  const merged = sendMerge(destination, summary)
  summary.text = "Changed after send"
  summary.source.message = shared.id
  assert.equal(merged.text, before.branches[2].draft.text)
  assert.equal(merged.merge?.text, "Edited summary")
  assert.equal(merged.merge?.source.message, discussion.id)
  assert.deepEqual(destination.draft, { text: "" })
  assert.equal(history(chat, destination).at(-1), merged)
  assert.deepEqual(destination.parent, { branch: chat.branches[0].id, message: shared.id })
})

test("provider context includes the sent summary and links, then the source context after approval", () => {
  const { chat, shared, source, destination } = discussions()
  const first = write(source, "Source detail one")
  const last = write(source, "Source detail two")
  const sent = sendMerge(
    destination,
    prepareMerge(chat, source, destination, "summary", "Reviewed decision"),
  )
  write(source, "Later source detail")
  const expected = [
    { role: "user", text: `${shared.text}\n\n[source:${shared.id}]` },
    { role: "user", text: `Merged summary\nReviewed decision\n\n[source:${last.id}]` },
  ]

  assert.deepEqual(lines(chat, destination), expected)
  assert.deepEqual(sourceHistory(chat, sent.merge!.source), [shared, first, last])

  sent.context = [first.text, last.text].join("\n")
  const approved = lines(chat, destination)
  assert.equal(
    approved[1].text,
    `Merged summary\nReviewed decision\n\nApproved source context\nSource detail one\nSource detail two\n\n[source:${last.id}]`,
  )
  assert.equal(
    renderMessage(sent),
    "Merged summary\nReviewed decision\n\nApproved source context\nSource detail one\nSource detail two",
  )
  assert.equal(approved.length, expected.length)
})

test("repeat merges include messages 21 through 35, and a full repeat can include all 35", () => {
  const { chat, shared, source, destination } = discussions()
  const first = Array.from({ length: 20 }, (_, index) =>
    write(source, `Interface decision ${index + 1}`),
  )
  const earlier = sendMerge(
    destination,
    prepareMerge(chat, source, destination, "summary", "First 20 decisions"),
  )
  assert.deepEqual(mergeRange(chat, source, destination), [])
  const later = Array.from({ length: 15 }, (_, index) =>
    write(source, `Interface decision ${index + 21}`),
  )

  assert.deepEqual(mergeRange(chat, source, destination), later)
  assert.deepEqual(mergeRange(chat, source, destination, true), [...first, ...later])
  assert.deepEqual(sourceHistory(chat, earlier.merge!.source), [shared, ...first])
  const incremental = prepareMerge(chat, source, destination, "full", "")
  assert.equal(incremental.start, later[0].id)
  assert.equal(incremental.source.message, later[14].id)
  assert.ok(incremental.text.startsWith("User\nInterface decision 21\n"))
  assert.ok(incremental.text.endsWith("User\nInterface decision 35"))
  assert.ok(!incremental.text.includes("Interface decision 20"))
  assert.ok(!incremental.text.includes(shared.text))

  const repeat = prepareMerge(chat, source, destination, "full", "", true)
  assert.equal(repeat.start, first[0].id)
  assert.equal(repeat.source.message, later[14].id)
  assert.ok(repeat.text.startsWith("User\nInterface decision 1\n"))
  assert.ok(!repeat.text.includes(shared.text))

  sendMerge(destination, incremental)
  const next = write(source, "Interface decision 36")
  assert.deepEqual(mergeRange(chat, source, destination), [next])
})

test("reverse merges have their own range and carry previously sent merge and context text", () => {
  const { chat, shared, source, destination } = discussions()
  const idea = write(source, "Interface detail")
  const note = write(destination, "Use Electron")
  const incoming = sendMerge(
    destination,
    prepareMerge(chat, source, destination, "summary", "Choose tabs"),
  )
  const reply: Message = { id: "reply", role: "assistant", text: "Use native windows", time: 50 }
  destination.messages.push(reply)
  incoming.context = "The user approved the detail"

  assert.deepEqual(mergeRange(chat, destination, source), [note, incoming, reply])
  assert.deepEqual(mergeRange(chat, source, destination), [])
  const reverse = prepareMerge(chat, destination, source, "full", "")
  assert.equal(
    reverse.text,
    "User\nUse Electron\n\nUser\nMerged summary\nChoose tabs\n\nApproved source context\nThe user approved the detail\n\nAssistant\nUse native windows",
  )
  const sent = sendMerge(source, reverse)
  const newer = write(destination, "Platform follow-up")

  assert.deepEqual(mergeRange(chat, destination, source), [newer])
  assert.deepEqual(mergeRange(chat, source, destination), [sent])
  assert.deepEqual(history(chat, source), [shared, idea, sent])
  assert.deepEqual(sourceHistory(chat, reverse.source), [shared, note, incoming, reply])
  assert.ok(lines(chat, source).at(-1)?.text.endsWith("[source:reply]"))
})

test("an inherited-only source keeps its own merge direction and the original message owner", () => {
  const { chat, main, shared, destination } = discussions()
  const detail = write(main, "One more main discussion")
  const left = branchFrom(chat, detail.id, "Left")
  const right = branchFrom(chat, detail.id, "Right")
  const merged = sendMerge(
    destination,
    prepareMerge(chat, left, destination, "summary", "Main decision"),
  )
  const more = write(left, "Left discussion")

  assert.equal(merged.merge?.sourceBranch, left.id)
  assert.deepEqual(merged.merge?.source, { branch: main.id, message: detail.id })
  assert.deepEqual(mergeRange(chat, left, destination), [more])
  assert.deepEqual(mergeRange(chat, right, destination), [detail])
  assert.deepEqual(mergeRange(chat, main, destination), [detail])
  assert.deepEqual(sourceHistory(chat, merged.merge!.source), [shared, detail])
})

test("a parent and child both merge only the discussion after their shared branch point", () => {
  const { chat, main, shared, source } = discussions()
  const mainDetail = write(main, "Main follows up")
  const branchDetail = write(source, "Interface follows up")
  assert.deepEqual(mergeRange(chat, source, main), [branchDetail])
  assert.deepEqual(mergeRange(chat, main, source), [mainDetail])

  const merge = sendMerge(source, prepareMerge(chat, main, source, "full", ""))
  assert.deepEqual(history(chat, source), [shared, branchDetail, merge])
  assert.equal(merge.merge?.text, "User\nMain follows up")
  assert.deepEqual(sourceHistory(chat, merge.merge!.source), [shared, mainDetail])
})

test("merging into one branch keeps a nested destination's direction independent", () => {
  const { chat, shared, source, destination } = discussions()
  const old = write(source, "Earlier discussion")
  const sent = sendMerge(
    destination,
    prepareMerge(chat, source, destination, "summary", "Earlier summary"),
  )
  const nested = branchFrom(chat, sent.id, "Nested destination")
  const newer = write(source, "Newer discussion")

  assert.deepEqual(mergeRange(chat, source, destination), [newer])
  assert.deepEqual(mergeRange(chat, source, nested), [old, newer])
  assert.deepEqual(history(chat, nested), [shared, sent])
  assert.equal(nested.parent?.branch, destination.id)
  assert.deepEqual(lines(chat, nested).at(-1), {
    role: "user",
    text: `Merged summary\nEarlier summary\n\n[source:${sent.id}]\n\n[source:${old.id}]`,
  })
})

test("persisted source links and full merge text retain their original cutoffs", () => {
  const { chat, main, shared, source, destination } = discussions()
  const first = write(source, "Earlier interface discussion")
  const nested = branchFrom(chat, first.id, "Nested")
  const tip = write(nested, "Nested discussion")
  const merge = prepareMerge(chat, nested, destination, "full", "")
  write(nested, "Appended while reviewing")
  const sent = sendMerge(destination, merge)
  write(nested, "Appended to nested")
  write(source, "Appended to interface")
  write(main, "Appended to main")

  const restored: typeof chat = JSON.parse(JSON.stringify(chat))
  const restoredDestination = restored.branches.find((branch) => branch.id === destination.id)!
  const restoredMerge = restoredDestination.messages[0].merge!
  assert.deepEqual(restoredMerge, sent.merge)
  assert.deepEqual(sourceHistory(restored, restoredMerge.source), [shared, first, tip])
  assert.equal(restoredMerge.text, "User\nEarlier interface discussion\n\nUser\nNested discussion")
  assert.deepEqual(lines(restored, restoredDestination), [
    { role: "user", text: `${shared.text}\n\n[source:${shared.id}]` },
    { role: "user", text: `Merged conversation\n${restoredMerge.text}\n\n[source:${tip.id}]` },
  ])
})

test("empty ranges and unresolved branch points or source links do not add context", () => {
  const { chat, main, shared, source, destination } = discussions()
  const outside = createChat("Other chat").branches[0]
  const before = structuredClone(chat)

  assert.deepEqual(mergeRange(chat, destination, source), [])
  assert.deepEqual(mergeRange(chat, main, main), [])
  assert.deepEqual(mergeRange(chat, main, outside), [])
  assert.deepEqual(mergeRange(chat, outside, main), [])
  assert.throws(() => prepareMerge(chat, source, destination, "full", ""), Error)
  assert.throws(() => branchFrom(chat, "missing", "Missing branch"), Error)
  assert.throws(() => send(source), Error)
  assert.deepEqual(sourceHistory(chat, { branch: source.id, message: shared.id }), [])
  assert.deepEqual(sourceHistory(chat, { branch: outside.id, message: shared.id }), [])
  assert.deepEqual(chat, before)
})
