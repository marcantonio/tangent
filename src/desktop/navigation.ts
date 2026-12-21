export function trustedAuthorizationUrl(value: string): string {
  const url = new URL(value)
  if (
    url.origin !== "https://auth.openai.com" ||
    url.pathname !== "/api/accounts/authorize" ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new Error("Tangent received an unexpected sign-in URL.")
  }

  const redirects = url.searchParams.getAll("redirect_uri")
  const callback = new URL(redirects[0] ?? "about:blank")
  if (
    redirects.length !== 1 ||
    callback.protocol !== "http:" ||
    callback.hostname !== "127.0.0.1" ||
    !callback.port ||
    callback.pathname !== "/auth/callback" ||
    callback.username ||
    callback.password ||
    callback.search ||
    callback.hash
  ) {
    throw new Error("Tangent received an unexpected sign-in callback URL.")
  }
  return url.href
}
