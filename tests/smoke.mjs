#!/usr/bin/env node
import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { pathToFileURL } from "node:url"
import { join, resolve } from "node:path"
import { _electron } from "playwright-core"
import { executablePath } from "../electron.mjs"

const doctorOnly = process.argv.includes("--doctor")
const proof = process.argv.includes("--proof")
const live = !proof && !doctorOnly && process.env.TANGENT_LIVE_CLAUDE === "1"
let output
if (proof) {
  await mkdir(".audit", { recursive: true })
  output = await mkdtemp(".audit/verify-")
  console.log("Evidence", output)
}
const directory = await mkdtemp(join(tmpdir(), "tangent-test-"))
const errors = []
let app,
  page,
  tracing = false,
  run = 0
const remoteOrigins = new Set()
async function evidence(name, value) {
  if (output) await writeFile(join(output, name + ".json"), JSON.stringify(value, null, 2) + "\n")
}
async function capture(name) {
  if (!output) return
  await page.screenshot({ path: join(output, name + ".png"), scale: "css" })
  await writeFile(join(output, name + ".aria.txt"), await locator("body").ariaSnapshot())
}
async function doctor() {
  const identity = await app.evaluate(({ app }) => ({
    name: app.getName(),
    version: app.getVersion(),
    root: app.getAppPath(),
    profile: app.getPath("userData"),
  }))
  const pkg = JSON.parse(await readFile("package.json", "utf8"))
  assert.deepEqual(identity, {
    name: pkg.productName,
    version: pkg.version,
    root: process.cwd(),
    profile: directory,
  })
  assert.equal(page.url(), pathToFileURL(resolve("dist/index.html")).href)
  assert.equal(app.process().exitCode, null)
  await page.getByTitle("Choose connection").filter({ hasText: "Local demo" }).waitFor()
  assert.ok(await input().isEditable())
  assert.equal(await page.getByTitle("Switch chat").innerText(), "Designing Tangent")
  assert.equal(await locator("main .title b").innerText(), run === 1 ? "Interface" : "Navigation")
  assert.equal(await locator(".node").count(), run === 1 ? 5 : 6)
  assert.deepEqual(await records(), [])
  assert.deepEqual(errors, [])
  await evidence("doctor-" + run, identity)
  console.log("Doctor passed", identity.name, identity.version, identity.profile)
}
async function stop() {
  if (!app) return
  const owned = app
  app = undefined
  try {
    if (tracing) {
      tracing = false
      await owned.context().tracing.stop({ path: join(output, "trace-" + run + ".zip") })
    }
  } finally {
    await owned.close()
  }
}
const locator = (selector) => page.locator(selector)
const button = (name) => page.getByRole("button", { name, exact: true })
const theme = (name) => page.getByRole("radio", { name, exact: true })
const background = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)
const tab = (name) => locator(".tab-name").filter({ hasText: name }).click()
const input = () => page.getByLabel("Message", { exact: true })
const draft = () => page.getByLabel("Merge content")
const records = () => page.evaluate(() => window.tangent.records())
const lastChat = async () =>
  JSON.stringify((await records()).filter((r) => r.task === "chat").at(-1).messages)
async function launch() {
  run++
  const env = { ...process.env, TANGENT_DATA_DIR: directory }
  delete env.OPENAI_API_KEY
  delete env.ANTHROPIC_API_KEY
  app = await _electron.launch({ executablePath, args: ["."], env, timeout: 15000 })
  if (output) {
    await app.context().tracing.start({ screenshots: true, snapshots: true })
    tracing = true
    app.context().on("request", (r) => {
      if (/^https?:/.test(r.url())) remoteOrigins.add(new URL(r.url()).origin)
    })
  }
  page = await app.firstWindow({ timeout: 10000 })
  page.setDefaultTimeout(5000)
  page.on("pageerror", (e) => errors.push(e.message))
  await locator("main").waitFor()
  await page.setViewportSize({ width: 1440, height: 920 })
  await locator(".node").first().waitFor()
  await doctor()
  if (output) await page.waitForTimeout(450)
}
async function submit(text, click = false) {
  const count = (await records()).length
  if (text !== undefined) await input().fill(text)
  if (click) await page.getByTitle("Send message").click()
  else await input().press("Enter")
  await waitForReply(count)
}
async function waitForReply(count) {
  await page.waitForFunction(async (n) => (await window.tangent.records()).length > n, count)
  await locator("main .author").filter({ hasText: "Thinking" }).waitFor({ state: "hidden" })
}
async function checkResubmit(original) {
  const prompts = locator("main article.user")
  const action = (text) =>
    prompts.filter({ hasText: text }).getByRole("button", { name: "Resubmit", exact: true })
  assert.equal(await action("Share the requested source.").count(), 0)
  assert.equal(await locator("article.assistant").getByRole("button", { name: "Resubmit" }).count(), 0)
  const before = await locator("main article .body").allTextContents()
  const nodes = await locator(".node").count()
  const count = (await records()).length
  await input().fill("Keep this draft on Platform")
  await action("Original draft").click()
  await waitForReply(count)
  assert.deepEqual((await records()).slice(count), [original])
  assert.equal(await locator(".node").count(), nodes + 1)
  assert.equal(await input().inputValue(), "")
  assert.equal(await prompts.filter({ hasText: "Original draft" }).count(), 1)
  assert.equal(await prompts.filter({ hasText: "show source" }).count(), 0)
  assert.match(await locator("main article.assistant .body").last().innerText(), /Edited summary/)
  await capture("14-resubmitted")
  await tab("Platform")
  assert.equal(await input().inputValue(), "Keep this draft on Platform")
  assert.deepEqual(await locator("main article .body").allTextContents(), before)
  console.log("Resubmitted prompt, exact merge history, original conversation and draft passed")
}
async function merge(name, full = false) {
  await button("Merge").click()
  await page.getByRole("dialog").getByRole("button", { name, exact: true }).click()
  if (full) await button("Full context").click()
  await button("Add to draft").click()
  await draft().waitFor()
}
async function checkAppearance() {
  await page.emulateMedia({ colorScheme: "light" })
  await capture("01-ready")
  const light = await background()
  await button("Settings").click()
  assert.ok(await theme("System").isChecked())
  await page.emulateMedia({ colorScheme: "dark" })
  const dark = await background()
  assert.notEqual(dark, light)
  await theme("Light").check()
  assert.equal(await background(), light)
  await capture("01-light-settings")
  await page.getByLabel("Connection", { exact: true }).selectOption("openai")
  await page.emulateMedia({ colorScheme: "light" })
  await theme("Dark").check()
  assert.equal(await background(), dark)
  await capture("01-dark-settings")
  await page.keyboard.press("Escape")
  assert.equal(await page.getByTitle("Choose connection").innerText(), "Local demo")
  assert.equal(await background(), dark)
  await capture("01-dark")
  return dark
}
async function drive() {
  const dark = await checkAppearance()
  await page.getByTitle("Hide branch map").click()
  await page.getByTitle("Show branch map").waitFor()
  await page.keyboard.press("Control+m")
  await page.getByTitle("Hide branch map").waitFor()
  if (!proof && process.env.TANGENT_SCREENSHOT) {
    await page.waitForTimeout(450)
    await page.screenshot({ path: process.env.TANGENT_SCREENSHOT, scale: "css" })
  }
  await page.setViewportSize({ width: 627, height: 920 })
  await page.getByTitle("Show branch map").click()
  await capture("02-map")
  await locator(".node").filter({ hasText: "Platform" }).click()
  assert.equal(await locator("main .title b").textContent(), "Platform")
  assert.ok((await locator("main").boundingBox()).width > 400)
  await page.setViewportSize({ width: 1440, height: 760 })
  await page.getByTitle("Close Interface").click()
  await locator(".node").filter({ hasText: "Interface" }).click()
  const thread = locator(".thread")
  await thread.hover()
  await page.mouse.wheel(0, -120)
  await page.waitForFunction(() => {
    const t = document.querySelector(".thread")
    return t.scrollTop > 0 && t.scrollTop + t.clientHeight < t.scrollHeight - 5
  })
  const position = await thread.evaluate((el) => el.scrollTop)
  await tab("Navigation")
  await tab("Interface")
  assert.equal(await thread.evaluate((el) => el.scrollTop), position)
  console.log("Map, narrow layout, tab recovery and reading position passed")
  const phrase = locator(".body strong").filter({ hasText: "On the left" }).first()
  await phrase.scrollIntoViewIfNeeded()
  const box = await phrase.boundingBox()
  await page.mouse.move(box.x + 1, box.y + 6)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 1, box.y + 6, { steps: 8 })
  await page.mouse.up()
  await capture("03-selection")
  await button("Branch selection").click()
  assert.match(await input().inputValue(), /> On the left/)
  assert.equal((await records()).length, 0)
  await capture("04-quote")
  await locator(".divider button").click()
  assert.equal(await locator(".title b").textContent(), "Interface")
  assert.equal(await page.evaluate(() => CSS.highlights.has("passage")), true)
  await capture("05-source")
  await button("Back").click()
  assert.match(await input().inputValue(), /> On the left/)
  await locator(".divider button").click()
  await page.keyboard.press("Alt+ArrowLeft")
  assert.match(await input().inputValue(), /> On the left/)
  await input().press("End")
  await input().pressSequentially("Explain this idea")
  await submit()
  assert.match(await lastChat(), /On the right/)
  assert.doesNotMatch(await lastChat(), /What if the map gets crowded/)
  console.log("Quoted branch, exact source, Back and history cutoff passed")
  await tab("Platform")
  await input().fill("Original draft")
  await merge("Navigation")
  assert.equal(await input().inputValue(), "Original draft")
  await page.getByTitle("Remove merge").click()
  assert.equal(await input().inputValue(), "Original draft")
  const before = await locator(".merge-pin").count()
  await merge("Navigation")
  await page.getByTitle("Change merge").click()
  await button("Full context").click()
  await button("Replace merge").click()
  assert.match(await draft().inputValue(), /Jump to the exact passage/)
  await page.getByTitle("Change merge").click()
  await button("Replace merge").click()
  await draft().fill("Edited summary")
  assert.equal(await locator(".merge-pin").count(), before)
  await capture("06-review")
  await submit(undefined, true)
  const original = (await records()).at(-1)
  await capture("07-merged")
  assert.match(await lastChat(), /Edited summary/)
  assert.doesNotMatch(await lastChat(), /Jump to the exact passage/)
  assert.equal(await locator(".merge-pin").count(), before + 1)
  await submit("show source")
  await button("Decline").waitFor()
  await capture("08-permission")
  const countBeforeDecline = (await records()).length
  await button("Decline").click()
  assert.equal((await records()).length, countBeforeDecline)
  assert.doesNotMatch(await lastChat(), /Jump to the exact passage/)
  await submit("show source")
  await button("Share source").click()
  await page.waitForFunction(async () =>
    JSON.stringify((await window.tangent.records()).at(-1)).includes("Jump to the exact passage"),
  )
  console.log("Cancel, review, send and explicit source permissions passed")
  await tab("Navigation")
  await submit("Unique addition after the first merge")
  await tab("Platform")
  await merge("Navigation", true)
  assert.match(await draft().inputValue(), /Unique addition/)
  assert.doesNotMatch(await draft().inputValue(), /Jump to the exact passage/)
  await capture("09-incremental")
  await submit("Repeat")
  await tab("Navigation")
  await merge("Platform")
  await submit("Reverse")
  await page.getByRole("button", { name: "Settings" }).click()
  await button("View demo requests").click()
  await locator("dialog pre").first().waitFor()
  await capture("10-requests")
  await page.keyboard.press("Escape")
  await page.getByRole("dialog", { name: "Settings" }).waitFor()
  await page.keyboard.press("Escape")
  await page.keyboard.press("Control+,")
  await page.getByRole("dialog", { name: "Settings" }).waitFor()
  await button("Use Local demo").click()
  await page.getByTitle("Choose connection").click()
  await page.getByLabel("Connection", { exact: true }).selectOption("openai")
  await page.getByPlaceholder("Paste API key").fill("tangent-fake-key-1234")
  await button("Save key").click()
  await button("Remove saved key").waitFor()
  const firstStatus = await page.evaluate(() => window.tangent.status())
  await page.keyboard.press("Escape")
  assert.equal(firstStatus.openai, true)
  if (firstStatus.secure) {
    const encrypted = await readFile(join(directory, "credentials.enc"))
    assert.equal(encrypted.includes("tangent-fake-key-1234"), false)
  }
  await observe()
  await input().pressSequentially("Draft kept after restart")
  await stop()
  const disk = JSON.parse(await readFile(join(directory, "workspace.json"), "utf8"))
  const chat = disk.chats.find((c) => c.id === disk.active)
  assert.equal(chat.branches.find((b) => b.id === chat.active).draft.text, "Draft kept after restart")
  const platform = chat.branches.find((b) => b.name === "Platform")
  assert.ok(platform.messages.some((m) => m.merge?.text === "Edited summary"))
  assert.equal(disk.settings.provider, "demo")
  await evidence("saved-chat", chat)
  await launch()
  await page.emulateMedia({ colorScheme: "light" })
  assert.equal(await background(), dark)
  assert.equal(await locator(".title b").textContent(), "Navigation")
  assert.equal(await input().inputValue(), "Draft kept after restart")
  const restored = await page.evaluate(() => window.tangent.status())
  assert.equal(restored.openai, firstStatus.secure)
  assert.equal(
    (await readFile(join(directory, "workspace.json"), "utf8")).includes("tangent-fake-key-1234"),
    false,
  )
  if (restored.openai) {
    await page.keyboard.press("Control+,")
    await page.getByLabel("Connection", { exact: true }).selectOption("openai")
    await button("Remove saved key").click()
    await page.getByPlaceholder("Paste API key").waitFor()
    assert.equal((await page.evaluate(() => window.tangent.status())).openai, false)
    await page.keyboard.press("Escape")
  }
  await capture("11-restored")
  await page.keyboard.press("Control+,")
  assert.ok(await theme("Dark").isChecked())
  await theme("Dark").press("ArrowRight")
  assert.ok(await theme("System").isChecked())
  assert.notEqual(await background(), dark)
  await page.keyboard.press("Escape")
  console.log("System theme changes, fixed themes and restart passed")
  console.log(firstStatus.secure ? "Encrypted key storage passed" : "Session-only key storage passed")
  await tab("Platform")
  await locator("article .attachment button").filter({ hasText: "Summary from Navigation" }).click()
  assert.equal(await page.getByRole("dialog").getByRole("button", { name: "Resubmit" }).count(), 0)
  assert.match(await page.getByRole("dialog").innerText(), /Jump to the exact passage/)
  assert.doesNotMatch(await page.getByRole("dialog").innerText(), /Unique addition/)
  await capture("12-frozen")
  await button("Back").click()
  console.log("Incremental full merge, reverse summary, restart and frozen source passed")
  await page.keyboard.press("Control+n")
  await button("Cancel").click()
  await page.getByTitle("Switch chat").click()
  await page.getByRole("dialog").getByRole("button", { name: "New chat" }).click()
  await button("Cancel").click()
  await page.getByTitle("New chat", { exact: true }).first().click()
  await page.getByLabel("Name", { exact: true }).fill("Independent")
  await button("Save").click()
  await submit("New chat test")
  const firstPrompt = (await records()).at(-1)
  assert.equal(firstPrompt.messages.length, 1)
  await page.getByTitle("Branch from this message").last().click()
  assert.equal(await locator(".node").count(), 2)
  console.log("Fresh chat and independent branch passed")
  await capture("13-independent")
  await page.getByTitle("Switch chat").click()
  await page.getByRole("dialog").getByRole("button", { name: "Designing Tangent", exact: true }).click()
  assert.equal(await locator(".title b").innerText(), "Platform")
  await checkResubmit(original)
  await page.getByTitle("Switch chat").click()
  await page.getByRole("dialog").getByRole("button", { name: "Independent", exact: true }).click()
  assert.equal(await locator(".node").count(), 2)
  await locator("article.user").getByTitle("Branch from this message").click()
  await input().fill("Unsent follow-up")
  const count = (await records()).length
  await button("Resubmit").press("Enter")
  await waitForReply(count)
  assert.deepEqual((await records()).slice(count), [firstPrompt])
  assert.equal(await locator(".node").count(), 3)
  assert.equal(await input().inputValue(), "Unsent follow-up")
  assert.equal(await locator("article.user").count(), 1)
  assert.equal(await locator("article.assistant").count(), 1)
  await capture("15-in-place")
  console.log("Unanswered inherited prompt resubmitted in place by keyboard")
  if (live) {
    await button("Settings").click()
    await page.getByLabel("Connection", { exact: true }).selectOption("claude")
    await button("Check Claude Code connection").click()
    await button("Use Claude Code").click({ timeout: 10000 })
    await input().fill("Reply with just the word apricot.")
    await input().press("Enter")
    await page.waitForFunction(
      () =>
        document.querySelector(".notice") || document.querySelectorAll("article.assistant").length === 2,
      undefined,
      { timeout: 130000 },
    )
    assert.equal(
      await locator(".notice").count(),
      0,
      await locator(".notice")
        .allTextContents()
        .then((a) => a.join(" ")),
    )
    assert.match(await locator("article.assistant .body").last().innerText(), /apricot/i)
    console.log("Live Claude Code response passed")
  }
  assert.deepEqual(errors, [])
}

async function observe() {
  if (!output) return
  const requests = await records()
  const fetches = await app.evaluate(
    () => performance.getEntriesByType("resource").filter((r) => r.initiatorType === "fetch").length,
  )
  await evidence("requests-" + run, {
    requests,
    rendererRemoteOrigins: [...remoteOrigins],
    mainFetches: fetches,
  })
  assert.ok(requests.length && requests.every((r) => r.provider === "demo"))
  assert.equal(fetches, 0)
  assert.equal(remoteOrigins.size, 0)
}

try {
  await launch()
  if (!doctorOnly) {
    await drive()
    await observe()
  }
} catch (error) {
  if (output && page && !page.isClosed()) await capture("failure").catch(() => {})
  console.error(
    errors,
    await page
      ?.locator("body")
      .innerText({ timeout: 1000 })
      .catch(() => ""),
  )
  throw error
} finally {
  try {
    await stop()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
if (output && !doctorOnly) {
  await evidence("result", { passed: true, profileRemoved: directory })
  console.log("Proof complete", output)
}
