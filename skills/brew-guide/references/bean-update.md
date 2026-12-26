# Bean Update Workflow — 修改豆子内部绑定的萃取建议（`brewSuggestions`）

执行带 `--suggestion-*` / `--suggestions-json` / `--clear brew-suggestions` 的 `brew-guide bean update` 前读这份。

> **仅 `brew-guide-fabianfork`（配套 `brew-cli-for-bgf` 分支）**：上游 brew-guide 没有 `brewSuggestions` 字段。这份建议是烘焙商附在**某颗豆子**上的萃取建议，存在 `coffee_beans.data.brewSuggestions[]`（整组数组，随豆子同步）；它不是 `custom_methods` 里的器具方案库，**不会**出现在 `method list` 里，也不要试图用 `method` 命令去改它。
>
> 建议的消费方是 App（豆子详情 / 计时页）。CLI 只负责把这份 JSON 写对，不执行它，也不替你计算粉量、水量或验证器具 id。

## 1. 先看再做

```bash
# bean get 的人类可读输出不列萃取建议；要看建议请用 --format json
brew-guide bean get bean_xxx --format json
```

返回的 JSON 里 `brewSuggestions` 就是这颗豆子的建议数组（没有这个键 = 一颗还没有建议的豆子）。重点记下：现有条目、每条的 `id`、顺序。

PowerShell 里想只看建议：

```powershell
$bean = brew-guide bean get bean_xxx --format json | ConvertFrom-Json
$bean.brewSuggestions | ConvertTo-Json -Depth 20
```

决定写哪一条时：

- 只改其中一条、其它不动 → 用增量参数（`--suggestion-set` / `--suggestion-add` / `--suggestion-remove`），**不要**用整组替换。
- 用户给了完整的新数组、或要清空 → 用 `--suggestions-json` / `--clear brew-suggestions`。
- **不编造用户没给的建议内容**（粉量、水温、研磨度、步骤、名字、器具……都不补）。用户只说「把水温改成 90」时，先把原建议完整取出来，只改 `params.temp`，再把整条对象交给 `--suggestion-set`（整条替换会丢掉没写的字段）。

改多颗豆、或一次清空/整组换很多条之前，按仓库约定先 `brew-guide backup`（见 `SKILL.md`）。正式写之前可以先 `--dry-run --format json` 给用户过目。

## 2. 数据形状

```json
{
  "id": "8f6a2d3c-7e5b-49a1-9c0d-2e4f6a8b1c2d",
  "name": "日常手冲",
  "equipment": "V60",
  "params": {
    "coffee": "15g",
    "ratio": "1:15",
    "temp": "92°C",
    "grindSize": "中细"
  },
  "stages": [
    { "pourType": "circle", "label": "焖蒸", "detail": "注水 30g，静置 30 秒", "water": "30g", "duration": 30 },
    { "pourType": "center", "label": "第二段", "detail": "中心注入 100g", "water": "100g", "duration": 25 },
    { "pourType": "wait", "label": "等待", "detail": "等水位下降", "water": "", "duration": 20 },
    { "pourType": "circle", "label": "第三段", "detail": "绕圈注入剩余 95g", "water": "95g", "duration": 25 }
  ]
}
```

> 常规建议写 `coffee` / `ratio` / `temp` / `grindSize` 四个变量就够了，**不要习惯性写 `params.water`**：App 对四变量齐全的建议按 `coffee × ratio` 推算总水量（意式有 `liquidWeight` 时优先），这个键是多余的。`params.water` 只是可选兜底，见 2.2。

### 2.1 顶层字段

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | 豆子内唯一。`--suggestion-add` 可省略（自动生成 UUID，也可自己给一个唯一字符串）；`--suggestion-set` **必须**带原 `id`；`--suggestions-json` 的条目可省略（自动生成）。 |
| `name` | string? | 建议名字。去首尾空白，空串/纯空白会**省略这个键**。 |
| `equipment` | string? | 器具 id 或名称，例如 `V60`。去空白后为空就省略；**CLI 不校验它在不在 `equipment list` 里**，拿不准就先问或省略（省略 = 跟随 App 当前器具）。 |
| `params` | object | 参数对象；不写会存成 `{}`。见 2.2。 |
| `stages` | array? | 步骤数组；不写、`null` 或 `[]` 都会**省略这个键**（= 只有参数的建议）。见 2.3。 |

未知的顶层字段会原样保留（不因为 CLI 不认识就丢掉）。

### 2.2 `params`：建议里填在计时页上的参数

| 键 | 允许的输入 | 存成 |
|---|---|---|
| `coffee` | 字符串，或数字 | 去空白后的字符串（数字转字符串）；空串省略 |
| `ratio` | 同上 | 同上 |
| `temp` | 同上 | 同上（`92` 会存成 `"92"`；想写 `92°C` 就直接给字符串 `"92°C"` —— CLI 不替你补单位，也不改成 `92°C`） |
| `grindSize` | 同上 | 同上 |
| `water` | 可选兜底；字符串或数字（归一化同上的文本键） | 同上；常规四变量齐全时不用写，App 会按 `coffee × ratio` 推算（意式有 `liquidWeight` 时优先）；CLI 不自动补写或计算，只在显式给出时保留 |
| `extractionTime` | 正数，或能解析成正数的字符串（意式用） | **数字**（单位秒），如 `28`；`0`、负数、非数字 → exit 2 |
| `liquidWeight` | 正数克数：数字，或 `"36"` / `"36g"` / `"36克"`（可带小数） | **字符串** `"36g"` / `"36.5g"`；`0`、负数、非克数文本 → exit 2 |

- `params` 里未知的键也会原样保留。
- **常规写法是四个变量**：`coffee` / `ratio` / `temp` / `grindSize`（意式再加 `extractionTime` / `liquidWeight`）就够，别习惯性写 `params.water`。四个变量齐全时 App 用 `coffee × ratio` 推算总水量（意式有 `liquidWeight` 时优先用它），`params.water` 是多余的；就算写了且和推算值不同，App 也不会采用它。
- `params.water` 只作为可选兜底保留：旧数据/导入数据缺 `ratio`（意式又没有 `liquidWeight`）、需要靠它给总水量时才用。CLI 只做类型归一化（去空白、数字转字符串、空串省略），**不会**根据四个变量替你补写或计算 `water`；它是否被 App 使用由 App 的兜底规则决定。
- 除 `params.water` 这个可选兜底外，其余口径对齐 fork App 保存建议时的 `createSuggestionFromMethod`：文本参数去空白、空值不留键，意式液重带 `g`。

### 2.3 `stages[]`：步骤

每一步是一个对象。下表按 CLI 的归一化结果列：

| 字段 | 必填 | 归一化 |
|---|---|---|
| `label` | 否 | 字符串，去首尾空白；缺省（或 `null`）存成空串。给非字符串（如数字）→ exit 2。 |
| `detail` | 否 | 字符串（数字会转字符串），去首尾空白；缺省为空串。其它类型 → exit 2。 |
| `pourType` | 否 | 字符串，缺省 `"circle"`；非空字符串去空白后原样保存（`wait` 特殊处理，见下）；非字符串 → exit 2。 |
| `water` | 否 | **这一步新注入的水量**（不是累计！）。数字或数字开头的字符串（`"30g"`、`"30"`、`30`）→ 保留 1 位小数的 `"30g"`；空串/缺省 → `""`；`0`、负数、非数字 → exit 2。**`pourType: "wait"` 强制存成 `""`**（等待步骤不注水，写了也清掉）。 |
| `duration` | 否 | 本步持续秒数。数字或纯数字字符串；必须有限且 ≥ 0 → 存成数字。`0` 合法；不给就不存这个键（不猜默认值）。 |
| `valveStatus` | 否 | 只能是 `"open"` / `"closed"`；别的值 → exit 2。不给就不存。 |
| 其它字段 | — | 原样保留。 |

旧字段兼容：

- `name`：**只在没有给 `label` 时**当作 `label` 的别名（并移除这个 `name` 键）；同时给了 `label` 时 `name` 作为未知字段原样保留。新数据一律写 `label`。
- `time` / `pourTime`：原样保留、不解释。**`time` 是旧格式的累计时间，不会当作 `duration` 用**；要指定本步时长就写 `duration`。

> **不强制「完整步骤」**：不像 `method add` 那样要求每步都有 `label` / `detail`，这里缺 `label` / `detail` / `duration` 都能保存（缺的会按上表省略/补空串）。但 App 对「带完整步骤直接照着冲」和「只有四项参数就套进常规方案」有自己的判定；CLI 不复制那套判定，也不会为了让它变成完整方案而编造缺失的 `duration` 或步骤。

## 3. 五种写法

`bean update <豆子id>` 上新增这些参数：

| 参数 | 作用 | 可重复 | 备注 |
|---|---|---|---|
| `--suggestion-add '<JSON对象>'` | 在列表**末尾追加**一条 | 是 | 不给 `id` 自动生成 UUID；给 `id` 就必须和现有、以及同批追加的其它 id 都不同 |
| `--suggestion-set '<JSON对象>'` | 按 `id` **整条替换**一条已有建议 | 是 | 必须带原 `id`；没写的字段即被清掉 |
| `--suggestion-remove <id\|序号>` | 删一条 | 是 | 纯数字先按 `id` 精确匹配；找不到再当「1 起的序号」按**修改前**的列表解析 |
| `--suggestions-json '<JSON数组>'` | **整组替换** | 否（只能给一次） | `[]` = 清空；不能与增量参数同用 |
| `--clear brew-suggestions` | **整组清空** | 可（重复无意义） | 别名 `--clear suggestions`；不能与任何其它 `--suggestion*` / `--suggestions-json` 同用 |

`<JSON对象>` / `<JSON数组>` 都可以写成 `@文件路径`（见 §5）。以上任意参数都能和 `--notes`、`--price`、`--roast-level` 等普通修改写在**同一条命令**里。

### 3.1 新增（追加一条）

```bash
# 只有参数、没有步骤
brew-guide bean update bean_xxx --suggestion-add '{"name":"日常手冲","params":{"coffee":"15g","ratio":"1:15","temp":"92","grindSize":"中细"}}'

# 带步骤（water 是本步新增的注水量；wait 步不写或写 ""）
brew-guide bean update bean_xxx --suggestion-add '{"name":"三段式","equipment":"V60","params":{"coffee":"15g","ratio":"1:15","temp":"92°C","grindSize":"中细"},"stages":[{"label":"焖蒸","detail":"注入 30g 水，等待 30 秒","water":"30g","duration":30},{"label":"第二段","detail":"绕圈注入 100g","water":"100g","duration":25},{"label":"第三段","detail":"注入剩余 95g","water":"95g","duration":25}]}'

# 一次加两条，按给的顺序追加到末尾
brew-guide bean update bean_xxx --suggestion-add @a.json --suggestion-add @b.json
```

### 3.2 整条替换一条已有建议

```bash
# 先用 bean get <id> --format json 拿到原建议
brew-guide bean update bean_xxx --suggestion-set '{"id":"<原 id>","name":"日常手冲（改）","equipment":"V60","params":{"coffee":"16g","ratio":"1:15","temp":"90°C","grindSize":"中细"}}'
```

- `id` 必须是这颗豆子当前已有的（且不能在同一条命令里先被删掉）。
- **整条替换，不是局部合并**：上面例子里原建议若还有 `stages`，新对象没写 `stages`，结果就没有步骤了。只改一个字段时，把原建议取出来改那一个键再整条交回。
- 想给某条建议换 id 不受支持——换 id 等于删旧加新，用 `--suggestion-remove <旧id> --suggestion-add '<新对象>'`。

### 3.3 删除一条

```bash
brew-guide bean update bean_xxx --suggestion-remove "8f6a2d3c-7e5b-49a1-9c0d-2e4f6a8b1c2d"
brew-guide bean update bean_xxx --suggestion-remove 2      # 删除修改前列表里的第 2 条（从 1 起）
brew-guide bean update bean_xxx --suggestion-remove 2 --suggestion-remove 4   # 序号都按修改前的列表算
```

- 序号范围是**命令开始前**的列表：上一条删掉后，第 4 条不会变成第 3 条；上面的写法删的是原第 2、第 4 条。
- 如果某条建议的 `id` 本身就是纯数字字符串（例如 `"2"`），`--suggestion-remove 2` 先按 id 命中它；没命中才当序号。
- 目标不存在 → exit 1，整条命令不写任何东西。

### 3.4 整组替换

```bash
# 一整组换成新的数组
brew-guide bean update bean_xxx --suggestions-json '[{"name":"冰手冲","params":{"coffee":"15g","ratio":"1:10","temp":"90","grindSize":"中细"}},{"name":"热手冲","params":{"coffee":"15g","ratio":"1:15","temp":"92","grindSize":"中细"}}]'

# 清空：空数组或 --clear 都行
brew-guide bean update bean_xxx --suggestions-json '[]'
brew-guide bean update bean_xxx --clear brew-suggestions
```

- 整组替换是**覆盖**：没写进数组的旧建议就没了。不想动别的条就用增量参数。
- 数组可以带 id，也可以不带（自动生成 UUID）；**数组里不能有重复 id**（包括重复省略后自动生成的不会重复；你手动写同一个 id 两次 → exit 2）。
- `--suggestions-json` 给两次 → exit 2；和任意 `--suggestion-add` / `--suggestion-set` / `--suggestion-remove` 同时给 → exit 2；和 `--clear brew-suggestions` 同时给 → exit 2。但 `--clear` 清**别的字段**（如 `--suggestions-json '[…]' --clear price`）不冲突，可以同用。
- 整组替换与增量互斥，是为了不让人猜「`--suggestion-remove` 是在旧数组上还是新数组上做」；要留下旧的某几条，自己把它们包含进新数组或改用增量参数。

### 3.5 混合一条命令 + 普通字段

```bash
brew-guide bean update bean_xxx \
  --suggestion-remove "旧id1" \
  --suggestion-set @suggestion-gai.json \
  --suggestion-add @suggestion-xin.json \
  --notes "这只豆子尾韵很甜" --price 128 \
  --dry-run --format json
```

固定顺序：**① 删除（目标与序号都按修改前的原列表解析）→ ② 整条替换（在删完的列表上按 id 找）→ ③ 追加（在替换后的列表上查 id 冲突）**。

- 先删后换：`--suggestion-remove <id> --suggestion-set '{"id":"<同一个 id>"…}'` → 替换时找不到 → exit 1，不写。
- 删掉一条再追加一个**新** id（没被删的那条也不能撞）；想用同一个 id 重建，分两条命令或直接 `--suggestion-set`。
- 建议和其它字段在 `updateBean` 的**同一次读取 → 合并 → `upsertRecord(... row.updated_at)` 写回**里完成：只有一次 `updated_at` compare-and-swap，不会先把普通字段写进去、再单独写建议；失败时数据库里什么都不会变。

## 4. 校验、退出码与不写库的情况

CLI 先把所有参数解析、校验完，再连库；进到服务层后先在内存里对建议数组做完全部操作，**最后才** `upsertRecord`。

| 情况 | 退出码 | 说明 |
|---|---|---|
| JSON 不合法、某参数不是对象/数组、字段类型不对（如 `stages` 不是数组、`temp` 给了对象、`duration: -1`、`liquidWeight: "abc"`、`valveStatus: "half"`） | 2 | 用法/输入错误，**不连库**、不写 |
| `--suggestion-set` 的 JSON 没带 `id` | 2 | 报错会提示整条替换必须带原 id、新增用 `--suggestion-add` |
| `--suggestion-remove` 给了空串/纯空白 | 2 | |
| `--suggestions-json` 不是数组、数组元素不是对象、数组内 id 重复、给了两次 | 2 | |
| `--suggestions-json` 或 `--clear brew-suggestions` 与增量参数同用 | 2 | 报错说明互斥 |
| 没有给任何字段、也没有任何建议参数 | 2 | 现有行为不变（`No fields to update…`） |
| `--suggestion-remove` / `--suggestion-set` 找不到目标（含替换目标已被同批删除） | 1 | 报错会列出当前建议的序号、id、名字 |
| `--suggestion-add` 的 id 与现有或同批前面的追加重复 | 1 | 换 id，或改用 `--suggestion-set` |
| 豆子不存在 | 1 | `Bean <id> not found.` |
| 豆子是生豆（目标豆或 `--bean-state green` 等） | 1 / 2 | 沿用生豆拒绝逻辑，不会写 |
| 期间 App 又改了这颗豆子（`updated_at` 变了） | 1 | `StaleRecordError`，不覆盖、不静默重试；重新 `bean get` 看最新状态再决定怎么改 |
| 其它错误（配置、网络 / Supabase 等） | 沿用 `bean update` 原有处理 | 不是本功能新增的退出码 |

参数错误（2）先于连库；运行时目标错误（1）发生在 `upsertRecord` 之前，所以这两类都**整条命令什么都不写**。普通字段与建议同时给时也遵循这条：不会出现「普通字段改了、建议没改成」。

## 5. JSON 输入与 `@文件`（Windows 友好）

- 每个 `--suggestion-add` / `--suggestion-set` 的值是一个 JSON **对象**；`--suggestions-json` 是 JSON **数组**。数组里的元素每个都是上面那种对象。
- 值可以内联，也可以以 `@` 开头指向一个文件：`--suggestion-add @D:\brew\suggestion.json`。文件按 UTF-8 读，带 BOM 也行；只去掉开头 BOM，其它按 `JSON.parse`。相对路径相对当前终端目录。
- 路径有空格时整体加 shell 引号：`--suggestion-add "@D:\my brew\suggestion.json"`（`@` 后面到结尾都是路径，首尾空白会 trim）。
- `@` 只用于这几个建议 JSON 参数，不是通用文件参数；`--notes @foo` 仍然是字面文本。
- Windows 上内联 JSON 的双引号很容易被 shell 吃掉（cmd 尤其麻烦）。**长 JSON 一律写文件再用 `@路径`**：
  - 文件里只放这个参数要的 JSON（add/set 放对象，`--suggestions-json` 放数组），不要包一层 `{ "suggestions": [...] }` 或命令行 `--suggestion-add` 字样。
  - PowerShell 里 `--notes "新备注"` 用双引号时，`$` 会被插值；JSON 里没有 `$` 一般没事，用 `@file` 最稳。
  - 内联 JSON 用单引号包住（bash / PowerShell 的单引号都是字面量）；JSON 内部用双引号。PowerShell 单引号内要写字面单引号需 `''`，JSON 一般用不到单引号。cmd 没有好用的单引号，直接写文件。
- 文件读不到 / 文件里不是合法 JSON：exit 2，报错带文件路径或 JSON 解析原因。

## 6. `--dry-run` 与正式输出

- 增量参数（`--suggestion-add/set/remove`）的 `--dry-run` **不连库**，所以算不出最终数组；它只回显**已解析、已归一化的动作**：

  ```json
  {
    "dryRun": true,
    "action": "update",
    "id": "bean_xxx",
    "updates": { "notes": "新备注" },
    "suggestionOps": {
      "remove": ["旧id1"],
      "set": [{ "id": "原 id", "name": "…", "params": { "temp": "90" } }],
      "add": [{ "id": "自动生成的 uuid", "name": "…", "params": { "coffee": "15g" } }]
    }
  }
  ```

  - `updates` 是普通字段的更新（以及整组替换时的 `brewSuggestions`）；`ops` 里三段分别是删、替换、追加。追加的 `id` 已是最终值（自动生成的 UUID 在 dry-run 输出里就能看到）。
  - 只想 `--dry-run` 时不要忘了 `--format json`（不给就是人类可读的 `[dry-run] Would update bean…`）。增量 dry-run 不能预知最终数组是否合法（比如 id 是否存在）——那要到真正执行、读到当前行才知道。
- 整组替换的 `--dry-run --format json` 把归一化后的完整数组放在 `updates.brewSuggestions`，没有 `suggestionOps`。
- 正式执行成功：`--format json` 输出更新后的整颗豆子（内嵌图片会像 `bean get` 一样换成 `[image …]` 占位；`brewSuggestions` 在返回值里，可直接核对）；人类可读输出是 `Updated bean: <名字>`。
- stdout 只有结果；警告/日志走 stderr。Windows 被管道/重定向时 JSON 非 ASCII 字符转成 `\uXXXX`，`ConvertFrom-Json` / `jq` 解析出来仍是中文（见 `SKILL.md` 通用 flags）。

## 7. 给 Agent 的操作清单

1. 确认目标豆子 id；`brew-guide bean get <id> --format json` 取当前 `brewSuggestions`（以及 `updated_at` 供心里有数，CAS 由服务层带）。
2. 弄清用户要改哪条：按 `id` 或序号定位。用户没说数据就别替他编。
3. 选写法：改一条 → 取原对象、只改用户指定的键、整条给 `--suggestion-set`；新增 → `--suggestion-add`（不编 id）；删 → `--suggestion-remove`；整组重写/清空 → `--suggestions-json` / `--clear brew-suggestions`。改多颗豆或大改先 `brew-guide backup`。
4. 先把 JSON 写进临时文件（如需）并 `--dry-run --format json` 核对归一化结果（数字类型、步骤里的 water 是每步新增量、没有替你丢/补东西；四变量齐全的建议里不该凭空多出 params.water）。临时文件用完删掉。
5. 用户确认后去掉 `--dry-run` 执行；检查退出码与返回 JSON 里的 `brewSuggestions`。
6. 失败按退出码处理：2 → 改参数别重试同一份；1 且提示找不到 → 重新 `bean get` 看当前数组（不要猜测/硬写）；`StaleRecordError` → 如实告诉用户建议已过期，重读后让用户决定是否重做，不静默重试。
7. 不要用这个功能去改另一颗豆子的建议、不要动 `custom_methods`；`brewSuggestions` 只属于指定的那颗豆子。
