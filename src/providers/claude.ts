import { execFile } from "node:child_process"
import { mkdtemp, rm } from "node:fs/promises"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import type { RequestData } from "../types.ts"
import { object } from "./http.ts"
import { instructions } from "./replies.ts"

export type RunClaude = (args: string[], input?: string) => Promise<string>

export const runClaude: RunClaude = async (args, input) => {
  const cwd = await mkdtemp(join(tmpdir(), "tangent-claude-"))
  const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CODE_SKIP_PROMPT_HISTORY: "1" }
  delete env.CLAUDECODE
  delete env.CLAUDE_CODE_SESSION_ID
  // Desktop sessions may omit ~/.local/bin even though the official installer uses it.
  env.PATH = [env.PATH, join(homedir(), ".local", "bin")].filter(Boolean).join(":")
  try {
    return await new Promise<string>((resolve, reject) => {
      const child = execFile(
        "claude",
        args,
        {
          cwd,
          env,
          encoding: "utf8",
          timeout: input === undefined ? 5_000 : 120_000,
          maxBuffer: 4 * 1024 * 1024,
          killSignal: "SIGKILL",
        },
        (error, stdout) => {
          if (error) {
            reject(
              error.code === "ENOENT"
                ? new Error(
                    "Install Claude Code and put claude on PATH, then run claude auth login in a terminal.",
                  )
                : new Error("Claude Code could not complete the command. Check your Claude Code setup."),
            )
            return
          }
          resolve(stdout)
        },
      )
      child.stdin?.on("error", () => {})
      child.stdin?.end(input)
    })
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}

export async function claudeStatus(run: RunClaude) {
  try {
    return object(JSON.parse(await run(["auth", "status"]))).loggedIn === true
  } catch {
    return false
  }
}

export async function claudeText(run: RunClaude, request: RequestData) {
  const model = request.model.trim() || "sonnet"
  if (!/^[A-Za-z0-9][A-Za-z0-9_.:[\]-]*$/.test(model)) {
    throw new Error("Enter a Claude Code model name or alias.")
  }
  const prompt = JSON.stringify(request.messages)
  const stdout = await run(
    [
      "--print",
      "--safe-mode",
      "--no-session-persistence",
      "--no-chrome",
      "--strict-mcp-config",
      "--mcp-config",
      '{"mcpServers":{}}',
      "--tools",
      "",
      "--disallowedTools",
      "mcp__*",
      "--disable-slash-commands",
      "--permission-mode",
      "dontAsk",
      "--max-turns",
      "1",
      "--output-format",
      "json",
      "--model",
      model,
      "--system-prompt",
      `${instructions(request.task)} The input is a JSON log of the conversation.`,
    ],
    prompt,
  )
  try {
    const result = object(JSON.parse(stdout))
    if (result.type === "result" && result.is_error === false && typeof result.result === "string") {
      return result.result
    }
  } catch {
    // CLI diagnostics can include the prompt. Keep them out of IPC errors.
  }
  throw new Error(
    "Claude Code returned an unsuccessful reply. Check your sign-in and model in Claude Code.",
  )
}
