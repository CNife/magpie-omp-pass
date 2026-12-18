# Sign in

用户通过 Stencil 账号 OAuth（本机回环 PKCE）或 OMP Pass API Key 登录，登录后 Magpie 保存凭证并显示账号名；登出会移除凭证，授权被拒或换取 token 失败时保持未登录并报错。

## Sub-features

- `oauth-pkce` 从授权链接到本机 callback 完成 PKCE 登录并保存 refresh token。
- `oauth-account` 登录后读取 userinfo，插件列表显示账号名，配置文件保存账号元数据。
- `api-key` 通过标准输入粘贴 `sk-omp-…` API Key 完成登录。
- `logout` 清除 OMP Pass 登录凭证。
- `oauth-denied` 上游授权页返回 `access_denied` 时登录失败且不保存凭证。
- `oauth-token-fail` 授权码换 token 失败时登录失败且不保存凭证。
- `userinfo-unavailable` userinfo 不可用仍能完成登录，仅缺少用户名信息。

## How to get to it (user POV)

- Magpie Providers → OMP Pass → Sign in（Stencil 账号登录）。
- Magpie Providers → OMP Pass → API Key，粘贴 `sk-omp-…`。
- 终端运行 `magpie plugin login omp-pass oauth`（或 `--no-open` 打印链接）和 `magpie plugin login omp-pass api`；登录后接口返回链接并自动打开浏览器；`magpie plugin logout omp-pass` 登出。
- 终端 `magpie plugin list` 查看 `signed in` / `not signed in` 状态。

## Driving it with control-omp-pass

Preconditions:

- 已 `launch "$RUN_ID"` 并 `source "/tmp/verify-omp-pass-$RUN_ID/env.sh"`；`doctor` 为 ready。
- 未登录；需要干净状态时先 `magpie plugin logout omp-pass >/dev/null 2>&1 || true`。

- **OAuth 登录（正常路径）。** 运行 `control-omp-pass scenario "$RUN_ID" active`，再运行 `control-omp-pass oauth-login "$RUN_ID" > "$OMP_VERIFY_EVIDENCE/signin-oauth.txt" 2>&1`。退出码 `0`；输出含 `authorize-url: https://auth.stencil.so/oauth/authorize?...client_id=omp...code_challenge_method=S256`、`callback: http://127.0.0.1:<port>/callback?code=...&state=...`、callback 页面含 `OMP Pass 登录完成`，最后 `✓ signed in to OMP Pass`。
- **检查登录状态与副作用。** 运行 `magpie plugin list > "$OMP_VERIFY_EVIDENCE/signin-list.txt" 2>&1` 和 `jq -c '."omp-pass" | {type,accountId,name,email,uid,access: (.access|type),refresh: (.refresh|type),expires}' "$XDG_CONFIG_HOME/magpie/plugin-auth.json" > "$OMP_VERIFY_EVIDENCE/signin-auth.json"`。插件行显示 `signed in as Mock User`；配置里 `type:"oauth"`、`accountId:"Mock User"`、`email:"mock@example.test"`、`uid:"user-mock-1"`，`access`/`refresh` 为字符串且 `expires` 是数字。
- **确认上游交互。** 运行 `control-omp-pass requests "$RUN_ID" > "$OMP_VERIFY_EVIDENCE/signin-requests.jsonl"`。请求记录含 `GET /oauth/authorize`（query 带 `client_id=omp`、`state`、`code_challenge`、`code_challenge_method:S256`）、`POST /oauth/token`（body 带 `grant_type=authorization_code` 与 `code_verifier`）、`GET /oauth/userinfo`（`auth:"present"`）。
- **API Key 登录。** 先 `magpie plugin logout omp-pass`，再运行 `printf 'sk-omp-mock-key\n' | magpie plugin login omp-pass api > "$OMP_VERIFY_EVIDENCE/signin-api.txt" 2>&1`。退出码 `0`，输出 `✓ signed in to OMP Pass`；`magpie plugin list` 显示 `signed in`；`plugin-auth.json` 的 `omp-pass` 为 `{"type":"api","key":"sk-omp-mock-key"}`。
- **登出。** 运行 `magpie plugin logout omp-pass > "$OMP_VERIFY_EVIDENCE/signin-logout.txt" 2>&1`。退出码 `0`，输出 `✓ signed out of OMP Pass`；`magpie plugin list` 显示 `not signed in · magpie plugin login omp-pass`；`plugin-auth.json` 里不再有 `omp-pass`。
- **拒绝授权。** 运行 `control-omp-pass scenario "$RUN_ID" oauth-denied`，再 `set +e; control-omp-pass oauth-login "$RUN_ID" > "$OMP_VERIFY_EVIDENCE/signin-denied.txt" 2>&1; echo $? > "$OMP_VERIFY_EVIDENCE/signin-denied.rc"; set -e`。退出码文件为 `1`；输出含 `callback: ...?error=access_denied`、callback 页面 `登录未完成：access_denied`、`magpie: the sign-in failed: OMP Pass 登录失败：access_denied`；之后 `magpie plugin list` 仍是 `not signed in`。
- **换 token 失败。** 运行 `control-omp-pass scenario "$RUN_ID" oauth-token-fail`，重复 `oauth-login` 并记录退出码；登录退出码非 `0`，输出含换 token 失败文本（`token exchange rejected`），仍未登录。
- **userinfo 不可用仍登录。** 运行 `control-omp-pass scenario "$RUN_ID" userinfo-down`，再运行 `control-omp-pass oauth-login "$RUN_ID" > "$OMP_VERIFY_EVIDENCE/signin-userinfo-down.txt" 2>&1`。退出码 `0`，输出 `✓ signed in`；`plugin-auth.json` 有 `type:"oauth"` 和 `access`/`refresh`，但没有 `name`/`email`；`magpie plugin list` 显示 `signed in`。

## Gotchas

- 非交互调用必须显式给方法名：`magpie plugin login omp-pass oauth --no-open` 或 `magpie plugin login omp-pass api`；省略方法会进入交互菜单并在 EOF 时失败。
- 登录后 `magpie plugin list` 可能先显示 14 个模型（配置兜底快照），直到下一次 `magpie sync` 或宿主重新列出；别拿它断言实时模型数。
- mock 的 token 记在进程内存里；重启 mock（或重新 `launch`）后旧 OAuth token 会变成 401，需要重新登录。
- `oauth-denied`/`oauth-token-fail` 后必须重新 `scenario active` 再测正常登录，否则场景残留导致后续登录继续失败。
- 不要把真实 Stencil 账号的 token 写进证据；验证实例只产生 `mock-access-*` / `mock-refresh-*`。
