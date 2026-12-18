# Token renewal

OAuth 登录的 access token 临近过期时，Magpie 调用插件的 refresh 用 refresh token 换新 token 并轮换 refresh token；refresh 被上游以 401/403 或 `invalid_grant` 拒绝时标记账号需要重新登录；5xx 只报错，不标记失效也不丢凭证。

## Sub-features

- `refresh-rotate` 短期 access token 到期前触发 refresh，保存新的 access/refresh 与更晚的 expires。
- `refresh-rejected` refresh 被上游拒绝时把账号标记为 `lapsed`，提示重新登录。
- `refresh-outage` refresh 返回 5xx 时保留原凭证且不标记失效。

## How to get to it (user POV)

- 用户无需操作：使用 Stencil 账号登录后，Magpie 在 token 到期前自动调用 `POST https://auth.stencil.so/oauth/token`（`grant_type=refresh_token`）。
- 续期失败时 Magpie 的账号行显示登录失效并提示重新登录（`magpie plugin list` / `logins.json` 的 `lapsed`），用户重新执行 `magpie plugin login omp-pass oauth`。
- 排查时看 `$OMP_VERIFY_EVIDENCE/serve.log`（后台续期）和上游请求日志里的 `/oauth/token`。

## Driving it with control-omp-pass

Preconditions:

- 已 `launch "$RUN_ID"` 并 `source "/tmp/verify-omp-pass-$RUN_ID/env.sh"`；`doctor` 为 ready。
- 每次场景从登出开始：`magpie plugin logout omp-pass >/dev/null 2>&1 || true`，避免上一份 token 在登录瞬间被续期干扰。

- **正常轮换。** 运行 `control-omp-pass scenario "$RUN_ID" short-token`，`control-omp-pass oauth-login "$RUN_ID" > "$OMP_VERIFY_EVIDENCE/renew-login.txt" 2>&1`，把登录后的凭证存下：`jq -c '."omp-pass" | {access,refresh,expires}' "$XDG_CONFIG_HOME/magpie/plugin-auth.json" > "$OMP_VERIFY_EVIDENCE/renew-before.json"`。等 2.5 秒后运行 `magpie quota omp-pass --json > "$OMP_VERIFY_EVIDENCE/renew-quota.json" 2>/dev/null`，再存 `jq -c '."omp-pass" | {access,refresh,expires}' "$XDG_CONFIG_HOME/magpie/plugin-auth.json" > "$OMP_VERIFY_EVIDENCE/renew-after.json"`。`renew-after.json` 的 `access`、`refresh` 都不同于 `renew-before.json`，`expires` 至少晚约 1 小时；`control-omp-pass requests "$RUN_ID" > "$OMP_VERIFY_EVIDENCE/renew-requests.jsonl"` 里有最新一条 `POST /oauth/token`，body 含 `grant_type=refresh_token`、`status:200`；`renew-quota.json` 的 `.[0].plan` 仍为 `Pro`、窗口正常。
- **refresh 被拒。** 登出后运行 `control-omp-pass scenario "$RUN_ID" short-token-rejected`，`control-omp-pass oauth-login "$RUN_ID" >/dev/null 2>&1`，等 2.5 秒后运行 `magpie quota omp-pass --json > "$OMP_VERIFY_EVIDENCE/renew-rejected-quota.json" 2>/dev/null || true`。上游日志里最新 refresh 请求为 `status:401`，body 含 `error:"invalid_grant"` 对应的 `invalid_grant` 响应（mock 返回 401 + `invalid_grant`）；`jq -c '.[] | select(.agent=="plugin:omp-pass") | {user,lapsed}' "$XDG_CONFIG_HOME/magpie/logins.json" > "$OMP_VERIFY_EVIDENCE/renew-rejected-login.json"` 的 `lapsed` 为 `Mock User's OMP Pass sign-in has expired — sign in again`。
- **refresh 5xx 不标失效。** 登出后运行 `control-omp-pass scenario "$RUN_ID" short-token-outage`，`control-omp-pass oauth-login "$RUN_ID" >/dev/null 2>&1`，把当前凭证存到 `$OMP_VERIFY_EVIDENCE/renew-outage-before.json`；等 2.5 秒后运行 `magpie quota omp-pass --json > "$OMP_VERIFY_EVIDENCE/renew-outage-quota.json" 2>/dev/null || true`。上游日志最新 refresh 请求为 `status:500`；`logins.json` 里 `lapsed` 仍为 `null`；`plugin-auth.json` 仍保留 `omp-pass` 的 `access`/`refresh`（未被删除）；`renew-outage-quota.json` 仍给出可用窗口。
- **取证。** 运行 `control-omp-pass requests "$RUN_ID" > "$OMP_VERIFY_EVIDENCE/renew-requests.jsonl"` 与 `cp "$XDG_CONFIG_HOME/magpie/plugin-auth.json" "$OMP_VERIFY_EVIDENCE/renew-auth.json"`。

## Gotchas

- 不给 `short-token` 场景直接换新登录就断言续期会测不到：旧 token 会在下一次 `plugin login` 开始时才被续期，先 `logout` 再按配方顺序做。
- 续期由 Magpie 解析已存登录时触发（`magpie quota`、`magpie sync`、后台 gateway 都会触发）；`sleep 2.5` 后用 `magpie quota omp-pass --json` 主动触发最稳定。
- `short-token` 的 refresh 响应会返回 `refreshExpiresIn:3600`，所以一次轮换后 expires 明显变长并停止反复续期；不要断言 refresh 无限发生。
- 401/403 或 `invalid_grant` 才会让插件返回 `signIn:"expired"`；5xx 的 mock 返回 `error:"server_error"`，应只报错不写 `lapsed`。
- mock 不模拟 access token 本身过期，`refresh-rejected` 后 `quota` 仍可能读到数据；断言 `logins.json` 的 `lapsed` 与上游 401 refresh 记录，而不是等用量报错。
