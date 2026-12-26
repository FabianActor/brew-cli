# 更新日志

本文件记录 `brew-cli-for-bgf` 的变更。`0.3.9-bgf.N` 是本分支在 `@fabianactor/brew-cli`（`master`）上游基线之上的本地修订，只从源码本地构建、**不发布到 npm**；不带 `-bgf` 后缀的条目是继承的 `master` 发布历史（0.2.0 之前的版本属于上游 [swiftwind0405/brew-guide-cli](https://github.com/swiftwind0405/brew-guide-cli)，完整历史见各自仓库）。

版本号形式为 `<上游基线版本>-bgf.<第几次分支修订>`，分类参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

**更新本分支**：`git pull` 后 `npm run build`（依赖有变动时先 `npm install`）
**回滚本分支**：切回旧的 commit 或本地 tag 后重新 `npm run build`
**查当前版本**：`brew-guide --version`

> 本分支不发布到 npm，没有 `npm install -g @fabianactor/brew-cli@latest` 这类升级命令；npm 上的包来自 `master`。发版只更新版本号与 CHANGELOG、本地 commit 并打本地 tag `v<版本号>`，见 [README](README.md#开发与发版)。

每条都写了**旧行为是什么**——只看「已修复」判断不了自己的数据有没有受影响。破坏性变更单列一段，升级前扫一眼就够。

> `0.2.0` 当时是手动发布的一次性引导，没有打 tag，所以它的对比链接指向 npm 页面；`0.2.1` 起每个版本都有 `v*` tag。

---

## [0.3.9-bgf.1] - 2026-12-26

### 变更

- **合入上游 v0.3.9：以 `-` 开头的记录 ID 可以正常操作了**：基线从 `0.3.8` 升到 `0.3.9`，继承上游「`-` 开头的 ID 不再被当成命令行参数」的修复，覆盖 `bean get/update/delete/consume` 以及 `equipment`/`method`/`note` 的 `get/update/delete`。本分支的萃取建议参数（`--suggestion-add/set/remove`、`--suggestions-json`、`--clear brew-suggestions`）、本地构建 `update-check` 短路、已移除的 npm 发布 workflow 与分支文档都保持不变。版本号随基线改为 `0.3.9-bgf.1`。**旧行为**：`0.3.8-bgf.1` 基于上游 `0.3.8`，以 `-` 开头的豆子 ID 在 CLI 里会被当成参数，无法查询、修改、删除或扣库存。

## [0.3.9] - 2026-12-26

### 修复

- **以 `-` 开头的记录 ID 不再被当成命令行参数**。App 用 nanoid 生成豆子 ID，字符集里有 `-`，首字符也可能就是 `-`（例如 `-jn-JfweI4bSpE_bH0__4`）；旧版里 `bean get`、`bean update`、`bean delete`、`bean consume` 以及 `equipment`、`method`、`note` 的 `get/update/delete` 都会把这种 ID 拆成一串不认识的 flag。现在这些命令会在真正解析前把以 `-` 开头的 ID 挪到 `--` 后面，位置和值都保持不变，普通 ID 的调用不受影响。**旧行为**：App 里正常存着的这种豆子，CLI 只能列出来，拿它的 ID 去查、改、删或扣库存都报参数错误；数据本身没有问题。`--help` / `-h` 仍按帮助处理。

## [0.3.8-bgf.1] - 2026-12-26

### 新增

- **`bean update` 可以修改豆子内部绑定的萃取建议（`brewSuggestions`）了**：本 fork 的 brew-guide 把烘焙商的萃取建议按豆子存在 `coffee_beans.data.brewSuggestions[]` 里（每条 `{ id, name?, equipment?, params{coffee?, ratio?, temp?, grindSize?, water?, extractionTime?, liquidWeight?}, stages? }`）。以前 CLI 只能改豆子本身的字段，动建议得回 App 或手改库。现在 `bean update <id>` 多了四种改法：`--suggestion-add '<JSON对象>'` 追加一条（可重复，不给 `id` 自动生成 UUID）；`--suggestion-set '<JSON对象>'` 按 `id` 整条替换已有建议（必须带原 `id`，没被替换的字段不会保留）；`--suggestion-remove <id|序号>` 删一条（可重复，序号从 1 起、按**修改前**的列表算）；`--suggestions-json '<JSON数组>'` 整组替换（`[]` 或 `--clear brew-suggestions` 清空）。同一条命令里先删、再替换、最后追加，并且可以同时改 `--notes`、`--price` 等普通字段——建议和其它字段在同一次读取、同一次 compare-and-swap 写回里完成，不会多一个覆盖窗口；任何一条目标找不到或要追加的 `id` 已存在都会让整条命令失败、什么都不写。JSON 可直接内联，也可写成 `@文件路径`（长 JSON 在 Windows shell 里更省事）；字段归一化口径基本对齐 App 的 `createSuggestionFromMethod`：`params` 的文本字段去空白、空串省略，`temp` 等可给数字，`extractionTime` 是正数秒数，`liquidWeight` 统一写成 `36g`（常规建议写 `coffee` / `ratio` / `temp` / `grindSize` 四个变量即可，App 会按 `coffee × ratio` 推算总水量，意式有 `liquidWeight` 时优先；`params.water` 只是可选兜底，四变量齐全时不用写，CLI 只保留调用方显式给的值、不会自动补写）；`stages[].water` 是「这一步新注入的水量」（`wait` 步骤清空），`pourType` 缺省 `circle`，`label`/`detail` 去空白。整组替换 / `--clear brew-suggestions` 与增量参数互斥。`--dry-run --format json` 不连库：增量参数显示为 `suggestionOps`（解析好的删/替换/追加动作），整组替换显示在 `updates.brewSuggestions`。想先看现有建议和它们的 `id`，用 `brew-guide bean get <豆子id> --format json`。**旧行为**：`bean update` 完全不认识 `brewSuggestions`，也没有上面这些参数；写建议只能回 App 编辑或直接改数据库。

### 变更

- **README 重写为分支文档**：以 `brew-cli-for-bgf` 为主角，先说明分支定位、配套 App、上游基线、版本规则与仅本地分发，再列相对 `master` 的改动、本地构建/更新、常用命令速查、萃取建议入口、更新检查、开发与许可；不再是一份上游完整手册加几段分支提示。**旧行为**：README 沿用上游的长篇手册结构，分支说明只以顶部提示和局部补丁出现。
- **包元数据、CLI 帮助、CI 与说明文档按分支对齐**：`package.json` 标记 `private: true`、移除 `prepublishOnly`，description 与 keywords 标明 `brew-guide-fabianfork` / `brewSuggestions` 本地构建；`brew-guide --help` 与 `update-check --help` 改为本地分支口径，`update-check` 本地提示改为更新分支后 `npm run build`；CI 的 push 触发分支改为 `brew-cli-for-bgf`；`AGENTS.md`、`skills/brew-guide/SKILL.md`、`skills/brew-guide/references/bean-update.md`、`docs/supabase.md` 与源码注释统一配套 App 名为 `brew-guide-fabianfork`，skill 的 `update-check` 段落改为本地构建语义；版本号定为 `0.3.8-bgf.1`。**旧行为**：包元数据没有 `private` 且仍带发布前钩子，CLI 帮助仍以上游 brew-guide 和 npm 检查为主语，CI 的 push 只监听 `master`，skill 仍提示 npm 版本更新，部分说明仍写旧 App 名 `brew-guide-fabian`。
- **本地构建不再提示去 npm 升级**：`0.3.8-bgf.1` 这类 `-bgf.N` 版本只从源码构建、不发布到 npm。以前更新检查拿它和 npm 上的正式版比大小，会把同核心的 `0.3.8` 当成更新，在 stderr 提示 `npm install -g @fabianactor/brew-cli@latest`（装回来的是不含本分支功能的上游包），`update-check` 也会报可升级。现在 `-bgf.N` 版本不跑自动更新检查（不查 registry、不写缓存），手动 `update-check` 直接说明这是本地构建并返回 `source: "local"`、`upgradable: false`，不联网；正式版的更新检查不变。**旧行为**：每条命令都可能按 npm 最新正式版提示升级，手动检查也会给出 npm 升级命令。
- **本分支移除 npm 自动发布**：删除 `.github/workflows/publish.yml`，推 `v*` tag 或手动触发 workflow 都不再执行 npm 发布，也不会再跑那套自动构建；日常 CI 校验仍由 `.github/workflows/ci.yml` 负责。本分支继续只从源码本地构建，版本号和 tag 只用于标识源码版本。**旧行为**：推 `v*` tag 或手动触发 `Publish to npm` 会安装依赖、跑 typecheck / build / test，并用 npm trusted publishing（OIDC）执行 `npm publish --access public`。

## [0.3.8] - 2026-11-24

只修一个回归，命令面一点没变：0.3.7 把 `roasters` 拆成命令组时，把带取值的参数误当成了子命令名。

### 修复

- **`brew-guide roasters --format json` 不再报 `Unknown command json`**。0.3.7 把 `roasters` 拆成命令组之后，只有「后面全是 flag」时才会补上 `list`，于是 `--format json` 里的 `json` 被当成子命令名，退出码 1。现在只要第一个词是 flag 就补 `list`；真的是子命令拼错（`roasters bogus`）仍然报 `Unknown command`，不会被吞掉。**旧行为**：`roasters` 和 `roasters list` 都能用，但带取值的 flag（`--format json`）会让它退化成 `Unknown command json`。裸 `roasters`、`roasters list` 的行为没变。

## [0.3.7] - 2026-11-16

这一版把「写图片」这件事收了个尾：加了烘焙商图标的新命令，并且让图片体积检查真正跟 App 一致 —— 上一版的 `--image` 其实只要图超过 48 KB 就写不进去。

### 新增

- **`roasters logo`：烘焙商图标可以写入、删除、查看了**。图标存在 App 的 `user_settings` 里（`data.appSettings.roasterConfigs[].logoData`），以前 CLI 完全碰不到，改一次就得直接动手改库。现在 `brew-guide roasters logo --name 良致 --image ./logo.png` 一条命令写完；`--clear` 删除（幂等，本来没图标就不动库）；两个都不给就只看状态，连 `--name` 也不给则列出哪些烘焙商已经配了图标。写入沿用 App 的版本号规则（`logoUpdatedAt = max(now, 旧值 + 1)`，App 靠它判断要不要重新拉图），尺寸口径也和 App 的压缩目标一致：**0.12 MB / 512px**，超了直接拒绝。`--name` 会先跟现有烘焙商名单比对 —— 名字写错不会坏数据，但图标永远不会显示，所以直接报错并列出可选的（`--force` 可跳过）。**旧行为**：`roasters` 只能列名单；现在裸 `roasters` 还是列名单，`roasters list` 是它的显式写法。

### 修复

- **`--image` / `--back-image` 对正常大小的照片其实一直写不进去**：0.3.4 加这个参数时，写入前的体积检查还是 MCP 时代留下的 64 KB，而 base64 会把文件撑大 4/3 —— 一张 250 KB 的封面就是约 340 KB 的 payload，当场报 `Bean data exceeds 64 KB limit`。也就是说这个功能只对 48 KB 以下的小图有效，正常手机拍的、店里给的图全部被挡。现在这一层的 64 KB 已经去掉（换成按用途卡图片体积，见下方「变更」，整行 3 MB 只是兜底），报错也会带真实体积。旧行为后果：没有数据被写坏，只是加不进去；如果你之前用 `--image` 失败过，现在重试即可。

### 变更

- **图片上限改成跟 App 一致，按用途分开卡**：豆子图 ≤ 0.3 MB、冲煮记录图 ≤ 0.1 MB（都是**原始文件**大小），对应上游 `brew-guide` 写库前的压缩目标（`src/lib/images/imagePolicy.ts`：豆子 0.3 MB / 1024px、记录 0.1 MB / 1200px）。CLI 不解码也不压缩，所以超过就直接报错、告诉你差多少，而不是先写进去等着 App 的存量维护再压一遍。GIF 例外——App 对 GIF 是原样存不压缩，CLI 也只提醒不拦。**旧行为**：1.5 MB 以内的图都能塞，写出来的行比 App 自己产生的最大还大；现在超出上限的图会被拒。

## [0.3.6] - 2026-11-08

### 修复

- **`equipment add/update --animation-type` 少了两个取值**：App 的动画类型一共八种（`v60 / kalita / origami / orea / sinloy / clever / custom / espresso`），CLI 只写了六种，把 `orea` 和 `sinloy` 漏了 —— 报错还会说「必须是 v60, kalita, origami, clever, custom, espresso」，看着像 App 只支持这些。现在补齐，App 里能建的器具 CLI 都能建。

## [0.3.5] - 2026-11-06

这一版只做了一件事：把生豆相关的入口全部关掉。上一版还在往里写，而写出来的东西 App 根本渲染不出来。

### 变更

- **生豆相关的操作全部拒绝**：`--bean-state green` / `--purchase-date` 会被拒绝，指向生豆的 `bean get/update/delete/consume` 与 `note add --bean-id <生豆>` 同样拒绝，统一返回「暂不支持生豆系列操作，请至 APP 查看并操作。」；`bean list` 不显示生豆，并在 stderr 提示隐藏了几款。

  旧行为（0.3.0 起）：能建生豆、能把熟豆转成生豆、能给生豆记冲煮记录。问题在于 App 的生豆不是「一个字段」，而是一整套流程 —— 记购买日期、按库存算余量、详情页把「冲煮记录」换成「烘焙记录」，「转为生豆」要走 `RoastingManager`（新建生豆 + 建烘焙记录 + 新建熟豆）。CLI 只改字段会写出 App 里看不见的状态：老冲煮记录仍挂在这颗「生豆」上，但生豆详情页只显示烘焙记录（记录在豆子页消失）；生豆能被标成「在途」或「冷冻」，列表就显示「在途中」；`bean list` 里生豆和「忘了填烘焙日期的熟豆」长得一模一样。已在 CLI 侧从 0.3.0 起写入过生豆的，去 App 里处理。

## [0.3.4] - 2026-11-06

这一版只加了一件事：照片可以直接从本地文件写进去。以前 CLI 完全不能碰图片，只能靠 App 上传，或者自己拼 base64 直接改库。

### 新增

- **`--image` / `--back-image` 可以直接从本地文件加照片**：以前 CLI 完全不能写图片——照片只能靠 App 上传，或者自己拼 base64 直接改库（App 把照片按 `data:image/...;base64,` 存在 JSONB 的 `data.image` / `data.backImage` 里）。现在 `bean add` / `bean update` / `note add` / `note update` 都收这两个参数（`note` 只有 `--image`），`bean update --clear image` 还能清掉。CLI 不做压缩（不装图形库），但会认扩展名（`.jpg` / `.jpeg` / `.png` / `.webp` / `.gif`）、超过 1.5 MB 直接拒绝、超过 400 KB 提醒你先缩图——App 上传时是压到 800px 宽再存的。

## [0.3.3] - 2026-11-05

这一版把「看起来成功、其实没生效」的地方一条条堵上了：`--format` 写错会静默退回表格、`--has-remaining` 裸写等于没筛、日历上不存在的日期照写、生豆能被写进赏味期。另外新增 `--clear`，终于能清空字段了。

### 新增

- **`bean update --clear <字段>` 可以清空字段了**：以前想清掉一个字段没有正经办法——`--price ""` 报「不能是空字符串」，`--altitude ""` 被直接忽略、命令还回一句「No fields to update」。现在 `--clear price --clear flavor` 就写成空值，成分字段（origin / region / estate / processing-station / process / variety / altitude / batch / country）同样可清；同名字段既给值又 `--clear` 会直接报错，写错的字段名会列出全部可清字段。
- **`note add --dry-run` 会先校验豆子和器具**：以前预览永远成功，真跑才发现 `--bean-id` / `--equipment` 写错了。现在能读配置就先查一遍，读不到配置则在 stderr 明说「没校验」。

### 修复

- **`--format` 写错会静默退回人类视图**：以前 `--format jsn`、`--format JSON` 都 exit 0，只是输出变成默认表格——用管道接JSON的人会拿到一屏人类文本。现在只认 `json` / `table`，写错 exit 2。
- **`bean add` / `bean update` / `note update` 的 `--format json` 在 Windows 管道里没转义**：另外三个命令上一版已统一走 `printJson`，这三个漏了，于是 `| ConvertFrom-Json` 在这三条命令上仍会碎。现在全部走同一个出口。
- **`--has-remaining` 裸写等于没过滤**：它是开关型参数，裸写 `--has-remaining` 会被当成空字符串、43 款全出（看起来像筛过了）；写 `false` 又变成「只看余量为 0 的」，语义和直觉相反。现在必须带取值，取值不合法 exit 2，帮助里写清 true / false 各是什么。
- **不可能日期照写**：`--roast-date 2026-02-30`、`2026-13-45` 以前只校验格式，日历上不存在的日期照样写进库。现在会回读校验，报「在日历上不存在」并 exit 2。
- **生豆被写进赏味期**：`bean update --bean-state green --start-day 30` 会先把赏味期清零、又被后面的 `--start-day` 覆盖回去，结果是一颗带赏味期的生豆。现在这两个参数冲突直接报错。
- **`bean update --bean-state green` 与在途/冷冻的判定**：顺手收紧，只有用户显式给了开关才改，不再顺带把 `isInTransit` 重置。

### 变更

- README 修正若干：记一杯的例子改用内置器具名（自定义器具要写 ID，照抄旧例子会 exit 2）、发布命令改为 `v0.3.x`、`--dry-run` 的描述从「不发请求」改成「不写库」（它现在会做只读校验）。
- 删掉 MCP 时代的残留代码：`executeUpsertBean` / `executeUpsertNote` 工具包装、`src/lib/toolResults.ts`、`@sinclair/typebox` 依赖。仓库里只留真正在用的写入口（`upsertBeanRecord` / `upsertNoteRecord`）。
- **`init` 不再问 User ID，固定写 `default_user`**：以前那一步能填任何字符串，填了也不报错，但 App 侧的同步标识是硬编码的（`syncOperations.ts` 的 `DEFAULT_USER_ID`）——填别的名字只是得到一份 App 里根本不存在的数据，而用户不会知道。现在只剩两个问题（URL、API key），配置里写的永远是 `default_user`。如果你之前手工改过配置里的 `brewGuideUserId`，CLI 仍按那个值读写，但每次运行会在 stderr 提醒「App 里看不到」。

## [0.3.2] - 2026-11-05

这一版全在修「用起来别扭」的地方：列表里的 ID 不能拿去当下一条命令的参数、JSON 在中文 Windows 管道里会碎、必填项比 App 严、读一条豆子会刷出 130 KB 的 base64。

### 修复

- **`equipment list` / `method list` 的 ID 被截成前 8 位**：以前 `equipment list` 打出 `custom-o`、`method list` 打出 `method-1`（八条一模一样），复制出来根本没法当 `--equipment-id` 用。现在一律打完整 ID —— 列表存在的意义就是能拿去喂给下一条命令。
- **人类视图的列会错位**：以前空字段被直接从行里删掉，一列缺失后面整体左移（`note list` 里会把 `beanId` 读成冲煮手法、把评分读成备注）。现在空值占位成 `-`，列数固定。
- **`bean list` / `note list` 命中默认 `--limit 20` 时没有任何提示**：以前 `--country 埃塞俄比亚` 只出 20 条，看起来像总共就 20 条（实际 33 条）。现在命中上限会在 stderr 提示「只显示前 N 条，可能还有更多」——`--format json` 也提示（走 stderr，不污染 stdout 的 JSON）。
- **Windows 上 `--format json` 被管道/重定向时，中文会破坏 JSON 结构**：控制台用 936(GBK) 解码 CLI 的 UTF-8 输出，多字节字符错位会吃掉后面的引号，于是 `brew-guide bean list --format json | ConvertFrom-Json` 报 `After parsing a value an unexpected character was encountered: r. Path '[0].origin'`。现在 Windows 上输出不是交互终端时，JSON 里的非 ASCII 字符自动转成 `\uXXXX`，任何代码页都能解析；交互终端仍是原样中文。`BREW_GUIDE_JSON_ASCII=0/1` 可强制关闭/开启。

- **`note add` 的 `--bean-id` 和 `--method` 不再是必填**：App 的「记录一杯」里豆子和手法都可以不选（方法那一步本身能跳过），以前少给 `--method` 会先被 citty 拦下滑，连 `--rating 9` 这种参数错误都报不出来。现在两个都可选，只有给了 `--bean-id` 才校验豆子存在并写豆子快照。
- **`note add` 的 `--taste-*` 和 `--total-time` 越界/非法时静默丢弃**：以前 `--taste-body 7`、`--total-time abc` 都不报错，值直接没写进去（用的人不会知道）。现在越界直接 exit 2。

- **`update-check` 偶尔误报「查不到最新版本」**：手动查询原来沿用后台检查的 1.5 秒超时，而实测这个 registry 接口常要 1.5–2.5 秒才回应，于是同一条命令三次里能失败两次，报的还是「网络不通或 registry 异常」。现在手动查询单独用 10 秒超时并重试一次，后台刷新仍是 1.5 秒（它不该拖住命令）。

### 变更

- **`bean get` / `note get` 默认不再打印内嵌图片**：一条带照片的豆子 JSON 能到 130 KB 以上（照片是 `data:` URL 的 base64），在终端里既看不懂也刷屏。现在图片字段换成 `[image 95 KB（已省略，加 --with-images 输出原图）]` 占位，人读视图多一行 `Images: image 95 KB`；要原图加 `--with-images`。列表类命令本来就只投影标量字段，不受影响。
- **`bean add` 不再强制 `--roaster` / `--origin` / `--process`**：现在只有 `--name` 必填，和 App 的表单一致（它的表单里只有「咖啡豆名称」带必填星号）。以前少给一项就直接 exit 2，比 App 严 —— 一款不知道处理法的豆子根本存不进去。
- `note list` 最后一列改用 `data.timestamp`（冲煮时间，毫秒数）换算，缺失时才退回行上的 `updated_at`；以前一律显示 `updated_at`，容器里改过一条记录就看不出来原始冲煮时间了。
- `method list` 的 `1 stages` 改成 `1 stage`。

### 文档

- README 新增「常见问题」：中文 Windows 上 `--format json | ConvertFrom-Json` 报 JSON 解析错误是控制台用 GBK 解码 UTF-8 输出所致（`chcp 65001` 或 `[Console]::OutputEncoding = [Text.Encoding]::UTF8`），不是 JSON 坏了。
- 豆子的计数单位从「颗」统一改成「款」——一款豆对应一袋豆子，不是一粒。提示语、README 与 `skills/` 里的说法一起改了。
- README 加豆段补充：`--start-day` / `--end-day` 这组天数只有在**有烘焙日期**时才生效，没给 `--roast-date` 的熟豆在 App 里显示「未设置烘焙日期」，养豆期/赏味期都不计算（`flavorPeriodUtils.ts:217`）。

---

## [0.3.1] - 2026-11-05

这一版只有一个主题：让用户知道自己落后了 —— 之前检测不到更新，等于 0.2.2 之前那些会写坏数据的版本没人会升级。

### 新增

- **会提醒你用着旧版本了**：以前唯一的办法是自己想起来跑 `--version`，再跟 npm 页面比 —— 也就是说 0.2.2 之前那些会静默写坏数据的版本，用户根本不会知道自己该升级。现在每条命令结束前会看一眼本地缓存，npm 上有更新的版本就往 stderr 提醒一次（`npm install -g @fabianactor/brew-cli@latest`）。缓存 24 小时最多刷新一次，同一个版本只提示一次；**提示不联网等结果**，离线、超时、registry 报错都只是静默不提示，不影响命令本身。
- **`brew-guide update-check`**：手动查一次，总是联网、绕过缓存。`--format json` 给 `{"current","latest","upgradable","source"}`，方便脚本里判断。
- **`BREW_GUIDE_NO_UPDATE_CHECK=1`**：关掉自动检查（`update-check` 子命令本身照常工作）。

### 说明

- 缓存写在配置文件同目录的 `update-check.json`（默认 `~/.config/brew-guide/update-check.json`），可以随时删，删了下次重新查。
- `--version`、`--help`、`update-check` 自己不触发自动检查 —— 查版本的那一行不该顺带查一次网。

---

## [0.3.0] - 2026-11-05

这一版补齐「App 里能做的、CLI 做不了」，并把几处会悄悄写坏数据、或跟 App 抢写的地方堵上。

### 新增

- **`--in-transit` / `--is-frozen`**（`bean add`、`bean update`）：新建豆默认「已到手」，在途和冷冻都能直接标，取消用 `--no-in-transit` / `--no-frozen`。两个是互斥状态，开一个自动关掉另一个，同时给会报错。
- **生豆**：`--bean-state green` + `--purchase-date`。生豆记购买日期（不给就填今天），没有烘焙日期、没有赏味期；`--bean-state green` 与 `--roast-date` 冲突会直接报错。`bean update <id> --bean-state roasted` 转回熟豆。
- **`note add --bean-id` 自动写 `coffeeBeanInfo`**：存一份豆子快照（名字、烘焙度、烘焙日期、烘焙商），和 App 点「记录一杯」的行为一致；以后豆子改名，旧记录仍显示当时的样子。
- **赏味期跟随 App 里的用户设置**：`--start-day` / `--end-day` 不给时，先读 `user_settings` 里的烘焙商配置和全局自定义，再落到兜底预设（浅 7/60、中 10/60、深 14/90）。旧行为是永远只用兜底预设 —— 你在 App 里给某个烘焙商调过「浅烘 20 天」，CLI 建的豆子不认。

### 修复

- **写回时可能覆盖 App 刚改的数据**：改/删都是「先读整行、改完写回」，以前写回时不检查这行是不是还是读到的那一版，App 在中间写过一次就会被旧快照盖掉。现在按 App 自己的并发约定（`syncOperations.ts:867-878` 拿 `updated_at` 当版本号）做 compare-and-swap：版本对不上就放弃写入并提示重跑，而不是闷头覆盖。
- **`equipment add --force` 会抹掉器具的自定义图形**：以前拿同一个 id 覆盖时只写 `name/animationType/hasValve/note`，把 App 里画的 `customShapeSvg`、`customValveSvg`、`customValveOpenSvg` 全清空了。现在保留旧行里 CLI 没有开关的字段，只替换显式传的几项。
- **方法多过 1000 条时「找不到」**：`method update` / `method delete` 之前一次拉全部 `custom_methods` 行，超过 PostgREST 单次上限（常见 1000 行）的部分会静默消失。现在分页拉全量。
- **`--price` 不校验**：以前 `abc` 也照写，App 详情页算「元/克」时出 `NaN`。现在只收数字（最多两位小数），顺手容错 `¥88`、`88元`。
- **`upsertBeanRecord` 把修好的写入语义又覆盖回去**：这个工具层还留着旧兜底——没烘焙度就写「浅度烘焙」、赏味期硬填 `30/60`、有烘焙日期就把在途改成 `false`。上一版只修了命令层，实测生豆仍被写成 `startDay=30`、在途豆仍被写成已到手。现在这一层只补形状默认值（`beanType`、`beanState`、`isFrozen`），不替用户猜内容。
- **`c12` 会读当前目录的 `.env`**：以前在别的项目目录里跑，那边恰好有 `BREW_GUIDE_*` / `SUPABASE_*` 的 `.env`，就会悄悄换成另一个库。现在只读配置文件和 shell 里真正导出的环境变量。
- **命令输出里的 ID 被截成前 8 位**：`note update` 的「Updated note 17938004」、`bean update` / `bean consume` / `method update` 的 dry-run 都是截断的，拿这个 ID 回查或再操作都对不上。现在一律打完整值（列表视图里的 ID 列仍截断，那是显示宽度）。

### 计划中

- `note add` 的 `methodId`（库里的记录 0 条用到，暂不做）

## [0.2.2] - 2026-11-04

这一版只修「写进去的数据 App 里不会这么显示」和「新用户第一次用就卡住」两类问题。

### 修复 · 会写坏数据

- **新建豆默认被标成「在途」**：没有 `--roast-date` 时以前的实现会写 `isInTransit: true`，豆子卡片上就挂着在途标记。现在恒定写 `false`（与 App 缺省一致）。
- **赏味期固定 30/60 天**：改为按烘焙度取 App 的同一套预设——浅烘 `7/60`、中烘 `10/60`、深烘 `14/90`；烘焙度为空时按中烘。
- **按豆种猜烘焙度**：以前 `filter` 一律写「浅度烘焙」、`espresso` 写「中深烘焙」。现在不给就不填。猜错的值会让 `bean list --roast-level`（精确匹配）永远筛不到这款豆。
- **`--rating` 不校验范围**：`--rating 9` 以前直接入库，App 里显示 9/5。现在只收 0–5，超范围 exit 2 不写库。
- **`--water-temp "92°C"` 写出 `NaN°C`**：以前直接 `Number()`。现在接受 `92`、`92°C`、`88 ℃`、`93.5C`，统一存成 `92°C`。
- **`--stages-json` 只校验是不是数组**：现在逐段校验——`label` 必填，`detail` 缺失补空字符串，`name`→`label`、`time`→`duration` 自动兼容，`water` 数字转字符串，`duration` 必须是非负数，`valveStatus` 只能是 `open`/`closed`。

### 修复 · 新用户会卡住

- **新建器具/方法只打印前 8 位 ID**（`custom-o`）：现在打印完整 ID。以前拿不到 ID 就没法 `method add --equipment-id`。
- **`--bean-type` / `--animation-type` 不校验**：现在都校验并列出可选值（豆种 `filter/espresso/omni`，动画 `v60/kalita/origami/clever/custom/espresso`）。
- **`--equipment` 不校验存在性**：现在内置器具（V60 / CleverDripper / Kalita / Origami / Orea / Sinloy / Espresso，中文名也认）直接认并写 `equipmentId`；自定义器具查不到就报错，不再写出指不上任何器具的记录。
- **`bean list` 缺产国/批次筛选**：新增 `--country`、`--batch`。`--country` 在产国字段为空时回落到产地（按现行填写口径，国家是写在产地里的）。
- **`delete` 文案里的 ID 也被截断**：改成完整 ID。

### 变更

- `bean add` 的默认值变了：`isInTransit` 恒为 `false`，`startDay/endDay` 按烘焙度取预设。依赖旧默认值的脚本要注意。
- `--rating` 超范围、未知参数、`--bean-type`/`--animation-type` 非法值现在都 exit 2（以前是静默忽略或照写）。
- CI 改成 ubuntu / windows / macos 三平台都跑。

### 文档

- README：加豆段说明烘焙度不猜、赏味期预设；`--country`/`--batch` 进筛选示例；记一杯段写明 rating 范围、水温写法、器具校验；安装段补 macOS `EACCES` 的解法（nvm 或 `--prefix ~/.npm-global`）。
- 删掉 README 里「批次字段暂未适配」这条过期限制——批次写在 `blendComponents[0].batch`，App 勾了批次就能看到。
- `skills/brew-guide/` 三个 reference 同步更新。

### 升级

```bash
npm install -g @fabianactor/brew-cli@0.2.2
```

这次没有数据结构变更，不用重新跑 `init`，也不用迁移库。

### 旧数据要不要管

`bean list --format json` 的摘要里就带 `isInTransit`、`startDay`、`endDay`，可以直接查（库小的时候最省事）：

```powershell
# 被旧版本误标成在途的豆子
brew-guide bean list --limit 200 --format json | ConvertFrom-Json |
  Where-Object { $_.isInTransit } | Select-Object name

# 赏味期还是旧默认值 30 的豆子
brew-guide bean list --limit 200 --format json | ConvertFrom-Json |
  Where-Object { $_.startDay -eq 30 } | Select-Object name, startDay, endDay
```

macOS / Linux 上用 `jq`：`brew-guide bean list --limit 200 --format json | jq -r '.[] | select(.isInTransit) | .name'`

两条都为空就说明旧版本没往库里写坏东西。真要改，`bean update <id> --start-day 7 --end-day 60` 能补上；在途标记目前只能在 App 里改。

**评分和水温**那两个 bug 不写坏结构，写进去的是 `9` 这种越界分值、`"NaN°C"` 这种字符串——翻一下最近几杯就知道有没有中，中了用 `note update <id> --rating 4 --water-temp 92` 覆盖即可。

## [0.2.1] - 2026-11-04

只有发布流程，命令行为与 0.2.0 一致。

- 发版改为 **npm trusted publishing（OIDC）**：推 `v*` tag 触发 CI 发布，带 provenance，不再需要 `NPM_TOKEN`。
- 包名确认为 `@fabianactor/brew-cli`（无作用域的 `brew-cli` 在 npm 上是永久锁死的墓碑名）。
- LICENSE 恢复上游原文（两行 copyright 连排会让 GitHub 识别不出 MIT），改动归属单独写进 `NOTICE`。

## [0.2.0] - 2026-11-04

第一个自己发布的版本。相对上游 0.1.10 的主要变化：

### 新增

- **成分字段与多成分拼配**：`bean add/update` 支持 `--country / --region / --estate / --processing-station / --altitude / --batch / --percentage`，以及可重复的 `--component "origin=…;region=…;percentage=33"`。旧版只有 `--origin / --estate / --process / --variety` 四个，产区和处理站根本传不进去。
- **`--component-index`**：`bean update` 可以只改某个成分的字段，或用 `--component` 整组替换。
- **列表筛选下推到 Supabase**：`bean list` / `note list` 不再「先取 limit 条再在本地筛」，改成 sql 层过滤 + 分页扫描，加了 `--region / --process / --variety / --roaster`；`note list` 加 `--from / --to`。
- **`backup` 命令**：整库导出五张表到一个 JSON 文件（默认含软删记录），批量写库前的保险。
- **`roasters` 自助修复**：库里没有 `public.get_all_roasters()` 时不再 404 就完事，直接把建函数的 SQL 打出来。
- **退出码规范化**：`0` 成功、`1` 失败、`2` 用法错误、`64` 配置缺失、`65` 网络/远端错误。输出也统一成「数据走 stdout，诊断走 stderr」，`--format json` 一律单行紧凑。

### 优化

- 八个 get/delete 命令抽出 `createGetCommand` / `createDeleteCommand` 工厂，去掉重复流程（`src/lib/crudCommands.ts`）。
- `--id` 撞到已有器具不再静默覆盖，要加 `--force` 才替换。
- 所有命令统一做未知参数校验：拼错的 flag 现在直接报错并列出可用参数，以前是静默吞掉（`bean update --bean-type` 这种参数就是这么被吃掉的）。
- 写库前校验引用存在性：`note add --bean-id`、`method add --equipment-id`。
- 软删记录被重写会复活这一行为写进了文档；`data` 里的时间值统一为毫秒数。

### 修复

- Windows 上每次运行都误报 `config file has insecure permissions`；`init` 的 `chmod 0600` 在 Windows 上是空操作；`build` 因 `chmod +x` 报错。
- 配置字段 `supabaseServiceRoleKey` 改名 `supabaseKey`——它其实一直是 publishable/anon key，旧名字会让人以为能绕过 RLS。旧字段仍可读，只在 stderr 提示一次改名。
- 新建器具/方法的 id 与时间戳格式统一（`method-<ms>-<7位>`，时间戳为毫秒数）。
- `note update` 不再自己造 `updatedAt`（表上已有 `updated_at`）。
- `init` 输入密钥时不再明文回显；`commands.log` 超过 1 MB 自动轮转，参数值超长会截断。
- 配置里的 URL 结尾带 `/` 不再拼出 `//rest/v1`。

### 破坏性变更

- 未知参数、非法取值、空字符串覆盖必填字段现在都报错退出，不再静默忽略。
- `equipment add --id <已存在>` 不再覆盖，需要 `--force`。
- `--origin`、`--process` 从「必填参数」变成「成分级校验」：只要有一个成分带产地或处理法即可，`--component` 也能满足。
- 输出格式调整：JSON 单行紧凑、诊断信息走 stderr。抓 stdout 解析 JSON 的脚本需要相应调整。

---

[0.3.9-bgf.1]: https://github.com/FabianActor/brew-cli/compare/v0.3.9...v0.3.9-bgf.1
[0.3.9]: https://github.com/FabianActor/brew-cli/compare/v0.3.8...v0.3.9
[0.3.8-bgf.1]: https://github.com/FabianActor/brew-cli/compare/v0.3.8...v0.3.8-bgf.1
[0.3.8]: https://github.com/FabianActor/brew-cli/compare/v0.3.7...v0.3.8
[0.3.7]: https://github.com/FabianActor/brew-cli/compare/v0.3.6...v0.3.7
[0.3.6]: https://github.com/FabianActor/brew-cli/compare/v0.3.5...v0.3.6
[0.3.5]: https://github.com/FabianActor/brew-cli/compare/v0.3.4...v0.3.5
[0.3.4]: https://github.com/FabianActor/brew-cli/compare/v0.3.3...v0.3.4
[0.3.3]: https://github.com/FabianActor/brew-cli/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/FabianActor/brew-cli/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/FabianActor/brew-cli/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/FabianActor/brew-cli/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/FabianActor/brew-cli/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/FabianActor/brew-cli/compare/8133a4a...v0.2.1
[0.2.0]: https://www.npmjs.com/package/@fabianactor/brew-cli/v/0.2.0
