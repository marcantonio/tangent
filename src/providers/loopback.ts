import { createServer } from "node:http"

const callbackPath = "/auth/callback"

export type Authorize = (
  open: (url: string) => Promise<void>,
  urlFor: (redirect: string) => string,
  state: string,
) => Promise<{ redirect: string; query: URLSearchParams }>

export const authorize: Authorize = async (open, urlFor, state) => {
  let redirect = ""
  const server = createServer({ requestTimeout: 5000, headersTimeout: 5000 })
  server.maxConnections = 8
  await new Promise<void>((resolve, reject) => {
    server.once("error", () => reject(new Error("Unable to start the ChatGPT sign-in callback.")))
    server.listen(0, "127.0.0.1", resolve)
  })
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    const address = server.address()
    if (!address || typeof address === "string")
      throw new Error("ChatGPT sign-in callback is unavailable.")
    const origin = `http://127.0.0.1:${address.port}`
    redirect = origin + callbackPath
    const callback = new Promise<URLSearchParams>((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error("ChatGPT sign-in timed out. Try again.")), 180_000)
      server.on("request", (request, response) => {
        const path = request.url ?? ""
        const validPath = path === callbackPath || path.startsWith(callbackPath + "?")
        const query = new URLSearchParams(path.split("?").slice(1).join("?"))
        const validState = query.getAll("state").length === 1 && query.get("state") === state
        response.setHeader("Cache-Control", "no-store")
        response.setHeader("Referrer-Policy", "no-referrer")
        response.setHeader("Content-Type", "text/plain; charset=utf-8")
        if (
          request.method !== "GET" ||
          `http://${request.headers.host}` !== origin ||
          !validPath ||
          !validState
        ) {
          response.writeHead(400).end("Invalid Tangent sign-in callback.")
          return
        }
        response
          .writeHead(200)
          .end("Return to Tangent to check your ChatGPT sign-in.", () => resolve(query))
      })
    })
    const [query] = await Promise.all([callback, open(urlFor(redirect))])
    return { redirect, query }
  } finally {
    clearTimeout(timeout)
    server.close()
    server.closeAllConnections()
  }
}
