import { contextBridge, ipcRenderer } from "electron"
import type { Bridge } from "../types.ts"

const tangent: Bridge = {
  load: () => ipcRenderer.invoke("tangent:load"),
  save: (workspace) => ipcRenderer.send("tangent:save", workspace),
  status: () => ipcRenderer.invoke("tangent:status"),
  setKey: (provider, key) => ipcRenderer.invoke("tangent:setKey", provider, key),
  connect: (provider) => ipcRenderer.invoke("tangent:connect", provider),
  manage: (action, id) => ipcRenderer.invoke("tangent:manage", action, id),
  usage: () => ipcRenderer.invoke("tangent:usage"),
  ask: (request) => ipcRenderer.invoke("tangent:ask", request),
  records: () => ipcRenderer.invoke("tangent:records"),
}

contextBridge.exposeInMainWorld("tangent", tangent)
