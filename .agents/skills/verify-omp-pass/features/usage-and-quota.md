# Usage and quota

用量卡把 Stencil `/v1/usage` 映射成套餐名与 5 小时/7 天窗口，并处理 Launch allowance、欠费、无套餐、耗尽、凭证失效与上游 5xx。

## Sub-features

- `usage-active` 活跃 Pro 套餐显示 5-hour 与 Weekly 已用百分比、剩余与重置时间。
- `usage-launch` `launchGrantActive` 时额外列出 `Launch allowance` 且 `display:"Active"`、`aside:true`。
- `usage-past-due` `plan.status:"past_due"` 在套餐名后显示 `(past due)`。
- `usage-none` `none`/`canceled` 显示 `No active omp pass` 且没有窗口。
- `usage-exhausted` 状态 `exhausted` 映射为 100%，零用量映射为 0%。
- `usage-expired` 用量接口 401/403 显示重新登录错误并标记失效。
- `usage-outage` 用量接口 5xx 保留旧读数且不标记登录失效。

## How to get to it (user POV)

- Magpie Providers → OMP Pass 的用量卡片。
- 终端运行 `magpie quota omp-pass`（人读）或 `magpie quota omp-pass --json`（脚本）。
- 网关 `GET /v1/magpie/quotas`（Magpie 缓存读数，刷新受 `pollAfter` 控制）。

## Driving it with control-omp-pass

Preconditions:

- 已 `launch "$RUN_ID"` 并 `source "/tmp/verify-omp-pass-$RUN_ID/env.sh"`；`doctor` 为 ready。
- 已登录 OAuth：`control-omp-pass scenario "$RUN_ID" active`，`control-omp-pass oauth-login "$RUN_ID" >/dev/null 2>&1`。

- **活跃 Pro 窗口。** 运行 `control-omp-pass scenario "$RUN_ID" active`，再 `magpie quota omp-pass --json > "$OMP_VERIFY_EVIDENCE/usage-active.json" 2>/dev/null`。`jq -c '.[0] | {provider,plan,user,windows: [.windows[] | {name,used,remaining,resetsAt}]}'` 显示 `provider:"omp-pass"`、`plan:"Pro"`、`user:"Mock User"`，`5-hour` 为 `used:12.5`/`remaining:87.5` 且 `resetsAt` 为 ISO 时间，`Weekly` 为 `used:50`/`remaining:50`。`magpie quota omp-pass > "$OMP_VERIFY_EVIDENCE/usage-active.txt" 2>/dev/null` 的人读行含 `omp-pass · Pro`、`5-hour`、`Weekly`。
- **Launch allowance。** 运行 `control-omp-pass scenario "$RUN_ID" launch`，`magpie quota omp-pass --json > "$OMP_VERIFY_EVIDENCE/usage-launch.json" 2>/dev/null`。`windows` 多出第三项 `{name:"Launch allowance", display:"Active", aside:true}`（`used:0`）。
- **欠费。** 运行 `control-omp-pass scenario "$RUN_ID" past_due`，`magpie quota omp-pass --json > "$OMP_VERIFY_EVIDENCE/usage-past-due.json" 2>/dev/null`。`.[0].plan` 为 `Pro (past due)`。
- **无套餐。** 运行 `control-omp-pass scenario "$RUN_ID" none`，`magpie quota omp-pass --json > "$OMP_VERIFY_EVIDENCE/usage-none.json" 2>/dev/null`。`.[0].plan` 为 `No active omp pass` 且 `windows` 是 `[]`；`control-omp-pass scenario "$RUN_ID" canceled` 结果相同。
- **耗尽与零用量。** 运行 `control-omp-pass scenario "$RUN_ID" exhausted`，`magpie quota omp-pass --json > "$OMP_VERIFY_EVIDENCE/usage-exhausted.json" 2>/dev/null`，两个窗口 `used:100`、`remaining:0`；再 `control-omp-pass scenario "$RUN_ID" zero`，输出 `used:0`、`remaining:100`。
- **凭证失效。** 运行 `control-omp-pass scenario "$RUN_ID" expired`，`magpie quota omp-pass --json > "$OMP_VERIFY_EVIDENCE/usage-expired.json" 2>/dev/null`。`.[0].error` 为 `Stencil 拒绝了 OMP Pass 登录凭证，请重新登录`，`windows` 为 `[]`；`magpie quota omp-pass > "$OMP_VERIFY_EVIDENCE/usage-expired.txt" 2>/dev/null` 含同一句中文错误。
- **5xx 不标失效。** 先 `control-omp-pass scenario "$RUN_ID" active` 并 `magpie quota omp-pass >/dev/null 2>&1` 留下成功读数；再 `control-omp-pass scenario "$RUN_ID" usage-outage`，运行 `control-omp-pass requests "$RUN_ID" > "$OMP_VERIFY_EVIDENCE/usage-outage-requests.jsonl"` 与 `magpie quota omp-pass > "$OMP_VERIFY_EVIDENCE/usage-outage.txt" 2>/dev/null || true`。上游日志有 `GET /v1/usage` `status:500`；`logins.json` 的 OMP Pass 记录没有 `lapsed`；`plugin-auth.json` 仍保留 `omp-pass` 凭证；人读输出不含 `重新登录`。
- **网关配额端点。** 运行 `control-omp-pass scenario "$RUN_ID" active`，重启网关以清掉旧缓存：`control-omp-pass serve-stop "$RUN_ID" >/dev/null 2>&1 || true; control-omp-pass serve-start "$RUN_ID"`，再 `curl -sS "http://$MAGPIE_ADDR/v1/magpie/quotas" > "$OMP_VERIFY_EVIDENCE/usage-gateway.json"`。`jq -c '.data[]? | select(.provider=="omp-pass") | {plan,windows:[.windows[]|{name,used}]}'` 显示 `Pro` 与 `5-hour` 12.5、`Weekly` 50。
- **取证。** 运行 `control-omp-pass requests "$RUN_ID" > "$OMP_VERIFY_EVIDENCE/usage-requests.jsonl"` 与 `magpie quota omp-pass --json > "$OMP_VERIFY_EVIDENCE/usage-final.json" 2>/dev/null || true`。

## Gotchas

- 网关 `/v1/magpie/quotas` 读 Magpie 缓存的配额，`pollAfter` 为 15 秒；切场景后要立刻看新读数用 `magpie quota omp-pass --json`，或在网关场景等缓存刷新。
- `past_due` 时套餐名是 `Pro (past due)`，窗口仍按 5 小时/7 天返回。
- `none`/`canceled` 不是错误：`error` 为空，`plan` 为 `No active omp pass`、`windows` 为空。
- `usage-outage`（5xx）与 `expired`（401/403）不同：5xx 不标失效，`logins.json` 不应出现 `lapsed`；只有 401/403 显示重新登录并标记账户失效。
- 上一场景若刚跑过 `expired`，`quota` 文本里可能带缓存错误；测 `usage-outage` 前先跑一次 `active` 留下成功读数。
- `magpie quota omp-pass --json` 在已登录 API Key 时 `user` 会显示脱敏 key（如 `API key …-key`），不是账号名。
