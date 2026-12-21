import { app, BrowserWindow, dialog, ipcMain, nativeTheme, safeStorage, session, shell } from "electron"
import { mkdirSync } from "node:fs"
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createProviders } from "../providers/index.ts"
import type { Bridge } from "../types.ts"
import { trustedAuthorizationUrl } from "./navigation.ts"
import { credentialStore, workspaceStore } from "./storage.ts"
import { isRequest } from "./validate.ts"

const page = join(__dirname, "index.html")
const pageUrl = pathToFileURL(page).href
let window: BrowserWindow | null = null

function configureProfile(): boolean {
  try {
    if (process.env.TANGENT_DATA_DIR) {
      const directory = resolve(process.env.TANGENT_DATA_DIR)
      mkdirSync(directory, { recursive: true, mode: 0o700 })
      app.setPath("userData", directory)
    }
    return app.requestSingleInstanceLock()
  } catch (error) {
    dialog.showErrorBox("Tangent could not open its profile", String(error))
    return false
  }
}

function localAsset(url: string): boolean {
  try {
    const file = relative(__dirname, fileURLToPath(url))
    if (isAbsolute(file) || file === ".." || file.startsWith(`..${sep}`)) return false
    return (
      file === "index.html" ||
      file === "ui.js" ||
      file === "ui.css" ||
      [".woff", ".woff2"].includes(extname(file))
    )
  } catch {
    return false
  }
}

function registerBridge(): void {
  const directory = app.getPath("userData")
  const workspace = workspaceStore(directory)
  const secure =
    safeStorage.isEncryptionAvailable() &&
    (process.platform !== "linux" ||
      !["basic_text", "unknown"].includes(safeStorage.getSelectedStorageBackend()))
  const credentials = credentialStore(directory, secure ? safeStorage : undefined)
  const providers = createProviders({
    get: credentials.get,
    set: credentials.set,
    open: (url: string) => shell.openExternal(trustedAuthorizationUrl(url)),
  })
  const status = async () => ({ ...(await providers.status()), secure: credentials.secure })
  let saveError: string | undefined

  function trusted(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
    const frame = event.senderFrame
    return event.sender === window?.webContents && !!frame && !frame.parent && frame.url === pageUrl
  }

  function handle(name: keyof Bridge, handler: (...args: unknown[]) => unknown) {
    ipcMain.handle(`tangent:${name}`, (event, ...args: unknown[]) => {
      if (!trusted(event)) {
        throw new Error("Unexpected Tangent IPC sender.")
      }
      return handler(...args)
    })
  }

  let pending: unknown
  let timer: NodeJS.Timeout | undefined
  function flush() {
    if (!timer) return
    clearTimeout(timer)
    timer = undefined
    try {
      workspace.save(pending)
      saveError = undefined
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (window && saveError !== message) {
        saveError = message
        void dialog.showMessageBox(window, { type: "error", title: "Tangent", message }).catch(() => {})
      }
    }
    pending = undefined
  }
  handle("load", () => {
    flush()
    return workspace.load()
  })
  ipcMain.on("tangent:save", (event, value) => {
    if (!trusted(event)) return
    pending = value
    timer ??= setTimeout(flush, 100)
  })
  app.on("before-quit", flush)
  app.on("browser-window-created", (_, win) => win.on("close", flush))
  handle("status", status)
  handle("setKey", (provider, key) => {
    if ((provider !== "openai" && provider !== "anthropic") || typeof key !== "string") {
      throw new Error("Invalid credential request.")
    }
    credentials.set(provider, key.trim())
    return status()
  })
  handle("connect", async (provider) => {
    if (provider !== "chatgpt" && provider !== "claude") throw new Error("Invalid connection request.")
    await providers.connect(provider)
    return status()
  })
  handle("manage", async (action, id) => {
    if ((action !== "select" && action !== "remove") || typeof id !== "string" || !id) {
      throw new Error("Invalid account request.")
    }
    await providers.manage(action, id)
    return status()
  })
  handle("usage", () => shell.openExternal("https://chatgpt.com/settings/usage"))
  handle("ask", (request) => {
    if (!isRequest(request)) throw new Error("Invalid provider request.")
    return providers.ask(request)
  })
  handle("records", () => providers.records())
}

async function start(): Promise<void> {
  const rendererSession = session.fromPartition("persist:tangent")
  rendererSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  rendererSession.setPermissionCheckHandler(() => false)
  rendererSession.on("will-download", (event) => event.preventDefault())
  rendererSession.webRequest.onBeforeRequest((details, callback) =>
    callback({ cancel: !localAsset(details.url) }),
  )
  registerBridge()

  const mainWindow = new BrowserWindow({
    title: "Tangent",
    width: 1440,
    height: 920,
    minWidth: 940,
    minHeight: 640,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#211f1d" : "#faf9f7",
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      session: rendererSession,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  window = mainWindow
  mainWindow.removeMenu()
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
  mainWindow.webContents.on("will-frame-navigate", (event) => event.preventDefault())
  mainWindow.webContents.on("will-attach-webview", (event) => event.preventDefault())
  mainWindow.once("ready-to-show", () => mainWindow.show())
  mainWindow.on("closed", () => {
    window = null
  })
  await mainWindow.loadFile(page)
}

if (configureProfile()) {
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.on("window-all-closed", () => app.quit())
  void app
    .whenReady()
    .then(start)
    .catch((error: unknown) => {
      dialog.showErrorBox("Tangent could not start", String(error))
      app.quit()
    })
} else {
  app.quit()
}
