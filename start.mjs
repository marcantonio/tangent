import { spawn } from "node:child_process"
import { executablePath } from "./electron.mjs"
const child = spawn(executablePath, ["."], { stdio: "inherit" })
child.on("exit", (code) => {
  process.exitCode = code ?? 1
})
