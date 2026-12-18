# OMP Pass 验证地图

本目录是 OMP Pass 插件用户可见行为的维护真源。驱动前先读索引，再按对应功能文件当配方用。

## 基线前置

- 已执行 `control-omp-pass launch "$RUN_ID"` 并 `source "/tmp/verify-omp-pass-$RUN_ID/env.sh"`。
- 每个配方先跑 `control-omp-pass doctor "$RUN_ID"`，要求输出 `doctor: ready`。
- 上游由本次运行的 mock Stencil 代理替换：`HTTPS_PROXY`、`NODE_EXTRA_CA_CERTS` 已指向 `/tmp/verify-omp-pass-$RUN_ID/`；不要连真实 `cloud.stencil.so` / `auth.stencil.so`。
- 隔离配置在 `$XDG_CONFIG_HOME/magpie`，证据目录在 `$OMP_VERIFY_EVIDENCE`（仓库下 `artifacts/verify-omp-pass/$RUN_ID/`）。
- 并发运行必须用不同 `RUN_ID`；不同实例的临时目录、端口、mock 状态互不相干。
- 不驱动不是 `launch` 启动的 Magpie，也不读写用户真实的 `~/.config/magpie`。

## 驱动约定

- 配方从基线状态开始，除非前置另有说明。
- 每条命令按字面执行；`$RUN_ID`、`$MAGPIE_ADDR`、`$OMP_VERIFY_EVIDENCE` 等来自 `env.sh`。
- 登录一律走真实命令：`magpie plugin login omp-pass ...`；OAuth 浏览器部分由 `control-omp-pass oauth-login "$RUN_ID"` 经本地代理模拟。
- 改 mock 场景用 `control-omp-pass scenario "$RUN_ID" <name>`；需要网关立即体现新模型/配额时按配方执行 `magpie sync` 或重启 `serve`。
- 收尾统一 `control-omp-pass cleanup "$RUN_ID"`；失败也先清理再重试。

## 取证与跳过上报

- 抓用户动作和结果状态，不只看最终屏。
- 证据含命令输出、HTTP 响应体、`plugin-auth.json` / `plugin-providers.json` / `logins.json` 状态，以及 `control-omp-pass requests "$RUN_ID"` 的上游请求记录。
- 每份产物带功能步骤名，写进 `$OMP_VERIFY_EVIDENCE/`。
- 达不到的路径上报尝试过的命令、场景与退出码；不得把别处验证过的入口报成已验证。

## 功能文件契约

每个功能文件以 H1 标题开头，接一段描述用户可见行为的文字，然后严格按顺序使用四个 H2。

1. `Sub-features`：短 ID 加一行行为说明。
2. `How to get to it (user POV)`：列出每个用户入口。
3. `Driving it with control-omp-pass`：以 `Preconditions:` 开头，用带标签的 bullet 把每个用户动作与确切命令、可观察结果配对。
4. `Gotchas`：会浪费或作废一次验证的陷阱。

## 功能

- [Install and config](./install-and-config.md) 覆盖本地安装、插件行、14 模型兜底快照与插件加载路径。
- [Release and version](./release-and-version.md) 覆盖 `package.json` 版本、`vX.Y.Z` tag、GitHub Release 与 Magpie 远程安装更新。
- [Sign in](./sign-in.md) 覆盖 OAuth PKCE 登录、API Key 登录、登出、拒绝授权、userinfo 不可用。
- [Models and routing](./models-and-routing.md) 覆盖实时模型列表、网关 `/v1/models`、三种客户端接口、首发额度 API Key 过滤、上游故障与凭证失效。
- [Usage and quota](./usage-and-quota.md) 覆盖 Pro 窗口、Launch allowance、past due、无套餐、耗尽、失效与 5xx。
- [Token renewal](./token-renewal.md) 覆盖 OAuth 短期 token 自动续期、refresh 被拒标记重登、refresh 5xx 不标记失效。
