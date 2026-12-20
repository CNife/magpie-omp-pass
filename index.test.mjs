import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"

import { OmpPassPlugin, _internal as x } from "./index.mjs"

const realFetch = globalThis.fetch

function jsonRes(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
}

function stubFetch(handler) {
  const calls = []
  const impl = async (input, init = {}) => {
    const url = String(input?.url ?? input)
    const record = {
      url,
      method: init.method ?? "GET",
      headers: init.headers ?? {},
      body: init.body,
      signal: init.signal,
    }
    calls.push(record)
    return await handler(url, init, record)
  }
  return { calls, impl }
}

const usageBody = ({ launchGrantActive = false, status = "active", windows } = {}) => ({
  workspaceId: "wrk_test",
  plan: { status, tier: "t2", name: "Pro", interval: "3m", launchGrantActive, exempt: false, periodEnd: 1805331805 },
  windows: windows ?? {
    rolling5h: { usedFraction: 0.125, resetsAt: 1797575151, state: "ok" },
    weekly7d: { usedFraction: 0.5, resetsAt: 1798161951, state: "ok" },
  },
  resets: { available: 0, redeemable: 0, credits: [] },
  generatedAt: 1797560219400,
  pollAfter: 15,
})

const modelsBody = () => ({
  object: "list",
  data: x.SNAPSHOT.map((model) => ({ ...model, owned_by: "upstream", available: true })),
})

async function isClosed(url) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      await realFetch(url)
      await Bun.sleep(10)
    } catch {
      return true
    }
  }
  return false
}

describe("config", () => {
  test("declares the omp-pass provider with the 14-model fallback snapshot", async () => {
    const plugin = await OmpPassPlugin()
    const cfg = {}
    await plugin.config(cfg)
    const p = cfg.provider["omp-pass"]
    expect(p.name).toBe("OMP Pass")
    expect(p.npm).toBe("@ai-sdk/openai-compatible")
    expect(p.api).toBe(x.API_BASE)
    expect(Object.keys(p.models)).toHaveLength(14)
    const gemini = p.models["google/gemini-4-neon"]
    expect(gemini.name).toBe("Gemini 4 Neon")
    expect(gemini.limit).toEqual({ context: 1048576, output: 0 })
    expect(gemini.cost).toEqual({ input: 3, output: 15, cache_read: 0.15, cache_write: 3 })
    expect(gemini.capabilities.reasoning).toBe(true)
    expect(gemini.capabilities.toolcall).toBe(true)
    expect(gemini.capabilities.input.image).toBe(true)
    expect(gemini.modalities.input).toEqual(["text", "image"])
    expect(gemini.also).toEqual(["@ai-sdk/openai", "@ai-sdk/anthropic"])
    expect(Object.values(p.models).every((m) => JSON.stringify(m.also) === JSON.stringify(["@ai-sdk/openai", "@ai-sdk/anthropic"]))).toBe(
      true,
    )
    const astra = p.models["openai/gpt-6.3-astra"]
    expect(astra.capabilities.input.audio).toBe(true)
    expect(astra.capabilities.output.audio).toBe(true)
    expect(astra.modalities.input).toEqual(["text", "image", "audio"])
    expect(astra.modalities.output).toEqual(["text", "audio"])
  })

  test("keeps user-configured name, npm, api and extra models", async () => {
    const plugin = await OmpPassPlugin()
    const cfg = { provider: { "omp-pass": { name: "Mine", models: { custom: { name: "Custom" } } } } }
    await plugin.config(cfg)
    const p = cfg.provider["omp-pass"]
    expect(p.name).toBe("Mine")
    expect(p.npm).toBe("@ai-sdk/openai-compatible")
    expect(p.api).toBe(x.API_BASE)
    expect(p.models.custom).toEqual({ name: "Custom" })
    expect(Object.keys(p.models)).toHaveLength(15)
  })
})

describe("loader", () => {
  test("maps OAuth access tokens and API keys onto the OpenAI-compatible base", async () => {
    const plugin = await OmpPassPlugin()
    expect(await plugin.auth.loader(async () => ({ type: "oauth", access: "oauth-token" }))).toEqual({
      baseURL: x.API_BASE,
      apiKey: "oauth-token",
    })
    expect(await plugin.auth.loader(async () => ({ type: "api", key: "sk-omp-key" }))).toEqual({
      baseURL: x.API_BASE,
      apiKey: "sk-omp-key",
    })
    expect(await plugin.auth.loader(async () => undefined)).toEqual({})
    expect(await plugin.auth.loader(async () => ({ type: "api", key: "" }))).toEqual({})
  })
})

describe("usage", () => {
  test("maps active Pro plan windows and identifies the account", async () => {
    const { calls, impl } = stubFetch(() => jsonRes(200, usageBody()))
    const plugin = x.createPlugin({ fetchImpl: impl })
    const got = await plugin.auth.usage(async () => ({ type: "oauth", access: "tok-1", accountId: "cnife" }), null, {})
    expect(got).toEqual({
      plan: "Pro",
      user: "cnife",
      windows: [
        { name: "5-hour", used: 12.5, span: 18000, resetsAt: new Date(1797575151 * 1000).toISOString() },
        { name: "Weekly", used: 50, span: 604800, resetsAt: new Date(1798161951 * 1000).toISOString() },
      ],
    })
    expect(calls[0].url).toBe(x.USAGE_URL)
    expect(calls[0].method).toBe("GET")
    expect(calls[0].headers.authorization).toBe("Bearer tok-1")
  })

  test("handles zero usage with null resetsAt and adds the launch allowance aside", async () => {
    const { impl } = stubFetch(() =>
      jsonRes(
        200,
        usageBody({
          launchGrantActive: true,
          windows: {
            rolling5h: { usedFraction: 0, resetsAt: null, state: "ok" },
            weekly7d: { usedFraction: 0, resetsAt: null, state: "ok" },
          },
        }),
      ),
    )
    const plugin = x.createPlugin({ fetchImpl: impl })
    const got = await plugin.auth.usage(async () => ({ type: "api", key: "sk-omp-key" }), null, {})
    expect(got.plan).toBe("Pro")
    expect(got.user).toBeUndefined()
    expect(got.windows).toEqual([
      { name: "5-hour", used: 0, span: 18000 },
      { name: "Weekly", used: 0, span: 604800 },
      { name: "Launch allowance", display: "Active", aside: true },
    ])
    expect("resetsAt" in got.windows[0]).toBe(false)
  })

  test("shows exhausted windows as 100% and clamps fractional values", async () => {
    const { impl } = stubFetch(() =>
      jsonRes(
        200,
        usageBody({
          windows: {
            rolling5h: { usedFraction: 0.98, resetsAt: 1797575151, state: "exhausted" },
            weekly7d: { usedFraction: 1.4, resetsAt: 1798161951, state: "ok" },
          },
        }),
      ),
    )
    const plugin = x.createPlugin({ fetchImpl: impl })
    const got = await plugin.auth.usage(async () => ({ type: "api", key: "sk" }), null, {})
    expect(got.windows.map((w) => w.used)).toEqual([100, 100])
    expect(got.windows[0].resetsAt).toBe(new Date(1797575151 * 1000).toISOString())
  })

  test("returns no active pass for none and canceled plans", async () => {
    for (const status of ["none", "canceled"]) {
      const { impl } = stubFetch(() => jsonRes(200, usageBody({ status })))
      const plugin = x.createPlugin({ fetchImpl: impl })
      const got = await plugin.auth.usage(async () => ({ type: "api", key: "sk" }), null, {})
      expect(got).toEqual({ plan: "No active omp pass", windows: [] })
      expect(got.error).toBeUndefined()
    }
  })

  test("keeps plan and windows for past_due and marks it in the plan text", async () => {
    const { impl } = stubFetch(() => jsonRes(200, usageBody({ status: "past_due" })))
    const plugin = x.createPlugin({ fetchImpl: impl })
    const got = await plugin.auth.usage(async () => ({ type: "api", key: "sk" }), null, {})
    expect(got.plan).toBe("Pro (past due)")
    expect(got.windows).toHaveLength(2)
  })

  test("skips malformed windows without failing the whole read", async () => {
    const { impl } = stubFetch(() =>
      jsonRes(
        200,
        usageBody({
          windows: {
            rolling5h: { usedFraction: "bad", resetsAt: 1797575151, state: "ok" },
            weekly7d: { usedFraction: 0.25, resetsAt: null, state: "ok" },
          },
        }),
      ),
    )
    const plugin = x.createPlugin({ fetchImpl: impl })
    const got = await plugin.auth.usage(async () => ({ type: "api", key: "sk" }), null, {})
    expect(got.windows).toEqual([{ name: "Weekly", used: 25, span: 604800 }])
    const missing = x.createPlugin({
      fetchImpl: stubFetch(() => jsonRes(200, { plan: { status: "active", name: "Pro" } })).impl,
    })
    const empty = await missing.auth.usage(async () => ({ type: "api", key: "sk" }), null, {})
    expect(empty).toEqual({ plan: "Pro", windows: [] })
  })

  test("marks 401 and 403 as expired without windows", async () => {
    for (const status of [401, 403]) {
      const { impl } = stubFetch(() => jsonRes(status, { error: { message: "bad token" } }))
      const plugin = x.createPlugin({ fetchImpl: impl })
      const got = await plugin.auth.usage(async () => ({ type: "oauth", access: "tok" }), null, {})
      expect(got.signIn).toBe("expired")
      expect(got.error).toContain("重新登录")
      expect(got.windows).toEqual([])
    }
  })

  test("keeps the sign-in on 5xx, network errors and non-JSON answers", async () => {
    const serverError = x.createPlugin({ fetchImpl: stubFetch(() => jsonRes(500, { error: { message: "boom" } })).impl })
    const got500 = await serverError.auth.usage(async () => ({ type: "api", key: "sk" }), null, {})
    expect(got500.error).toContain("HTTP 500")
    expect(got500.error).toContain("boom")
    expect(got500.signIn).toBeUndefined()
    expect(got500.windows).toEqual([])

    const offline = x.createPlugin({
      fetchImpl: async () => {
        throw new Error("offline")
      },
    })
    const gotNet = await offline.auth.usage(async () => ({ type: "api", key: "sk" }), null, {})
    expect(gotNet.error).toContain("offline")
    expect(gotNet.signIn).toBeUndefined()
    expect(gotNet.windows).toEqual([])

    const html = x.createPlugin({ fetchImpl: stubFetch(() => new Response("<html>", { status: 200 })).impl })
    const gotHtml = await html.auth.usage(async () => ({ type: "api", key: "sk" }), null, {})
    expect(gotHtml.error).toContain("JSON")
    expect(gotHtml.signIn).toBeUndefined()
    expect(gotHtml.windows).toEqual([])
  })

  test("reports a missing credential without calling upstream", async () => {
    let called = false
    const plugin = x.createPlugin({
      fetchImpl: async () => {
        called = true
        return jsonRes(200, {})
      },
    })
    const got = await plugin.auth.usage(async () => undefined, null, {})
    expect(got.error).toBeTruthy()
    expect(called).toBe(false)
  })
})

describe("models", () => {
  test("maps live models and uses the OAuth token without an extra usage call", async () => {
    const { calls, impl } = stubFetch((url) => {
      if (url === x.MODELS_URL) return jsonRes(200, modelsBody())
      throw new Error(`unexpected ${url}`)
    })
    const plugin = x.createPlugin({ fetchImpl: impl })
    const got = await plugin.provider.models({ models: {} }, { auth: { type: "oauth", access: "oauth-token" } })
    expect(Object.keys(got)).toHaveLength(14)
    const neon = got["google/gemini-4-neon"]
    expect(neon.id).toBe("google/gemini-4-neon")
    expect(neon.name).toBe("Gemini 4 Neon")
    expect(neon.limit).toEqual({ context: 1048576, output: 0 })
    expect(neon.cost).toEqual({ input: 3, output: 15, cache_read: 0.15, cache_write: 3 })
    expect(neon.reasoning).toBe(true)
    expect(neon.tool_call).toBe(true)
    expect(neon.modalities).toEqual({ input: ["text", "image"], output: ["text"] })
    expect(neon.capabilities).toEqual({
      reasoning: true,
      toolcall: true,
      attachment: true,
      input: { text: true, image: true },
      output: { text: true },
    })
    expect(neon.also).toEqual(["@ai-sdk/openai", "@ai-sdk/anthropic"])
    expect(Object.values(got).every((m) => JSON.stringify(m.also) === JSON.stringify(["@ai-sdk/openai", "@ai-sdk/anthropic"]))).toBe(true)
    const astra = got["openai/gpt-6.3-astra"]
    expect(astra.modalities).toEqual({ input: ["text", "image", "audio"], output: ["text", "audio"] })
    expect(astra.capabilities.input.audio).toBe(true)
    expect(astra.capabilities.output.audio).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe(x.MODELS_URL)
    expect(calls[0].headers.authorization).toBe("Bearer oauth-token")
  })

  test("filters an API key account to included models while the launch grant is active", async () => {
    const { calls, impl } = stubFetch((url) => {
      if (url === x.MODELS_URL) return jsonRes(200, modelsBody())
      if (url === x.USAGE_URL) return jsonRes(200, usageBody({ launchGrantActive: true }))
      throw new Error(`unexpected ${url}`)
    })
    const plugin = x.createPlugin({ fetchImpl: impl })
    const got = await plugin.provider.models({ models: { stale: { name: "Stale" } } }, { auth: { type: "api", key: "sk-omp-key" } })
    expect(Object.keys(got)).toEqual(["deepseek/deepseek-v4.1-flash"])
    expect(calls.map((c) => c.url).sort()).toEqual([x.MODELS_URL, x.USAGE_URL].sort())
  })

  test("keeps all models for an API key once the launch grant is inactive or unreadable", async () => {
    for (const usageAnswer of [() => jsonRes(200, usageBody({ launchGrantActive: false })), () => jsonRes(500, {})]) {
      const { impl } = stubFetch((url) => {
        if (url === x.MODELS_URL) return jsonRes(200, modelsBody())
        if (url === x.USAGE_URL) return usageAnswer()
        throw new Error(`unexpected ${url}`)
      })
      const plugin = x.createPlugin({ fetchImpl: impl })
      const got = await plugin.provider.models({ models: {} }, { auth: { type: "api", key: "sk-omp-key" } })
      expect(Object.keys(got)).toHaveLength(14)
    }
  })

  test("marks 401 and 403 as expired", async () => {
    for (const status of [401, 403]) {
      const { impl } = stubFetch((url) => {
        if (url === x.MODELS_URL) return jsonRes(status, { error: { message: "bad" } })
        return jsonRes(200, usageBody())
      })
      const plugin = x.createPlugin({ fetchImpl: impl })
      await expect(plugin.provider.models({ models: {} }, { auth: { type: "api", key: "sk" } })).rejects.toMatchObject({
        signIn: "expired",
      })
    }
  })

  test("keeps the previous model list on other failures", async () => {
    const previous = { old: { name: "Old" } }
    const cases = [
      () => jsonRes(500, {}),
      () => new Response("<html>", { status: 200 }),
      () => jsonRes(200, { data: [{ id: 42 }] }),
      () => jsonRes(200, { data: "nope" }),
      () => {
        throw new Error("offline")
      },
    ]
    for (const answer of cases) {
      const plugin = x.createPlugin({
        fetchImpl: async (input) => {
          if (String(input) === x.MODELS_URL) return answer()
          return jsonRes(200, {})
        },
      })
      const got = await plugin.provider.models({ models: previous }, { auth: { type: "oauth", access: "tok" } })
      expect(got).toBe(previous)
    }
    const plugin = x.createPlugin({ fetchImpl: stubFetch(() => jsonRes(200, modelsBody())).impl })
    expect(await plugin.provider.models({ models: previous }, { auth: undefined })).toBe(previous)
  })
})

describe("OAuth PKCE", () => {
  test("creates a base64url verifier and its S256 challenge", () => {
    const pair = x.pkcePair()
    expect(pair.verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/)
    expect(pair.verifier).not.toBe(x.pkcePair().verifier)
    expect(pair.challenge).toBe(createHash("sha256").update(pair.verifier).digest("base64url"))
  })

  test("starts a loopback authorize URL and completes the code exchange", async () => {
    const { calls, impl } = stubFetch((url) => {
      if (url === x.TOKEN_URL) {
        return jsonRes(200, { access_token: "acc-1", refresh_token: "ref-1", expires_in: 3600, token_type: "Bearer" })
      }
      if (url === x.USERINFO_URL) {
        return jsonRes(200, { sub: "sub-123", email: "cnife@example.com", name: "cnife", preferred_username: "cnife" })
      }
      throw new Error(`unexpected ${url}`)
    })
    const plugin = x.createPlugin({ fetchImpl: impl, callbackTimeoutMs: 2000 })
    const start = await plugin.auth.methods[0].authorize(undefined, {})
    expect(start.method).toBe("auto")
    expect(start.instructions).toContain("Stencil")
    const authorize = new URL(start.url)
    expect(authorize.origin).toBe("https://auth.stencil.so")
    expect(authorize.pathname).toBe("/oauth/authorize")
    expect(authorize.searchParams.get("response_type")).toBe("code")
    expect(authorize.searchParams.get("client_id")).toBe("omp")
    expect(authorize.searchParams.get("scope")).toBe("openid profile email offline_access")
    expect(authorize.searchParams.get("code_challenge_method")).toBe("S256")
    expect(authorize.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const redirectUri = authorize.searchParams.get("redirect_uri")
    expect(redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/)
    const state = authorize.searchParams.get("state")
    expect(state).toBeTruthy()

    const callbackPromise = start.callback(undefined, {})
    const callbackUrl = new URL(redirectUri)
    callbackUrl.searchParams.set("code", "auth-code-1")
    callbackUrl.searchParams.set("state", state)
    const response = await realFetch(callbackUrl)
    expect(response.status).toBe(200)
    expect(await response.text()).toContain("登录完成")
    const auth = await callbackPromise
    expect(auth).toMatchObject({
      type: "success",
      access: "acc-1",
      refresh: "ref-1",
      accountId: "cnife",
      uid: "sub-123",
      email: "cnife@example.com",
      name: "cnife",
    })
    expect(auth.expires).toBeGreaterThan(Date.now())

    const tokenCall = calls.find((call) => call.url === x.TOKEN_URL)
    expect(tokenCall.method).toBe("POST")
    expect(tokenCall.headers["content-type"]).toBe("application/x-www-form-urlencoded")
    const form = new URLSearchParams(tokenCall.body)
    expect(form.get("grant_type")).toBe("authorization_code")
    expect(form.get("code")).toBe("auth-code-1")
    expect(form.get("redirect_uri")).toBe(redirectUri)
    expect(form.get("client_id")).toBe("omp")
    expect(createHash("sha256").update(form.get("code_verifier")).digest("base64url")).toBe(authorize.searchParams.get("code_challenge"))
    const userinfoCall = calls.find((call) => call.url === x.USERINFO_URL)
    expect(userinfoCall.headers.authorization).toBe("Bearer acc-1")
    expect(await isClosed(callbackUrl.toString())).toBe(true)
  })

  test("rejects a mismatched state without ending the wait, then accepts the real callback", async () => {
    const { impl } = stubFetch((url) => {
      if (url === x.TOKEN_URL) return jsonRes(200, { access_token: "acc-2", refresh_token: "ref-2", expires_in: 3600 })
      if (url === x.USERINFO_URL) return jsonRes(200, { sub: "s2" })
      throw new Error(`unexpected ${url}`)
    })
    const plugin = x.createPlugin({ fetchImpl: impl, callbackTimeoutMs: 2000 })
    const start = await plugin.auth.methods[0].authorize()
    const authorize = new URL(start.url)
    const redirectUri = authorize.searchParams.get("redirect_uri")
    const state = authorize.searchParams.get("state")
    const callbackPromise = start.callback(undefined, {})

    const wrong = new URL(redirectUri)
    wrong.searchParams.set("code", "evil")
    wrong.searchParams.set("state", "wrong-state")
    const bad = await realFetch(wrong)
    expect(bad.status).toBe(400)
    expect(await bad.text()).toContain("校验失败")

    const right = new URL(redirectUri)
    right.searchParams.set("code", "good-code")
    right.searchParams.set("state", state)
    expect((await realFetch(right)).status).toBe(200)
    const auth = await callbackPromise
    expect(auth.type).toBe("success")
    expect(auth.access).toBe("acc-2")
    expect(await isClosed(redirectUri)).toBe(true)
  })

  test("fails when the provider sends an OAuth error", async () => {
    const plugin = x.createPlugin({
      fetchImpl: stubFetch(() => jsonRes(200, {})).impl,
      callbackTimeoutMs: 2000,
    })
    const start = await plugin.auth.methods[0].authorize()
    const authorize = new URL(start.url)
    const redirectUri = authorize.searchParams.get("redirect_uri")
    const callbackPromise = start.callback(undefined, {})
    const errorUrl = new URL(redirectUri)
    errorUrl.searchParams.set("state", authorize.searchParams.get("state"))
    errorUrl.searchParams.set("error", "access_denied")
    errorUrl.searchParams.set("error_description", "User denied")
    const response = await realFetch(errorUrl)
    expect(response.status).toBe(400)
    const result = await callbackPromise
    expect(result.type).toBe("failed")
    expect(result.error).toContain("User denied")
    expect(await isClosed(redirectUri)).toBe(true)
  })

  test("times out waiting for the browser and closes the listener", async () => {
    const plugin = x.createPlugin({
      fetchImpl: stubFetch(() => jsonRes(200, {})).impl,
      callbackTimeoutMs: 40,
    })
    const start = await plugin.auth.methods[0].authorize()
    const redirectUri = new URL(start.url).searchParams.get("redirect_uri")
    const result = await start.callback(undefined, {})
    expect(result.type).toBe("failed")
    expect(result.error).toContain("超时")
    expect(await isClosed(redirectUri)).toBe(true)
  })

  test("cancels and cleans up when the callback signal aborts", async () => {
    const plugin = x.createPlugin({
      fetchImpl: stubFetch(() => jsonRes(200, {})).impl,
      callbackTimeoutMs: 5000,
    })
    const start = await plugin.auth.methods[0].authorize()
    const redirectUri = new URL(start.url).searchParams.get("redirect_uri")
    const controller = new AbortController()
    const callbackPromise = start.callback(undefined, { signal: controller.signal })
    setTimeout(() => controller.abort(), 20)
    const result = await callbackPromise
    expect(result.type).toBe("failed")
    expect(result.error).toContain("取消")
    expect(await isClosed(redirectUri)).toBe(true)
  })

  test("still signs in when userinfo is unavailable", async () => {
    const { impl } = stubFetch((url) => {
      if (url === x.TOKEN_URL) return jsonRes(200, { access_token: "acc-3", expires_in: 600 })
      if (url === x.USERINFO_URL) return jsonRes(500, { error: "unavailable" })
      throw new Error(`unexpected ${url}`)
    })
    const plugin = x.createPlugin({ fetchImpl: impl, callbackTimeoutMs: 2000 })
    const start = await plugin.auth.methods[0].authorize()
    const authorize = new URL(start.url)
    const redirectUri = authorize.searchParams.get("redirect_uri")
    const callbackPromise = start.callback(undefined, {})
    const callbackUrl = new URL(redirectUri)
    callbackUrl.searchParams.set("code", "code-3")
    callbackUrl.searchParams.set("state", authorize.searchParams.get("state"))
    expect((await realFetch(callbackUrl)).status).toBe(200)
    const auth = await callbackPromise
    expect(auth.type).toBe("success")
    expect(auth.access).toBe("acc-3")
    expect(auth.refresh).toBe("")
    expect(auth.accountId).toBeUndefined()
    expect(auth.uid).toBeUndefined()
  })

  test("reports token exchange failure after the callback", async () => {
    const { impl } = stubFetch((url) => {
      if (url === x.TOKEN_URL) return jsonRes(400, { error: "invalid_grant", error_description: "bad code" })
      throw new Error(`unexpected ${url}`)
    })
    const plugin = x.createPlugin({ fetchImpl: impl, callbackTimeoutMs: 2000 })
    const start = await plugin.auth.methods[0].authorize()
    const authorize = new URL(start.url)
    const redirectUri = authorize.searchParams.get("redirect_uri")
    const callbackPromise = start.callback(undefined, {})
    const callbackUrl = new URL(redirectUri)
    callbackUrl.searchParams.set("code", "expired-code")
    callbackUrl.searchParams.set("state", authorize.searchParams.get("state"))
    expect((await realFetch(callbackUrl)).status).toBe(200)
    const auth = await callbackPromise
    expect(auth.type).toBe("failed")
    expect(auth.error).toContain("bad code")
    expect(await isClosed(redirectUri)).toBe(true)
  })
})

describe("refresh", () => {
  test("rotates refresh tokens and returns a fresh access token", async () => {
    const { calls, impl } = stubFetch(() => jsonRes(200, { access_token: "acc-new", refresh_token: "ref-new", expires_in: 1800 }))
    const plugin = x.createPlugin({ fetchImpl: impl })
    const got = await plugin.auth.refresh({ type: "oauth", access: "acc-old", refresh: "ref-old", expires: 0 })
    expect(got.access).toBe("acc-new")
    expect(got.refresh).toBe("ref-new")
    expect(got.expires).toBeGreaterThan(Date.now())
    expect(calls[0].url).toBe(x.TOKEN_URL)
    const form = new URLSearchParams(calls[0].body)
    expect(form.get("grant_type")).toBe("refresh_token")
    expect(form.get("refresh_token")).toBe("ref-old")
    expect(form.get("client_id")).toBe("omp")
  })

  test("keeps the old refresh token when the server does not rotate it", async () => {
    const { impl } = stubFetch(() => jsonRes(200, { access_token: "acc-next", expires_in: 3600 }))
    const plugin = x.createPlugin({ fetchImpl: impl })
    const got = await plugin.auth.refresh({ type: "oauth", access: "acc-old", refresh: "ref-old", expires: 0 })
    expect(got.access).toBe("acc-next")
    expect(got.refresh).toBe("ref-old")
  })

  test("marks invalid_grant and missing refresh tokens as expired", async () => {
    const invalid = x.createPlugin({ fetchImpl: stubFetch(() => jsonRes(400, { error: "invalid_grant" })).impl })
    await expect(invalid.auth.refresh({ type: "oauth", refresh: "dead" })).rejects.toMatchObject({ signIn: "expired" })
    const missing = x.createPlugin({ fetchImpl: stubFetch(() => jsonRes(200, {})).impl })
    await expect(missing.auth.refresh({ type: "oauth" })).rejects.toMatchObject({ signIn: "expired" })
  })

  test("does not mark 5xx refresh failures as expired", async () => {
    const plugin = x.createPlugin({ fetchImpl: stubFetch(() => jsonRes(503, { error: "unavailable" })).impl })
    const error = await plugin.auth.refresh({ type: "oauth", refresh: "alive" }).catch((err) => err)
    expect(error).toBeInstanceOf(Error)
    expect(error.signIn).toBeUndefined()
  })
})
