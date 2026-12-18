# Models and routing

登录后 Magpie 读取上游实时模型列表并通过网关提供 `omp-pass/<model>`；客户端可按 Chat Completions、Responses、Anthropic Messages 接入并拿到上游回复；API Key 在首月额度生效时只暴露 included 模型；上游故障保留旧列表，401/403 标记需要重新登录。

## Sub-features

- `live-models` 登录后实时 `/v1/models` 替换内置快照。
- `gateway-models` 网关 `/v1/models` 列出 `omp-pass/` 前缀模型。
- `gateway-chat` `/v1/chat/completions` 把请求转给上游并返回助手回复。
- `gateway-responses` `/v1/responses` 转发并返回 output_text。
- `gateway-messages` `/v1/messages` 接收 Anthropic 形状请求并返回 text 内容。
- `api-key-launch-filter` API Key 账号在 `launchGrantActive` 时只保留 `poolTier:"included"` 模型。
- `models-outage-keeps-list` 模型接口 5xx 时保留上一次成功列表且不标记失效。
- `expired-credentials` 模型接口 401/403 报“请重新登录”并标记失效。

## How to get to it (user POV)

- 在 Magpie 的 Providers → OMP Pass 刷新/查看模型；CLI 运行 `magpie plugin list`、`magpie models`、`magpie sync`。
- 在客户端把网关地址设为 `http://127.0.0.1:<MAGPIE_PORT>/v1`，模型选 `omp-pass/...`，调用 Chat Completions、Responses 或 Anthropic Messages。
- 在 `GET /v1/models` 查看网关当前模型目录。

## Driving it with control-omp-pass

Preconditions:

- 已 `launch "$RUN_ID"` 并 `source "/tmp/verify-omp-pass-$RUN_ID/env.sh"`；`doctor` 为 ready。
- `control-omp-pass scenario "$RUN_ID" active`。

- **登录并拉取实时模型。** 运行 `control-omp-pass oauth-login "$RUN_ID" > "$OMP_VERIFY_EVIDENCE/models-login.txt" 2>&1`，再运行 `magpie sync > "$OMP_VERIFY_EVIDENCE/models-sync.txt" 2>&1`。`sync` 退出码 `0`，输出含 `✓ model lists: omp-pass (3 · 11 fewer models)`；`magpie plugin list` 显示 `omp-pass (OMP Pass, 3 models)  signed in as Mock User`；`jq -c '.[] | select(.id=="omp-pass") | [.models[].id]' "$XDG_CONFIG_HOME/magpie/plugin-providers.json"` 为 `["google/gemini-4-neon","deepseek/deepseek-v4.1-flash","openai/gpt-6.3-astra"]`。
- **启动网关并看目录。** 运行 `control-omp-pass serve-stop "$RUN_ID" >/dev/null 2>&1 || true; control-omp-pass serve-start "$RUN_ID"`，再运行 `curl -sS "http://$MAGPIE_ADDR/v1/models" > "$OMP_VERIFY_EVIDENCE/models-gateway.json"`。`jq -c '[.data[]? | select(.id|startswith("omp-pass/")) | .id]' "$OMP_VERIFY_EVIDENCE/models-gateway.json"` 输出 `["omp-pass/google/gemini-4-neon","omp-pass/deepseek/deepseek-v4.1-flash","omp-pass/openai/gpt-6.3-astra"]`。
- **Chat Completions 转发。** 运行
  `curl -sS "http://$MAGPIE_ADDR/v1/chat/completions" -H 'content-type: application/json' -d '{"model":"omp-pass/deepseek/deepseek-v4.1-flash","messages":[{"role":"user","content":"ping"}]}' > "$OMP_VERIFY_EVIDENCE/models-chat.json"`。
  响应 `.model` 为 `omp-pass/deepseek/deepseek-v4.1-flash`，`.choices[0].message.content` 为 `mock reply`；上游请求日志里对应一条 `POST /v1/chat/completions`，`auth:"present"`、`status:200`、body 的 `model` 为 `deepseek/deepseek-v4.1-flash`（无 `omp-pass/` 前缀）。
- **Responses 转发。** 运行
  `curl -sS "http://$MAGPIE_ADDR/v1/responses" -H 'content-type: application/json' -d '{"model":"omp-pass/deepseek/deepseek-v4.1-flash","input":"ping"}' > "$OMP_VERIFY_EVIDENCE/models-responses.json"`。
  响应 `id` 为 `resp_mock`，`.output[0].content[0].text` 为 `mock reply`；上游日志含 `POST /v1/responses`、`auth:"present"`。
- **Anthropic Messages 入口。** 运行
  `curl -sS "http://$MAGPIE_ADDR/v1/messages" -H 'content-type: application/json' -d '{"model":"omp-pass/deepseek/deepseek-v4.1-flash","max_tokens":32,"messages":[{"role":"user","content":"ping"}]}' > "$OMP_VERIFY_EVIDENCE/models-messages.json"`。
  响应 `.type` 为 `message`，`.content[0].text` 为 `mock reply`；上游日志有带 `auth:"present"` 的 POST。
- **API Key 首月过滤。** 运行 `magpie plugin logout omp-pass >/dev/null`，`printf 'sk-omp-mock-key\n' | magpie plugin login omp-pass api`，`control-omp-pass scenario "$RUN_ID" launch`，再 `magpie sync > "$OMP_VERIFY_EVIDENCE/models-launch-sync.txt" 2>&1`。`sync` 输出含 `✓ model lists: omp-pass (1 · 13 fewer models)`；`magpie plugin list` 显示 `omp-pass (OMP Pass, 1 models)  signed in`；`plugin-providers.json` 里 `omp-pass.models` 只有 `deepseek/deepseek-v4.1-flash`。重启 `serve` 后网关 `omp-pass/*` 只剩 `omp-pass/deepseek/deepseek-v4.1-flash`。
- **上游模型列表故障。** 切回 3 模型：`magpie plugin logout omp-pass >/dev/null`，`control-omp-pass scenario "$RUN_ID" active`，`control-omp-pass oauth-login "$RUN_ID" >/dev/null 2>&1`，`magpie sync >/dev/null 2>&1`。然后 `control-omp-pass scenario "$RUN_ID" models-outage`，`magpie sync > "$OMP_VERIFY_EVIDENCE/models-outage-sync.txt" 2>&1`。`magpie plugin list` 仍显示 `3 models` 和 `signed in as Mock User`；上游请求日志有 `GET /v1/models` `status:500`，`logins.json` 无 `lapsed`。
- **凭证失效。** 运行 `control-omp-pass scenario "$RUN_ID" expired`，`magpie sync > "$OMP_VERIFY_EVIDENCE/models-expired-sync.txt" 2>&1 || true`，再 `magpie quota omp-pass --json > "$OMP_VERIFY_EVIDENCE/models-expired-quota.json" 2>/dev/null`。`sync` 输出或 `$OMP_VERIFY_EVIDENCE/serve.log` 含 `provider.models: Stencil 拒绝了 OMP Pass 凭证（HTTP 401），请重新登录`；`quota --json` 的 `.[0].error` 为 `Stencil 拒绝了 OMP Pass 登录凭证，请重新登录`，`windows` 为空。
- **取证。** 运行 `control-omp-pass requests "$RUN_ID" > "$OMP_VERIFY_EVIDENCE/models-requests.jsonl"` 和 `magpie plugin list > "$OMP_VERIFY_EVIDENCE/models-list.txt" 2>&1`。

## Gotchas

- 改登录态或场景后要先 `magpie sync`；网关对插件模型目录有短暂缓存，`/v1/models` 断言前重启 `serve` 或等 2 秒以上。
- `magpie plugin login` 刚结束后的 `magpie plugin list` 可能显示 14 个模型（配置快照），必须再 `magpie sync` 才反映实时 3 个模型。
- 上游 5xx 时如果之前成功列出过模型，Magpie 保留上一次的列表（不是回落到 14 个快照）；14 个兜底只出现在从未成功列出过的场景（例如刚 `plugin add` 未登录）。
- 上游聊天请求带 `stream:true`（即使客户端不带 stream），mock 已按 SSE 应答并由 Magpie 聚合回 JSON；断言客户端 JSON 即可。
- `magpie 0.1.6651` 里 `/v1/messages` 客户端入口会被转成上游 `/v1/chat/completions`；不要只按 README 的“按原协议转发”去断言上游路径，断言客户端响应与 `auth:"present"`。
- 上游 401/403 会保留模型列表但让用量/模型请求报“请重新登录”；`doctor` 在 `expired`/`forbidden` 场景下会把 401/403 视为预期配置，其他场景 401 会 FAIL。
- 不要设置 `MAGPIE_NO_ACCOUNTS=1`，否则网关模型表里完全没有 `omp-pass/*`。
