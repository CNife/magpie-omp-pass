---
name: verify-omp-pass
description: 验证 magpie-omp-pass（OMP Pass provider 插件）在真实 Magpie 里的用户路径：安装与模型快照、OAuth PKCE / API Key 登录、模型列表与网关请求、用量窗口卡片、token 续期。用于改动 index.mjs 后要做端到端自证、或需要复现登录/配额/模型列表问题时。
---

# 验证 OMP Pass 插件

OMP Pass 是 Magpie 的 provider 插件（`index.mjs` 导出 `OmpPassPlugin`），用户只在 Magpie 里碰到它：`magpie plugin add/login/list/logout`、`magpie quota`、以及网关 `/v1/models`、`/v1/chat/completions`、`/v1/responses`、`/v1/messages`、`/v1/magpie/quotas`。

真实上游 `cloud.stencil.so` / `auth.stencil.so` 是生产边界，验证用本技能自带的本地 HTTPS mock + 代理替换它，其余主机照常透传；Magpie 本身、插件加载、CLI、网关都是真实进程。

## Launch

前置工具：`magpie` CLI（当前实测 0.1.6651）、`bun`、`openssl`、`curl`、`jq`。

```sh
export REPO="$PWD"
export RUN_ID="$(date +%Y%m%d-%H%M%S)-$$"
export PATH="$REPO/.agents/skills/verify-omp-pass/scripts:$PATH"
control-omp-pass launch "$RUN_ID"
source "/tmp/verify-omp-pass-$RUN_ID/env.sh"
control-omp-pass doctor "$RUN_ID"
```

`launch` 做这些事，全部隔离在 `/tmp/verify-omp-pass-$RUN_ID/`：

- 建独立 `HOME`、`XDG_CONFIG_HOME`、`XDG_CACHE_HOME`，绝不碰 `~/.config/magpie`。
- 用 `openssl` 生成只对 `cloud.stencil.so`、`auth.stencil.so` 有效的本地 CA 与服务端证书。
- 启动 `scripts/mock-stencil.mjs`：HTTPS mock 上游 + HTTP CONNECT 代理；只拦截这两个域名，其他 CONNECT 原样透传。
- 写 `env.sh`：导出隔离目录、`NODE_EXTRA_CA_CERTS`、`HTTPS_PROXY`、`NO_PROXY=127.0.0.1,localhost`、`MAGPIE_ADDR=127.0.0.1:<随机端口>`、`OMP_VERIFY_EVIDENCE`，并 `unset MAGPIE_NO_ACCOUNTS`（关掉账号发现会隐藏插件账号，导致插件 provider 不出现在网关模型表里）。
- 若 `~/.config/magpie/runtimes` 存在就复制进隔离配置，免去重新下载 Bun。
- 在隔离配置里执行 `magpie plugin add "$REPO"`，本地源码直接生效。

就绪标准：`launch` 打印 `launched run <RUN_ID>` 和 `source /tmp/verify-omp-pass-$RUN_ID/env.sh`；`doctor` 输出 `doctor: ready` 并退出 0。短命 CLI（`plugin login`、`quota` 等）每次自己起一个隔离的插件宿主；需要网关时用 `control-omp-pass serve-start "$RUN_ID"`，它等 `magpie healthcheck` 通过才返回。

收尾（失败也执行）：

```sh
control-omp-pass cleanup "$RUN_ID"
```

## Doctor

```sh
control-omp-pass doctor "$RUN_ID"
```

只读检查，回答「这个实例值得驱动吗」：mock 进程与 TLS/代理探测、隔离 `HOME`/`XDG_CONFIG_HOME` 是否在本次 `/tmp` 目录、`magpie plugin list` 里 `omp-pass` 是否安装且 on、`plugin-loaded.json` 是否指向本仓库 `index.mjs`、网关 PID 与健康状态是否属于本次运行（不会误认用户自己的 Magpie）、已存登录凭证是否被 mock 接受（或在 `expired`/`forbidden` 场景下按预期拒绝）。任何一条 FAIL 都先修实例再加新场景；退出码非 0 表示不可驱动。

## Drive

所有命令先 `source "/tmp/verify-omp-pass-$RUN_ID/env.sh"`。常用把手：

- 登录：`magpie plugin login omp-pass oauth --no-open` + `control-omp-pass oauth-login "$RUN_ID"`（模拟浏览器走完 authorize → loopback callback）；API Key：`printf 'sk-omp-mock-key\n' | magpie plugin login omp-pass api`；登出：`magpie plugin logout omp-pass`。
- 场景切换（改 mock 状态，不改 Magpie 状态）：`control-omp-pass scenario "$RUN_ID" <active|launch|past_due|none|canceled|exhausted|zero|expired|forbidden|usage-outage|models-outage|chat-outage|oauth-denied|oauth-token-fail|userinfo-down|refresh-rejected|refresh-outage|short-token|short-token-rejected|short-token-outage>`；任意键用 `control-omp-pass state "$RUN_ID" key=value` 合并。场景立即影响后续上游请求；需要让网关的模型/配额缓存重读时，按功能文件里的步骤执行 `magpie sync` 或 `control-omp-pass serve-stop "$RUN_ID" && control-omp-pass serve-start "$RUN_ID"`。
- 网关：`control-omp-pass serve-start "$RUN_ID"`，然后 `http://$MAGPIE_ADDR/...`；停止用 `control-omp-pass serve-stop "$RUN_ID"`。
- 上游观察：`control-omp-pass requests "$RUN_ID"` 打印 mock 收到的请求（方法、路径、query、body 前 4KB、是否带 Authorization）。
- Magpie 侧观察：`magpie plugin list`、`magpie quota omp-pass [--json]`、`magpie sync`、网关 HTTP 响应、`$XDG_CONFIG_HOME/magpie/plugin-auth.json`、`plugin-providers.json`、`logins.json`、`$OMP_VERIFY_EVIDENCE/serve.log`。

功能级配方见 [features/README.md](./features/README.md)。

## Evidence

证据目录由 `launch` 导出为 `$OMP_VERIFY_EVIDENCE` = `artifacts/verify-omp-pass/<RUN_ID>/`。清理只删 `/tmp` 实例，不动这里。

## Release

版本与发版规则见仓库 `AGENTS.md`。发版后按 [features/release-and-version.md](./features/release-and-version.md) 核对 `package.json` 版本、`vX.Y.Z` tag、GitHub Release 与远端 `main` 提交；插件页面展示日期优先取最新 Release，其次最新 tag。

取证标准：

- 走真实用户路径：Magpie CLI、网关 HTTP、真实插件宿主；不要 `import { _internal }`，不要替换 `fetchImpl`，不要直接改 `plugin-auth.json` 或 `plugin-providers.json` 伪造状态。
- 外部系统只在生产边界用 mock：`cloud.stencil.so` 与 `auth.stencil.so` 被本机 mock 替换，其他域名隧道透传。
- 动作和结果都留：命令与退出码/human 输出、响应体、场景名、以及状态文件或上游请求日志里的副作用。
- 每份产物文件名带功能 ID/步骤名；例如：

```sh
magpie plugin list > "$OMP_VERIFY_EVIDENCE/plugin-list.txt" 2>&1
magpie quota omp-pass --json > "$OMP_VERIFY_EVIDENCE/quota.json" 2>&1
curl -sS "http://$MAGPIE_ADDR/v1/models" > "$OMP_VERIFY_EVIDENCE/gateway-models.json"
control-omp-pass requests "$RUN_ID" > "$OMP_VERIFY_EVIDENCE/requests.jsonl"
cp "$XDG_CONFIG_HOME/magpie/plugin-auth.json" "$OMP_VERIFY_EVIDENCE/plugin-auth.json"
```

- 证据只含 mock 地址与 `sk-omp-mock-*`、`mock-access-*` 这类假凭证；不要把真实 `~/.config/magpie` 内容拷进证据。

## Cleanup

```sh
control-omp-pass cleanup "$RUN_ID"
```

只停本次记录的 PID（`serve.pid`、`mock.pid`），先 TERM 后必要时 KILL；不按进程名杀别的 Magpie。删除 `/tmp/verify-omp-pass-$RUN_ID`，创建并保留证据目录 `artifacts/verify-omp-pass/$RUN_ID/`。清理后确认证据文件仍在；若某次尝试失败也要先 cleanup 再重试，避免残留端口和进程。

## Helpers

脚本都在 `.agents/skills/verify-omp-pass/scripts/`，可执行，上面示例已把该目录加入 `PATH`：

- `control-omp-pass launch <run-id>`：创建隔离实例、证书、mock 代理，安装本仓库插件，写 `/tmp/verify-omp-pass-<run-id>/env.sh`。
- `control-omp-pass doctor <run-id>`：只读就绪检查。
- `control-omp-pass serve-start|serve-stop <run-id>`：启动/停止本次实例的 `magpie serve`（日志写 `$OMP_VERIFY_EVIDENCE/serve.log`）。
- `control-omp-pass oauth-login <run-id>`：启动 `magpie plugin login omp-pass oauth --no-open`，读取打印的授权链接，用 `curl --proxy --cacert` 经 mock 跑完 authorize → 302 callback → loopback callback，并等待登录命令退出；失败时以登录命令退出码退出并打印输出。
- `control-omp-pass scenario <run-id> <name>`：写 mock 场景（`active`、`launch`、`past_due`、`none`、`canceled`、`exhausted`、`zero`、`expired`、`forbidden`、`usage-outage`、`models-outage`、`chat-outage`、`oauth-denied`、`oauth-token-fail`、`userinfo-down`、`refresh-rejected`、`refresh-outage`、`short-token`、`short-token-rejected`、`short-token-outage`）。
- `control-omp-pass state <run-id> [k=v…]`：查看或合并 mock 状态 JSON；值可写数字、布尔或 JSON。
- `control-omp-pass requests <run-id> [lines]`：打印 mock 请求日志。
- `control-omp-pass cleanup <run-id>`：停进程、删临时目录、保留证据。
- `scripts/mock-stencil.mjs`：由 `launch` 调用的 mock 上游与 CONNECT 代理，一般不用手动运行。
