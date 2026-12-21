import { build } from "esbuild"
import { copyFile } from "node:fs/promises"
await Promise.all([
  build({
    entryPoints: ["src/desktop/main.ts", "src/desktop/preload.ts"],
    platform: "node",
    external: ["electron"],
    bundle: true,
    format: "cjs",
    target: "node22",
    outdir: "dist",
    outExtension: { ".js": ".cjs" },
  }),
  build({
    entryPoints: ["src/ui/ui.tsx"],
    bundle: true,
    platform: "browser",
    target: "chrome140",
    define: { "process.env.NODE_ENV": '"production"' },
    loader: { ".woff2": "file" },
    outdir: "dist",
  }),
])
await copyFile("src/ui/index.html", "dist/index.html")
