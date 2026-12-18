import http from "node:http"
import https from "node:https"
import net from "node:net"
import fs from "node:fs"
import { createHash } from "node:crypto"

const [dir] = process.argv.slice(2)
if (!dir) {
  console.error("usage: mock-stencil.mjs <run-dir>")
  process.exit(2)
}

const statePath = `${dir}/state.json`
const logPath = `${dir}/requests.jsonl`
const cert = fs.readFileSync(`${dir}/srv.pem`)
const key = fs.readFileSync(`${dir}/srv.key`)

const readState = () => {
  try {
    return JSON.parse(fs.readFileSync(statePath, "utf8"))
  } catch {
    return {}
  }
}
const log = (entry) => fs.appendFileSync(logPath, JSON.stringify({ ...entry, at: new Date().toISOString() }) + "\n")

const accessTokens = new Set()
const refreshTokens = new Set()
const codes = new Map()
let serial = 0
const nextId = (prefix) => `${prefix}-${(++serial).toString(36)}-${Math.random().toString(36).slice(2, 8)}`

function defaultModels() {
  return [
    { id: "google/gemini-4-neon", name: "Gemini 4 Neon", poolTier: "launch", contextWindow: 1048576, capabilities: ["streaming", "tools", "vision", "reasoning"], listPrice: { input: 3, output: 15, cacheRead: 0.15, cacheWrite: 3 } },
    { id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", poolTier: "included", contextWindow: 1048576, capabilities: ["streaming", "tools", "vision", "reasoning"], listPrice: { input: 0.15, output: 0.6, cacheRead: 0.003, cacheWrite: 0 } },
    { id: "openai/gpt-6.3-astra", name: "GPT-6.3 Astra", poolTier: "featured", contextWindow: 1050000, capabilities: ["streaming", "tools", "vision", "reasoning", "audio"], listPrice: { input: 8, output: 40, cacheRead: 0.4, cacheWrite: 10 } },
  ]
}

const authOf = (req) => {
  const header = String(req.headers.authorization ?? "")
  return header.startsWith("Bearer ") ? header.slice(7).trim() : ""
}

const allowed = (req) => {
  const st = readState()
  if (st.mode === "expired" || st.mode === "forbidden") return false
  const token = authOf(req)
  if (!token) return false
  if (accessTokens.has(token)) return true
  return /^sk-omp-/.test(token)
}

const sendJson = (res, status, body, headers = {}) => {
  res.writeHead(status, { "content-type": "application/json", ...headers })
  res.end(JSON.stringify(body))
}

const api = https.createServer({ cert, key }, (req, res) => {
  const url = new URL(req.url ?? "/", `https://${req.headers.host ?? "cloud.stencil.so"}`)
  let raw = ""
  req.on("data", (chunk) => { raw += chunk })
  req.on("end", () => {
    const st = readState()
    const host = String(req.headers.host ?? "").split(":")[0]
    const entry = { host, method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body: raw.slice(0, 4000), auth: authOf(req) ? "present" : "none" }
    res.on("finish", () => log({ ...entry, status: res.statusCode }))
    const path = url.pathname

    if (path === "/oauth/authorize") {
      const state = url.searchParams.get("state") ?? ""
      const redirect = url.searchParams.get("redirect_uri") ?? ""
      if (url.searchParams.get("client_id") !== "omp" || url.searchParams.get("response_type") !== "code" || url.searchParams.get("code_challenge_method") !== "S256" || !url.searchParams.get("code_challenge")) {
        res.writeHead(400, { "content-type": "application/json" })
        res.end(JSON.stringify({ error: "invalid_request" }))
        return
      }
      if (st.oauthError) {
        res.writeHead(302, { location: `${redirect}?error=${encodeURIComponent(st.oauthError)}&state=${encodeURIComponent(state)}` })
        res.end()
        return
      }
      const code = nextId("code")
      codes.set(code, { challenge: url.searchParams.get("code_challenge"), redirect })
      res.writeHead(302, { location: `${redirect}?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}` })
      res.end()
      return
    }

    if (path === "/oauth/token") {
      const form = new URLSearchParams(raw)
      const grant = form.get("grant_type")
      if (st.oauthTokenError) {
        sendJson(res, 400, { error: "invalid_grant", error_description: String(st.oauthTokenError) })
        return
      }
      if (form.get("client_id") !== "omp") {
        sendJson(res, 400, { error: "invalid_client" })
        return
      }
      if (grant === "authorization_code") {
        const entry = codes.get(form.get("code") ?? "")
        if (!entry) {
          sendJson(res, 400, { error: "invalid_grant", error_description: "unknown code" })
          return
        }
        if (form.get("redirect_uri") !== entry.redirect) {
          sendJson(res, 400, { error: "invalid_grant", error_description: "redirect_uri mismatch" })
          return
        }
        const challenge = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url")
        if (challenge !== entry.challenge) {
          sendJson(res, 400, { error: "invalid_grant", error_description: "pkce mismatch" })
          return
        }
        codes.delete(form.get("code"))
        const access = nextId("mock-access")
        const refresh = nextId("mock-refresh")
        accessTokens.add(access)
        refreshTokens.add(refresh)
        sendJson(res, 200, { access_token: access, refresh_token: refresh, token_type: "Bearer", expires_in: Number(st.expiresIn ?? 3600) })
        return
      }
      if (grant === "refresh_token") {
        const refresh = form.get("refresh_token") ?? ""
        if (st.refreshError || !refreshTokens.has(refresh)) {
          const status = Number(st.refreshStatus ?? 401)
          const code = status >= 500 ? "server_error" : "invalid_grant"
          sendJson(res, status, { error: code, error_description: String(st.refreshError ?? "refresh rejected") })
          return
        }
        refreshTokens.delete(refresh)
        const access = nextId("mock-access")
        const nextRefresh = nextId("mock-refresh")
        accessTokens.add(access)
        refreshTokens.add(nextRefresh)
        sendJson(res, 200, { access_token: access, refresh_token: nextRefresh, token_type: "Bearer", expires_in: Number(st.refreshExpiresIn ?? st.expiresIn ?? 3600) })
        return
      }
      sendJson(res, 400, { error: "unsupported_grant_type" })
      return
    }

    if (path === "/oauth/userinfo") {
      if (st.userinfoStatus) {
        sendJson(res, st.userinfoStatus, { error: { message: "userinfo unavailable" } })
        return
      }
      if (!allowed(req)) {
        sendJson(res, 401, { error: "invalid_token" })
        return
      }
      sendJson(res, 200, { sub: "user-mock-1", email: "mock@example.test", name: "Mock User", preferred_username: "mockuser" })
      return
    }

    if (path === "/v1/usage") {
      if (st.usageStatus) {
        sendJson(res, st.usageStatus, { error: { message: `usage failure ${st.usageStatus}` } })
        return
      }
      if (!allowed(req)) {
        sendJson(res, st.mode === "forbidden" ? 403 : 401, { error: { message: "invalid token" } })
        return
      }
      sendJson(res, 200, {
        workspaceId: "wrk_mock",
        plan: { status: st.planStatus ?? "active", tier: "t2", name: st.planName ?? "Pro", interval: "3m", launchGrantActive: st.launchGrantActive === true, exempt: false, periodEnd: 1805331805 },
        windows: {
          rolling5h: { usedFraction: st.rolling5h ?? 0.125, resetsAt: 1797575151, state: st.rollingState ?? "ok" },
          weekly7d: { usedFraction: st.weekly7d ?? 0.5, resetsAt: 1798161951, state: st.weeklyState ?? "ok" },
        },
        resets: { available: 0, redeemable: 0, credits: [] },
        generatedAt: 1797560219400,
        pollAfter: 15,
      })
      return
    }

    if (path === "/v1/models") {
      if (st.modelsStatus) {
        sendJson(res, st.modelsStatus, { error: { message: `models failure ${st.modelsStatus}` } })
        return
      }
      if (!allowed(req)) {
        sendJson(res, st.mode === "forbidden" ? 403 : 401, { error: { message: "invalid token" } })
        return
      }
      const models = Array.isArray(st.models) ? st.models : defaultModels()
      sendJson(res, 200, { object: "list", data: models.map((m) => ({ ...m, owned_by: "mock", available: true })) })
      return
    }

    if (path === "/v1/chat/completions" && req.method === "POST") {
      if (!allowed(req)) {
        sendJson(res, 401, { error: { message: "invalid token" } })
        return
      }
      let body = {}
      try { body = JSON.parse(raw) } catch {}
      if (st.chatStatus) {
        sendJson(res, st.chatStatus, { error: { message: `chat failure ${st.chatStatus}` } })
        return
      }
      const model = body.model ?? "mock"
      if (body.stream) {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" })
        const chunk = { id: "chatcmpl-mock", object: "chat.completion.chunk", created: 1797560219, model, choices: [{ index: 0, delta: { role: "assistant", content: "mock reply" }, finish_reason: null }] }
        res.write(`data: ${JSON.stringify(chunk)}\n\n`)
        res.write(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`)
        res.write("data: [DONE]\n\n")
        res.end()
        return
      }
      sendJson(res, 200, { id: "chatcmpl-mock", object: "chat.completion", created: 1797560219, model, choices: [{ index: 0, message: { role: "assistant", content: "mock reply" }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } })
      return
    }

    if (path === "/v1/responses" && req.method === "POST") {
      if (!allowed(req)) {
        sendJson(res, 401, { error: { message: "invalid token" } })
        return
      }
      let body = {}
      try { body = JSON.parse(raw) } catch {}
      const model = body.model ?? "mock"
      const response = {
        id: "resp_mock",
        object: "response",
        created_at: 1797560219,
        status: "completed",
        model,
        output: [{ id: "msg_mock", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: "mock reply", annotations: [] }] }],
        usage: { input_tokens: 3, input_tokens_details: { cached_tokens: 0 }, output_tokens: 2, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 5 },
      }
      if (body.stream) {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" })
        res.write(`event: response.output_text.delta\ndata: ${JSON.stringify({ type: "response.output_text.delta", item_id: "msg_mock", output_index: 0, content_index: 0, delta: "mock reply" })}\n\n`)
        res.write(`event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response })}\n\n`)
        res.end()
        return
      }
      sendJson(res, 200, response)
      return
    }

    if (path === "/v1/messages" && req.method === "POST") {
      if (!allowed(req)) {
        sendJson(res, 401, { error: { message: "invalid token" } })
        return
      }
      let body = {}
      try { body = JSON.parse(raw) } catch {}
      const model = body.model ?? "mock"
      const message = { id: "msg_mock", type: "message", role: "assistant", model, content: [{ type: "text", text: "mock reply" }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 3, output_tokens: 2 } }
      if (body.stream) {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" })
        res.write(`event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { ...message, content: [], stop_reason: null, usage: { input_tokens: 3, output_tokens: 0 } } })}\n\n`)
        res.write(`event: content_block_start\ndata: ${JSON.stringify({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } })}\n\n`)
        res.write(`event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "mock reply" } })}\n\n`)
        res.write(`event: content_block_stop\ndata: ${JSON.stringify({ type: "content_block_stop", index: 0 })}\n\n`)
        res.write(`event: message_delta\ndata: ${JSON.stringify({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 2 } })}\n\n`)
        res.write(`event: message_stop\ndata: ${JSON.stringify({ type: "message_stop" })}\n\n`)
        res.end()
        return
      }
      sendJson(res, 200, message)
      return
    }

    sendJson(res, 404, { error: { message: "not found" } })
  })
})

api.listen(0, "127.0.0.1", () => {
  const apiPort = api.address().port
  const proxy = http.createServer((req, res) => sendJson(res, 404, { error: "proxy expects CONNECT" }))
  proxy.on("connect", (req, clientSocket, head) => {
    const target = String(req.url ?? "")
    const [host, portText] = target.split(":")
    const intercepted = host === "cloud.stencil.so" || host === "auth.stencil.so"
    log({ host: target, method: "CONNECT", path: intercepted ? "CONNECT(mock)" : "CONNECT(tunnel)" })
    const upstream = intercepted ? net.connect(apiPort, "127.0.0.1") : net.connect(Number(portText || 443), host)
    upstream.on("connect", () => {
      clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n")
      if (head?.length) upstream.write(head)
      upstream.pipe(clientSocket)
      clientSocket.pipe(upstream)
    })
    upstream.on("error", () => {
      try { clientSocket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n") } catch {}
      clientSocket.destroy()
    })
    clientSocket.on("error", () => upstream.destroy())
  })
  proxy.listen(0, "127.0.0.1", () => {
    const proxyPort = proxy.address().port
    fs.writeFileSync(`${dir}/ports.json`, JSON.stringify({ apiPort, proxyPort }))
    console.log(`mock-stencil: proxy=http://127.0.0.1:${proxyPort} api=https://127.0.0.1:${apiPort}`)
  })
  const stop = () => {
    try { proxy.close() } catch {}
    try { api.close() } catch {}
    process.exit(0)
  }
  process.on("SIGTERM", stop)
  process.on("SIGINT", stop)
})
