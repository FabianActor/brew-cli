# brew-cli-for-bgf

`brew-guide` 命令行在 **`brew-cli-for-bgf`** 分支上的本地构建版，配合 [brew-guide-fabianfork](https://github.com/FabianActor/brew-guide-fabianfork) 使用。

它沿用 [FabianActor/brew-cli](https://github.com/FabianActor/brew-cli) `master` 的直接读写 Supabase 的能力，并额外支持修改豆子内部绑定的**萃取建议**（`coffee_beans.data.brewSuggestions[]`）——这是 `brew-guide-fabianfork` 的字段，上游 brew-guide 没有。

> **这是源码分支，不是 npm 发布渠道。** 本分支只在本地构建使用，不发布到 npm；npm 上的 `@fabianactor/brew-cli` 来自 `master`，**不包含**本分支的萃取建议编辑功能。本分支已移除 npm 自动发布 workflow，`package.json` 也标记为 `private`，推 `v*` tag 不会发布任何包。

## 分支速览

| 项目 | 说明 |
| --- | --- |
| 分支 | `brew-cli-for-bgf` |
| 配套 App | [brew-guide-fabianfork](https://github.com/FabianActor/brew-guide-fabianfork)（只有它的 App 能呈现 `brewSuggestions`） |
| 上游基线 | `FabianActor/brew-cli` 的 `master`，当前基线版本 `v0.3.9` |
| 本分支版本 | `<上游基线版本>-bgf.<第几次分支修订>`，例如 `0.3.9-bgf.1`；以 `package.json` 为准 |
| 分发方式 | 仅本地源码构建：`npm link`，或直接运行 `node dist/main.js` |
| 持续集成 | [`.github/workflows/ci.yml`](.github/workflows/ci.yml)：推送本分支、PR、手动触发；只跑 typecheck / build / test |
| 变更记录 | [CHANGELOG.md](CHANGELOG.md) |

### 相对 `master` 的改动

- **`bean update` 可以改豆子内部的萃取建议**：新增 `--suggestion-add` / `--suggestion-set` / `--suggestion-remove`（可重复的增量修改）、`--suggestions-json`（整组替换）和 `--clear brew-suggestions`；也能和 `--notes`、`--price` 等普通字段在同一条命令里一起改。详见下方「改豆子的萃取建议」。
- **本地构建不提示 npm 升级**：`-bgf.N` 版本被 `update-check` 识别为本地构建，不会查询 npm registry，也不会提示安装不含 fork 功能的正式版。
- **分支化收口**：README、skills、开发说明和 CI 按本分支维护；不发布 npm，也不复用 `master` 的 npm 发布链。

其余通用命令（咖啡豆、冲煮记录、器具、冲煮方案、烘焙商、备份等）沿用 `master`。

## 安装（仅本地构建）

需要 Node.js >= 18。本分支不发布到 npm，从源码构建：

```bash
git clone --branch brew-cli-for-bgf https://github.com/FabianActor/brew-cli.git brew-cli-for-bgf
cd brew-cli-for-bgf
npm ci
npm run build
npm link
brew-guide --version
```

`npm link` 会把本仓库以包名 `@fabianactor/brew-cli` 链接到全局，并暴露 `brew-guide` 命令。**如果本机还装着 npm 上的 `@fabianactor/brew-cli`，同名命令会被本分支覆盖**；不用时在仓库目录执行 `npm unlink -g`（或 `npm unlink -g @fabianactor/brew-cli`），再按需重装正式版。

不想动全局环境，就直接用构建产物或源码：

```bash
node dist/main.js bean list
npm run dev -- bean list
```

更新本分支后重新构建即可生效：

```bash
git pull --ff-only
npm install          # 依赖有变动时执行
npm run build
```

## 配置

```bash
brew-guide init
```

- 依次输入 **Supabase URL** 和 **API key**。key 用 **publishable / legacy anon** 就够，不需要 service_role / secret；输入时不回显。
- User ID 不用填，默认固定为 `default_user`（App 同步用的标识）；真要换用环境变量 `BREW_GUIDE_USER_ID`。
- 配置写到 `~/.config/brew-guide/config.json`，可用 `BREW_GUIDE_CONFIG_PATH` 改位置；也可以用 `BREW_GUIDE_SUPABASE_URL` / `BREW_GUIDE_SUPABASE_KEY` 等环境变量。

为什么 publishable key 能用、什么时候要自己建函数：见 [docs/supabase.md](docs/supabase.md)。`roasters` 命令依赖数据库里的 `public.get_all_roasters()`，没建时命令会把建函数的 SQL 直接打印到 stderr，贴进 Supabase SQL Editor 跑一次即可。

## 常用命令速查

```bash
brew-guide bean list --limit 10
brew-guide bean get bean_xxx --format json          # 完整字段；照片默认省略，要原图加 --with-images
brew-guide bean update bean_xxx --notes "新豆单" --price 128
brew-guide bean update bean_xxx --image ./cover.jpg   # 封面图；--clear image 清除
brew-guide note add --bean-id bean_xxx --method "三段式" \
  --equipment V60 --rating 4.5 --notes "莓果，尾段偏甜" \
  --coffee 15g --water 225g --water-temp 92
brew-guide note list --limit 10
brew-guide equipment list
brew-guide method list
brew-guide roasters
brew-guide backup --out "D:\bk\brew.json"            # 批量改库前先备份
```

每个命令的完整参数用 `--help` 看，例如 `brew-guide bean update --help`。更细的操作说明见：

- [skills/brew-guide/SKILL.md](skills/brew-guide/SKILL.md)：面向 agent 的 CLI 用法总览
- [skills/brew-guide/references/](skills/brew-guide/references/)：`bean add`、`note add`、`method add`、`bean update` 的完整规则
- [upstream master 的 README](https://github.com/FabianActor/brew-cli/blob/master/README.md)：沿用的通用功能手册

几项通用约定：`bean add` 只有 `--name` 必填；生豆整体不支持，交给 App；`--format json` 输出单行紧凑 JSON（Windows 管道输出会把非 ASCII 转成 `\uXXXX`）；写入类命令可先加 `--dry-run` 预览且不写库。

## 改豆子的萃取建议

本分支的 `bean update` 可以在**一次读取、一次 compare-and-swap 写回**里修改豆子的 `brewSuggestions`，也可以同时改其他豆子字段。先看现有建议及其 `id`、顺序：

```bash
brew-guide bean get bean_xxx --format json
```

```bash
# 追加一条：不给 id 会自动生成 UUID；只有参数、没有步骤时可不写 stages
brew-guide bean update bean_xxx --suggestion-add '{"name":"日常手冲","params":{"coffee":"15g","ratio":"1:15","temp":"92","grindSize":"中细"}}'

# 按 id 整条替换已有建议（没写的字段不会保留，不是局部合并）
brew-guide bean update bean_xxx --suggestion-set '{"id":"<原 id>","name":"日常手冲（改）","params":{"coffee":"16g","ratio":"1:15","temp":"92","grindSize":"中细"}}'

# 按 id 或序号（从 1 起、按修改前的列表算）删一条；可重复
brew-guide bean update bean_xxx --suggestion-remove "<id>"
brew-guide bean update bean_xxx --suggestion-remove 2

# 整组替换 / 清空（也接受 --clear suggestions）
brew-guide bean update bean_xxx --suggestions-json @suggestions.json
brew-guide bean update bean_xxx --clear brew-suggestions

# 不连库先看会上报什么；增量在 suggestionOps 里，整组替换在 updates.brewSuggestions 里
brew-guide bean update bean_xxx --suggestion-add @suggestion.json --notes "新豆单" --dry-run --format json
```

要点：

- **顺序与原子性**：同一条命令可同时删、替换、追加，顺序固定为「删 → 替换 → 追加」；任何目标不存在、要追加的 `id` 已存在、JSON 或字段不合法，整条命令失败且不写库。
- **整组与增量互斥**：`--suggestions-json` / `--clear brew-suggestions` 不能和 `--suggestion-add` / `--suggestion-set` / `--suggestion-remove` 同时用。
- **并发保护**：建议和普通字段在同一次 `updated_at` compare-and-swap 写回里；期间 App 又改了这颗豆子会报记录已过期，不覆盖。
- **字段口径**：常规建议写齐 `params.coffee` / `ratio` / `temp` / `grindSize` 四个变量即可，App 按 `coffee × ratio` 推算总水量（意式有 `liquidWeight` 时优先）；`params.water` 只是可选兜底，CLI 不会自动补写。`stages[].water` 是**这一步新注入的水量**（`wait` 步骤为空），`pourType` 缺省 `circle`；`label` / `detail` 去空白，`duration` 可选、非负秒数；`equipment` 可给器具 id 或名称。
- JSON 长得难写在 Windows shell 里折腾时，可写到文件用 `@文件路径` 传入（UTF-8，可带 BOM）。只支持熟豆。

完整字段表、归一化细节、顺序与错误示例、agent 执行流程见 [skills/brew-guide/references/bean-update.md](skills/brew-guide/references/bean-update.md)。

## 更新检查

```bash
brew-guide update-check
brew-guide update-check --format json
```

本分支版本以 `-bgf.N` 结尾，属于本地构建：日常命令**不会**自动查询 npm，也不会写更新缓存；手动运行 `update-check` 直接返回本地状态，不联网、不写缓存：

```json
{"current":"0.3.9-bgf.1","latest":"0.3.9-bgf.1","upgradable":false,"source":"local"}
```

要升级就用 `git pull` 更新分支后重新构建。`master` 正式版的 npm 更新检查逻辑仍留在源码中用于上游兼容，但本分支的 `-bgf.N` 版本不会走到那里。

## 开发与发版

```bash
npm run dev -- bean list      # 直接跑源码
npm run typecheck             # tsc --noEmit
npm test                      # typecheck + node --test
npm run build                 # tsup → dist/main.js
```

改完 skill 文档记得同步：`npx skills add ./skills/brew-guide -y -g`。

本分支发版只做本地记录：

1. 更新 `package.json` 和 `package-lock.json` 的版本号为 `<上游基线版本>-bgf.<N>`。
2. 在 [CHANGELOG.md](CHANGELOG.md) 增加对应版本的条目，写清楚旧行为。
3. 本地 commit，并打本地 tag，如 `git tag v0.3.9-bgf.1`；tag 只是源码版本的标识。

没有 npm 发布步骤，也不需要推送 tag 来触发发布。分支协作约定见 [AGENTS.md](AGENTS.md)。

## 许可与归属

MIT。本仓库是 [swiftwind0405/brew-guide-cli](https://github.com/swiftwind0405/brew-guide-cli) 的 fork，现由 FabianActor 维护；上游版权归原作者，改动部分的归属见 [NOTICE](NOTICE)，具体改动见 `git log` 与 [CHANGELOG.md](CHANGELOG.md)。
