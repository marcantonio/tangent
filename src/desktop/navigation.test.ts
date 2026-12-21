import assert from "node:assert/strict"
import { test } from "node:test"
import { trustedAuthorizationUrl } from "./navigation.ts"

const authorize = "https://auth.openai.com/api/accounts/authorize"
const callback = "http://127.0.0.1:41620/auth/callback"

function withCallback(url: string, redirect = callback): string {
  return `${url}?redirect_uri=${encodeURIComponent(redirect)}&state=test`
}

test("opens the OpenAI authorization endpoint with a loopback callback", () => {
  const url = withCallback(authorize)
  assert.equal(trustedAuthorizationUrl(url), url)
})

test("denies shell navigation outside the trusted authorization endpoint", () => {
  for (const url of [
    "http://auth.openai.com/api/accounts/authorize",
    "https://other.example/api/accounts/authorize",
    "https://auth.openai.com/other-path",
    "https://user@auth.openai.com/api/accounts/authorize",
    "file:///tmp/authorize",
  ]) {
    assert.throws(() => trustedAuthorizationUrl(withCallback(url)))
  }
})

test("denies sign-in callbacks outside the loopback authorization listener", () => {
  for (const redirect of [
    "https://other.example/auth/callback",
    "http://127.0.0.1:41620/other",
    "http://127.0.0.1/auth/callback",
    "http://user@127.0.0.1:41620/auth/callback",
  ]) {
    assert.throws(() => trustedAuthorizationUrl(withCallback(authorize, redirect)))
  }
})
