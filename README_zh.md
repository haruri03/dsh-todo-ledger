# dsh-todo-ledger

![dsh-todo-ledger 封面：鲸鱼女仆坐在书桌前，旁边是 DeepSeek Harness 的任务与上下文面板](assets/banner.png)

[![release](https://img.shields.io/github/v/release/haruri03/dsh-todo-ledger?sort=semver)](https://github.com/haruri03/dsh-todo-ledger/releases) [![npm](https://img.shields.io/npm/v/dsh-todo-ledger)](https://www.npmjs.com/package/dsh-todo-ledger) [![license](https://img.shields.io/github/license/haruri03/dsh-todo-ledger)](LICENSE)

[English](README.md) | [中文](README_zh.md)

仓库：https://github.com/haruri03/dsh-todo-ledger

把 **todo 账本工作流**做成 DSH 宿主级插件：
**常驻提示段** + **原生工具** + **待办目录里的上下文留存**。

它解决的是「靠 skill / AGENTS.md 提醒，模型容易忘、要在每轮重写清单」的问题：

| 旧做法 | 这个插件 |
|---|---|
| 规则写在 AGENTS.md / skill 里，模型不读就失效 | 宿主级 `systemPrompt.section`，每个会话每步都在，不依赖模型记得加载 |
| 用系统 `todo_write` 每轮覆盖式重写，进度丢失 | 权威状态落在仓库 `.todo/` 文件里，跨会话、跨压缩都在 |
| 上下文只存在于对话历史，压缩后丢失 | `todo_checkpoint` / `todo_note` 把结论和下一步写进 `.todo/context/`，每次组装自动注入快照 |
| 模型要自己拼 shell 命令 | 14 个原生工具，schema 校验、错误可读 |

文件格式与外部 todo CLI **完全一致**，同一个仓库插件和原版 CLI 都能写、都能 `doctor`。

账本脚手架跟随调用方的选择：`todo_init` 与 `todo_add` 接受可选的 `language`（`en` 或 `zh`），插件按所选形式写入该账本的文件。默认英文，因此非中文环境的用户始终得到英文账本。两种书写形式都能读取，无论账本由哪种语言写成（包括更早版本创建的账本）都继续可用；各章节内的内容不受限制。

## 先登记，再实施

已有账本时，提示词要求 agent 对用户请求的实质性新工作，先复用匹配任务；没有匹配项则先调用 `todo_add`，再编辑交付文件、更改配置或运行改变项目状态的命令。登记的是用户要求的结果，不是每个实施步骤。允许先做简短的只读范围检查；简单问答和只读检查无需建任务。范围不明确时先澄清，不编造任务。历史检查点和推测的后续工作不构成新工作的授权。没有账本时，仅在用户要求或确认后初始化。

这是提示词引导，不是运行时执行拦截，也不会自动推断并创建任务。

## 安装（手动）

任选其一：

**人类**：把本目录复制到 `$HOME/.dsh/profiles/<profile>/node_modules/dsh-todo-ledger`，再在 profile 的 `cordis.patch.yml` 追加：

```yaml
- insert:
    - id: todo-ledger
      name: './lib/index.js'
```

**Agent**：让 agent 运行 `plugin_manager install_bundle --target "<path-to-plugin>"`。

### 从 Git 自动安装

仓库根就是包（含 `package.json` 与 `dsh.bundle`）时，可以直接用 Git 地址安装：

```powershell
plugin_manager install_bundle --target "git+https://github.com/haruri03/dsh-todo-ledger.git"
```

等价的人类操作：Web 插件页「添加插件」粘贴同一地址，或命令行：

```powershell
dsh plugin --profile <profile> add "git+https://github.com/haruri03/dsh-todo-ledger.git"
```

### 从 npm 安装

包已发布为 `dsh-todo-ledger`，直接写包名即可：

```powershell
plugin_manager install_bundle --target "dsh-todo-ledger"
```

```powershell
dsh plugin --profile <profile> add dsh-todo-ledger
```

也支持 tarball URL。更新时先卸载再安装，或等待上游发版。

装好后新会话的系统提示里会出现「【todo-ledger · 跨会话任务与上下文】」段；工具列表里多出
`todo_context / todo_list / todo_add / todo_describe / todo_show / todo_status / todo_complete / todo_archive / todo_remove / todo_note / todo_checkpoint / todo_snapshot / todo_doctor / todo_init`。
无需重启。

## 目录与文件格式

新账本默认使用 `.todo/`，旧账本原地沿用。同一项目根目录下优先选择同时含 `tasks.md` 和 `todo.md` 的完整账本，顺序为 `.todo/`、`_todo/`、`todo/`，不自动合并。`root` 填包含账本的项目目录。

```
.todo/
├── todo.md              队列：`- [status] slug`
├── tasks.md             目录：`- [status] **slug** — 标题 → [详情](tasks/slug.md)`
├── tasks/<slug>.md      详情：目标 / 子项 / 验收 / 进度 / 阻塞 / 相关文件
├── archived/<slug>.md   结案 + ## 交付记录（含签收原话）
├── AGENTS.md            todo_init 生成的目录说明
└── context/             ← 本插件新增
    ├── now.md           当前目标 / 下一步 / 关键文件（todo_checkpoint 覆盖写）
    └── log.md           追加式流水（工具操作自动留痕 + todo_note）
```

状态只有 `todo` / `doing` / `blocked` / `review`；没有 `done`。`review` = 做完等负责人签收。
结案需要 `evidence` 和 `signoff`（负责人原话）。负责人明确指定某项任务完成并归档时，这句指令就是签收，不必再问。完成并归档用 `todo_complete`，只有放弃任务才用 `todo_archive`。

## 工作机制

```mermaid
flowchart LR
  subgraph host["DSH 宿主"]
    prompt["系统提示装配"]
    tools["原生 todo_* 工具"]
    cli["todo-context 命令行"]
  end
  subgraph plugin["dsh-todo-ledger"]
    section["提示词段落 + 精简快照"]
    store["lib/store.js"]
    reader["lib/context-reader.js"]
    format["lib/format.js<br/>中英模板 + 别名表"]
  end
  subgraph repo["仓库"]
    files[".todo/<br/>todo.md · tasks.md · tasks/*.md<br/>archived/ · context/now.md · context/log.md"]
  end
  prompt --> section
  section -->|读| store
  tools --> store
  cli --> reader
  reader --> store
  store -->|读写| files
  store --> format
```

提示词段落是从账本**现算**出来的，不是存在账本里：每次装配提示词都取一份精简快照，陈旧的会话无法复活陈旧的任务列表。精简文本去掉了时间与逐次工具计数，普通只读工作期间宿主看到的段落保持不变。

```mermaid
stateDiagram-v2
  direction LR
  [*] --> todo: todo_add
  [*] --> blocked: todo_add + depends_on
  blocked --> todo: 所有前置任务都已结案
  todo --> doing: todo_status / todo_note 带 state
  doing --> blocked: todo_status + blocker_cause
  blocked --> doing: todo_status
  doing --> review: 做完等签收
  todo --> review: todo_status
  review --> archived: todo_complete + evidence + signoff
  todo --> archived: todo_archive + reason
  doing --> archived: todo_archive + reason
  archived --> [*]
```

没有 `done`。处于 `review` 的前置任务不算完成，不会解锁依赖它的任务——只有 `todo_complete` 算。

```mermaid
flowchart TD
  snapshot["常驻精简快照<br/>状态计数 · 有界任务 slug · 编辑提醒"] --> overview["todo_context overview<br/>tasks.total · log.total · revision"]
  detail["按需调用 todo_snapshot<br/>新鲜度 · 进度 · now.md · 最近日志"] --> overview
  overview --> tasks["tasks：活跃或已归档任务"]
  overview --> logs["action: logs（limit、cursor）<br/>ref · 时间 · 摘要"]
  tasks --> task["task + slug：摘要与可读章节"]
  task --> body["section：章节名或 full"]
  overview --> checkpoint["action: checkpoint"]
  logs --> log["action: log，ref #N<br/>只返回那一条全文"]
```

### 按需读取

`todo_context` 和命令行 `todo-context` 使用同一套读取逻辑。已有最新概览时直接复用，否则从 `overview` 开始。已知 slug 可跳过列表。

1. `todo_context { action: "tasks" }` 默认每页列出 10 个活跃任务。`status` 仅用于筛选活跃任务。查归档时，`tasks` 和 `task` **两步都要**传 `archive: true`（命令行用 `--archive`）。
2. `todo_context { action: "task", slug: "example" }` 返回摘要和可读章节名，不含正文。
3. 加上 `section: "progress"` 或其他返回的章节名，读取指定章节。`section: "full"` 读取完整正文，仍按页返回。`maxBytes`（命令行用 `--max-bytes`）控制每页正文字节数，默认 4,000，可设为 200 至 32,768。

翻阅 `tasks`、`logs` 或任务正文时，重复原请求并传入返回的 `cursor`（命令行用 `--cursor`）。项目和查询条件都要保持不变，包括归档标记。游标无效时，去掉游标从该查询的第一页重新读取。不能因为当前页未列出某项就判定它不存在。

```mermaid
flowchart LR
  init["todo_init / todo_add<br/>language: en 或 zh，默认 en"] --> langfile[".todo/context/language"]
  langfile --> tmpl["template(lang)"]
  tmpl --> written["章节标题 · 占位句 · 索引链接标签<br/>· 交付记录字段"]
  written --> files["账本文件"]
  alias["别名表<br/>英文 + 旧中文"] --> read["快照 · reader · 命令行"]
  files --> read
```

## 工具

| 工具 | 作用 |
|---|---|
| `todo_list` | 概览不足时列出活跃任务，可按状态筛选 |
| `todo_show` | 一次读取单个活跃任务全文，不分页 |
| `todo_add` | 新建任务（slug kebab-case，唯一）；可选 `description`，即面板上那一行说明（缺省回落 title） |
| `todo_describe` | 只改那行说明（任务的 `description`）：重写 frontmatter 字段与 `tasks.md` 索引行，面板下次读取即更新；slug、状态与 `depends_on` 一概不动 |
| `todo_status` | 改状态，同步详情 frontmatter / 索引 / 队列 |
| `todo_complete` | 结案归档，必须 `evidence` + `signoff` |
| `todo_archive` | 放弃归档，另需 `reason` |
| `todo_remove` | 直接删除一个条目（未归档或已归档都行）：同时清掉队列、`tasks.md` 索引和磁盘文件，另需 `reason`；删掉不留痕，需要留记录时用 `todo_complete` 或 `todo_archive` |
| `todo_note` | 往 `context/log.md` 追加流水；带 `slug` 时**插入该任务「## 进度」节末尾**（首次写入清掉模板占位句）；带 `state` 时**顺手推进状态机**（治“只 note 不改状态”） |
| `todo_checkpoint` | 覆盖写 `context/now.md`：当前目标 / 下一步 / 关键文件 |
| `todo_snapshot` | 只读：按需返回详细诊断与新鲜度，这不是常驻提示词中的精简快照 |
| `todo_context` | 按需读取 `overview`、`tasks`、`task`（摘要或正文）、`checkpoint`、`logs`（摘要）或 `log`（按 ref 读取单条日志） |
| `todo_doctor` | 双向一致性校验，返回 errors / warns |
| `todo_init` | 建 `.todo/` 骨架（只在用户要求时） |

## 选择账本

自动发现先检查当前工作目录，**不会向上查找父目录**。本地没有账本时，按广度优先向下搜索，最多 4 层、256 个目录。跳过隐藏目录、名称以 `_` 开头的目录、`node_modules`、`build`、`dist` 和 `vendor`。每个分支找到第一个账本就停止深入。

Windows 下会跟随 junction 和指向盘符绝对路径的目录链接，包括工作区外的项目。扫描器使用解析后的项目路径，每个目标只访问一次，避免循环。失效的 junction 会使扫描结果标记为不完整。账本目录本身如果是链接，不会被自动选用。其他平台仍跳过符号链接。

只有扫描完整且仅找到一个账本时，才会自动选中该子项目。发现多个账本或未能完成扫描时，需明确指定项目。所有宿主工具都接受 `root`，可填绝对路径或相对会话工作目录的路径。例如 `todo_list { root: "api" }` 指定的是 `api` 项目目录，不是其中的账本目录。

只要发现子项目账本，即使只有一个，`todo_init` 也必须显式传入 `root`。确认建账位置后，可用 `todo_init { root: "." }` 在当前目录建账，也可指定其他目标项目目录。

## 命令行

安装后会得到一个 `todo-context` 可执行入口，供脚本、编辑器或偏好命令行的 agent 使用。默认输出精简文本，`--json` 输出与工具一致的 envelope。

```powershell
todo-context --action overview --root <repo-root>
todo-context --action tasks --status doing --root <repo-root>
todo-context --action task --slug <slug> --root <repo-root>
todo-context --action task --slug <slug> --section progress --max-bytes 2000 --root <repo-root>
todo-context --action tasks --archive --root <repo-root>
todo-context --action task --archive --slug <slug> --section full --root <repo-root>
todo-context --action logs --limit 5 --root <repo-root>
todo-context --action log --id "#42" --root <repo-root>
todo-context --action checkpoint --root <repo-root>
```

`--action` 取值 `overview` / `tasks` / `task` / `checkpoint` / `logs` / `log`。退出码：`0` 成功（账本不存在也返回 `0` 并明确说明）、`1` 账本不一致或内部错误、`2` 参数非法。省略 `--root` 时从命令行当前目录开始，只向下查找。指定 `--root <repo-root>` 时只使用该项目目录。

命令与工具共用同一套实现，因此边界一致：任何一条命令都不会意外把整份日志吐出来。

## 侧栏面板

<img src="assets/sidebar-panel.png" width="420" alt="侧栏里的账本面板：进行中、待办、待复核（带「通过」按钮）、阻塞四区">

插件还会为当前会话工作目录的账本提供一个侧栏面板。仅浏览不会更改任务。
它是按需打开的：在右侧栏的引导胶囊（以插件名命名）点开之前，布局里不会多出任何东西；点开后作为一个侧栏标签页渲染。

- 四个分区 `doing` / `todo` / `review` / `blocked`，各带计数，并按状态配色，扫一眼就能看出账本形状。
- 顺序固定：`doing` 在最前，然后 `todo`、`review`、`blocked`；空分区保留占位而不是消失。
- 轮询只在面板可见时进行（每 5 秒一次），关掉或切到后台就不耗资源。
- 面板按会话工作目录查找，不沿用宿主工具固定的根目录。它会发现工作区自身的账本及其子项目中的账本，
  遵循与自动发现相同的平台链接规则和限制。发现到第六个账本即停止，并把结果标记为不完整；链接失效或
  目录不可读也会标记为不完整。账本文件不一致时，可用 `todo_doctor` 诊断。

### 项目切换与任务进展

- 已知账本多于一个，或扫描不完整时，面板显示项目切换器；扫描完整且只有一个匹配时保持自动选择。打开
  切换器不会读取或更改选中的项目。
- 选择器把工作区账本与子项目账本分组显示，列出各活动状态的任务数量，并标出当前账本。项目名是目录
  别名；出现同名项目时，每行还会显示相对路径。完整项目路径可通过悬停查看，也会包含在无障碍名称中。
- 选择项目只改变该会话在面板中显示的内容，不改变会话工作目录、Agent 工具的默认根目录、账本快照或
  回合结束自动记录。同一页面里的浮动面板与侧栏面板共享选择，重新打开任一面板也会沿用该会话的选择；
  刷新页面后清除。另一个会话仍使用自己的自动发现或选择结果。
- 切换、加载、空账本、读取失败、账本不一致以及所选项目消失时，切换器与选择器仍可返回。取消或按 Esc
  会回到任务视图和触发控件。没有先前选择而自动打开的选择器可以取消，先查看面板状态，再从切换器重新
  打开。
- 有有效进展的任务带一个默认折叠的进展控件。展开后只显示最新一条有效进展文本，不重复显示状态、项目
  或路径信息；没有进展的任务不显示该控件。

`review` 分区里每条都带一个**通过**动作。从面板通过一个待复核任务，走的是与 `todo_complete` 相同的归档路径，
验收证据记为 `[USER MANUAL ACTION]`，签收保留时间（`accepted from the ledger panel at <ISO 时间戳>`）。只有 `review` 态的任务
可以这样通过，其他状态会被拒绝并在面板内联报错，而不是抛异常。

侧栏和浮动面板还支持对队列中的任务执行以下操作。原因选填，留空时记录为 `[USER MANUAL ACTION]`。点击确认执行，或点取消保留原状。

- **归档**：放弃任务，不标记为完成。归档中保留任务详情和原因，依赖它的任务不会自动解除阻塞。
- **删除**：从队列、索引中移除任务并永久删除详情，只留下删除日志。适合清理误建条目，需要保留记录时请用归档。

### 浮动面板

输入框下方的书本入口可打开可移动、可缩放的 Todo Ledger 浮动面板：拖动标题栏移动窗口，拖动右下角
握把调整大小。这是查看账本的另一种方式，原有右侧栏面板仍可使用；浮动面板的文案跟随宿主语言，
面板正文直接从状态计数开始，因为窗口标题栏已经写了名称。所有背景、边框与状态颜色都取自宿主
主题 token，所以窗口会跟随当前主题（亮色、暗色或自定义主题），不自带一套配色。

<img src="assets/floating-panel.png" width="360" alt="浮动面板：同样四区，标题栏可拖动移动窗口，右下角握把可缩放">

浏览器本地存储保存浮动面板经视口边界限制后的窗口框（位置与尺寸），并在再次打开时恢复。
显示状态和账本内容不会保存在本地存储中：打开面板时读取当前账本，而不是恢复上次的内容。

每个状态分组可以折叠：点击分组标题即可收起。点击状态计数会展开该分组，并把它的标题滚到列表
顶部——长队列下这就是导航方式。只有任务列表滚动，计数行与页脚保持不动。

面板绑定到它所显示的那个会话：切到别的会话、哪怕换了工作区，也会重新读取那个工作区的账本，
而不是继续显示上一个；把焦点切回窗口时也会再读一次。悬浮窗跟着当前最前面的会话走，切会话
时它会一起换目标，而不是停在被打开时那个会话上。

面板对接两条宿主路由：

| 路由 | 作用 |
|---|---|
| `/todo-ledger/projection?sessionId=<id>&project=<root>` | 返回该会话工作目录，或已选发现项目的账本投影 |
| `GET /todo-ledger/complete?slug=<slug>&sessionId=<id>&expectedRoot=<root>` | 通过已选发现项目中的一个 `review` 任务 |
| `POST /todo-ledger/complete` | 通过 JSON 请求归档或删除队列中的任务，校验确认标记、会话、预期状态，以及已选项目时的 `expectedRoot` |

安装或更新宿主侧代码后需要重启宿主；面板本身是包里自带的纯客户端 JavaScript，没有构建步骤，刷新页面即可出现。

## 依赖

任务可以等别的任务。给 `todo_add` 传 `depends_on`（slug 列表），这个任务就会以 `blocked` +
`blocker_cause: dependency` 建出来，直到所有前驱都被**正式完成**；如果前驱当时已经完成，它直接就是 `todo`。

```mermaid
graph LR
  spec["设计 API 契约<br/>todo"] --> impl["实现接口<br/>blocked"]
  spec --> form["接上表单<br/>blocked"]
  impl --> notes["写发布说明<br/>blocked"]
  form --> notes
  legacy["迁移旧配置加载器<br/>blocked, manual"]
```

完成 `spec` 会在同一次调用里把 `impl` 和 `form` 提升为 `todo`；`notes` 要等两个前驱都完成——只完成一个不够。
`legacy` 没有前驱，它的 `blocker_cause: manual` 意味着任何签收都不会自动解除它。

- **只认正式完成**：前驱处于 `review` 不算，被丢弃（dropped）的归档也不算；只有 `todo_complete`——或面板上的「通过」——才解锁。
- **创建时就校验**：未知、已被丢弃、自引用、成环的前驱都会被拒绝；`dependency` 却没有前驱同样被拒。
- **可修**：`todo_doctor` 会报出与归档不一致的依赖字段。

## 上下文是怎么留下来的

1. 选定账本后，插件每次组装系统提示时注入精简摘要：
   - **四态任务计数**，以及 `review`、`blocked`、`doing` 的有界 slug 列表；超出时提示用
     `todo_list` 查看；
   - 上次 `todo_*` 写入后，若发生 3 次及以上显式文件编辑（`write`、`edit`、`apply_patch`），
     注入固定提醒。不打印次数与经过时间，所以继续编辑不会反复改变常驻文本；普通 shell 与
     只读工具不触发提醒；
   - 不包含任务描述、进度正文、账本时间戳、检查点正文或日志摘要。
2. `todo_snapshot` 按需返回详细诊断视图：根路径、最后写入时间、会话记账计数、review 等待天数、
   doing 进度与阻塞、检查点预览及最近最多 3 条日志摘要。可用 `todo_show` 查看单个任务，或用
   `todo_context` 按需读取。
3. 每轮结束（`agent/turn-stopping`）按 **turn 边界**统计显式编辑与账本工具：≥3 次就自动往
   `context/log.md` 补一条事实流水（工具次数 / 写入类次数 / 状态推进次数），不编语义。
   本轮只有 note 没有状态推进时，会明确写「状态机没推进」。**刻意不以「最后一次 todo 写入」
   为起点**——否则收尾一条 `todo_note` 会把计数清零，掩盖「本轮猛改一堆文件、只留一句 note」。
   普通 shell 调用不归类为编辑。
4. `todo_checkpoint` 写结论（不是大段原文）；`todo_note` 记零碎发现；写操作自动追加流水。
5. 会话被压缩、换新会话、重启 DSH 之后，常驻规则会引导 Agent 读取当前检查点和所需任务详情，
   精简计数与 slug 仍然可见。
6. 没有账本时只注入简短的初始化规则并提示可以用 `todo_init`，不会擅自建目录。

> 还没解决的那一半：语义摘要仍要模型自己写。插件能做的是把「账本旧了」变成按需诊断里的
> 事实和 ⚠，而不是替模型编造结论。

## 配置

`cordis.patch.yml` 里这一行可以改：

```yaml
- id: todo-ledger
  name: './lib/index.js'
  config:
    root: "<repo-root>"                # 可选：固定仓库根
    sectionOrder: 180                  # 提示段排序，默认 180
    maxSnapshotChars: 4000             # 快照上限，默认 4000
```

调用宿主工具时若未传入 `root`，可通过配置项 `root` 或环境变量 `TODO_ROOT` 固定目标项目。这两项不会设置命令行或面板的工作目录。

## 验证

```powershell
node test/smoke.mjs
```

覆盖：提示段注册与快照渲染、14 个工具 schema、init→add→status→note→checkpoint→doctor→complete/archive
全流程、缺 `signoff` 拒绝结案。设置 `TODO_CLI` 时额外验证与外部 `todo.js` 的 `list`/`doctor` 互通。

## 卸载

```powershell
plugin_manager remove_bundle --target dsh-todo-ledger
```

插件只删自己的注册；`.todo/` 目录（含 context/）不会被删。
