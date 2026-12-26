---
name: brew-guide
description: Use when the user wants to manage coffee beans, brewing notes, equipment, brewing methods, or related brew-guide records through the brew-guide CLI, including adding beans from images, recording brewing parameters, managing equipment and recipes, matching roaster names, querying recent entries, and editing brew suggestions bound to a bean (brew-guide-fabianfork only).
---

# Brew Guide Skill

> **适用分支**：`brew-cli-for-bgf`，配套 App 为 [brew-guide-fabianfork](https://github.com/FabianActor/brew-guide-fabianfork)。本分支只从源码本地构建，不发布到 npm。`bean update` 的 `--suggestion-*` / `--suggestions-json` / `--clear brew-suggestions` 只对带 `brewSuggestions` 字段的 fabianfork 数据有效（上游 brew-guide 没有这个字段）；其余通用命令与 `master` 一致。

通过 `brew-guide` CLI 管理咖啡豆、冲煮记录、器具和冲煮方案。

前置条件：先 `brew-guide init` 配置 Supabase 凭证（**publishable / legacy anon key 就够，不要 service_role**——权限边界是表上的宽 RLS，不是这把 key），或用 `BREW_GUIDE_*` 环境变量。

## Core Principle

**NEVER create incomplete records.** 先收集足够信息，再写入。

**字段口径**：产地 / 产区 / 庄园 / 处理站 / 海拔 / 处理法 / 品种怎么拆，见 `references/bean-add.md` 的「1.5 字段拆分口径」，不要凭直觉把一整串地名塞进 `--origin`。

> 成分字段全都有 flag：`--origin --country --region --estate --processing-station --altitude --process --variety --batch --percentage`；拼配用可重复的 `--component "origin=…;region=…;process=…;percentage=33"`。详见 `bean-add.md` 拼配说明。

> 图片（`--image` / `--back-image`）按上游 App 的口径卡上限：**豆子图 ≤ 0.3 MB、冲煮记录图 ≤ 0.1 MB**（原始文件大小，对应 App 的 1024px / 1200px 以内）。CLI 不做压缩，超了直接报错，先把图缩小再传或用 App 上传；GIF 例外（App 原样存，CLI 只提醒不拦）。口径来源：上游 `brew-guide` 的 `src/lib/images/imagePolicy.ts`。

## 渐进式披露（重要）

复杂操作的完整规则放在 `references/` 下。执行前按需读取，不要凭记忆。

| 要做的事 | 先读 |
|---|---|
| `bean add` 新增咖啡豆 | `references/bean-add.md` |
| `bean update` 修改豆子内部绑定的萃取建议（`brewSuggestions`，仅 brew-guide-fabianfork） | `references/bean-update.md` |
| `note add` 新增冲煮记录 | `references/note-add.md` |
| `method add` 新增冲煮方案 | `references/method-add.md` |

其他命令（list / get / update / delete / consume / equipment add 等）规则简单，直接按下表使用即可。

## CLI 命令总览

### init

```bash
brew-guide init
```

交互式配置 Supabase 凭证。

### bean — 咖啡豆

| 子命令 | 用途 | 示例 |
|---|---|---|
| `bean add` | 新增（见 `references/bean-add.md`） | `brew-guide bean add --name "..." [--roaster "..."] [--origin "..."] [--process "..."] [--region ...] [--estate ...] [--processing-station ...] [--altitude ...] [--variety ...] [--batch ...] [--roast-level "浅度烘焙"] [--start-day 7] [--end-day 60] [--in-transit] [--is-frozen] [--price 88] [--image 本地文件] [--back-image 本地文件] [options] [--dry-run]`；**只有 `--name` 必填**（与 App 表单一致），其余留空即可；生豆整类被拒绝，见 `references/bean-add.md` §5；**生豆（`--bean-state green`、`--purchase-date`）暂不支持，会返回「暂不支持生豆系列操作，请至 APP 查看并操作」**；拼配加可重复的 `--component "origin=…;percentage=33"`（烘焙度不给就留空，不猜；`--start-day/--end-day` 不给时读 App 的赏味期设置：烘焙商配置 → 全局自定义 → 预设浅 7/60、中 10/60、深 14/90，且没有 `--roast-date` 时这组天数不生效；在途与冷冻互斥；生豆一律拒绝（「暂不支持生豆系列操作，请至 APP 查看并操作」） |
| `bean list` | 列出 | `brew-guide bean list [--limit N] [--roast-level "浅度烘焙"] [--bean-type filter] [--roaster "MAME"] [--region 古吉] [--process 日晒] [--variety 74158] [--country 埃塞俄比亚] [--batch "Lot 26"] [--has-remaining true] [--format json]`（产区/处理法/品种/产国/批次是包含匹配，`--region 古吉` 命中「古吉 罕贝拉」；产国字段空时 `--country` 回落到产地） |
| `bean get` | 详情 | `brew-guide bean get <id> [--with-images] [--format json]`（照片是内嵌 base64，默认换成 `[image 95 KB（已省略…）]` 占位；要原图加 `--with-images`） |
| `bean update` | 更新 | `brew-guide bean update <id> --remaining "..." [--origin "..."] [--region "..."] [--processing-station "..."] [--altitude "..."] [--process "..."] [--variety "..."] [--estate "..."] [--batch "..."] [--percentage 33] [--component-index 2] [--component "origin=…;percentage=50"] [--roast-date "YYYY-MM-DD"] [--start-day 30] [--end-day 60] [--clear price|flavor|image|altitude|region|...] [--in-transit|--no-in-transit] [--is-frozen|--no-frozen] [--image 本地文件] [--back-image 本地文件] [--suggestions-json '<JSON数组>' | --suggestion-add '<JSON对象>' | --suggestion-set '<JSON对象>' | --suggestion-remove <id\|序号>] [--clear brew-suggestions] [--dry-run]`（成分字段合并进 `--component-index` 指定的成分，默认第 1 个；`--component` 整组替换；`--clear <字段>` 把字段写成空值，可重复；**生豆相关参数一律拒绝**；`--suggestions-*` 改豆子内部绑定的萃取建议、只适用于 brew-guide-fabianfork，口径、顺序和互斥规则**必须先读 `references/bean-update.md`**；先用 `bean get <id> --format json` 看现有建议的 id 与顺序，再改）|
| `bean delete` | 软删除 | `brew-guide bean delete <id> [--dry-run]` |
| `bean consume` | 扣减余量 | `brew-guide bean consume <id> --amount 15 [--with-note] [--source quick-decrement] [--dry-run]`；请求量超过库存时余量归零并在 stderr 警告，`--with-note` 只记实际扣掉的量 |

### note — 冲煮记录

| 子命令 | 用途 | 示例 |
|---|---|---|
| `note add` | 新增（见 `references/note-add.md`） | `brew-guide note add [--bean-id "..."] [--method "..."] [--equipment "V60"] [--rating 4] [--notes "..."] [--source tag] [--total-time 150] [--water-temp 92] [--taste-body 4 --taste-acidity 4 --taste-sweetness 3 --taste-bitterness 2] [--image 本地文件] [legacy flat flags] [--dry-run]`（**没有必填项**，和 App 一致：豆子、手法都能不选；`--bean-id` 给了才校验存在性并写 `coffeeBeanInfo` 快照；`--equipment` 也会校验：内置 id 或 `equipment list` 里的 ID；`--rating`/`--taste-*` 只收 0–5，越界报错；`--water-temp` 收 `92` 或 `92°C`，统一写 `92°C`） |
| `note list` | 列出 | `brew-guide note list [--limit N] [--equipment V60] [--method 日式] [--bean-id "..."] [--min-rating 3.5] [--from 2026-01-01] [--to 2026-12-31] [--format json]`（日期含当天，`--from` 晚于 `--to` 直接报错） |
| `note get` | 详情 | `brew-guide note get <id> [--with-images] [--format json]`（图片同理，默认省略） |
| `note update` | 更新 | `brew-guide note update <id> --rating 4 --notes "..." [--equipment "V60"] [--total-time 150] [--source tag] [--ratio "1:15"] [--grind-size "..."] [--water-temp 92] [--coffee "15g"] [--water "225g"] [--taste-body 4] [--dry-run]`（`--rating` / `--taste-*` 0–5；taste / params 部分更新与现有值合并）|
| `note delete` | 软删除 | `brew-guide note delete <id> [--dry-run]` |

### equipment — 器具

| 子命令 | 用途 | 示例 |
|---|---|---|
| `equipment add` | 新增 | `brew-guide equipment add --name "V60" [--id "V60"] [--animation-type v60] [--has-valve] [--note "..."] [--force] [--dry-run]` |
| `equipment list` | 列出 | `brew-guide equipment list [--format json]` |
| `equipment get` | 详情 | `brew-guide equipment get <id> [--format json]` |
| `equipment update` | 更新 | `brew-guide equipment update <id> --name "..." --note "..." [--animation-type v60] [--has-valve true] [--dry-run]` |
| `equipment delete` | 软删除 | `brew-guide equipment delete <id> [--dry-run]` |

`--animation-type` 可选：`v60 / kalita / origami / orea / sinloy / clever / custom / espresso`（= App 的全部动画类型），默认 `custom`。

`--id` 撞上已有器具时会报错并停下（不会静默覆盖）；确认要替换原器具才加 `--force`。

### method — 冲煮方案

| 子命令 | 用途 | 示例 |
|---|---|---|
| `method add` | 新增（见 `references/method-add.md`） | `brew-guide method add --equipment-id "..." --name "..." [--coffee 15g --water 225g --temp "92°C"] [--stages-json '[{"label":"闷蒸","water":"30g","duration":30,"detail":"注入 30g 水"}]'] [--dry-run]`（每个阶段必须有 `label` 和 `detail`；`--equipment-id` 要在） |
| `method list` | 列出 | `brew-guide method list [--equipment-id "..."] [--format json]` |
| `method get` | 详情 | `brew-guide method get <id> [--format json]` |
| `method update` | 更新名称/参数 | `brew-guide method update <id> [--name "..."] [--coffee "15g"] [--water "225g"] [--ratio "1:15"] [--grind-size "..."] [--temp "92°C"] [--dry-run]` |
| `method delete` | **硬删除** | `brew-guide method delete <id> [--dry-run]` |

### roasters — 查烘焙商 / 管图标

```bash
brew-guide roasters [--format json]              # 等价于 roasters list
brew-guide roasters logo                         # 列已有图标的烘焙商
brew-guide roasters logo --name 良致              # 看这一家（有图标会报体积和更新时间）
brew-guide roasters logo --name 良致 --image ./logo.png
brew-guide roasters logo --name 良致 --clear      # 幂等：本来没图标就不写库
```

依赖库里的 `public.get_all_roasters()` 函数。项目里没建时命令会 **exit 1 并把建函数的 SQL 打到 stderr**，直接照抄进 Supabase SQL Editor 即可，不需要猜。

图标存在 `user_settings.data.appSettings.roasterConfigs[]`，写的时候沿用 App 的规则（`logoUpdatedAt = max(now, 旧值+1)` 当版本号）。上限跟 App 的压缩目标一致：**0.12 MB / 512px**，CLI 不压缩，超了直接报错。`--name` 会先跟现有烘焙商名单对一遍（写错名字图标永远不会显示），`--force` 可跳过；`--dry-run` 只读文件不联网。

### backup — 整库备份

```bash
brew-guide backup [--out "D:\backups\brew.json"] [--include-deleted false] [--format json]
```

导出 `coffee_beans` / `brewing_notes` / `custom_equipments` / `custom_methods` / `user_settings` 的原始行。默认带软删行，默认文件名 `brew-guide-backup-<timestamp>.json`。**改库前先跑一次**。

### update-check — 查看本地分支构建版本

```bash
brew-guide update-check [--format json]
```

本分支版本形如 `0.3.9-bgf.1`（`-bgf.N` 本地构建），`update-check` 不会联网查 npm、不写更新缓存，只返回当前本地版本：

```json
{"current":"<version>","latest":"<version>","upgradable":false,"source":"local"}
```

日常命令也不会自动查询 npm 或提示升级。要更新就拉取 `brew-cli-for-bgf` 分支后重新 `npm run build`。`BREW_GUIDE_NO_UPDATE_CHECK=1` 在本地构建上无作用（仅为上游正式版兼容保留）。

### 通用 flags

- `--dry-run`：预览即将执行的操作，不实际写入
- `--format json` / `--format table`：输出格式只有这两种，写错直接 exit 2；JSON 走 stdout 单行紧凑，警告与错误走 stderr，可直接管道给 `jq`。Windows 上输出被管道/重定向时，非 ASCII 字符会转成 `\uXXXX`（避免 GBK 控制台解码后破坏 JSON 结构），解析回来仍是原文，不用特殊处理。

退出码：`0` 成功 / `1` 运行时失败 / `2` 参数用法错误 / `64` 缺少或错误的配置 / `65` 网络请求失败。看到 `2` 先改参数，别重试。

优先用 `--dry-run` 展示，用户确认后再正式执行。

## 查询约定

在新增 bean 或 note 前，如果需要查重、补上下文、确认 ID，先查最近记录：

```bash
brew-guide bean list --format json --limit 20
brew-guide note list --format json --limit 20
brew-guide equipment list --format json
brew-guide method list --format json
brew-guide roasters --format json
```

## 删除操作注意

- `bean / note / equipment` 的 delete 为**软删除**
- `method` 的 delete 为**硬删除**
- 执行任何 delete 前务必先 `--dry-run` 确认目标 ID
