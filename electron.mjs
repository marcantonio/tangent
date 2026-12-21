import { existsSync } from "node:fs"
import { createRequire } from "node:module"

const system = "/usr/lib/electron43/electron"
export const executablePath =
  process.env.TANGENT_ELECTRON ||
  (existsSync(system) ? system : createRequire(import.meta.url)("electron"))
