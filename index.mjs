import { createHash, randomBytes, randomUUID } from "node:crypto"
import { createServer } from "node:http"

const PROVIDER = "omp-pass"
const NAME = "OMP Pass"
const NPM = "@ai-sdk/openai-compatible"
const API_BASE = "https://cloud.stencil.so/v1"
const MODELS_URL = `${API_BASE}/models`
const USAGE_URL = `${API_BASE}/usage`
const AUTH_BASE = "https://auth.stencil.so"
const AUTHORIZE_URL = `${AUTH_BASE}/oauth/authorize`
const TOKEN_URL = `${AUTH_BASE}/oauth/token`
const USERINFO_URL = `${AUTH_BASE}/oauth/userinfo`
const CLIENT_ID = "omp"
const SCOPE = "openid profile email offline_access"
const ALSO = ["@ai-sdk/openai", "@ai-sdk/anthropic"]
const CALLBACK_PATH = "/callback"
const CALLBACK_TIMEOUT_MS = 10 * 60 * 1000
const REQUEST_TIMEOUT_MS = 20_000
const USERINFO_TIMEOUT_MS = 10_000
const WINDOW_SPAN_5H = 5 * 60 * 60
const WINDOW_SPAN_7D = 7 * 24 * 60 * 60

const SNAPSHOT = [
  {
    id: "google/gemini-4-neon",
    name: "Gemini 4 Neon",
    poolTier: "launch",
    contextWindow: 1048576,
    capabilities: ["streaming", "tools", "vision", "reasoning"],
    listPrice: { input: 3, output: 15, cacheRead: 0.15, cacheWrite: 3 },
  },
  {
    id: "google/gemini-4-carbon",
    name: "Gemini 4 Carbon",
    poolTier: "featured",
    contextWindow: 1048576,
    capabilities: ["streaming", "tools", "vision", "reasoning"],
    listPrice: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 4 },
  },
  {
    id: "google/gemini-4-hydrogen",
    name: "Gemini 4 Hydrogen",
    poolTier: "featured",
    contextWindow: 1048576,
    capabilities: ["streaming", "tools", "vision", "reasoning"],
    listPrice: { input: 1.5, output: 7.5, cacheRead: 0.075, cacheWrite: 1.5 },
  },
  {
    id: "deepseek/deepseek-v4.1-flash",
    name: "DeepSeek V4.1 Flash",
    poolTier: "included",
    contextWindow: 1048576,
    capabilities: ["streaming", "tools", "vision", "reasoning"],
    listPrice: { input: 0.15, output: 0.6, cacheRead: 0.003, cacheWrite: 0 },
  },
  {
    id: "anthropic/claude-opus-5-5",
    name: "Claude Opus 5.5",
    poolTier: "featured",
    contextWindow: 1000000,
    capabilities: ["streaming", "tools", "vision", "reasoning"],
    listPrice: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  },
  {
    id: "anthropic/claude-fable-5-2",
    name: "Claude Fable 5.2",
    poolTier: "featured",
    contextWindow: 1000000,
    capabilities: ["streaming", "tools", "vision", "reasoning"],
    listPrice: { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
  },
  {
    id: "anthropic/claude-sonnet-5-5",
    name: "Claude Sonnet 5.5",
    poolTier: "featured",
    contextWindow: 1000000,
    capabilities: ["streaming", "tools", "vision", "reasoning"],
    listPrice: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  },
  {
    id: "anthropic/claude-haiku-5-5",
    name: "Claude Haiku 5.5",
    poolTier: "featured",
    contextWindow: 1000000,
    capabilities: ["streaming", "tools", "vision", "reasoning"],
    listPrice: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  },
  {
    id: "openai/gpt-6.3-astra",
    name: "GPT-6.3 Astra",
    poolTier: "featured",
    contextWindow: 1050000,
    capabilities: ["streaming", "tools", "vision", "reasoning", "audio"],
    listPrice: { input: 8, output: 40, cacheRead: 0.4, cacheWrite: 10 },
  },
  {
    id: "openai/gpt-6.2-astra",
    name: "GPT-6.2 Astra",
    poolTier: "featured",
    contextWindow: 1050000,
    capabilities: ["streaming", "tools", "vision", "reasoning"],
    listPrice: { input: 8, output: 40, cacheRead: 0.4, cacheWrite: 10 },
  },
  {
    id: "openai/gpt-6-astra",
    name: "GPT-6 Astra",
    poolTier: "featured",
    contextWindow: 1050000,
    capabilities: ["streaming", "tools", "vision", "reasoning"],
    listPrice: { input: 10, output: 50, cacheRead: 1, cacheWrite: 12.5 },
  },
  {
    id: "openai/gpt-6.2-sol",
    name: "GPT-6.2 Sol",
    poolTier: "featured",
    contextWindow: 1050000,
    capabilities: ["streaming", "tools", "vision", "reasoning"],
    listPrice: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  },
  {
    id: "openai/gpt-6.1-terra",
    name: "GPT-6.1 Terra",
    poolTier: "featured",
    contextWindow: 1050000,
    capabilities: ["streaming", "tools", "vision", "reasoning"],
    listPrice: { input: 1, output: 5, cacheRead: 0.05, cacheWrite: 1.25 },
  },
  {
    id: "openai/gpt-6-luna",
    name: "GPT-6 Luna",
    poolTier: "featured",
    contextWindow: 1050000,
    capabilities: ["streaming", "tools", "vision", "reasoning"],
    listPrice: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  },
]

const str = (value) => (typeof value === "string" ? value.trim() : "")
const record = (value) => (typeof value === "object" && value !== null && !Array.isArray(value) ? value : {})
const finite = (value) => typeof value === "number" && Number.isFinite(value)
const num0 = (value) => (finite(value) ? value : 0)
const firstOf = (...values) => values.map((value) => str(value)).find(Boolean) ?? ""
const clampPercent = (value) => Math.max(0, Math.min(100, finite(value) ? value : 0))
const base64url = (buffer) => Buffer.from(buffer).toString("base64url")

function pkcePair() {
  const verifier = base64url(randomBytes(32))
  const challenge = base64url(createHash("sha256").update(verifier).digest())
  return { verifier, challenge }
}

function authorizeUrlFor(redirectUri, state, challenge) {
  const url = new URL(AUTHORIZE_URL)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("client_id", CLIENT_ID)
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set("scope", SCOPE)
  url.searchParams.set("state", state)
  url.searchParams.set("code_challenge", challenge)
  url.searchParams.set("code_challenge_method", "S256")
  return url.toString()
}

function rowOfModel(entry) {
  const model = record(entry)
  const id = str(model.id)
  const caps = Array.isArray(model.capabilities) ? model.capabilities.filter((cap) => typeof cap === "string") : []
  const has = (cap) => caps.includes(cap)
  const vision = has("vision")
  const audio = has("audio")
  const reasoning = has("reasoning")
  const toolcall = has("tools")
  const input = ["text", ...(vision ? ["image"] : []), ...(audio ? ["audio"] : [])]
  const output = ["text", ...(audio ? ["audio"] : [])]
  const price = record(model.listPrice)
  return {
    id,
    name: str(model.name) || id,
    limit: { context: finite(model.contextWindow) && model.contextWindow > 0 ? Math.trunc(model.contextWindow) : 0, output: 0 },
    reasoning,
    tool_call: toolcall,
    also: [...ALSO],
    modalities: { input, output },
    capabilities: {
      reasoning,
      toolcall,
      attachment: vision,
      input: { text: true, image: vision, ...(audio ? { audio: true } : {}) },
      output: { text: true, ...(audio ? { audio: true } : {}) },
    },
    cost: {
      input: num0(price.input),
      output: num0(price.output),
      cache_read: num0(price.cacheRead),
      cache_write: num0(price.cacheWrite),
    },
  }
}

function bootModels() {
  return Object.fromEntries(SNAPSHOT.map((model) => [model.id, rowOfModel(model)]))
}

function modelsFromData(data) {
  const out = {}
  for (const entry of data) out[str(entry?.id)] = rowOfModel(entry)
  return out
}

function usageFromBody(body) {
  const root = record(body)
  const plan = record(root.plan)
  const status = str(plan.status)
  if (status === "none" || status === "canceled") return { plan: "No active omp pass", windows: [] }
  const planName = str(plan.name) || str(plan.tier) || NAME
  const windows = []
  const addWindow = (source, name, span) => {
    const win = record(source)
    if (!finite(win.usedFraction)) return
    const used = win.state === "exhausted" ? 100 : clampPercent(win.usedFraction * 100)
    const row = { name, used, span }
    if (finite(win.resetsAt) && win.resetsAt > 0) {
      const date = new Date(win.resetsAt * 1000)
      if (!Number.isNaN(date.getTime())) row.resetsAt = date.toISOString()
    }
    windows.push(row)
  }
  const wins = record(root.windows)
  addWindow(wins.rolling5h, "5-hour", WINDOW_SPAN_5H)
  addWindow(wins.weekly7d, "Weekly", WINDOW_SPAN_7D)
  if (plan.launchGrantActive === true) windows.push({ name: "Launch allowance", display: "Active", aside: true })
  return { plan: status === "past_due" ? `${planName} (past due)` : planName, windows }
}

function bearerOf(auth) {
  const account = record(auth)
  if (account.type === "oauth") return str(account.access)
  if (account.type === "api") return str(account.key)
  return str(account.access) || str(account.key)
}

function requestSignal(signal, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  timer.unref?.()
  const onAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener?.("abort", onAbort, { once: true })
  }
  return {
    signal: controller.signal,
    done() {
      clearTimeout(timer)
      signal?.removeEventListener?.("abort", onAbort)
    },
  }
}

async function requestJson(fetchImpl, url, { method = "GET", headers = {}, body, signal, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const scoped = requestSignal(signal, timeoutMs)
  try {
    const res = await fetchImpl(url, {
      method,
      headers,
      ...(body !== undefined ? { body } : {}),
      signal: scoped.signal,
      redirect: "error",
    })
    let text = ""
    try {
      text = await res.text()
    } catch {}
    let json = null
    if (text) {
      try {
        json = JSON.parse(text)
      } catch {}
    }
    return { status: res.status, ok: res.ok, body: json, text }
  } finally {
    scoped.done()
  }
}

function detailOf(body) {
  const root = record(body)
  const error = record(root.error)
  return firstOf(error.message, root.message, root.error_description, root.error)
}

function tokenFailureText(res) {
  return detailOf(res.body) || str(res.text).slice(0, 200) || `HTTP ${res.status}`
}

function expiryFrom(body, now = Date.now()) {
  const raw = body?.expires_in
  const seconds = typeof raw === "number" ? raw : Number(raw)
  return now + (Number.isFinite(seconds) && seconds > 0 ? seconds : 3600) * 1000
}

async function exchangeCode(code, { redirectUri, verifier, fetchImpl = globalThis.fetch, signal, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: CLIENT_ID,
    code_verifier: verifier,
  })
  const res = await requestJson(fetchImpl, TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: form.toString(),
    signal,
    timeoutMs,
  })
  if (!res.ok) throw new Error(`OMP Pass 登录换取 token 失败：${tokenFailureText(res)}`)
  const body = record(res.body)
  const access = str(body.access_token)
  if (!access) throw new Error("OMP Pass 登录没有返回 access_token")
  return { access, refresh: str(body.refresh_token), expires: expiryFrom(body) }
}

async function refreshAuth(auth, { fetchImpl = globalThis.fetch, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const refreshToken = str(auth?.refresh)
  if (!refreshToken) throw Object.assign(new Error("OMP Pass 登录没有 refresh token，请重新登录"), { signIn: "expired" })
  const form = new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: CLIENT_ID })
  const res = await requestJson(fetchImpl, TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: form.toString(),
    timeoutMs,
  })
  if (!res.ok) {
    const code = str(record(res.body).error)
    const error = new Error(`刷新 OMP Pass 登录失败：${tokenFailureText(res)}`)
    if (res.status === 401 || res.status === 403 || code === "invalid_grant" || code === "invalid_token") error.signIn = "expired"
    throw error
  }
  const body = record(res.body)
  const access = str(body.access_token)
  if (!access) throw new Error("刷新 OMP Pass 登录没有返回 access_token")
  return {
    access,
    refresh: str(body.refresh_token) || refreshToken,
    expires: expiryFrom(body),
  }
}

async function readUserinfo(access, { fetchImpl = globalThis.fetch, timeoutMs = USERINFO_TIMEOUT_MS } = {}) {
  try {
    const res = await requestJson(fetchImpl, USERINFO_URL, {
      headers: { authorization: `Bearer ${access}`, accept: "application/json" },
      timeoutMs,
    })
    if (!res.ok || !res.body || typeof res.body !== "object" || Array.isArray(res.body)) return {}
    return record(res.body)
  } catch {
    return {}
  }
}

function authResultFrom(info, tokens) {
  const user = record(info)
  const sub = firstOf(user.sub, user.id)
  const email = firstOf(user.email)
  const name = firstOf(user.name, user.preferred_username, user.username, user.login)
  const accountId = firstOf(name, email, sub)
  return {
    type: "success",
    access: tokens.access,
    refresh: tokens.refresh,
    expires: tokens.expires,
    ...(accountId ? { accountId } : {}),
    ...(sub ? { uid: sub } : {}),
    ...(email ? { email } : {}),
    ...(name ? { name } : {}),
  }
}

function listenLoopback() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    const onError = (error) => reject(error)
    server.once("error", onError)
    server.listen(0, "127.0.0.1", () => {
      server.off("error", onError)
      resolve(server)
    })
  })
}

const htmlPage = (text) =>
  `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>OMP Pass</title></head><body><p>${text}</p></body></html>`
const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char])

function waitForCallback(server, { state, timeoutMs = CALLBACK_TIMEOUT_MS, signal } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false
    let timer
    const finish = (kind, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener?.("abort", onAbort)
      try {
        server.close()
      } catch {}
      if (kind === "resolve") resolve(value)
      else reject(value)
    }
    const onAbort = () => finish("reject", new Error("登录已取消"))
    if (signal) {
      if (signal.aborted) {
        onAbort()
        return
      }
      signal.addEventListener?.("abort", onAbort, { once: true })
    }
    timer = setTimeout(() => finish("reject", new Error(`等待 OMP Pass 登录超时（${Math.round(timeoutMs / 1000)} 秒）`)), timeoutMs)
    timer.unref?.()
    const respond = (res, status, text) => {
      res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" })
      res.end(htmlPage(text))
    }
    server.on("request", (req, res) => {
      if (settled) {
        respond(res, 404, "登录已结束")
        return
      }
      let url
      try {
        url = new URL(req.url ?? "/", "http://127.0.0.1")
      } catch {
        respond(res, 400, "请求无效")
        return
      }
      if (url.pathname !== CALLBACK_PATH) {
        respond(res, 404, "Not found")
        return
      }
      if (req.method !== "GET") {
        respond(res, 405, "Method not allowed")
        return
      }
      const gotState = url.searchParams.get("state") ?? ""
      if (gotState !== state) {
        respond(res, 400, "登录状态校验失败")
        return
      }
      const error = url.searchParams.get("error")
      if (error) {
        const description = url.searchParams.get("error_description") || error
        respond(res, 400, `登录未完成：${escapeHtml(description)}`)
        finish("reject", new Error(`OMP Pass 登录失败：${description}`))
        return
      }
      const code = url.searchParams.get("code") ?? ""
      if (!code) {
        respond(res, 400, "缺少授权码")
        return
      }
      respond(res, 200, "OMP Pass 登录完成，可以关闭此页面并返回 Magpie。")
      finish("resolve", code)
    })
    server.on("error", (error) => finish("reject", error))
  })
}

function createPlugin({
  fetchImpl = globalThis.fetch,
  listenImpl = listenLoopback,
  callbackTimeoutMs = CALLBACK_TIMEOUT_MS,
  requestTimeoutMs = REQUEST_TIMEOUT_MS,
  userinfoTimeoutMs = USERINFO_TIMEOUT_MS,
} = {}) {
  async function usageFromResponse(auth, res) {
    if (res.status === 401 || res.status === 403) {
      return { error: "Stencil 拒绝了 OMP Pass 登录凭证，请重新登录", signIn: "expired", windows: [] }
    }
    if (!res.ok) {
      const detail = detailOf(res.body)
      return { error: `OMP Pass /v1/usage 返回 HTTP ${res.status}${detail ? `：${detail}` : ""}`, windows: [] }
    }
    if (!res.body || typeof res.body !== "object" || Array.isArray(res.body)) {
      return { error: "OMP Pass 用量返回不是有效 JSON", windows: [] }
    }
    const out = usageFromBody(res.body)
    const user = firstOf(auth.accountId, auth.name, auth.email)
    if (user) out.user = user
    return out
  }

  return {
    config: async (cfg) => {
      cfg.provider ??= {}
      const p = (cfg.provider[PROVIDER] ??= {})
      p.name ??= NAME
      p.npm ??= NPM
      p.api ??= API_BASE
      p.models = { ...bootModels(), ...(p.models ?? {}) }
    },

    auth: {
      provider: PROVIDER,
      methods: [
        {
          type: "oauth",
          label: "Stencil 账号登录（OMP Pass）",
          async authorize(_inputs, { signal } = {}) {
            if (signal?.aborted) throw new Error("登录已取消")
            const { verifier, challenge } = pkcePair()
            const state = randomUUID()
            const server = await listenImpl()
            let redirectUri
            try {
              const address = server.address()
              if (!address || typeof address === "string" || !address.port) throw new Error("本地回调端口绑定失败")
              redirectUri = `http://127.0.0.1:${address.port}${CALLBACK_PATH}`
            } catch (error) {
              try {
                server.close()
              } catch {}
              throw error
            }
            const flow = new AbortController()
            const relayAbort = (source) => {
              if (!source) return
              if (source.aborted) flow.abort()
              else source.addEventListener?.("abort", () => flow.abort(), { once: true })
            }
            relayAbort(signal)
            const codePromise = waitForCallback(server, { state, timeoutMs: callbackTimeoutMs, signal: flow.signal })
            codePromise.catch(() => {})
            if (flow.signal.aborted) {
              try {
                server.close()
              } catch {}
              throw new Error("登录已取消")
            }
            const url = authorizeUrlFor(redirectUri, state, challenge)
            return {
              url,
              instructions:
                "在打开的 Stencil 登录页授权 OMP Pass。完成后会自动回到 Magpie；如果浏览器没有自动打开，请手动复制上面的链接到浏览器地址栏。",
              method: "auto",
              callback: async (_code, { signal: callbackSignal } = {}) => {
                relayAbort(callbackSignal)
                try {
                  const code = await codePromise
                  const tokens = await exchangeCode(code, {
                    redirectUri,
                    verifier,
                    fetchImpl,
                    signal: callbackSignal,
                    timeoutMs: requestTimeoutMs,
                  })
                  const info = await readUserinfo(tokens.access, { fetchImpl, timeoutMs: userinfoTimeoutMs })
                  return authResultFrom(info, tokens)
                } catch (error) {
                  return { type: "failed", error: error?.message || "OMP Pass 登录失败" }
                } finally {
                  try {
                    server.close()
                  } catch {}
                }
              },
            }
          },
        },
        {
          type: "api",
          label: "OMP Pass API Key",
          placeholder: "sk-omp-…",
        },
      ],

      async loader(getAuth) {
        const auth = record(await getAuth())
        if (auth.type === "oauth" && str(auth.access)) return { baseURL: API_BASE, apiKey: str(auth.access) }
        if (auth.type === "api" && str(auth.key)) return { baseURL: API_BASE, apiKey: str(auth.key) }
        return {}
      },

      async refresh(auth) {
        return await refreshAuth(auth, { fetchImpl, timeoutMs: requestTimeoutMs })
      },

      async usage(getAuth, _provider, options = {}) {
        const auth = record(await getAuth())
        const bearer = bearerOf(auth)
        if (!bearer) return { error: "未登录 OMP Pass", windows: [] }
        let res
        try {
          res = await requestJson(fetchImpl, USAGE_URL, {
            headers: { authorization: `Bearer ${bearer}`, accept: "application/json" },
            signal: options?.signal,
            timeoutMs: requestTimeoutMs,
          })
        } catch (error) {
          return { error: `OMP Pass 用量读取失败：${error?.message || "网络错误"}`, windows: [] }
        }
        return await usageFromResponse(auth, res)
      },
    },

    provider: {
      id: PROVIDER,
      async models(provider, { auth, signal } = {}) {
        const account = record(auth)
        const bearer = bearerOf(account)
        if (!bearer) return provider?.models ?? {}
        const headers = { authorization: `Bearer ${bearer}`, accept: "application/json" }
        const usagePromise =
          account.type === "api"
            ? requestJson(fetchImpl, USAGE_URL, { headers, signal, timeoutMs: requestTimeoutMs }).catch(() => null)
            : Promise.resolve(null)
        let res
        let launchGrant = false
        try {
          const [modelsRes, usageRes] = await Promise.all([
            requestJson(fetchImpl, MODELS_URL, { headers, signal, timeoutMs: requestTimeoutMs }),
            usagePromise,
          ])
          res = modelsRes
          if (usageRes?.ok) {
            const plan = record(record(usageRes.body).plan)
            launchGrant = plan.launchGrantActive === true
          }
        } catch {
          return provider?.models ?? {}
        }
        if (res.status === 401 || res.status === 403) {
          throw Object.assign(new Error(`Stencil 拒绝了 OMP Pass 凭证（HTTP ${res.status}），请重新登录`), { signIn: "expired" })
        }
        if (!res.ok) return provider?.models ?? {}
        const body = record(res.body)
        if (!Array.isArray(body.data) || body.data.some((model) => typeof model?.id !== "string" || !model.id.trim())) {
          return provider?.models ?? {}
        }
        let data = body.data
        if (account.type === "api" && launchGrant) data = data.filter((model) => str(model.poolTier) === "included")
        return modelsFromData(data)
      },
    },
  }
}

export const OmpPassPlugin = async () => createPlugin()

export const _internal = {
  PROVIDER,
  NAME,
  NPM,
  API_BASE,
  MODELS_URL,
  USAGE_URL,
  AUTHORIZE_URL,
  TOKEN_URL,
  USERINFO_URL,
  CLIENT_ID,
  SCOPE,
  ALSO,
  SNAPSHOT,
  createPlugin,
  pkcePair,
  authorizeUrlFor,
  rowOfModel,
  bootModels,
  modelsFromData,
  usageFromBody,
  exchangeCode,
  refreshAuth,
  readUserinfo,
  authResultFrom,
  listenLoopback,
  waitForCallback,
  requestJson,
}
