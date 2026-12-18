# Install and config

安装本仓库插件后，Magpie 插件列表出现 OMP Pass 供应商行并带 14 个内置模型快照；插件直接加载仓库里的 `index.mjs`，未登录也能看到供应商和兜底模型。

## Sub-features

- `install-local` 把本仓库插件装进隔离 Magpie 配置。
- `plugin-row` `magpie plugin list` 显示 `omp-pass (OMP Pass, 14 models)` 与未登录提示。
- `fallback-snapshot` 未登录时插件配置带 14 个内置模型，作为上游读取失败时的兜底。
- `source-loaded` 隔离配置里的插件加载路径指向本仓库 `index.mjs`，改代码后重启插件宿主即生效。

## How to get to it (user POV)

- 用户在终端运行 `magpie plugin add github:CNife/magpie-omp-pass`；开发验证时运行 `magpie plugin add <本仓库路径>`（`control-omp-pass launch` 已代为执行）。
- 用户在 Magpie 的 Plugins/Providers 界面或 `magpie plugin list` 查看 OMP Pass 行。
- 用户在 Providers → OMP Pass 看到内置模型，或 CLI `magpie plugin list` 显示模型数。

## Driving it with control-omp-pass

Preconditions:

- 已 `launch "$RUN_ID"` 并 `source "/tmp/verify-omp-pass-$RUN_ID/env.sh"`。
- `control-omp-pass doctor "$RUN_ID"` 输出 `doctor: ready`。
- 尚未登录（`$XDG_CONFIG_HOME/magpie/plugin-auth.json` 里没有 `omp-pass`）。

- **确认插件已安装。** 运行 `magpie plugin list > "$OMP_VERIFY_EVIDENCE/install-list.txt" 2>&1`。退出码 `0`，stdout 含 `/home/cnife/Personal/magpie-omp-pass  on` 和 `omp-pass (OMP Pass, 14 models)  not signed in · magpie plugin login omp-pass`。
- **确认加载的是本仓库源码。** 运行 `jq -e --arg f "$OMP_VERIFY_REPO/index.mjs" '.plugins[]? | select(.files[]? == $f)' "$XDG_CONFIG_HOME/magpie/plugin-loaded.json" > "$OMP_VERIFY_EVIDENCE/install-loaded.json"`。退出码 `0`，输出含 `spec` 为仓库绝对路径与 `files` 含 `index.mjs`。
- **确认兜底快照。** 运行 `jq -c '.[] | select(.id=="omp-pass") | {models: (.models|length), ids: [.models[].id]}' "$XDG_CONFIG_HOME/magpie/plugin-providers.json" > "$OMP_VERIFY_EVIDENCE/install-provider.json"`。退出码 `0`，`models` 为 `14`，`ids` 含 `google/gemini-4-neon`、`deepseek/deepseek-v4.1-flash`、`openai/gpt-6.3-luna`，`signedIn` 为 `false`。
- **确认插件列表不把插件供应商混入普通供应商命令。** 运行 `magpie providers > "$OMP_VERIFY_EVIDENCE/install-providers-cmd.txt" 2>&1`。输出是普通供应商列表或 `no providers yet`，不含 `omp-pass`；插件供应商只从 `magpie plugin list` 与网关可见。

## Gotchas

- `magpie providers` 和 `magpie provider omp-pass` 不认识插件供应商，会报 `no provider "omp-pass"`；确认插件供应商用 `magpie plugin list`、`gateway /v1/models` 或 `magpie models`。
- 不能设置 `MAGPIE_NO_ACCOUNTS=1`：账号发现关闭时，已登录的插件账号不会进入 Magpie 的 provider 表，网关 `/v1/models` 会漏掉整个 `omp-pass/*`。
- 首次 `magpie plugin add` 若隔离配置里没有 Bun 运行时，会联网下载约 80MB 的 Bun；`control-omp-pass launch` 会先复制本机 `~/.config/magpie/runtimes`，网络不可用时可依赖这份复制。
- `magpie plugin add` 之后 `plugin-providers.json` 会在插件宿主首次列出供应商时写出；`doctor` 之前不要手改这些文件。
