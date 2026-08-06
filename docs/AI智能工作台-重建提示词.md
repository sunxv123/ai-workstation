# AI 智能工作台 · 重建提示词 v1.0

> **使用方法**：把本文件发给任何主流 AI（Claude/GPT 等），整段粘贴，AI 会按规格从零构建一个功能一致的个人电脑工作台。
> **本文档约定**：`★ 修改点` = 个性化配置，交给对方前请先改成 TA 的环境；其余为通用规格，不要改动。
> **实现语言**：后端 Node.js（仅用内置模块 http/fs/child_process，不装 express），前端原生 HTML/CSS/JS（无框架），工作流引擎用 Node-RED。全部离线可跑，无构建步骤。

---

## 0. 角色设定（必读）

你是资深全栈工程师。任务：为一个普通 Windows 用户的电脑搭建「AI 智能工作台」——一个本地网页，作为 TA 的电脑总入口，能启动软件、管理待办、看行情资讯、和 AI 对话、自定义自动化工作流。

**约束**：
- 所有服务跑在本地（localhost），不依赖公网部署。
- 必须一次搭好能用的版本，功能优先于代码优雅；宁可代码朴素，不要为了抽象加复杂度。
- 用户不是程序员，界面要醒目、像科技产品（深色 + 青色光效 + 玻璃拟态）。
- 做完后按 §9 逐项验收，验收不过就修。

---

## 1. 全局配置（★ 修改点，先改这里再开工）

下面的值都是**举例**，动手前根据目标电脑实际情况调整：

| 配置项 | 默认值 | 说明 |
|---|---|---|
| 工作目录 | `C:\ai-workstation` | 整个项目根目录，以下所有路径相对它 |
| Node-RED 端口 | `1880` | 工作流画布 + 静态首页 |
| API 端口 | `1999` | 业务 API |
| 首页地址 | `http://localhost:1880/` | |
| 画布地址 | `http://localhost:1880/admin` | |
| 项目模板根目录 | `D:\项目模板` | 「新建项目」要复制的骨架模板（见 §3.9） |
| 知识库根目录 | `D:\知识库` | 「今日知识」随机抽取的 md/txt 目录 |
| 自选股来源 | 自动探测 | 东方财富 sqlite → 通达信 blk → 手动配置文件，三级回退（见 §3.3） |
| Python 路径 | `python`（PATH 内） | 辅助脚本用；无 Python 则相关功能自动降级 |
| 品牌名/标题 | `工作站` | 页面左上角标题文字，可自定义 |

> 注意：不要为某个具体用户的私有软件（如某个公司的业务系统、某人独有工具）预留固定入口。应用启动器是「扫描桌面自动生成」的，天然适配每台电脑。

---

## 2. 总体架构

四个组成部分，各司其职：

```
C:\ai-workstation\
├─ settings.js              Node-RED 配置（画布挂 /admin，静态站挂 /）
├─ flows.json               Node-RED 工作流定义（可被页面动态增改）
├─ api-server.js            ★核心★ 业务 API 服务（端口 1999）
├─ scripts\
│  ├─ start-all.js          同时拉起 Node-RED 和 API 两个子进程
│  └─ start-workstation.bat 一键启动：起服务 + 开浏览器
├─ server\                  各业务模块（被 api-server.js require）
│  ├─ apps.js      应用扫描/启动/习惯统计
│  ├─ todos.js     待办 CRUD + 周期重复
│  ├─ stock.js     股票行情
│  ├─ news.js      RSS 新闻聚合
│  ├─ chat.js      AI 对话（多供应商路由）
│  ├─ providers.js 各模型供应商协议注册表
│  ├─ files.js     磁盘列表/文件搜索/最近打开
│  ├─ projects.js  新建项目（模板骨架）
│  ├─ running.js   正在运行的应用（窗口枚举 + 激活）
│  ├─ learning.js  记忆进化（建议生成/审批/今日知识）
│  ├─ knowledge.js 知识库抽取
│  └─ desktop-scan.ps1 / read-em-stocks.py / read-recent-dirs.py / winact.cs
│     （辅助脚本，见 §7）
├─ public\                  前端静态文件（Node-RED 托管在 /）
│  ├─ index.html
│  ├─ css\style.css
│  └─ js\app.js + 特效脚本
└─ data\                    运行数据（JSON 文件，见 §5）
   ├─ apps.json / habits.json / todos.json / suggestions.json
   ├─ stock-watchlist.json / config.json / chat-history.json
   └─ icons\                应用图标（扫描时提取）
```

**启动方式**：
1. `npm init -y && npm install node-red`（唯一依赖）
2. `node scripts\start-all.js` 内部用 `child_process.spawn` 同时启动：
   - `node node_modules/node-red/red.js --userDir <根目录> --port 1880`
   - `node api-server.js`
3. `.bat` 双击版：检查 1880 端口是否已监听 → 未监听则最小化窗口启动 start-all.js → 等 5 秒 → 用 `start http://localhost:1880/` 开浏览器。

**★坑（必须遵守，踩过）**：Node-RED 千万不要用「嵌进自己 http server」的方式（admin 界面会挂载失败）。必须让它独立进程运行，用 `settings.js` 配置：

```js
module.exports = {
  flowFile: 'flows.json',
  flowFilePretty: true,
  userDir: __dirname,
  httpAdminRoot: '/admin',        // 画布挂在 /admin
  httpStatic: __dirname + '/public', // 首页静态站挂在 /
  disableEditor: false,
  logging: { console: { level: 'info', metrics: false, audit: false } }
};
```

---

## 3. 功能模块规格

每个模块：**功能 / API / 数据 / ★坑**。API 明细统一见 §4，此处只讲职责与要点。

### 3.1 应用启动器（核心）
- **功能**：扫描桌面和开始菜单的快捷方式 → 列表展示（带真实图标）→ 点击启动软件 → 记录使用习惯 → 按习惯排序推荐。
- **要点**：
  - 扫描用 PowerShell 脚本 `desktop-scan.ps1`（§7.1）：扫 ①桌面根目录 .lnk ②桌面分类文件夹内 .lnk/.exe ③开始菜单（公共+用户，深度 2，排除 卸载/uninstall/readme 等）。对每个程序用 `System.Drawing.Icon.ExtractAssociatedIcon` 提取图标 PNG 存到 `data/icons/`，图标路径写入 app 记录的 `icon` 字段。
  - 启动：`.lnk` 用 `spawn('cmd', ['/c','start','""', path])`；`.exe` 直接 `spawn(path, [], {detached:true, stdio:'ignore'})`。**★坑**：GUI 程序绝不能带 `windowsHide:true`，否则主窗口被隐藏、用户以为没反应。
  - 启动成功即调用 `recordHabit(name)` 记习惯。
  - 部分软件（如数据库型软件）只允许单实例，用 `SINGLE_INSTANCE_EXES` 白名单（★ 可修改：进程名前缀列表），启动前先 `Get-Process` 探测，已在运行则提示不重复开。
- **★坑**：PowerShell 5.1 解析无 BOM 的 UTF-8 中文脚本会乱码 → 辅助脚本**全部用英文注释、英文输出**，只有最终写入的 JSON 是 UTF-8。

### 3.2 待办事项
- **功能**：增删改查；支持 高/中/低 优先级、紧急标记、周期重复（每天/每周/每月/每年）；未完成排前，按 紧急→优先级→到期日 排序；周期项到期后自动重置并推进到下一期。
- **要点**：
  - 周期规则：weekly 按星期几、monthly 按每月几号（超天数自动钳到月末）、yearly 按月日。
  - 「从建议生成」按钮：把 §3.8 的 pending 建议批量转成待办（去重）。
- **★坑**：日期必须用**本地时区**格式化 `YYYY-MM-DD`（`getFullYear/getMonth/getDate` 手工拼），**禁止用 `toISOString()`**（那是 UTC，会跨天错位）。

### 3.3 股票行情
- **功能**：显示自选股实时行情（现价/涨跌幅）。
- **要点**：
  - 自选股读取三级回退：①东方财富客户端自选股 sqlite（`read-em-stocks.py` 读）→ ②通达信自选股 `.blk` 文件 → ③用户手动配置 `data/stock-watchlist.json`（页面有弹窗可改）。
  - 行情接口：腾讯免费 `https://qt.gtimg.cn/q=sh600000,sz000001...`，6 位代码按市场前缀映射（`6/5/9` 开头→sh，`0/1/2/3`→sz，`920`→bj，`123`→sz 转债）。
  - **★坑**：该接口返回 **GBK 编码**，必须 `new TextDecoder('gbk').decode(buffer)`，否则中文乱码。响应格式 `v_sh600000="字段~字段~..."`，字段 1=名称、2=代码、3=现价、4=昨收、5=今开、32=涨跌幅。
  - 所有外网请求带 8 秒超时，失败静默降级（页面显示「--」），不能拖垮整个首页。

### 3.4 新闻资讯
- **功能**：聚合多源新闻，底部跑马灯轮播 + 首页行情区。
- **要点**：预设分类源（财经/科技/行业/时政）存 `data/news-sources.json`（★ 可修改：每个源 `{id, name, rss}`）；用 `https://api.rss2json.com/v1/api.json?rss_url=...` 免费转 JSON；每源取前 5 条，汇总按时间倒序取前 30；失败源跳过。

### 3.5 AI 对话（多供应商）
- **功能**：聊天页，可切换供应商 + 模型，发送即调对应 API，返回流式非必须（一次性返回即可）。历史记录本地保存。
- **要点**：
  - **供应商注册表模式**（§7.5）：每个供应商定义 `{id, name, baseUrls[], models[], buildHeaders(), buildBody(), parseResponse()}`，`chat()` 统一路由。内置 Claude / 千问 / DeepSeek / Kimi / 小米 MiMo（★ 可修改：加供应商只需在注册表加一项）。
  - **★坑**：Claude 走 Anthropic Messages API（`x-api-key` + `anthropic-version` 头，system 单独提出来），**不是** OpenAI 兼容格式；其余供应商全部走 OpenAI 兼容 `/chat/completions`。
  - API Key 按供应商存 `data/config.json` 的 `providers.<id>.apiKey`；Claude 缺省可回退环境变量 `ANTHROPIC_API_KEY`。设置弹窗里逐个填 key，填 key 时实时拉取该供应商模型列表（`/v1/models`，失败回退内置列表）。
  - 对话历史存 `data/chat-history.json`，最多保留最近 200 条。
  - 未配置 key 时接口返回 `needsKey:true`，前端引导打开设置。

### 3.6 文件系统
- **功能**：三个面板——磁盘总览（每盘容量条）、磁盘内浏览（面包屑 + 文件列表，单击进入目录、双击用资源管理器打开）、最近打开的文件夹。
- **要点**：
  - 磁盘列表用 `Get-WmiObject Win32_LogicalDisk`（DriveType 3 固定 / 2 可移动），输出前 `[Console]::OutputEncoding=UTF8` + `chcp 65001` 防中文卷名乱码。
  - 浏览目录用 `fs.readdirSync`；★ 盘符路径（`C:\`）**不能** `path.resolve`（会被拼到当前目录），要原样传。
  - 最近打开：读 Windows 跳转列表 `%APPDATA%\Microsoft\Windows\Recent\*.lnk`（`read-recent-dirs.py`），按 .lnk 创建时间倒序，只保留目标是目录的，去重取前 20。
  - 打开路径用 `spawn('explorer.exe', [path])`，裸盘符补尾斜杠。
- **★坑**：PowerShell 的 `chcp 65001` 要在命令最前面执行，且 `execFile` 的 `encoding:'utf8'`、`maxBuffer` 调大到 64MB（磁盘列表 JSON 可能很大）。

### 3.7 工作流引擎（Node-RED）
- **功能**：可视化工作流画布（Node-RED 自带 /admin）；首页「工作流」面板列出所有流程 tab，一键触发；「新建项目」等固化流程也走这里。
- **要点**：
  - 首页列表来自 `GET /api/workflows`：解析 `flows.json`，每个 `type==='tab'` 的节点 = 一个工作流，统计其下节点数，找到第一个 `inject` 节点 id。
  - 触发：`POST /api/workflows/:tabId/run` → 找该 tab 的 inject 节点 → 调 Node-RED 注入接口 `POST http://localhost:1880/admin/inject/:nodeId`。可带 body `{name}`，Node-RED 端 inject 节点配置 `__user_inject_props__` 把 name 注入 msg，用于「新建项目」传项目名。
  - 标准工作流模板（页面可手工建，也能由 §3.8 自动生成）：`inject(手动触发) → function(拼 payload) → http request(POST 到 1999 API) → debug`。

### 3.8 记忆进化（半自动）
- **功能**：观察使用习惯，生成优化建议，用户一键采纳 → 自动固化成工作流。
- **要点**：
  - `GET /api/suggestions`：分析 habits（§3.1），命中规则生成待确认建议——①使用 ≥5 次的高频应用 → 「一键启动 XX」；②已 ≥3 次但超过 7 天没用的 → 「加入常驻」。存 `data/suggestions.json`，返回全部 pending。
  - `POST /api/suggestions/:id/approve`：标记 approved；若是「一键启动」型，动态构造标准工作流（§3.7 模板，函数节点里写 `msg.payload = {name:'XX'}`）追加进 flows.json，优先热部署到 Node-RED（`POST /admin/flows`），失败则直接写盘下次启动生效。
  - `GET /api/knowledge`：「今日知识」——按日期种子从知识库（§1 配置目录）伪随机抽一个 md/txt，取前 300 字；按天缓存到 `data/memory/daily-learning.json`，同一天不重复抽。

### 3.9 新建项目
- **功能**：把一套「项目骨架模板」（一个目录下按编号排的子文件夹，如 `1、招标文件 / 2、合同 / 3、…`）复制成新项目，编号自动 +1。
- **要点**：
  - `GET /api/project/next`：模板根下最大编号 + 1。
  - `POST /api/project/new`：在项目根目录建 `N、项目名`，只建空文件夹骨架（**不复制任何文件**）。
  - 项目名校验：非空、不含 `\ / : * ? " < > |`（防路径注入）。
  - ★ 项目根目录、模板根目录都是 §1 配置项。
- **★坑**：文件夹编号用中文顿号 `、`，正则 `^(\d+)、`。

### 3.10 正在运行的应用
- **功能**：列出电脑上正在运行的程序窗口，点一下切到该窗口（含从托盘恢复）。
- **要点**：
  - **★坑（踩过）**：不能靠 `MainWindowHandle`（微信/企业微信最小化到托盘后 Windows 会把它清零）。必须用 `EnumWindows` 枚举所有真实窗口，按窗口面积取每进程最大窗口，返回 `{pid, name, title, hwnd}`。
  - 过滤：面积 <4000 的（托盘残留）、IME/输入法辅助窗口、无标题窗口、挂起窗口（`IsHungAppWindow`）标记但置底。
  - 激活：优先用原生小程序 `winact.exe`（C# 编译，`ShowWindowAsync` 异步恢复 + `SetForegroundWindow`，毫秒级）；★ 不用同步 `ShowWindow(SW_RESTORE)`（会等微信 UI 线程，造成跨进程死锁假死）。无 hwnd 时回退 PowerShell 按 pid 找主窗口。
  - 编译 winact.exe 时注意：C# 5 不支持 out 内联声明。

### 3.11 关闭工作台
- **功能**：首页右下角「⏻ 关闭工作台」一键停掉全部服务。
- **要点**：先回 200 给浏览器，再用 PowerShell 按命令行匹配结束 `start-all.js / red.js / api-server.js` 的 node 进程（排除自身 pid），回调里 `process.exit(0)`。

---

## 4. API 契约（前端 ↔ 后端唯一桥梁，必须逐条对齐）

统一约定：`Content-Type: application/json`；CORS 全放开（`Access-Control-Allow-Origin:*`，OPTIONS 预检返回 204）；出错统一 `{error: string}`。

| 方法 | 路径 | 功能 | 请求体 | 成功响应 |
|---|---|---|---|---|
| GET | `/api/apps` | 应用列表 + 习惯 | — | `{apps:[{name,path,target,icon,category}], habits:[{name,count,score,recencyDays}]}` |
| POST | `/api/launch` | 启动应用 | `{name}` | `{ok:true, name, already?:bool}` |
| POST | `/api/scan` | 重扫桌面 | — | `{ok:true}` |
| GET | `/api/habits` | 习惯统计 | — | `{habits:[...]}` |
| GET | `/api/running` | 运行中应用 | — | `{running:[{pid,name,title,hwnd,hung,app}]}` |
| POST | `/api/running/activate` | 激活窗口 | `{pid, hwnd}` | `{ok:true}` |
| GET | `/api/workflows` | 工作流列表 | — | `{workflows:[{id,name,nodeCount,disabled,injectId}]}` |
| POST | `/api/workflows/:tabId/run` | 触发工作流 | `{name?}` | `{ok:true, tabId}` |
| GET | `/api/project/next` | 下个项目编号 | — | `{number, template:[目录名]}` |
| POST | `/api/project/new` | 新建项目 | `{name}` | `{ok:true, root, number, dirs}` |
| GET | `/api/stock` | 行情 | — | `{watchlist:[代码], quotes:[{code,name,price,prevClose,changePct}]}` |
| POST | `/api/watchlist` | 保存自选股 | `{codes:[...]}` | `{ok:true}` |
| GET | `/api/news` | 新闻 | — | `{items:[{cat,title,link,date}]}` |
| GET | `/api/knowledge` | 今日知识 | — | `{date, entry:{file,title,snippet}}` |
| GET | `/api/suggestions` | 建议列表 | — | `{suggestions:[{id,type,name,reason,action,status}]}` |
| POST | `/api/suggestions/:id/approve` | 采纳建议 | — | `{ok:true, deploy:{deployed,message}}` |
| GET | `/api/todos` | 待办列表 | — | `{todos:[{id,text,done,priority,urgent,repeat,repeatConfig,nextDue,source}]}` |
| POST | `/api/todos` | 新增待办 | `{text, priority?, urgent?, repeat?, repeatConfig?, nextDue?}` | `{ok:true, item}` |
| POST | `/api/todos/:id/toggle` | 完成/取消 | — | `{ok:true, todo}` |
| DELETE | `/api/todos/:id` | 删除待办 | — | `{ok:true}` |
| POST | `/api/todos/generate` | 从建议生成 | — | `{ok:true, added}` |
| GET | `/api/drives` | 磁盘列表 | — | `{drives:[{id,name,fs,size,free,type}]}` |
| GET | `/api/drives/list?p=` | 列目录 | — | `{entries:[{name,isDir,size,path}]}` |
| GET | `/api/recent-dirs` | 最近打开目录 | — | `{dirs:[{path,name,time}]}` |
| GET | `/api/search?q=` | 全局搜文件 | — | `{results:[{name,path,isDir}]}` |
| POST | `/api/open` | 打开路径 | `{path}` | `{ok:true}` |
| POST | `/api/chat` | AI 对话 | `{messages:[{role,content}], providerId?, model?}` | `{ok:true, reply}` |
| GET | `/api/chat/config` | 对话配置状态 | — | `{configured, providers:[{id,name,models}], currentProvider, currentModel}` |
| POST | `/api/chat/config` | 保存配置 | `{providerId,apiKey}` 或 `{currentProvider}` 等 | `{ok:true}` |
| POST | `/api/chat/models` | 拉供应商模型 | `{providerId}` | `{ok:true, models}` |
| GET | `/api/chat/history` | 对话历史 | — | `{history:[...]}` |
| POST | `/api/shutdown` | 关闭全部服务 | — | `{ok:true}`（随后进程自灭） |
| GET | `/icons/<文件名>` | 应用图标静态服务 | — | PNG 二进制 |

**★坑**：`/icons/` 的 URL 路径带中文/百分号编码，`path.basename(p)` 后必须 `decodeURIComponent` 再取一次 basename 防穿越。

---

## 5. 数据文件（data/ 下的 JSON，字段定义）

| 文件 | 结构 |
|---|---|
| `apps.json` | `[{name, path, target, icon, category}]`，category=`common` 或桌面分类文件夹名 |
| `habits.json` | `[{name, count, lastUsed(ISO), days:[星期数字], times:[小时数字]}]`，times 最多留 200 条 |
| `todos.json` | `[{id, text, done, source:manual\|auto, createdAt, priority:high\|medium\|low, urgent, repeat:daily\|weekly\|monthly\|yearly\|null, repeatConfig, nextDue:"YYYY-MM-DD"}]` |
| `suggestions.json` | `[{id, type:quicklaunch\|remind, name, reason, action, status:pending\|approved, createdAt}]` |
| `stock-watchlist.json` | `["600000","000001"]` |
| `config.json` | `{currentProvider, currentModel, providers:{<id>:{apiKey, models?}}}` |
| `chat-history.json` | `[{role, content, ts}]`，最多 200 条 |
| `news-sources.json` | `[{id, name, rss}]` |
| `memory/daily-learning.json` | `{date:"YYYYMMDD", entry}` |
| `icons/` | 提取的应用图标 PNG |

---

## 6. 前端 UI 规格

### 6.1 整体布局
单页应用，左侧竖向玻璃图标导航栏切换 4 个视图 + 底部资讯跑马灯 + 顶部品牌时间栏：

- **顶栏**：左=品牌徽标 + 标题（★ 可改标题文字）+ 时段问候语（早上好/下午好/晚上好，按当前小时）；右=时钟日期、语音输入按钮、工作流按钮、勿扰开关。
- **左侧导航**（玻璃拟态图标按钮，每项渐变色背板 + emoji + 中文标签）：`屏保 / 驾驶舱 / 文件 / 待办 / 对话`。
- **底部状态栏**：系统在线指示 + 服务状态 + 「打开工作流画布」「⏻ 关闭工作台」。

### 6.2 驾驶舱（首页）视图
四块仪表（驾驶舱风格圆形表盘/数字）→ 三列内容 → 磁盘条：
- 仪表区：今日待办完成环、自选股今日涨跌、工作流引擎数量、系统服务（API/Node-RED 两个状态灯）。
- 左列「应用启动器」：搜索框 + 应用网格（卡片=真实图标 + 名称，点击启动）。
- 中列「今日待办」（前 5 条 + 从建议生成/全部按钮）+「工作流」（列表：名称 + 运行按钮 + 新建项目/打开画布）。
- 右列「行情」（自选股列表，红涨绿跌，字段缺失显示 --）+「建议」（每条含采纳/忽略按钮）。
- 底部磁盘占用条（每盘一个色条 + 总占用）。

### 6.3 其他视图
- **文件**：全局搜入口 + 磁盘卡片网格（单击进入浏览、双击资源管理器打开）+ 目录列表（面包屑导航）+ 最近打开列表。
- **待办**：输入框 + 优先级/紧急/周期选择器（选「每周」出现星期选择，选「每月」出现日期选择，选「每年」出现月+日）+ 待办列表（勾选完成、删除）。
- **对话**：供应商下拉 + 模型下拉 + 设置按钮（弹窗逐个供应商填 API Key，填完自动拉模型列表）+ 消息流 + 输入框。
- **屏保**：**NASA 3D 行星背景**（见 §11 附录，必须原码复制）+ 四个角各放一个仪表（复用驾驶舱仪表数据），点击任意处退出。

### 6.4 视觉风格（必须符合）
- 配色：石墨黑底（`#0a0f1a` 系）+ 赛博青主光（`#22d3ee` / `#2563eb`）+ 少量琥珀点缀。红=跌/紧急，绿=涨/完成。
- 质感：毛玻璃（`backdrop-filter: blur`）、卡片细边框 + 青色光晕 hover、科技感小标签。
- 动效：入场「启动扫描」动画（扫描线 + 齿轮环 + 标题逐字浮现）；顶部标题字母闪烁故障效果；背景星尘粒子 + 鼠标跟随光晕。
- **全屏背景**：一个固定全屏的 3D 行星场景（见 §11），页面其它所有元素叠在其上。背景有拖拽旋转 + 滚轮缩放交互；切换离开「屏保」视图时自动降帧省电。
- 图标优先用软件真实图标（`/icons/`），缺失回退 emoji。
- 中文界面；文案要有科技感但别堆砌术语。

### 6.5 前端关键交互
- 全页 `fetch('http://localhost:1999/...')`（API_BASE 常量集中定义）。
- 所有失败请求用轻量 toast 提示，不弹窗。
- 30 秒轮询刷新磁盘数据；页面加载后自动刷一次全部数据。
- 勿扰开关：开启后隐藏习惯推荐、资讯区变暗。
- 语音输入：Web Speech API（`webkitSpeechRecognition`），点击🎤说话，识别文字填入当前输入框。
- 页面骨架里要有一个全屏背景容器（如 `<div id="earthBg">`，`position:fixed; inset:0; z-index:0`），供 §11 的 3D 背景挂载；普通视图内容在其上层（z-index ≥1）。

---

## 7. 辅助脚本规格

### 7.1 `server/desktop-scan.ps1`（桌面扫描）
英文注释。流程：取桌面路径 → `WScript.Shell` 建快捷方式对象 → 遍历三类来源（§3.1）→ 对每个目标 `ExtractAssociatedIcon` 提图标存 `data/icons/<名>.png` → 组装记录 → `ConvertTo-Json` **写入 UTF-8 无 BOM 文件** `data/apps.json` → 输出 `scanned: N`。函数：`Get-Target($lnk)` 解析快捷方式目标、`Get-IconPng` 提取图标（已有则跳过）。

### 7.2 `server/read-em-stocks.py`（读东财自选股）
搜索 `<东财安装目录>\config\User\<数字id>\self_stock.db`，查 `selfstock` 表 `group_id='1'`（默认自选组）的 `stock_code_arr`（逗号分隔 `市场.代码`），只留 6 位数字代码，去重，stdout 输出 JSON 数组。无则输出 `[]`。

### 7.3 `server/read-recent-dirs.py`（读最近打开文件夹）
遍历 `%APPDATA%\Microsoft\Windows\Recent\*.lnk`，用 `win32com` 解析目标，只留「目录」项，按 .lnk 创建时间倒序，去重，stdout 输出 JSON。**无 pywin32 时返回 `[]`，绝不能报错崩溃**。

### 7.4 `server/winact.cs`（窗口激活原生工具）
C# 控制台程序：参数 `hwnd`，`ShowWindowAsync(hwnd, SW_RESTORE=9)`（先判断 `IsIconic`）→ `SetForegroundWindow` → 退出码约定：0=成功，4=窗口句柄失效，5=窗口假死。用 `csc //nologo /out:winact.exe winact.cs` 编译。保留源码便于重编译。

### 7.5 `server/providers.js`（供应商注册表，★ 可扩展）
每个供应商一项：`{id, name, label, baseUrls[], models:[{id,label}], buildHeaders(key), buildBody(model,messages), parseResponse(data)}`。内置：Claude（Anthropic API）、千问、DeepSeek、Kimi、小米 MiMo。对话模块 `chat.js` 只认这个注册表，新增供应商 = 加一项，不动主逻辑。

---

## 8. 建议构建顺序

按依赖排序，每一步做完先自测再继续：

1. **骨架**：目录结构 + `npm init + install node-red` + settings.js + start-all.js + bat。
2. **API 服务**：api-server.js 起 1999，先做 `/api/apps` `/api/launch` `/api/habits`（含 desktop-scan.ps1），浏览器 `curl` 验证。
3. **前端壳**：index.html + style.css + app.js，实现驾驶舱布局 + 应用启动器，跑通「点图标启动软件」。
4. **待办 + 建议**：todos.js 全套 + suggestions/learning 生成与审批。
5. **工作流**：接上 Node-RED，实现列表 + 触发 + 新建项目流程。
6. **文件系统**：drives / listDir / recent-dirs / open。
7. **行情 + 新闻**：stock.js（GBK 解码）+ news.js。
8. **AI 对话**：providers.js + chat.js + 前端对话页。
9. **运行中应用**：running.js + winact.exe。
10. **收尾**：关闭服务、屏保视图、动效打磨、全局搜索入口。

---

## 9. 验收清单（完工前逐项打勾，不通过就修）

1. ✅ 双击 bat 能一键启动，浏览器自动打开首页，Node-RED 画布可访问 `/admin`。
2. ✅ 首页能列出本机软件（图标真实），点击能启动，常用软件排到前面。
3. ✅ 重扫桌面后新软件出现，旧数据不丢。
4. ✅ 待办可增删改查；设「每周一」的待办在下周一自动重现并变未完成。
5. ✅ 新建项目：输入名字 → 生成编号文件夹骨架 → 资源管理器自动打开。
6. ✅ 行情显示涨跌；未配置任何自选股来源时页面不报错。
7. ✅ 底部资讯跑马灯有内容滚动（断网时静默降级）。
8. ✅ 对话页能切换供应商；填了 key 的供应商能正常回复；历史能翻出来。
9. ✅ 工作流面板列出画布里所有流程；点运行能触发；「一键启动 XX」建议采纳后列表立刻出现新流程。
10. ✅ 点「运行中」能切到微信等托盘应用；假死应用给出友好提示。
11. ✅ 点「关闭工作台」后三个进程全部退出。
12. ✅ 所有中文正常显示（无乱码），页面在 1920×1080 下布局完整。
13. ✅ 完全断网时首页仍能打开、应用能启动、待办能用（仅行情/新闻/对话降级）。
14. ✅ 屏保视图显示全屏 3D 行星背景（§11）：地球/云层/卫星轨道/月球四要素齐全，可拖拽旋转、滚轮缩放，切走视图后不挡交互，控制台无 404/报错。

---

## 10. 交付说明（给使用者的留言）

- 所有数据存在 `data/`，删掉某 JSON 文件即可重置对应功能（习惯、待办、建议等）。
- API Key 存在 `data/config.json`，**别把这个文件发给别人**。
- 改端口改 `§1` 配置 + `settings.js`；改供应商改 `providers.js`；改自选股来源改 `stock.js` 顶部常量。
- 界面标题、导航标签都是 HTML 里的静态文字，直接改。
- 首次运行若 Node-RED 报错，先删 `flows.json` 让它重建空画布。

---

## 11. 附录：全屏 3D 行星背景（原码，直接复制不要重写）

本附录是屏保视图的**全屏动态背景**：一个程序化生成的地球 + 云层 + 卫星轨道 + 月球。**整段原样保存为 `public/js/earth-bg.js`，一字不改**——视觉效果全部由具体参数决定（粒子数、噪声种子、轨道半径、倾角、颜色），任何"重写"都会改变成品。这是保证"一模一样"的唯一方式。

### 11.0 依赖（离线）
背景基于 **Three.js** 和 **SimplexNoise**，两个库都是本地文件，页面加载全局变量 `THREE` / `SimplexNoise`：

| 文件 | 大小 | 下载源 | 保存到 |
|---|---|---|---|
| `three.min.js`（r128 全局版，非 module 版） | ~950KB | `https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js` | `public/vendor/three.min.js` |
| `simplex-noise.min.js` | ~11KB | `https://cdn.jsdelivr.net/npm/simplex-noise@2.4.0/simplex-noise.min.js` | `public/vendor/simplex-noise.min.js` |

**必须用 r128 全局版 three**：附录代码引用的是全局 `THREE`，不兼容 ES module 版（`import` 那种不行）。下载后校验文件能打开、浏览器控制台无 404。这是全流程唯一需要联网的一步，完成后即离线可用。

### 11.1 页面挂载（index.html）
在 `<head>` 引依赖，`<body>` 里放容器，`</body>` 前引背景脚本（三处位置都已有占位，对号入座）：

```html
<!-- head 末尾：CSS 之前引 three（同步，全局 THREE） -->
<script src="/vendor/three.min.js"></script>
<script src="/vendor/simplex-noise.min.js"></script>

<!-- body 起始处：全屏背景容器 -->
<div id="earthBg" style="position:fixed;inset:0;z-index:0;overflow:hidden"></div>

<!-- body 末尾（app.js 之后）：背景脚本 -->
<script defer src="/js/earth-bg.js"></script>
```

**关键约定**：
- 容器必须 `position:fixed; inset:0; z-index:0`。页面其它内容 `z-index:1+`，否则被背景盖住。
- 背景挂到 `#earthBg` 元素上（`PointerEvent` 绑定它），所以**面板/卡片不要铺满容器**，否则会挡住拖拽。
- 背景只在「屏保」视图激活时全帧渲染；切到其它视图自动降到 15fps 兜底。若你的屏保视图 id 不叫 `view-screensaver`，把代码里的选择器同步改掉。

### 11.2 原码（保存为 `public/js/earth-bg.js`）

```javascript
/* ==========================================
   NASA-Punk Earth · 全屏 3D 行星背景
   1:1 复刻自 NASA-Punk Observatory (scripts/planets/earth.js)
   仅改交互层：PointerEvent 绑定 #earthBg 容器，滚轮缩放
   ========================================== */
(function nasaEarthBG() {
  const container = document.getElementById('earthBg');
  if (!container || typeof THREE === 'undefined' || typeof SimplexNoise === 'undefined') return;

  // ============ Three.js 场景 ============
  const scene  = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 1000);

  const INITIAL_ZOOM = 25;
  camera.position.z  = INITIAL_ZOOM;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1));
  container.appendChild(renderer.domElement);

  // 帧率上限 30fps：行星自转 30fps 肉眼看不出差别，GPU 负载减半以上
  const FRAME_INTERVAL = 1000 / 30;
  // 后台帧率上限 15fps（非屏保视图时可见性兜底）
  const FRAME_INTERVAL_BG = 1000 / 15;
  let lastFrameTime = 0;

  // 交互状态（原版 InteractionState 精简，保留拖拽/缩放核心）
  const State = {
    isDragging: false,
    prev: { x: 0, y: 0 },
    targetRotationX: 0.2,
    targetRotationY: 0.0,
    initialZ: INITIAL_ZOOM
  };

  // ============ 层级容器 ============
  const group = new THREE.Group();
  scene.add(group);

  // 轴倾角 23.44°
  const earthTiltGroup = new THREE.Group();
  earthTiltGroup.rotation.z = 23.44 * (Math.PI / 180);
  group.add(earthTiltGroup);

  const earthSystemGroup = new THREE.Group();
  earthTiltGroup.add(earthSystemGroup);

  const leoGroup = new THREE.Group();
  earthTiltGroup.add(leoGroup);

  const moonSystemGroup = new THREE.Group();
  moonSystemGroup.rotation.z = 5.14 * (Math.PI / 180);
  group.add(moonSystemGroup);

  group.rotation.x = 0.2;
  group.rotation.y = 0.0;

  // ============ A. 程序化地球（6 万粒子） ============
  function createEarth() {
    const landParticles = 60000;
    const landPos       = [];
    const landColors    = [];
    const noiseGen      = new SimplexNoise('seed-terra-firma-v2');

    const colLandBase = new THREE.Color('#3e6b48');
    const colLandHigh = new THREE.Color('#9abf8a');
    const colPeak     = new THREE.Color('#ffffff');

    for (let i = 0; i < landParticles; i++) {
      const rBase = 5.0;
      const theta = Math.random() * Math.PI * 2;
      const phi   = Math.acos(2 * Math.random() - 1);

      let x = rBase * Math.sin(phi) * Math.cos(theta);
      let y = rBase * Math.sin(phi) * Math.sin(theta);
      let z = rBase * Math.cos(phi);

      let n = 0;
      n += noiseGen.noise3D(x * 0.15, y * 0.15, z * 0.15) * 1.2;
      n += noiseGen.noise3D(x * 0.6, y * 0.6, z * 0.6) * 0.25;

      if (n > 0.1) {
        let h = (n - 0.1) * 1.2;
        const reliefScale = 0.06;
        const rMod = rBase + (Math.max(0, h) * reliefScale);
        const scale = rMod / rBase;
        landPos.push(x * scale, y * scale, z * scale);

        let c = new THREE.Color();
        if (h < 0.5) {
          c.copy(colLandBase).lerp(colLandHigh, h / 0.5);
        } else {
          c.copy(colLandHigh).lerp(colPeak, Math.min(1, (h - 0.5) * 2.0));
        }
        landColors.push(c.r, c.g, c.b);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(landPos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(landColors, 3));

    const mat = new THREE.PointsMaterial({
      size: 0.045, vertexColors: true, transparent: true, opacity: 0.9
    });
    earthSystemGroup.add(new THREE.Points(geo, mat));

    // 地球参考网格
    const wireGeo = new THREE.WireframeGeometry(new THREE.SphereGeometry(5.0, 24, 24));
    const wireMat = new THREE.LineBasicMaterial({ color: 0x3b4e6b, transparent: true, opacity: 0.08 });
    earthSystemGroup.add(new THREE.LineSegments(wireGeo, wireMat));
  }
  createEarth();

  // ============ B. 云层（2 万粒子） ============
  const cloudGroup = new THREE.Group();
  earthSystemGroup.add(cloudGroup);

  function createClouds() {
    const cloudParticles = 20000;
    const cloudPos       = [];
    const cloudGen       = new SimplexNoise('cloud-layer-v3');

    for (let i = 0; i < cloudParticles; i++) {
      const r     = 5 + 0.2 + Math.random() * 0.1;
      const theta = Math.random() * Math.PI * 2;
      const phi   = Math.acos(2 * Math.random() - 1);
      const x     = r * Math.sin(phi) * Math.cos(theta);
      const y     = r * Math.sin(phi) * Math.sin(theta);
      const z     = r * Math.cos(phi);

      let n = cloudGen.noise3D(x * 0.15, y * 0.1, z * 0.15);
      n += 0.4 * cloudGen.noise3D(x * 0.8, y * 0.8, z * 0.8);

      if (n > 0.3) cloudPos.push(x, y, z);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(cloudPos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffffff, size: 0.06, transparent: true, opacity: 0.35
    });
    cloudGroup.add(new THREE.Points(geo, mat));
  }
  createClouds();

  // ============ C. LEO 卫星群（4 条轨道） ============
  const leoSats = [];

  function createLEOSatellites() {
    const colors       = [0xffffff, 0xe06236, 0x7da5c6, 0xffffff];
    const radii        = [6.0, 6.5, 5.8, 7.0];
    const speeds       = [0.005, -0.003, 0.006, 0.002];
    const inclinations = [0, Math.PI / 2, Math.PI / 4, -Math.PI / 6];

    for (let i = 0; i < 4; i++) {
      const orbitContainer = new THREE.Group();
      orbitContainer.rotation.z = inclinations[i];
      leoGroup.add(orbitContainer);

      const curve    = new THREE.EllipseCurve(0, 0, radii[i], radii[i], 0, 2 * Math.PI, false, 0);
      const geometry = new THREE.BufferGeometry().setFromPoints(curve.getPoints(64));
      const line     = new THREE.Line(geometry, new THREE.LineDashedMaterial({
        color: colors[i], opacity: 0.15, transparent: true, dashSize: 0.3, gapSize: 0.3
      }));
      line.computeLineDistances();
      line.rotation.x = Math.PI / 2;
      orbitContainer.add(line);

      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.05), new THREE.MeshBasicMaterial({ color: colors[i] }));
      orbitContainer.add(mesh);
      leoSats.push({ mesh, radius: radii[i], speed: speeds[i], angle: Math.random() * Math.PI * 2 });
    }
  }
  createLEOSatellites();

  // ============ D. 月球（1200 粒子） ============
  const moonBodyGroup = new THREE.Group();
  moonSystemGroup.add(moonBodyGroup);
  let moonAngle    = 0;
  const moonRadius = 8.5;

  function createMoon() {
    const curve     = new THREE.EllipseCurve(0, 0, moonRadius, moonRadius, 0, 2 * Math.PI, false, 0);
    const geometry  = new THREE.BufferGeometry().setFromPoints(curve.getPoints(128));
    const orbitLine = new THREE.Line(geometry, new THREE.LineDashedMaterial({
      color: 0xaaaaaa, opacity: 0.08, transparent: true, dashSize: 0.5, gapSize: 0.5
    }));
    orbitLine.computeLineDistances();
    orbitLine.rotation.x = Math.PI / 2;
    moonSystemGroup.add(orbitLine);

    const moonParticles = 1200;
    const mPos          = [];
    const mColors       = [];
    const moonGen       = new SimplexNoise('luna-v2-refined');

    const colMaria    = new THREE.Color('#1f242b');
    const colHigh     = new THREE.Color('#e6e8eb');
    const colRegolith = new THREE.Color('#7a7e85');

    for (let i = 0; i < moonParticles; i++) {
      const r     = 0.8;
      const theta = Math.random() * Math.PI * 2;
      const phi   = Math.acos(2 * Math.random() - 1);
      const x     = r * Math.sin(phi) * Math.cos(theta);
      const y     = r * Math.sin(phi) * Math.sin(theta);
      const z     = r * Math.cos(phi);
      mPos.push(x, y, z);

      let n       = moonGen.noise3D(x * 2.5, y * 2.5, z * 2.5);
      let nDetail = moonGen.noise3D(x * 6.0, y * 6.0, z * 6.0) * 0.3;
      let val     = (n + nDetail + 1) / 2;
      let c       = new THREE.Color();
      if (val < 0.45) {
        c.copy(colMaria).lerp(colRegolith, val / 0.45);
      } else {
        c.copy(colRegolith).lerp(colHigh, (val - 0.45) / 0.55);
      }
      mColors.push(c.r, c.g, c.b);
    }

    const moonGeo = new THREE.BufferGeometry();
    moonGeo.setAttribute('position', new THREE.Float32BufferAttribute(mPos, 3));
    moonGeo.setAttribute('color', new THREE.Float32BufferAttribute(mColors, 3));
    const moonPoints = new THREE.Points(moonGeo, new THREE.PointsMaterial({
      size: 0.045, vertexColors: true, transparent: true, opacity: 1.0
    }));
    moonBodyGroup.add(moonPoints);

    const wireGeo = new THREE.WireframeGeometry(new THREE.SphereGeometry(0.8, 16, 16));
    const wireMat = new THREE.LineBasicMaterial({ color: 0x5d6d7e, transparent: true, opacity: 0.15 });
    moonBodyGroup.add(new THREE.LineSegments(wireGeo, wireMat));
  }
  createMoon();

  // ============ 交互：PointerEvent 绑定容器 ============
  container.style.touchAction = 'none';

  container.addEventListener('pointerdown', (e) => {
    if (e.target !== container) return;
    State.isDragging = true;
    State.prev = { x: e.clientX, y: e.clientY };
    try { container.setPointerCapture(e.pointerId); } catch (err) {}
  });

  container.addEventListener('pointermove', (e) => {
    if (!State.isDragging) return;
    const dx = e.clientX - State.prev.x;
    const dy = e.clientY - State.prev.y;
    State.targetRotationY += dx * 0.005;
    State.targetRotationX += dy * 0.005;
    State.prev = { x: e.clientX, y: e.clientY };
  });

  container.addEventListener('pointerup', () => { State.isDragging = false; });
  container.addEventListener('pointercancel', () => { State.isDragging = false; });

  // 滚轮缩放
  container.addEventListener('wheel', (e) => {
    e.preventDefault();
    State.initialZ *= (1 + e.deltaY * 0.001);
    State.initialZ = Math.max(12, Math.min(60, State.initialZ));
  }, { passive: false });

  // ============ resize 同步 ============
  function onResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }
  window.addEventListener('resize', onResize);

  // ============ 可见性暂停（省电） ============
  // 全屏地球只在“屏保”视图可见。离开屏保即暂停渲染，回到屏保时从停下的位置继续。
  let running = true;
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    if (running) animate();
  });
  window.__earthBgPause = () => { running = false; };
  window.__earthBgResume = () => { if (!running) { running = true; lastFrameTime = 0; animate(); } };

  // ============ 动画循环 ============
  function animate(now) {
    if (!running) return;
    requestAnimationFrame(animate);

    // 非屏保视图降帧：15fps 兜底
    const active = document.getElementById('view-screensaver')?.classList.contains('active');
    const interval = active ? FRAME_INTERVAL : FRAME_INTERVAL_BG;
    if (now - lastFrameTime < interval) return;
    lastFrameTime = now;

    // 地球自转
    earthSystemGroup.rotation.y += 0.0015;
    // 云层差速
    cloudGroup.rotation.y += 0.0005;

    // LEO 卫星
    leoSats.forEach(sat => {
      sat.angle += sat.speed;
      sat.mesh.position.x = sat.radius * Math.cos(sat.angle);
      sat.mesh.position.z = sat.radius * Math.sin(sat.angle);
      sat.mesh.rotation.y += 0.02;
      sat.mesh.rotation.z = -sat.angle;
    });

    // 月球公转 & 自转
    moonAngle += 0.0002;
    moonBodyGroup.position.x = moonRadius * Math.cos(moonAngle);
    moonBodyGroup.position.z = moonRadius * Math.sin(moonAngle);
    moonBodyGroup.rotation.y = moonAngle;

    // 交互平滑
    group.rotation.y += (State.targetRotationY - group.rotation.y) * 0.1;
    group.rotation.x += (State.targetRotationX - group.rotation.x) * 0.1;
    camera.position.z = State.initialZ;

    renderer.render(scene, camera);
  }
  animate();
})();
```

### 11.3 验收（加进 §9 检查项）
- 背景在地球粒子、云层、卫星轨道、月球四要素齐全；打开屏保视图后行星可见。
- 鼠标拖拽能旋转行星，滚轮能缩放（缩放范围 12~60）。
- 切换离开屏保视图后，页面滚动/交互正常，背景不挡点击。
- 浏览器控制台无 404（`three.min.js` / `simplex-noise.min.js` 都加载成功）、无红色报错。
- 离线断网刷新页面，背景照常显示（依赖都在本地）。

---

## 12. 附录：前端完整原码（直接复制，个人项按清单改）

本节是 §6 界面规格的**可运行原码**：六个文件 + 三个离线依赖。整段原样复制到对应路径，页面外观就与作者一致。任何「重写」「简化」「重构」都会改变成品，不要做。

文件清单：

| 文件 | 作用 | 复制到 |
|---|---|---|
| index.html | 页面骨架 + 四视图 DOM + 弹窗 | public/index.html |
| style.css | 全部视觉（NASA 观测台风格） | public/css/style.css |
| app.js | 业务逻辑 + 入场动画 + 特效 | public/js/app.js |
| letter-glitch.js | 品牌标题字符故障 | public/js/letter-glitch.js |
| logoloop.js | 资讯跑马灯引擎 | public/js/logoloop.js |
| favicon.svg | 站点图标 | public/favicon.svg |
| gsap.min.js（依赖） | 入场动画/光晕引擎 | public/vendor/gsap.min.js |
| Jura / Roboto Mono 字体（依赖） | 界面字体 | public/vendor/fonts/ |

（3D 背景 three / simplex-noise 依赖见 §11。）

### 12.0 ★ 个人项修改清单（生成后按目标用户调整）

原码直接复制即可运行，但下面 4 处是作者的个人定制，**必须**按目标用户改（不调整也能跑，但会出现作者的名字/软件）：

1. **问候语**（app.js 第 121 行）—— 内容为 `${greet}，老板`。改成目标用户的称呼（如 `${greet}，您好`）。
2. **应用 emoji 兜底表**（app.js 第 164-177 行 `getAppIcon`）—— 含一些示例软件条目的图标映射。按目标用户常用软件增删条目。
3. **仪表盘**—— 可自定义仪表卡片（源码 `updateTodoGauge` 等），按目标用户需求增删。
4. **全局搜**（app.js 第 1006-1016 行 `openGlobalSearch` + index.html 文件页按钮）—— 依赖第三方全局搜索工具，目标用户没有就删除按钮与函数。

其它可改：页面标题「工作站」（index.html 第 6 行 `<title>` 与顶栏品牌文字）；侧边栏的固定应用入口按需通过环境变量 FIXED_APPS_JSON 配置。

### 12.1 依赖下载（2 项，保存到 public/vendor/，唯一联网步骤）

| 依赖 | 保存到 | 下载源 |
|---|---|---|
| gsap.min.js（3.12 全局版） | public/vendor/gsap.min.js | https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js |
| Jura 字体（Light/Medium/Bold 三个 ttf） | public/vendor/fonts/Jura-Light.ttf / Jura-Medium.ttf / Jura-Bold.ttf | https://fonts.google.com/specimen/Jura → Download family |
| Roboto Mono 字体（Light/Regular 两个 ttf） | public/vendor/fonts/RobotoMono-Light.ttf / RobotoMono-Regular.ttf | https://fonts.google.com/specimen/Roboto+Mono → Download family |

注意：
- 字体必须按 style.css 的 `@font-face` src 精确命名（5 个 ttf）。若下载到的是 woff2，把 style.css 里对应 `format('truetype')` 改成 `format('woff2')` 即可。
- 断网环境最稳：直接把作者机器 `public/vendor/` 下 gsap.min.js 和 fonts/ 五个文件拷过去。


### 12.2 `index.html`（原码（已移除私有软件按钮））

```
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>工作站</title>
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="stylesheet" href="/css/style.css">
  <!-- 本地离线 UI 组件库 -->
  <script src="/vendor/gsap.min.js"></script>
</head>
<body>
  <!-- 背景特效层（由 JS 生成） -->
  <div id="dustLayer"></div>

  <!-- NASA 3D 行星背景（earth-bg.js 渲染） -->
  <div id="earthBg" style="position:fixed;inset:0;z-index:0;overflow:hidden"></div>

  <!-- NASA 品牌彩条（红橙黄蓝） -->
  <div class="nasa-stripe" aria-hidden="true">
    <div class="stripe-seg s-1"></div>
    <div class="stripe-seg s-2"></div>
    <div class="stripe-seg s-3"></div>
    <div class="stripe-seg s-4"></div>
  </div>

  <!-- 动态光晕跟随光标（GSAP，pointer-events 穿透） -->
  <div class="cursor-glow" id="cursorGlow"></div>

  <!-- 启动扫描遮罩（入场后淡出） -->
  <div class="boot-veil" id="bootVeil">
    <div class="boot-scanline"></div>
    <div class="boot-grid"></div>
    <div class="intro-gear">
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="44" stroke="#2563eb" stroke-width="4" fill="none" stroke-dasharray="6 4"/>
        <circle cx="50" cy="50" r="32" stroke="#3b82f6" stroke-width="2" fill="none" stroke-dasharray="14 5"/>
        <circle cx="50" cy="50" r="18" stroke="#60a5fa" stroke-width="3" fill="none" stroke-dasharray="3 4"/>
        <circle cx="50" cy="50" r="7" fill="#2563eb"/>
      </svg>
    </div>
    <div class="boot-title">
      <div class="boot-title-line"></div>
      <span class="boot-title-char">工</span><span class="boot-title-char">作</span><span class="boot-title-char">站</span>
      <div class="boot-title-line"></div>
    </div>
    <div class="boot-sub">PRIME STATION · 稳定专注</div>
  </div>

  <!-- 顶栏：品牌 + 时间 -->
  <header class="marquee glass">
    <div class="marquee-left">
      <div class="brand-row">
        <div class="brand-emblem">
          <svg class="brand-ring" viewBox="0 0 120 120">
            <circle cx="60" cy="60" r="54" stroke="#2563eb" stroke-width="1.5" fill="none" stroke-dasharray="4 6"/>
            <circle cx="60" cy="60" r="42" stroke="#3b82f6" stroke-width="1" fill="none" stroke-dasharray="1 5"/>
            <circle cx="60" cy="60" r="16" stroke="#60a5fa" stroke-width="2.5" fill="none" stroke-dasharray="8 4"/>
          </svg>
          <svg class="brand-dot" viewBox="0 0 120 120">
            <circle cx="60" cy="60" r="4" fill="#2563eb"/>
          </svg>
        </div>
        <div class="brand-text">
          <h1 class="title" id="glitchTitle"><span class="title-inner">工作站</span></h1>
          <span class="title-sub" id="greeting">早上好</span>
        </div>
      </div>
    </div>
    <div class="marquee-right">
      <div class="time-block">
        <span class="time" id="clock">--:--</span>
        <span class="date" id="date"></span>
      </div>
      <button class="neon-btn sm" id="btnVoice" title="语音输入" onclick="window.voiceInput && window.voiceInput()"><span class="hoverEffect"><div></div></span>🎤 语音</button>
      <button class="neon-btn sm" onclick="openWorkflow()"><span class="hoverEffect"><div></div></span>工作流</button>
      <div class="reject-checkbox" title="勿扰模式：隐藏习惯推荐、变淡资讯">
        <div class="checkbox-wrapper">
          <input type="checkbox" id="focusToggle" onchange="toggleFocusMode(this.checked)">
          <label for="focusToggle">
            <span class="tick_mark"></span>
          </label>
        </div>
      </div>
    </div>
  </header>

  <!-- 主体：左侧导航 + 视图区 -->
  <div class="app-body">
    <!-- 左侧导航栏（GlassIcons 玻璃图标） -->
    <nav class="sidebar icon-btns" id="sidebar">
      <button class="icon-btn active" aria-label="屏保" data-view="screensaver" onclick="switchView('screensaver')">
        <span class="icon-btn__back" style="background: linear-gradient(hsl(200, 80%, 45%), hsl(180, 70%, 40%))"></span>
        <span class="icon-btn__front"><span class="icon-btn__icon">🌌</span></span>
        <span class="icon-btn__label">屏保</span>
      </button>
      <button class="icon-btn" data-view="home" aria-label="驾驶舱" onclick="switchView('home')">
        <span class="icon-btn__back" style="background: linear-gradient(hsl(208, 90%, 50%), hsl(223, 90%, 50%))"></span>
        <span class="icon-btn__front"><span class="icon-btn__icon">🛰️</span></span>
        <span class="icon-btn__label">驾驶舱</span>
      </button>
      <button class="icon-btn" data-view="files" aria-label="文件" onclick="switchView('files')">
        <span class="icon-btn__back" style="background: linear-gradient(hsl(283, 90%, 50%), hsl(268, 90%, 50%))"></span>
        <span class="icon-btn__front"><span class="icon-btn__icon">📁</span></span>
        <span class="icon-btn__label">文件</span>
      </button>
      <button class="icon-btn" data-view="todos" aria-label="待办" onclick="switchView('todos')">
        <span class="icon-btn__back" style="background: linear-gradient(hsl(123, 90%, 40%), hsl(108, 90%, 40%))"></span>
        <span class="icon-btn__front"><span class="icon-btn__icon">✅</span></span>
        <span class="icon-btn__label">待办</span>
      </button>
      <button class="icon-btn" data-view="chat" aria-label="对话" onclick="switchView('chat')">
        <span class="icon-btn__back" style="background: linear-gradient(hsl(43, 90%, 50%), hsl(28, 90%, 50%))"></span>
        <span class="icon-btn__front"><span class="icon-btn__icon">💬</span></span>
        <span class="icon-btn__label">对话</span>
      </button>
            <div class="nav-spacer"></div>
      <div class="nav-status"><span class="status-dot"></span></div>
    </nav>

    <!-- 视图容器 -->
    <main class="view-container">

      <!-- ===== 首页 ===== -->
      <section class="view" id="view-home">
        <!-- 驾驶舱仪表条 -->
        <div class="cockpit">
          <div class="gauge-card clickable" id="gaugeTodo" onclick="switchView('todos')">
            <div class="gauge-label">今日待办</div>
            <div class="gauge-ring" id="todoRing" style="--pct:0">
              <svg viewBox="0 0 36 36">
                <circle class="ring-track" cx="18" cy="18" r="15.5"></circle>
                <circle class="ring-bar" cx="18" cy="18" r="15.5"></circle>
              </svg>
              <span class="ring-text"><b id="todoDoneNum">0</b><i id="todoTotalNum">/0</i></span>
            </div>
            <div class="gauge-sub" id="todoPct"></div>
          </div>
          <div class="gauge-card" id="gaugeStock">
            <div class="gauge-label">自选股 · 今日</div>
            <div class="gauge-main stock-row" id="stockSummary"><span class="gauge-num dim">--</span></div>
          </div>
          <div class="gauge-card" id="gaugeWorkflow">
            <div class="gauge-label">工作流引擎</div>
            <div class="gauge-main"><span class="gauge-num" id="wfNum">0</span><span class="gauge-unit">个</span></div>
            <div class="gauge-sub" id="wfState">—</div>
          </div>
          <div class="gauge-card" id="gaugeService">
            <div class="gauge-label">系统服务</div>
            <div class="gauge-main svc"><span class="svc-dot ok" id="svcApi"></span><span class="svc-dot ok" id="svcNr"></span></div>
            <div class="gauge-sub" id="svcText">检测中…</div>
          </div>
        </div>

        <div class="stage">
          <!-- 左列：应用启动器（窄） -->
          <section class="stage-col stage-col-left">
            <div class="panel app-panel">
              <div class="panel-head">
                <h2>应用启动器</h2>
                <button class="neon-btn sm" onclick="rescanDesktop()"><span class="hoverEffect"><div></div></span>重扫桌面</button>
              </div>
              <div class="search-box">
                <div class="glow-input">
                  <input type="text" id="appSearch" placeholder="搜索应用…" oninput="filterApps(this.value)">
                </div>
              </div>
              <div class="app-grid" id="appGrid"></div>
            </div>
          </section>

          <!-- 中列：今日待办 + 工作流 -->
          <section class="stage-col stage-col-mid">
            <div class="panel running-panel">
              <div class="panel-head">
                <h2>今日待办</h2>
                <span class="tag" id="miniTodoCount">0</span>
              </div>
              <div class="todo-list" id="miniTodoList"></div>
              <div class="mini-todo-foot">
                <button class="ghost-btn sm" onclick="generateTodos()">从建议生成</button>
                <button class="ghost-btn sm" onclick="switchView('todos')">全部</button>
              </div>
            </div>
            <div class="panel grow">
              <div class="panel-head">
                <h2>工作流</h2>
                <div class="panel-head-right">
                  <span class="tag" id="wfCount">0</span>
                  <button class="neon-btn sm" onclick="openNewProject()"><span class="hoverEffect"><div></div></span>＋新建项目</button>
                  <button class="neon-btn sm" onclick="openWorkflow()"><span class="hoverEffect"><div></div></span>打开画布</button>
                </div>
              </div>
              <div class="workflow-list" id="workflowList"></div>
            </div>
          </section>

          <!-- 右列：行情 + 今日待办 + 建议 -->
          <section class="stage-col stage-col-right">
            <div class="panel">
              <div class="panel-head">
                <h2>行情</h2>
                <div class="panel-head-right">
                  <div class="mini-loader" id="stockLoader" style="display:none"><div class="loader"></div></div>
                  <span class="tag" id="stockStatus">自选</span>
                </div>
              </div>
              <div class="stock-list" id="stockList"></div>
            </div>
            <div class="panel grow">
              <div class="panel-head">
                <h2>建议</h2>
                <span class="tag" id="suggestCount">0</span>
              </div>
              <div class="suggest-list" id="suggestList"></div>
            </div>
          </section>
        </div>

        <!-- 磁盘占用条 -->
        <div class="disk-strip" id="diskStrip">
          <span class="ds-label">磁盘</span>
          <div class="ds-bars" id="diskBars"></div>
          <span class="ds-total" id="diskTotal"></span>
        </div>

        <!-- 底部状态栏 -->
        <footer class="statusbar">
          <span class="status-dot"></span>
          <span id="wfStatus">系统在线</span>
          <span class="status-sep"></span>
          <span>工作流引擎 · Node-RED</span>
          <span class="spacer"></span>
          <button class="neon-btn sm" onclick="openWorkflow()"><span class="hoverEffect"><div></div></span>打开工作流画布</button>
          <button class="neon-btn sm shutdown-btn" onclick="shutdownWorkstation()"><span class="hoverEffect"><div></div></span>⏻ 关闭工作台</button>
        </footer>
      </section>

      <!-- ===== 文件 ===== -->
      <section class="view" id="view-files">
        <div class="panel">
          <div class="panel-head">
            <h2>全局搜</h2>
            <span class="tag">腾讯电脑管家</span>
          </div>
          <div class="global-search">
            <div class="gs-icon">🔍</div>
            <div class="gs-tip">快速搜索电脑上的文件、应用、设置</div>
            <button class="neon-btn" onclick="openGlobalSearch()"><span class="hoverEffect"><div></div></span>打开全局搜</button>
          </div>
        </div>
        <div class="panel grow">
          <div class="panel-head">
            <h2>磁盘</h2>
            <div class="panel-head-right">
              <span class="tag" id="driveStatus">自动检测</span>
              <button class="neon-btn sm" onclick="refreshDrives()"><span class="hoverEffect"><div></div></span>刷新</button>
            </div>
          </div>
          <div class="drive-grid" id="driveGrid"></div>
          <div class="drive-breadcrumb" id="driveBreadcrumb"></div>
          <div class="drive-entries" id="driveEntries"></div>
        </div>
        <div class="panel grow">
          <div class="panel-head">
            <h2>最近打开</h2>
            <div class="panel-head-right">
              <span class="tag" id="recentDirsCount">0</span>
              <button class="neon-btn sm" onclick="loadRecentDirs()"><span class="hoverEffect"><div></div></span>刷新</button>
            </div>
          </div>
          <div class="recent-dirs" id="recentDirsList"></div>
        </div>
      </section>

      <!-- ===== 待办 ===== -->
      <section class="view" id="view-todos">
        <div class="panel">
          <div class="panel-head">
            <h2>待办事项</h2>
            <div class="panel-head-right">
              <span class="tag" id="todoCount">0</span>
              <button class="neon-btn sm" onclick="generateTodos()"><span class="hoverEffect"><div></div></span>从建议生成</button>
            </div>
          </div>
          <div class="todo-input">
            <div class="glow-input">
              <input type="text" id="todoInput" placeholder="新增待办…" onkeydown="if(event.key==='Enter')addTodo()">
            </div>
            <button class="neon-btn sm" onclick="addTodo()"><span class="hoverEffect"><div></div></span>添加</button>
          </div>
          <div class="todo-meta">
            <select id="todoPriority" title="优先级">
              <option value="high">高优先级</option>
              <option value="medium" selected>中优先级</option>
              <option value="low">低优先级</option>
            </select>
            <label class="todo-urgent"><input type="checkbox" id="todoUrgent"> 急</label>
            <select id="todoRepeat" title="周期" onchange="onRepeatChange()">
              <option value="">不重复</option>
              <option value="daily">每天</option>
              <option value="weekly">每周</option>
              <option value="monthly">每月</option>
              <option value="yearly">每年</option>
            </select>
            <select id="todoWeekday" class="repeat-opt" data-repeat="weekly" hidden>
              <option value="1">周一</option><option value="2">周二</option><option value="3">周三</option>
              <option value="4">周四</option><option value="5">周五</option><option value="6">周六</option><option value="0">周日</option>
            </select>
            <select id="todoDayOfMonth" class="repeat-opt" data-repeat="monthly" hidden>
              <option>1</option><option>2</option><option>3</option><option>4</option><option>5</option><option>6</option><option>7</option><option>8</option><option>9</option><option>10</option><option>11</option><option>12</option><option>13</option><option>14</option><option>15</option><option>16</option><option>17</option><option>18</option><option>19</option><option>20</option><option>21</option><option>22</option><option>23</option><option>24</option><option>25</option><option>26</option><option>27</option><option>28</option><option>29</option><option>30</option><option>31</option>
            </select>
            <select id="todoMonth" class="repeat-opt" data-repeat="yearly" hidden>
              <option value="1">1月</option><option value="2">2月</option><option value="3">3月</option><option value="4">4月</option><option value="5">5月</option><option value="6">6月</option><option value="7">7月</option><option value="8">8月</option><option value="9">9月</option><option value="10">10月</option><option value="11">11月</option><option value="12">12月</option>
            </select>
            <select id="todoDayOfYear" class="repeat-opt" data-repeat="yearly" hidden>
              <option>1</option><option>2</option><option>3</option><option>4</option><option>5</option><option>6</option><option>7</option><option>8</option><option>9</option><option>10</option><option>11</option><option>12</option><option>13</option><option>14</option><option>15</option><option>16</option><option>17</option><option>18</option><option>19</option><option>20</option><option>21</option><option>22</option><option>23</option><option>24</option><option>25</option><option>26</option><option>27</option><option>28</option><option>29</option><option>30</option><option>31</option>
            </select>
            <input type="date" id="todoDue" title="到期日（非周期待办可选）">
          </div>
          <div class="todo-list" id="todoList"></div>
        </div>
      </section>

      <!-- ===== 对话 ===== -->
      <section class="view" id="view-chat">
        <div class="chat-wrap">
          <div class="chat-head">
            <h2>AI 对话</h2>
            <select id="chatProvider" class="chat-select" onchange="onProviderChange(this.value)"><option>加载中…</option></select>
            <select id="chatModel" class="chat-select" onchange="onModelChange(this.value)"><option>—</option></select>
            <button class="neon-btn sm" onclick="openChatSettings()"><span class="hoverEffect"><div></div></span>⚙ 设置</button>
            <span class="tag" id="chatStatus">未连接</span>
          </div>
          <div class="chat-messages" id="chatMessages">
            <div class="chat-empty">输入问题，开始对话。</div>
          </div>
          <div class="chat-composer">
            <div class="neon-input-wrap" style="flex:1">
              <div class="darkBorderBg"></div>
              <div class="glow"></div>
              <div class="white"></div>
              <div class="border"></div>
              <input type="text" id="chatInput" class="input" placeholder="输入消息…" onkeydown="if(event.key==='Enter')sendChat()">
            </div>
            <button class="neon-btn" id="chatSendBtn" onclick="sendChat()"><span class="hoverEffect"><div></div></span>发送</button>
          </div>
        </div>
      </section>

      <!-- ===== 屏保视图：星系背景 + 四周仪表盘（中央留空给 3D 地球） ===== -->
      <section class="view screensaver-view active" id="view-screensaver" onclick="exitScreensaver(event)">
        <div class="ss-head">
          <span class="ss-title">OBSERVATORY</span>
          <span class="ss-hint">点击任意处返回驾驶舱</span>
        </div>
        <div class="ss-gauge ss-gauge-tl" id="ssGaugeTodo" onclick="event.stopPropagation();switchView('todos')">
          <div class="gauge-label">今日待办</div>
          <div class="gauge-ring" id="ssTodoRing" style="--pct:0">
            <svg viewBox="0 0 36 36">
              <circle class="ring-track" cx="18" cy="18" r="15.5"></circle>
              <circle class="ring-bar" cx="18" cy="18" r="15.5"></circle>
            </svg>
            <span class="ring-text"><b id="ssTodoDoneNum">0</b><i id="ssTodoTotalNum">/0</i></span>
          </div>
          <div class="gauge-sub" id="ssTodoPct"></div>
        </div>
        <div class="ss-gauge ss-gauge-tr" id="ssGaugeStock">
          <div class="gauge-label">自选股 · 今日</div>
          <div class="gauge-main stock-row" id="ssStockSummary"><span class="gauge-num dim">--</span></div>
        </div>
        <div class="ss-gauge ss-gauge-bl" id="ssGaugeWorkflow">
          <div class="gauge-label">工作流引擎</div>
          <div class="gauge-main"><span class="gauge-num" id="ssWfNum">0</span><span class="gauge-unit">个</span></div>
          <div class="gauge-sub" id="ssWfState">—</div>
        </div>
        <div class="ss-gauge ss-gauge-br" id="ssGaugeService">
          <div class="gauge-label">系统服务</div>
          <div class="gauge-main svc"><span class="svc-dot ok" id="ssSvcApi"></span><span class="svc-dot ok" id="ssSvcNr"></span></div>
          <div class="gauge-sub" id="ssSvcText">检测中…</div>
        </div>
      </section>

    </main>
  </div>

  <!-- 底部资讯跑马灯（logoloop 驱动） -->
  <div class="ticker-wrap" id="tickerWrap">
    <div class="ticker-label">资讯</div>
    <div id="tickerMount"><!-- 由 logoloop 生成 --></div>
  </div>

  <!-- 自选股配置 -->
  <div class="modal" id="watchlistModal">
    <div class="modal-card">
      <h3>自选股配置</h3>
      <p class="modal-tip">输入 6 位股票代码，逗号分隔。保存后自动刷新行情。</p>
      <textarea id="watchlistInput" rows="4" placeholder="600000,000001,300124"></textarea>
      <div class="modal-actions">
        <button class="neon-btn sm" onclick="closeWatchlist()"><span class="hoverEffect"><div></div></span>取消</button>
        <button class="neon-btn sm" onclick="saveWatchlist()"><span class="hoverEffect"><div></div></span>保存</button>
      </div>
    </div>
  </div>

  <!-- 新建项目 -->
  <div class="modal" id="newProjectModal">
    <div class="modal-card">
      <h3>新建项目</h3>
      <p class="modal-tip">将在 PROJECT_ROOT（.env 配置）下自动编号创建项目骨架（含全部子文件夹）。编号系统自动分配。</p>
      <div class="glow-input">
        <input type="text" id="projectNameInput" placeholder="输入项目名称…" maxlength="40" onkeydown="if(event.key==='Enter')confirmNewProject()">
      </div>
      <div class="project-num-tip" id="projectNumTip">下一个编号：<b>—</b></div>
      <div class="modal-actions">
        <button class="neon-btn sm" onclick="closeNewProject()"><span class="hoverEffect"><div></div></span>取消</button>
        <button class="neon-btn sm" onclick="confirmNewProject()"><span class="hoverEffect"><div></div></span>创建</button>
      </div>
    </div>
  </div>

  <!-- 模型设置 -->
  <div class="modal" id="chatSettingsModal">
    <div class="modal-card" style="width:min(560px,92vw)">
      <h3>模型设置</h3>
      <p class="modal-tip">各供应商独立保存 API Key，模型可在此选择默认项。</p>
      <div class="settings-list" id="settingsProviderList"></div>
      <div class="modal-actions">
        <button class="neon-btn sm" onclick="closeChatSettings()"><span class="hoverEffect"><div></div></span>取消</button>
        <button class="neon-btn sm" onclick="saveChatSettings()"><span class="hoverEffect"><div></div></span>保存</button>
      </div>
    </div>
  </div>

  <script src="/js/letter-glitch.js"></script>
  <script src="/js/logoloop.js"></script>
  <script src="/js/app.js"></script>
  <!-- NASA 3D 行星背景（r128 全局版 three，与 module 版无冲突） -->
  <script defer src="/vendor/three.min.js"></script>
  <script defer src="/vendor/simplex-noise.min.js"></script>
  <script defer src="/js/earth-bg.js"></script>
</body>
</html>

```

### 12.3 `css/style.css`（原码）

```
/* ==========================================================
   恒点工作站 · NASA 观测台 · PRIME STATION
   深海军蓝 + NASA 四色 + 终端扫描 UI + 3D 行星背景
   灵感来自 NASA-Punk Observatory（MIT 协议）
   —— 透明面板完美展示背景星系
   ========================================================== */

/* ---------- NASA 字体 ---------- */
@font-face {
  font-family: 'Jura';
  src: url('../vendor/fonts/Jura-Light.ttf') format('truetype');
  font-weight: 300;
}
@font-face {
  font-family: 'Jura';
  src: url('../vendor/fonts/Jura-Medium.ttf') format('truetype');
  font-weight: 500;
}
@font-face {
  font-family: 'Jura';
  src: url('../vendor/fonts/Jura-Bold.ttf') format('truetype');
  font-weight: 700;
}
@font-face {
  font-family: 'Roboto Mono';
  src: url('../vendor/fonts/RobotoMono-Light.ttf') format('truetype');
  font-weight: 300;
}
@font-face {
  font-family: 'Roboto Mono';
  src: url('../vendor/fonts/RobotoMono-Regular.ttf') format('truetype');
  font-weight: 400;
}

/* ---------- 设计 Token ---------- */
:root {
  color-scheme: dark;

  /* NASA 观测台色板 */
  --bg-navy:      #0e141f;   /* 主背景深海军蓝 */
  --line-color:   #3b4e6b;   /* 雾霾蓝线条 */
  --const-red:    #c82337;   /* NASA 红 */
  --const-orange: #e06236;   /* NASA 橙 */
  --const-yellow: #d7ab61;   /* NASA 黄 */
  --const-blue:   #2f4c79;   /* NASA 蓝 */
  --text-white:   #e8e8e8;   /* 主文字 */
  --text-dim:     #6d7d8c;   /* 次要文字 */

  /* 兼容原有语义（app.js 里的 up/down/warn 判断） */
  --up:    #ff5c6c;
  --down:  #34d399;
  --warn:  var(--const-yellow);

  /* 中性色（映射 NASA） */
  --ink-900: #e8e8e8;   /* 主标题 */
  --ink-700: #c8cdd4;   /* 正文 */
  --ink-500: #8a97a8;   /* 次要文字 */
  --ink-400: #6d7d8c;   /* 弱化文字 */
  --ink-200: #2c3a4f;   /* 分割线 */
  --ink-100: #1a2436;   /* 底纹 */
  --paper:   #0e141f;   /* 页面底 */

  /* 品牌蓝阶梯（保留映射） */
  --blue-50:  #1a2436;
  --blue-100: #24344c;
  --blue-200: #2f4c79;
  --blue-300: #3b5f96;
  --blue-400: #4a74ad;
  --blue-500: #5d8ac4;
  --blue-600: var(--const-blue);
  --blue-700: #1e3550;
  --blue-800: #16283d;

  /* 字号阶梯 */
  --fs-xs:   12px;
  --fs-sm:   13px;
  --fs-base: 14px;
  --fs-md:   16px;
  --fs-lg:   20px;
  --fs-xl:   24px;
  --fs-2xl:  30px;

  /* 间距 */
  --sp-1: 4px; --sp-2: 8px; --sp-3: 12px;
  --sp-4: 16px; --sp-5: 20px; --sp-6: 24px;

  /* 圆角 */
  --r-sm: 4px; --r-md: 8px; --r-lg: 12px; --r-full: 999px;

  /* 阴影 —— NASA 观测台：细发光而非厚重阴影 */
  --shadow-sm: 0 0 0 1px rgba(59, 78, 107, 0.2), 0 2px 8px rgba(0, 0, 0, 0.3);
  --shadow-md: 0 0 0 1px rgba(59, 78, 107, 0.3), 0 8px 24px rgba(0, 0, 0, 0.35);
  --shadow-lg: 0 0 0 1px rgba(59, 78, 107, 0.4), 0 16px 40px rgba(0, 0, 0, 0.4);
  --shadow-blue: 0 0 12px rgba(47, 76, 121, 0.3);

  /* 兼容原有引用（--white 映射为深色表面） */
  --white: #1a2436;
  --glass-bg: transparent;
  --glass-border: rgba(59, 78, 107, 0.6);

  /* 透明面板（100% 透明：完美展示背景星系） */
  --panel-bg: transparent;
  --panel-bg-hover: rgba(14, 20, 31, 0.15);
  --panel-border: rgba(59, 78, 107, 0.5);
  --inner-line: inset 0 0 0 1px rgba(59, 78, 107, 0.15);
  --inner-line-blue: inset 0 0 0 1px rgba(47, 76, 121, 0.25);
  --float-shadow: 0 0 0 1px rgba(224, 98, 54, 0.25), 0 8px 30px rgba(0, 0, 0, 0.4);
  --glow-blue: 0 0 16px rgba(47, 76, 121, 0.35);
  --hairline: rgba(59, 78, 107, 0.4);

  /* 字体 */
  --font-head: 'Jura', 'Microsoft YaHei', sans-serif;
  --font-mono: 'Roboto Mono', Consolas, monospace;
  --serif: 'Jura', 'Noto Serif SC', serif;
  --sans: 'Microsoft YaHei', 'Segoe UI', -apple-system, sans-serif;
}

* { margin: 0; padding: 0; box-sizing: border-box; }

html, body {
  height: 100%;
  background: var(--bg-navy);
  color: var(--text-white);
  font-family: var(--sans);
  font-size: var(--fs-base);
  line-height: 1.6;
  overflow-x: hidden;
  cursor: crosshair;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* 自定义滚动条 —— 极简 */
::-webkit-scrollbar { width: 6px; height: 6px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--ink-200); border-radius: 3px; }
::-webkit-scrollbar-thumb:hover { background: var(--ink-400); }

/* 背景：深空渐变（3D 行星之上叠加极淡光晕，不遮挡） */
body::before {
  content: '';
  position: fixed; inset: 0; z-index: 0; pointer-events: none;
  background:
    radial-gradient(1200px 600px at 50% -10%, rgba(47, 76, 121, 0.12), transparent 65%),
    radial-gradient(900px 500px at 85% 30%, rgba(14, 20, 31, 0.3), transparent 60%);
}
body::after {
  content: '';
  position: fixed; inset: 0; z-index: 0; pointer-events: none;
  background-image:
    linear-gradient(rgba(59, 78, 107, 0.05) 1px, transparent 1px),
    linear-gradient(90deg, rgba(59, 78, 107, 0.05) 1px, transparent 1px);
  background-size: 56px 56px;
  mask-image: radial-gradient(ellipse 110% 85% at 50% 0%, #000 20%, transparent 75%);
  -webkit-mask-image: radial-gradient(ellipse 110% 85% at 50% 0%, #000 20%, transparent 75%);
}

/* 所有内容层叠在背景之上（z:1，高于 3D 行星层 z:0） */
#appRoot, .marquee, .app-body, .ticker-wrap, .command-bar, .statusbar, .disk-strip {
  position: relative; z-index: 1;
}

/* 星尘让位给 3D 行星 */
#dustLayer { display: none !important; }

/* ==========================================================
   NASA 品牌彩条（红橙黄蓝，右侧竖条）
   ========================================================== */
.nasa-stripe {
  position: fixed;
  right: 0; top: 0; bottom: 0;
  width: 5px;
  display: flex;
  flex-direction: column;
  z-index: 60;
  box-shadow: -2px 0 12px rgba(0, 0, 0, 0.4);
}
.nasa-stripe .stripe-seg { width: 100%; height: 25%; }
.nasa-stripe .s-1 { background: var(--const-red); }
.nasa-stripe .s-2 { background: var(--const-orange); }
.nasa-stripe .s-3 { background: var(--const-yellow); }
.nasa-stripe .s-4 { background: var(--const-blue); }

/* ==========================================================
   顶栏 · NASA 观测台
   ========================================================== */
.marquee {
  position: sticky; top: 0; z-index: 50;
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 24px;
  background: transparent;
  backdrop-filter: blur(10px) saturate(1.2);
  -webkit-backdrop-filter: blur(10px) saturate(1.2);
  border-bottom: 1px solid var(--line-color);
  box-shadow: 0 1px 0 var(--hairline);
}
.marquee::after {
  content: '';
  position: absolute; bottom: -1px; left: 0; right: 0; height: 1px;
  background: linear-gradient(90deg, transparent, var(--const-orange), transparent);
}
.marquee-left { display: flex; align-items: center; gap: 16px; }
.brand-row { display: flex; align-items: center; gap: 14px; }
.brand-text { display: flex; flex-direction: column; gap: 1px; }

.brand-emblem {
  position: relative; width: 42px; height: 42px; display: flex; align-items: center; justify-content: center;
  filter: drop-shadow(0 0 6px rgba(96, 165, 250, 0.35));
}
.brand-ring { position: absolute; width: 42px; height: 42px; animation: brandRing 14s linear infinite; }
.brand-ring circle { fill: none; }
.brand-dot { position: absolute; width: 42px; height: 42px; animation: brandDotPulse 3s ease-in-out infinite; }
.brand-dot circle { fill: none; }
@keyframes brandRing { to { transform: rotate(360deg); } }
@keyframes brandDotPulse { 0%,100% { opacity: 1; } 50% { opacity: 0.4; } }

.title {
  font-family: var(--font-head);
  font-size: var(--fs-lg); font-weight: 700; letter-spacing: 3px;
  color: var(--text-white); line-height: 1.3;
  position: relative;
  text-shadow: 0 0 20px rgba(0, 0, 0, 0.5);
}
.title-inner {
  position: relative; z-index: 1;
  color: var(--text-white);
}
.title canvas { position: absolute; inset: 0; z-index: 0; opacity: 0; pointer-events: none; }
.title-sub { font-size: var(--fs-xs); color: var(--const-yellow); letter-spacing: 2px; font-weight: 500; font-family: var(--font-mono); }

.marquee-right { display: flex; align-items: center; gap: 12px; }
.time-block { text-align: right; }
.time {
  font-family: var(--font-head);
  font-size: var(--fs-2xl); font-weight: 700; color: var(--text-white);
  letter-spacing: 2px; display: block; line-height: 1.15;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 0 16px rgba(47, 76, 121, 0.5);
}
.date { font-family: var(--font-mono); font-size: var(--fs-sm); color: var(--const-yellow); letter-spacing: 1px; margin-top: 2px; }

/* 勿扰开关 —— 现代切换钮 */
.reject-checkbox .checkbox-wrapper * { -webkit-tap-highlight-color: transparent; outline: none; }
.reject-checkbox .checkbox-wrapper input[type="checkbox"] { display: none; }
.reject-checkbox .checkbox-wrapper label {
  --size: 34px;
  position: relative;
  display: block;
  width: 58px; height: 34px;
  background: var(--ink-200);
  border-radius: var(--r-full);
  cursor: pointer;
  transition: background 0.25s ease;
}
.reject-checkbox .checkbox-wrapper label:before {
  content: '';
  position: absolute;
  top: 3px; left: 3px;
  width: 28px; height: 28px;
  background: var(--white);
  border-radius: 50%;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.2);
  transition: transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.reject-checkbox .checkbox-wrapper .tick_mark { display: none; }
.reject-checkbox .checkbox-wrapper input[type="checkbox"]:checked + label {
  background: var(--blue-600);
}
.reject-checkbox .checkbox-wrapper input[type="checkbox"]:checked + label:before {
  transform: translateX(24px);
}

/* ==========================================================
   按钮 —— uiverse 现代按钮
   ========================================================== */
.ghost-btn, .primary-btn {
  font-family: var(--sans); cursor: pointer;
  border-radius: var(--r-sm); transition: all 0.2s ease;
  font-size: var(--fs-sm); letter-spacing: 0.3px;
  font-weight: 500;
}
.ghost-btn {
  background: transparent; color: var(--const-orange);
  border: 1px solid var(--line-color); padding: 8px 16px;
  box-shadow: none;
  transition: all 0.25s ease;
  font-family: var(--font-mono);
  letter-spacing: 1px;
}
.ghost-btn:hover { background: rgba(224, 98, 54, 0.12); border-color: var(--const-orange); transform: translateY(-1px); box-shadow: 0 0 12px rgba(224, 98, 54, 0.2); }
.ghost-btn:active { transform: translateY(1px); }
.ghost-btn.sm { padding: 5px 12px; font-size: var(--fs-xs); }
.primary-btn {
  background: linear-gradient(135deg, var(--const-orange), var(--const-red));
  color: #fff; border: none; font-weight: 600; padding: 8px 20px;
  box-shadow: 0 0 12px rgba(224, 98, 54, 0.3);
}
.primary-btn:hover { filter: brightness(1.1); }
.primary-btn:active { transform: translateY(1px); }

/* NASA 风格按钮 —— 橙蓝细边框 + 光扫 */
.neon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 9px 18px;
  border: 1px solid var(--line-color);
  position: relative;
  overflow: hidden;
  border-radius: var(--r-sm);
  transition: all 0.2s ease;
  font-weight: 600;
  cursor: pointer;
  color: var(--text-white);
  z-index: 0;
  box-shadow: none;
  font-family: var(--font-mono);
  font-size: var(--fs-sm);
  letter-spacing: 1px;
  background: transparent;
}
.neon-btn::after {
  content: '';
  position: absolute;
  top: 0; bottom: 0;
  left: -40%;
  width: 30%;
  transform: skewX(-20deg);
  background: linear-gradient(90deg, transparent, rgba(224, 98, 54, 0.5), transparent);
  opacity: 0;
  transition: left 0.5s ease, opacity 0.3s ease;
  pointer-events: none;
}
.neon-btn:hover::after {
  left: 110%;
  opacity: 1;
}
.neon-btn:hover { border-color: var(--const-orange); box-shadow: 0 0 14px rgba(224, 98, 54, 0.3); transform: translateY(-1px); }
.neon-btn:active { transform: translateY(1px); }
.neon-btn.sm { padding: 6px 13px; font-size: var(--fs-xs); }
.neon-btn .hoverEffect { display: none; }
/* 关闭工作台：红色警示样式 */
.shutdown-btn { border-color: rgba(248, 113, 113, 0.4); color: #fca5a5; }
.shutdown-btn:hover { border-color: #ef4444; box-shadow: 0 0 14px rgba(239, 68, 68, 0.4); }

/* ==========================================================
   面板 / 透明卡片 —— 完美展示背景星系
   ========================================================== */
.glass, .panel, .statusbar, .command-bar, .modal-card, .gauge-card, .sidebar {
  background: var(--panel-bg);
  backdrop-filter: blur(8px) saturate(1.1);
  -webkit-backdrop-filter: blur(8px) saturate(1.1);
  border: 1px solid var(--panel-border);
  box-shadow: var(--inner-line);
}

.panel {
  position: relative;
  padding: var(--sp-5);
  border-radius: var(--r-lg);
  box-shadow: var(--shadow-md), var(--inner-line);
  transition: box-shadow 0.3s ease, transform 0.3s ease;
  /* 顶部橙色扫描线 */
}
.panel::before {
  content: '';
  position: absolute; top: 0; left: 18px; right: 18px; height: 1px;
  background: linear-gradient(90deg, transparent, rgba(224, 98, 54, 0.7), transparent);
  opacity: 0.5;
  pointer-events: none;
}
.panel:hover {
  background: var(--panel-bg-hover);
  box-shadow: var(--float-shadow), var(--inner-line);
  transform: translateY(-2px);
}
.panel:hover::before { opacity: 1; }
.panel.grow { flex: 1; }

.panel-head {
  display: flex; align-items: center; justify-content: space-between;
  margin-bottom: var(--sp-4);
}
.panel-head h2 {
  font-family: var(--font-head);
  font-size: var(--fs-md); font-weight: 700;
  color: var(--text-white); letter-spacing: 1px;
  display: flex; align-items: center; gap: 8px;
  text-transform: uppercase;
}
.panel-head h2::before {
  content: '';
  width: 4px; height: 16px;
  border-radius: 2px;
  background: linear-gradient(180deg, var(--const-orange), var(--const-red));
}
.panel-head-right { display: flex; align-items: center; gap: 8px; }

/* 标签 */
.tag {
  font-size: var(--fs-xs); letter-spacing: 0.5px; color: var(--const-orange);
  background: rgba(224, 98, 54, 0.1); border: 1px solid var(--line-color);
  padding: 2px 10px; border-radius: var(--r-full);
  font-weight: 500; font-family: var(--font-mono);
}

/* ==========================================================
   习惯推荐条
   ========================================================== */
.habit-strip {
  position: relative; z-index: 1;
  display: flex; align-items: center; gap: 14px;
  padding: 9px 24px;
  background: linear-gradient(90deg, rgba(14, 20, 31, 0.5), rgba(14, 20, 31, 0.2));
  border-bottom: 1px solid var(--line-color);
}
.habit-kicker {
  font-size: var(--fs-xs); letter-spacing: 1px; color: var(--const-orange);
  background: transparent; border: 1px solid var(--line-color);
  padding: 2px 10px; border-radius: var(--r-full); font-weight: 600; font-family: var(--font-mono);
}
.habit-text { font-size: var(--fs-base); color: var(--ink-700); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.habit-actions { display: flex; gap: 8px; }

/* ==========================================================
   主体布局
   ========================================================== */
.app-body {
  position: relative; z-index: 1;
  display: flex;
  margin: var(--sp-4);
  gap: var(--sp-4);
  min-height: calc(100vh - 200px);
}

.sidebar {
  display: flex; flex-direction: column; align-items: center;
  gap: 10px;
  width: 76px;
  padding: var(--sp-4) var(--sp-2);
  border-radius: var(--r-lg);
  box-shadow: var(--shadow-md), var(--inner-line);
  flex-shrink: 0;
}

/* 侧边栏图标按钮 —— 极简现代 */
.icon-btn {
  position: relative;
  width: 56px;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  font-family: var(--sans);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
.icon-btn__back { display: none; }
.icon-btn__front {
  display: flex; align-items: center; justify-content: center;
  width: 48px; height: 48px;
  border-radius: var(--r-md);
  background: transparent;
  transition: all 0.2s ease;
}
.icon-btn__icon { font-size: 22px; line-height: 1; filter: grayscale(0.2); }
.icon-btn__label {
  font-size: var(--fs-xs); letter-spacing: 0.5px;
  color: var(--ink-500); font-weight: 500;
  transition: color 0.2s;
}
.icon-btn:hover .icon-btn__front { background: rgba(47, 76, 121, 0.3); transform: translateY(-1px); }
.icon-btn:hover .icon-btn__label { color: var(--const-orange); }
.icon-btn.active .icon-btn__front {
  background: rgba(224, 98, 54, 0.15);
  border: 1px solid var(--const-orange);
  box-shadow: 0 0 12px rgba(224, 98, 54, 0.2);
}
.icon-btn.active .icon-btn__icon { filter: none; }
.icon-btn.active .icon-btn__label { color: var(--blue-600); font-weight: 600; }
.nav-spacer { flex: 1; }
.nav-status { display: flex; align-items: center; justify-content: center; height: 30px; }

/* 状态点 */
.status-dot {
  width: 8px; height: 8px; border-radius: 50%;
  background: var(--const-orange);
  box-shadow: 0 0 0 4px rgba(224, 98, 54, 0.15);
  animation: dotPulse 2.5s infinite;
}
@keyframes dotPulse { 0%,100% { opacity: 1; } 50% { opacity: 0.5; } }
.status-sep { width: 1px; height: 14px; background: var(--ink-200); }
.spacer { flex: 1; }

.view-container { flex: 1; min-width: 0; }
.view { display: none; }
.view.active { display: block; animation: viewFade 0.3s ease; }
@keyframes viewFade {
  from { opacity: 0; transform: translateY(8px); }
  to   { opacity: 1; transform: none; }
}
/* 视图内面板轻微上移入场（不设初始 opacity，避免卡黑屏） */
.view.active .panel {
  animation: panelRise 0.4s ease;
}
.view.active .panel:nth-child(1) { animation-delay: 0.03s; }
.view.active .panel:nth-child(2) { animation-delay: 0.08s; }
.view.active .panel:nth-child(3) { animation-delay: 0.13s; }
.view.active .gauge-card {
  animation: panelRise 0.4s ease;
}
.view.active .gauge-card:nth-child(1) { animation-delay: 0.02s; }
.view.active .gauge-card:nth-child(2) { animation-delay: 0.05s; }
.view.active .gauge-card:nth-child(3) { animation-delay: 0.08s; }
.view.active .gauge-card:nth-child(4) { animation-delay: 0.11s; }
.view.active .gauge-card:nth-child(5) { animation-delay: 0.14s; }
@keyframes panelRise {
  from { transform: translateY(10px); }
  to   { transform: none; }
}

/* ==========================================================
   首页 · 驾驶舱仪表
   ========================================================== */
.cockpit {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: var(--sp-2);
  margin: var(--sp-3) 0 var(--sp-2);
}
.gauge-card {
  position: relative;
  padding: 10px 14px;
  border-radius: var(--r-sm);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
  cursor: default;
  transition: all 0.25s ease;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  min-height: 0;
}
/* 标题固定高度：保证 4 个标题严格同一水平线 */
.gauge-card .gauge-label {
  height: 16px;
  line-height: 16px;
  margin-bottom: 8px;
  flex-shrink: 0;
}
.gauge-card::after {
  content: '';
  position: absolute; top: 0; left: 16px; right: 16px; height: 2px;
  background: linear-gradient(90deg, transparent, var(--const-orange), transparent);
  opacity: 0;
  transition: opacity 0.25s;
}
.gauge-card:hover {
  border-color: var(--const-orange);
  box-shadow: 0 0 0 1px rgba(224, 98, 54, 0.3), 0 8px 30px rgba(0, 0, 0, 0.4);
}
.gauge-card:hover::after { opacity: 1; }
.gauge-card.clickable { cursor: pointer; }
.gauge-card.clickable:hover { transform: translateY(-2px); }

.gauge-label {
  font-family: var(--font-head);
  font-size: 14px; letter-spacing: 1px; color: var(--text-white);
  text-transform: uppercase; font-weight: 700; margin-bottom: 4px;
  display: flex; align-items: center; gap: 6px;
}
.gauge-label::before {
  content: '';
  width: 3px; height: 12px;
  border-radius: 1px;
  background: linear-gradient(180deg, var(--const-orange), var(--const-red));
  flex-shrink: 0;
}
.gauge-main { display: flex; align-items: baseline; gap: 4px; line-height: 1; }
/* 自选股横排（前 3 只：名称 + 涨跌幅） */
.stock-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: nowrap;
  overflow: hidden;
  margin-top: 18px;
}
.stock-chip {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  padding: 0 10px;
  border-left: 1px solid var(--line-color);
  white-space: nowrap;
}
.stock-chip:first-child { border-left: none; padding-left: 0; }
.stock-chip .sc-name {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-white);
  letter-spacing: 0.5px;
  max-width: 72px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.stock-chip .sc-pct {
  font-family: var(--font-head);
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.5px;
}
.stock-chip .sc-pct.up { color: var(--up); }
.stock-chip .sc-pct.down { color: var(--down); }
.gauge-num {
  font-family: var(--font-head);
  font-weight: 700; color: var(--text-white);
  font-size: var(--fs-xl); letter-spacing: 0.5px;
  font-variant-numeric: tabular-nums;
}
.gauge-num.dim { color: var(--ink-400); font-size: var(--fs-lg); }
.gauge-num.warn { color: var(--warn); }
.gauge-num.danger { color: var(--up); }
.gauge-unit { font-size: var(--fs-xs); color: var(--ink-500); font-weight: 600; }
.gauge-sub {
  font-size: 11px; color: var(--ink-500);
  margin-top: 3px; letter-spacing: 0.3px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.gauge-num.up { color: var(--up); }
.gauge-num.down { color: var(--down); }

/* 待办进度环 */
.gauge-ring { position: relative; width: 40px; height: 40px; }
.gauge-ring svg { width: 40px; height: 40px; transform: rotate(-90deg); }
.ring-track { fill: none; stroke: var(--blue-100); stroke-width: 4; }
.ring-bar {
  fill: none; stroke: var(--blue-500); stroke-width: 4;
  stroke-linecap: round;
  stroke-dasharray: 100.5;
  stroke-dashoffset: calc(100.5 * (1 - var(--pct, 0)));
  transition: stroke-dashoffset 0.8s ease;
}
.ring-bar.done { stroke: var(--down); }
.ring-text {
  position: absolute; inset: 0; display: grid; place-items: center;
  flex-direction: column; text-align: center;
}
.ring-text b { font-size: var(--fs-md); color: var(--ink-900); font-variant-numeric: tabular-nums; line-height: 1; }
.ring-text i { font-size: var(--fs-xs); color: var(--ink-400); font-style: normal; }

/* 系统服务状态灯 */
.gauge-main.svc { align-items: center; gap: 10px; padding: 4px 0; }
.svc-dot {
  width: 12px; height: 12px; border-radius: 50%;
  display: inline-block; position: relative;
}
.svc-dot::after {
  content: attr(data-title); position: absolute; left: 50%; top: -26px;
  transform: translateX(-50%);
  font-size: var(--fs-xs); letter-spacing: 0.3px; white-space: nowrap;
  color: #fff; background: var(--ink-900);
  border: 1px solid var(--ink-200); border-radius: 6px;
  padding: 3px 8px; opacity: 0; pointer-events: none; transition: opacity 0.2s;
  box-shadow: var(--shadow-md);
}
.svc-dot:hover::after { opacity: 1; }
.svc-dot.ok { background: var(--down); box-shadow: 0 0 0 4px rgba(21, 128, 61, 0.15); animation: dotPulse 2.5s infinite; }
.svc-dot.bad { background: var(--up); box-shadow: 0 0 0 4px rgba(220, 38, 38, 0.15); animation: dotPulse 1.2s infinite; }
.svc-dot.off { background: var(--ink-400); box-shadow: none; animation: none; opacity: 0.4; }

/* ==========================================================
   首页 · 三栏布局
   ========================================================== */
.stage {
  position: relative; z-index: 1;
  display: grid; grid-template-columns: 0.55fr 0.9fr 0.72fr;
  gap: var(--sp-3); margin: var(--sp-3) 0 0;
  min-height: calc(100vh - 230px);
}
.stage-col {
  display: flex; flex-direction: column; gap: var(--sp-3);
  min-width: 0;
}
.stage-col .panel { min-height: 0; }

/* 应用启动器 */
.search-box { margin-bottom: var(--sp-3); }

/* 输入框 —— 现代极简 */
.glow-input { position: relative; width: 100%; }
.glow-input input, .glow-input textarea {
  position: relative;
  z-index: 1;
  width: 100%;
  padding: 10px 14px;
  background: transparent;
  border: 1px solid var(--line-color);
  color: var(--text-white);
  font-size: var(--fs-base);
  outline: none;
  font-family: var(--font-mono);
  border-radius: var(--r-sm);
  transition: all 0.2s ease;
}
.glow-input input:focus {
  border-color: var(--const-orange);
  background: rgba(14, 20, 31, 0.3);
  box-shadow: 0 0 0 3px rgba(224, 98, 54, 0.12);
}
.glow-input input::placeholder { color: var(--text-dim); }
.glow-input::before, .glow-input::after { display: none; }

.app-grid {
  position: relative;
  max-height: calc(100vh - 300px);
  min-height: 200px;
  overflow-y: auto;
  padding-right: 4px;
}

/* 中列今日待办面板（原运行中面板容器） */
.running-panel { display: flex; flex-direction: column; min-height: 180px; }
/* 中列今日待办：列表可滚动，底部按钮固定在面板底 */
.running-panel .todo-list {
  flex: 1;
  max-height: 340px;
  overflow-y: auto;
  padding-right: 4px;
}
.running-panel .mini-todo-foot {
  display: flex; gap: 8px; padding-top: 10px; margin-top: 2px;
}

/* 应用侧边列表 */
.line-sidebar__list {
  list-style: none; margin: 0; padding: 4px 0;
  display: flex; flex-direction: column; gap: 2px;
}
.line-sidebar__item {
  --effect: 0;
  position: relative;
  display: flex; align-items: center; gap: 10px;
  padding: 8px 12px;
  border-radius: var(--r-sm);
  cursor: pointer;
  color: var(--ink-700);
  font-size: var(--fs-base);
  background: transparent;
  transition: all 0.2s ease;
}
.line-sidebar__item:hover { background: var(--blue-50); }
.line-sidebar--markers .line-sidebar__marker {
  position: absolute; left: 0; top: 50%;
  width: 3px; height: 16px;
  transform: translateY(-50%);
  border-radius: 2px;
  background: var(--blue-400);
  opacity: 0;
  transition: all 0.2s;
}
.line-sidebar__item:hover .line-sidebar__marker { opacity: 0.6; }
.line-sidebar__item.active .line-sidebar__marker { opacity: 1; }
.line-sidebar__label {
  display: flex; align-items: center; gap: 10px;
  transform: translateX(calc(var(--effect) * 4px));
}
.line-sidebar__icon { display: flex; align-items: center; flex-shrink: 0; }
.line-sidebar__icon .app-img { width: 24px; height: 24px; object-fit: contain; }
.line-sidebar__text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 200px; font-size: var(--fs-base); }
.line-sidebar__count {
  margin-left: auto;
  font-size: var(--fs-xs);
  color: var(--blue-600);
  background: var(--blue-50);
  border-radius: var(--r-full);
  padding: 1px 8px;
  font-weight: 600;
}
.line-sidebar__item.active {
  color: var(--blue-600);
  background: var(--blue-50);
  font-weight: 600;
}
.line-sidebar__item.active .line-sidebar__text { font-weight: 600; }

/* ==========================================================
   股票行情
   ========================================================== */
.stock-list { display: flex; flex-direction: column; gap: 8px; }
.stock-empty { color: var(--ink-500); font-size: var(--fs-base); text-align: center; padding: var(--sp-5) 0; }
.stock-empty a { color: var(--blue-600); cursor: pointer; font-weight: 500; }
.stock-cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }

/* 股票卡 —— 简洁卡片 */
.stock-card {
  position: relative;
  width: 100%;
  height: 76px;
  background: var(--white);
  border-radius: var(--r-md);
  overflow: hidden;
  box-shadow: var(--shadow-sm);
  transition: all 0.25s ease;
  border: 1px solid var(--ink-100);
  cursor: pointer;
}
.stock-card:hover { box-shadow: var(--shadow-md); transform: translateY(-2px); }
.stock-card .background { position: absolute; inset: 0; opacity: 0; }
.stock-card .logo {
  position: absolute;
  left: 14px; top: 50%;
  transform: translateY(-50%);
  font-weight: 600;
  color: var(--ink-900);
  letter-spacing: 0.5px;
  text-align: left;
  z-index: 2;
  transition: all 0.3s ease;
}
.stock-card .logo .stock-name { display: block; font-size: var(--fs-sm); }
.stock-card .logo .stock-code { display: block; font-size: var(--fs-xs); opacity: 0.6; letter-spacing: 1px; margin-top: 2px; }
.stock-card .price-tag {
  position: absolute;
  right: 12px; top: 50%;
  transform: translateY(-50%);
  text-align: right;
  z-index: 3;
}
.stock-card .price-tag .stock-price { display: block; font-size: var(--fs-md); font-weight: 700; color: var(--ink-900); font-variant-numeric: tabular-nums; }
.stock-card .price-tag .stock-change { font-size: var(--fs-xs); font-variant-numeric: tabular-nums; font-weight: 600; }
.stock-card.up .price-tag .stock-change { color: var(--up); }
.stock-card.down .price-tag .stock-change { color: var(--down); }
.stock-card .icon, .stock-card .box { display: none; }
.stock-collapse { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 8px; }
.stock-more {
  grid-column: 1 / -1;
  text-align: center;
  padding: 10px 0 2px;
  font-size: var(--fs-sm);
  color: var(--blue-600);
  cursor: pointer;
  letter-spacing: 0.5px;
  font-weight: 500;
  transition: color 0.2s;
}
.stock-more:hover { color: var(--blue-800); }

/* ChromaGrid 色彩网格 */
#stockList.chroma-grid-wrap { max-height: none; overflow-y: visible; padding: 0; }
.chroma-grid {
  --r: 300px;
  --cols: 3;
  display: grid;
  grid-template-columns: repeat(var(--cols), 1fr);
  gap: var(--sp-3);
  position: relative;
}
.chroma-card {
  position: relative;
  border: 1px solid var(--card-border, var(--blue-200));
  background: var(--card-gradient, linear-gradient(145deg, var(--blue-600), var(--blue-400)));
  border-radius: var(--r-md);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  aspect-ratio: 5 / 3;
  transition: transform 0.2s, box-shadow 0.2s;
  box-shadow: var(--shadow-sm);
}
.chroma-card:hover {
  transform: translateY(-3px);
  box-shadow: var(--shadow-md), 0 0 0 1px var(--blue-100);
}
.chroma-card::before {
  content: '';
  position: absolute; inset: 0;
  background: linear-gradient(135deg, rgba(255,255,255,0.25), transparent 60%);
  pointer-events: none;
}
.chroma-card.chroma-hidden { display: none; }
.chroma-img-wrapper {
  height: 52px;
  display: flex; align-items: center; justify-content: center;
  position: relative; flex-shrink: 0;
}
.chroma-stock-name {
  font-size: var(--fs-lg); font-weight: 800;
  color: #fff; letter-spacing: 1px;
  text-shadow: 0 1px 8px rgba(15, 23, 42, 0.25);
  padding: 0 8px; text-align: center;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%;
}
.chroma-info {
  padding: var(--sp-2) var(--sp-3);
  background: rgba(14, 20, 31, 0.4);
  backdrop-filter: blur(6px);
  border-top: 1px solid rgba(59, 78, 107, 0.4);
  display: flex; flex-direction: column; gap: 1px;
  margin-top: auto;
}
.chroma-info .handle {
  font-size: var(--fs-base); font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.chroma-info .handle.up { color: var(--up); }
.chroma-info .handle.down { color: var(--down); }
.chroma-info .role { font-size: var(--fs-xs); color: var(--ink-500); }
.chroma-more {
  grid-column: 1 / -1;
  text-align: center;
  padding: 10px 0 2px;
  font-size: var(--fs-sm);
  color: var(--blue-600);
  cursor: pointer;
  letter-spacing: 0.5px;
  font-weight: 500;
}
.chroma-more:hover { color: var(--blue-800); }

/* 迷你加载指示器 */
.mini-loader { position: relative; width: 18px; height: 18px; }
.mini-loader .loader {
  position: absolute; top: 0; left: 0;
  width: 100%; aspect-ratio: 1/1; border-radius: 50%;
  border: 2px solid var(--blue-100);
  border-top-color: var(--blue-600);
  animation: loader-rotate 0.8s linear infinite;
}
@keyframes loader-rotate { to { transform: rotate(360deg); } }

/* ==========================================================
   工作流 / 知识 / 建议 列表
   ========================================================== */
.workflow-list { display: flex; flex-direction: column; gap: 8px; max-height: 460px; overflow-y: auto; }
.wf-empty { color: var(--ink-500); font-size: var(--fs-base); text-align: center; padding: 24px 0; line-height: 1.8; }
.wf-item {
  display: flex; align-items: center; gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--ink-100);
  border-left: 3px solid var(--blue-500);
  border-radius: var(--r-sm);
  background: var(--white);
  cursor: pointer;
  transition: all 0.2s ease;
  box-shadow: var(--shadow-sm);
}
.wf-item:hover { box-shadow: var(--shadow-md); border-left-color: var(--blue-600); transform: translateX(2px); }
.wf-icon { font-size: var(--fs-lg); flex-shrink: 0; }
.wf-body { flex: 1; min-width: 0; }
.wf-name { font-size: var(--fs-base); color: var(--ink-900); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wf-meta { font-size: var(--fs-xs); color: var(--ink-500); margin-top: 2px; }
.wf-arrow { color: var(--ink-400); font-size: var(--fs-md); flex-shrink: 0; }
.wf-run {
  flex-shrink: 0;
  padding: 5px 14px;
  font-size: var(--fs-xs);
  font-weight: 600;
  color: var(--blue-600);
  background: var(--blue-50);
  border: 1px solid var(--blue-200);
  border-radius: var(--r-sm);
  cursor: pointer;
  transition: all 0.2s;
}
.wf-run:hover { background: var(--blue-600); color: #fff; border-color: var(--blue-600); }

/* 知识 */
.knowledge-body { font-size: var(--fs-base); line-height: 1.8; color: var(--ink-700); }
.knowledge-body .kb-title { font-size: var(--fs-md); color: var(--blue-600); font-weight: 600; margin-bottom: var(--sp-2); letter-spacing: 0.5px; }
.knowledge-body .kb-snippet { max-height: 150px; overflow: hidden; position: relative; }
.knowledge-body .kb-snippet::after {
  content: ''; position: absolute; bottom: 0; left: 0; right: 0; height: 36px;
  background: linear-gradient(transparent, rgba(255,255,255,0.9));
}
.knowledge-body .kb-file { font-size: var(--fs-xs); color: var(--blue-600); margin-top: 9px; word-break: break-all; }

/* 待办 */
.todo-list { display: flex; flex-direction: column; gap: 8px; }
.todo-input { display: flex; gap: 10px; margin-bottom: var(--sp-4); }
.todo-meta {
  display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
  margin: 0 0 var(--sp-4);
}
.todo-meta select, .todo-meta input[type=date] {
  background: var(--white);
  color: var(--ink-700);
  border: 1px solid var(--ink-200);
  border-radius: var(--r-sm);
  font-size: var(--fs-sm);
  padding: 6px 10px;
  outline: none;
  max-width: 200px;
  cursor: pointer;
}
.todo-meta select:focus, .todo-meta input[type=date]:focus { border-color: var(--blue-500); box-shadow: 0 0 0 3px var(--blue-50); }
.todo-urgent { font-size: var(--fs-sm); display: inline-flex; align-items: center; gap: 4px; color: var(--ink-700); }
.todo-badges { display: inline-flex; gap: 4px; flex-shrink: 0; }
.todo-badge { font-size: var(--fs-xs); padding: 1px 8px; border-radius: var(--r-full); border: 1px solid var(--ink-200); white-space: nowrap; background: var(--ink-100); color: var(--ink-500); }
.todo-badge.pri-high { color: var(--up); border-color: rgba(220,38,38,0.3); background: rgba(220,38,38,0.06); }
.todo-badge.pri-low { color: var(--ink-500); }
.todo-badge.urgent { color: var(--warn); border-color: rgba(217,119,6,0.3); background: rgba(217,119,6,0.06); }
.todo-badge.repeat { color: var(--blue-600); border-color: var(--blue-200); background: var(--blue-50); }
.todo-badge.due { color: var(--ink-500); }
.todo-item {
  display: flex; align-items: center; gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--ink-100);
  border-radius: var(--r-sm);
  background: var(--white);
  transition: all 0.2s ease;
  box-shadow: var(--shadow-sm);
}
.todo-item:hover { box-shadow: var(--shadow-md); }
.todo-item.done { opacity: 0.55; }
.todo-item.done .todo-text { text-decoration: line-through; color: var(--ink-400); }
.todo-check {
  width: 22px; height: 22px; flex-shrink: 0;
  border: 2px solid var(--ink-200);
  border-radius: 50%;
  cursor: pointer;
  display: grid; place-items: center;
  color: transparent;
  transition: all 0.2s ease;
  font-size: 13px;
  font-weight: 700;
}
.todo-check:hover { border-color: var(--blue-500); }
.todo-item.done .todo-check { background: var(--blue-600); border-color: var(--blue-600); color: #fff; }
.todo-text { flex: 1; font-size: var(--fs-base); color: var(--ink-900); }
.todo-src { font-size: var(--fs-xs); padding: 1px 8px; border-radius: var(--r-full); border: 1px solid var(--blue-200); color: var(--blue-600); background: var(--blue-50); }
.todo-src.auto { border-color: var(--blue-300); background: var(--blue-100); }
.todo-del { background: none; border: none; color: var(--ink-400); cursor: pointer; font-size: var(--fs-md); padding: 4px; border-radius: 6px; transition: all 0.2s; }
.todo-del:hover { color: var(--up); background: rgba(220,38,38,0.08); }

/* 建议 */
.suggest-list { display: flex; flex-direction: column; gap: 8px; }
.suggest-empty { color: var(--ink-500); font-size: var(--fs-base); text-align: center; padding: var(--sp-5) 0; line-height: 1.8; }
.suggest-item {
  padding: var(--sp-4);
  border: 1px solid var(--ink-100);
  border-radius: var(--r-sm);
  background: var(--white);
  box-shadow: var(--shadow-sm);
}
.suggest-item .reason { font-size: var(--fs-base); color: var(--ink-700); margin-bottom: var(--sp-3); line-height: 1.7; }
.suggest-item .actions { display: flex; gap: 8px; }

/* ==========================================================
   新闻
   ========================================================== */
.news-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.news-tab {
  font-size: var(--fs-sm); padding: 5px 12px; cursor: pointer; font-family: var(--sans);
  color: var(--ink-500); background: var(--ink-100);
  border: 1px solid transparent;
  border-radius: var(--r-full);
  transition: all 0.2s;
  letter-spacing: 0.3px;
}
.news-tab:hover { color: var(--ink-900); background: var(--ink-200); }
.news-tab.active { color: var(--blue-600); background: var(--blue-50); border-color: var(--blue-200); font-weight: 600; }
.news-list { display: flex; flex-direction: column; gap: 6px; max-height: 400px; overflow-y: auto; }
.news-item {
  padding: 10px 12px; cursor: pointer; display: block;
  background: var(--white); border: 1px solid var(--ink-100);
  border-left: 3px solid transparent;
  border-radius: var(--r-sm);
  transition: all 0.2s;
  text-decoration: none; color: inherit;
  box-shadow: var(--shadow-sm);
}
.news-item:hover { border-left-color: var(--blue-500); box-shadow: var(--shadow-md); transform: translateX(2px); }
.news-item-title { font-size: var(--fs-base); line-height: 1.6; color: var(--ink-900); }
.news-item-meta { font-size: var(--fs-xs); color: var(--ink-500); margin-top: 4px; display: flex; gap: 8px; }
.news-item .cat { color: var(--blue-600); font-weight: 500; }

/* ==========================================================
   文件页 / 磁盘
   ========================================================== */
.drive-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 10px; margin-bottom: var(--sp-3); }
.drive-card {
  display: flex; flex-direction: column; align-items: center; gap: 6px;
  padding: var(--sp-4) var(--sp-2);
  border: 1px solid var(--ink-100);
  border-radius: var(--r-md);
  background: var(--white);
  cursor: pointer;
  transition: all 0.2s ease;
  box-shadow: var(--shadow-sm);
}
.drive-card:hover { box-shadow: var(--shadow-md); border-color: var(--blue-200); transform: translateY(-2px); }
.drive-card .dc-icon { font-size: var(--fs-xl); }
.drive-card .dc-name { font-size: var(--fs-sm); color: var(--ink-900); font-weight: 600; text-align: center; }
.drive-card .dc-detail { font-size: var(--fs-xs); color: var(--ink-500); }
.drive-card .dc-bar { width: 100%; height: 4px; background: var(--ink-100); border-radius: 2px; overflow: hidden; }
.drive-card .dc-bar i { display: block; height: 100%; background: linear-gradient(90deg, var(--blue-500), var(--blue-600)); border-radius: 2px; }
.drive-breadcrumb { font-size: var(--fs-sm); color: var(--blue-600); letter-spacing: 0.5px; margin-bottom: var(--sp-3); }
.drive-breadcrumb a { color: var(--blue-600); cursor: pointer; font-weight: 500; }
.drive-entries { display: flex; flex-direction: column; gap: 4px; max-height: 300px; overflow-y: auto; }
.drive-entry {
  display: flex; align-items: center; gap: 10px;
  padding: 8px 12px; border-radius: var(--r-sm);
  font-size: var(--fs-base); color: var(--ink-700);
  cursor: pointer; transition: all 0.15s ease;
}
.drive-entry:hover { background: var(--blue-50); color: var(--ink-900); }
.drive-entry .de-icon { font-size: var(--fs-md); }
.drive-entry .de-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.drive-entry .de-size { font-size: var(--fs-xs); color: var(--ink-500); }

.file-results { display: flex; flex-direction: column; gap: 5px; max-height: 260px; overflow-y: auto; margin-bottom: var(--sp-3); }
.file-item {
  display: flex; align-items: center; gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--ink-100);
  border-radius: var(--r-sm);
  background: var(--white);
  cursor: pointer;
  transition: all 0.2s ease;
  box-shadow: var(--shadow-sm);
}
.file-item:hover { box-shadow: var(--shadow-md); border-left: 3px solid var(--blue-500); }
.file-item .fi-icon { font-size: var(--fs-md); }
.file-item .fi-name { font-size: var(--fs-base); color: var(--ink-900); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.file-item .fi-path { font-size: var(--fs-xs); color: var(--ink-500); max-width: 320px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.file-empty { color: var(--ink-500); font-size: var(--fs-base); text-align: center; padding: var(--sp-4) 0; }

.recent-dirs { display: flex; flex-direction: column; gap: 4px; max-height: 260px; overflow-y: auto; }
.recent-dir {
  display: flex; align-items: center; gap: 10px;
  padding: 9px 12px; border-radius: var(--r-sm);
  font-size: var(--fs-base); color: var(--ink-700);
  cursor: pointer; transition: all 0.15s ease;
}
.recent-dir:hover { background: var(--blue-50); color: var(--ink-900); }
.recent-dir .recent-dir-icon { font-size: var(--fs-md); flex-shrink: 0; }
.recent-dir .recent-dir-name { flex-shrink: 0; max-width: 30%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink-900); font-weight: 500; }
.recent-dir .recent-dir-path { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--ink-500); }

.global-search { display: flex; flex-direction: column; align-items: center; gap: 16px; padding: var(--sp-6) var(--sp-4); }
.gs-icon { font-size: 48px; opacity: 0.8; }
.gs-tip { font-size: var(--fs-base); color: var(--ink-500); text-align: center; line-height: 1.7; }

/* ==========================================================
   对话页
   ========================================================== */
.chat-wrap { display: flex; flex-direction: column; height: calc(100vh - 200px); }
.chat-head {
  display: flex; align-items: center; gap: 10px;
  padding: var(--sp-4) var(--sp-5);
  background: var(--white);
  border: 1px solid var(--ink-100);
  border-radius: var(--r-lg) var(--r-lg) 0 0;
  box-shadow: var(--shadow-sm);
}
.chat-head h2 { font-size: var(--fs-md); color: var(--ink-900); letter-spacing: 0.5px; display: flex; align-items: center; gap: 8px; }
.chat-head h2::before { content: ''; width: 4px; height: 16px; border-radius: 2px; background: linear-gradient(180deg, var(--blue-500), var(--blue-600)); }
.chat-select {
  background: var(--ink-100);
  color: var(--ink-700);
  border: 1px solid var(--ink-200);
  border-radius: var(--r-sm);
  font-size: var(--fs-sm);
  padding: 6px 10px;
  outline: none;
  max-width: 200px;
  cursor: pointer;
}
.chat-select:focus { border-color: var(--blue-500); box-shadow: 0 0 0 3px var(--blue-50); }

.chat-messages {
  flex: 1;
  overflow-y: auto;
  padding: var(--sp-5);
  display: flex; flex-direction: column; gap: 14px;
  background: var(--ink-100);
  border: 1px solid var(--ink-100);
  border-top: none; border-bottom: none;
}
.chat-empty { color: var(--ink-400); text-align: center; font-size: var(--fs-base); padding: 60px 0; }
.msg { max-width: 78%; padding: 12px 16px; border-radius: var(--r-md); font-size: var(--fs-base); line-height: 1.7; white-space: pre-wrap; word-break: break-word; box-shadow: var(--shadow-sm); }
.msg.user {
  align-self: flex-end;
  background: linear-gradient(135deg, var(--const-blue), #3b5f96);
  border: none;
  color: #fff;
  border-bottom-right-radius: 4px;
}
.msg.assistant {
  align-self: flex-start;
  background: var(--white);
  border: 1px solid var(--ink-100);
  color: var(--ink-900);
  border-bottom-left-radius: 4px;
}
.msg.error {
  align-self: flex-start;
  background: rgba(220,38,38,0.06);
  border: 1px solid rgba(220,38,38,0.25);
  color: #b91c1c;
}
.chat-composer {
  display: flex; align-items: center; gap: 10px;
  padding: var(--sp-4);
  background: var(--white);
  border: 1px solid var(--ink-100);
  border-top: none;
  border-radius: 0 0 var(--r-lg) var(--r-lg);
  box-shadow: var(--shadow-sm);
}

/* 模型设置 */
.settings-list { display: flex; flex-direction: column; gap: 12px; margin: var(--sp-3) 0; max-height: 60vh; overflow-y: auto; }
.settings-item { border: 1px solid var(--ink-100); border-left: 3px solid var(--blue-500); border-radius: var(--r-sm); padding: var(--sp-3) var(--sp-4); background: var(--white); }
.settings-label { font-size: var(--fs-base); color: var(--ink-900); font-weight: 600; margin-bottom: 6px; display: flex; align-items: center; gap: 8px; }
.settings-key { width: 100%; padding: 8px 12px; font-size: var(--fs-base); color: var(--ink-900); background: var(--ink-100); border: 1px solid var(--ink-200); border-radius: var(--r-sm); outline: none; box-sizing: border-box; }
.settings-key:focus { border-color: var(--blue-500); box-shadow: 0 0 0 3px var(--blue-50); }
.settings-models { margin-top: 6px; display: flex; align-items: center; gap: 8px; }
.pull-result { font-size: var(--fs-xs); color: var(--blue-600); }
.model-pull { font-size: var(--fs-xs); padding: 4px 10px; }

/* ==========================================================
   磁盘占用条
   ========================================================== */
.disk-strip {
  position: relative; z-index: 1;
  display: flex; align-items: center; gap: 14px;
  margin: var(--sp-3) var(--sp-4) 0;
  padding: var(--sp-3) var(--sp-5);
  background: var(--white);
  border: 1px solid var(--ink-100);
  border-radius: var(--r-md);
  box-shadow: var(--shadow-sm);
}
.ds-label {
  font-size: var(--fs-xs); letter-spacing: 2px; color: var(--blue-600);
  font-weight: 700; flex-shrink: 0;
}
.ds-bars { display: flex; gap: 14px; flex: 1; min-width: 0; overflow: hidden; }
.ds-item { display: flex; align-items: center; gap: 7px; min-width: 0; }
.ds-name { font-size: var(--fs-sm); color: var(--ink-700); font-weight: 600; flex-shrink: 0; }
.ds-bar { width: 120px; height: 6px; border-radius: 3px; background: var(--ink-100); overflow: hidden; }
.ds-bar i {
  display: block; height: 100%; border-radius: 3px;
  background: linear-gradient(90deg, var(--blue-500), var(--blue-600));
  transition: width 0.8s ease;
}
.ds-item.full .ds-bar i { background: linear-gradient(90deg, var(--blue-400), var(--blue-600)); }
.ds-item.crit .ds-bar i { background: linear-gradient(90deg, #f59e0b, var(--up)); }
.ds-pct { font-size: var(--fs-xs); color: var(--ink-500); font-variant-numeric: tabular-nums; flex-shrink: 0; }
.ds-total { font-size: var(--fs-sm); color: var(--ink-500); flex-shrink: 0; white-space: nowrap; }

/* ==========================================================
   底部状态栏
   ========================================================== */
.statusbar {
  position: relative; z-index: 1;
  display: flex; align-items: center; gap: 14px;
  margin: var(--sp-3) var(--sp-4) 0;
  padding: var(--sp-3) var(--sp-5);
  border-radius: var(--r-md);
  box-shadow: var(--shadow-sm);
  font-size: var(--fs-sm); letter-spacing: 0.5px; color: var(--ink-500);
}

/* 底部资讯跑马灯 */
.ticker-wrap {
  position: fixed; bottom: 0; left: 0; right: 0; z-index: 40;
  display: flex; align-items: center; overflow: hidden;
  height: 40px;
  background: rgba(14, 20, 31, 0.35);
  backdrop-filter: blur(10px);
  border-top: 1px solid var(--line-color);
  box-shadow: 0 -4px 20px rgba(15, 23, 42, 0.04);
}
.ticker-label {
  position: relative; z-index: 2;
  display: flex; align-items: center; padding: 0 18px; height: 100%;
  font-size: var(--fs-xs); letter-spacing: 2px; color: var(--blue-600);
  border-right: 1px solid var(--blue-100);
  font-weight: 700;
  background: linear-gradient(180deg, var(--blue-50), rgba(239,246,255,0.6));
}
#tickerMount { flex: 1; overflow: hidden; height: 40px; display: flex; align-items: center; }
#tickerMount .logoloop { --logoloop-gap: 16px; --logoloop-logoHeight: 24px; width: 100%; padding: 0 6px; }
#tickerMount .logoloop__item {
  flex-shrink: 0;
  display: inline-flex; align-items: center; gap: 8px;
  height: 24px; min-width: 0;
  padding: 0 20px;
  border-radius: 0;
  background: transparent;
  border: none;
  font-size: var(--fs-sm);
  color: var(--ink-700);
  letter-spacing: 0.3px;
  cursor: default;
  white-space: nowrap;
  transition: none;
}
#tickerMount .logoloop__item::before { content: '▸'; color: var(--blue-500); font-size: var(--fs-xs); }
#tickerMount .logoloop__item .t-cat { color: var(--blue-600); font-size: var(--fs-xs); letter-spacing: 1px; font-weight: 600; }
#tickerMount .logoloop__item:hover { background: transparent; box-shadow: none; transform: none; }

/* ==========================================================
   指令输入栏
   ========================================================== */
.command-bar {
  position: fixed; bottom: 56px; left: 50%; transform: translateX(-50%);
  display: flex; align-items: center; gap: 10px; z-index: 45;
  padding: 10px;
  width: min(720px, 90vw);
  border-radius: var(--r-lg);
  box-shadow: var(--shadow-lg);
}
.command-bar input { outline: none; }

/* 命令输入框 */
.neon-input-wrap {
  position: relative;
  display: flex; align-items: center; justify-content: center;
  flex: 1;
}
.neon-input-wrap .darkBorderBg, .neon-input-wrap .glow, .neon-input-wrap .white, .neon-input-wrap .border { display: none; }
.neon-input-wrap .input {
  background: transparent;
  border: 1px solid var(--line-color);
  width: 100%;
  height: 46px;
  border-radius: var(--r-sm);
  color: var(--text-white);
  padding-inline: 18px;
  font-size: var(--fs-base);
  font-family: var(--font-mono);
  letter-spacing: 0.5px;
  position: relative;
  z-index: 5;
  transition: all 0.2s ease;
}
.neon-input-wrap .input:focus {
  border-color: var(--const-orange);
  background: rgba(14, 20, 31, 0.3);
  box-shadow: 0 0 0 3px rgba(224, 98, 54, 0.12);
}
.neon-input-wrap .input::placeholder { color: var(--text-dim); }
.neon-input-wrap #search-icon {
  position: absolute; left: 14px; top: 50%; transform: translateY(-50%);
  color: var(--const-yellow); font-size: var(--fs-md); z-index: 6;
  font-family: var(--font-mono);
}
.neon-input-wrap #input-mask, .neon-input-wrap #pink-mask { display: none; }

/* ==========================================================
   模态框
   ========================================================== */
.modal {
  position: fixed; inset: 0; z-index: 100; display: none;
  align-items: center; justify-content: center;
  background: rgba(15, 23, 42, 0.45);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}
.modal.show { display: flex; animation: viewFade 0.2s ease; }
.modal-card {
  padding: var(--sp-6);
  width: min(440px, 90vw);
  border-radius: var(--r-lg);
  box-shadow: var(--shadow-lg);
}
.modal-card h3 {
  font-family: var(--sans); color: var(--ink-900);
  font-size: var(--fs-lg); margin-bottom: var(--sp-2); letter-spacing: 0.5px;
  display: flex; align-items: center; gap: 8px;
}
.modal-card h3::before { content: ''; width: 4px; height: 18px; border-radius: 2px; background: linear-gradient(180deg, var(--const-orange), var(--const-red)); }
.modal-tip { font-size: var(--fs-sm); color: var(--text-dim); margin-bottom: var(--sp-4); line-height: 1.7; }
.modal-card textarea {
  width: 100%; padding: 10px 14px; border-radius: var(--r-sm);
  background: var(--ink-100); border: 1.5px solid var(--ink-200);
  color: var(--ink-900); font-size: var(--fs-base); outline: none; resize: vertical; font-family: var(--sans);
  transition: all 0.2s;
}
.modal-card textarea:focus { border-color: var(--blue-500); background: var(--white); box-shadow: 0 0 0 4px var(--blue-50); }
.modal-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: var(--sp-5); }
.project-num-tip { font-size: var(--fs-sm); color: var(--ink-500); margin-top: var(--sp-3); }
.project-num-tip b { color: var(--blue-600); font-size: var(--fs-md); letter-spacing: 1px; }
.modal-card .glow-input input { width: 100%; }

/* ==========================================================
   Toast
   ========================================================== */
#toast {
  position: fixed; top: 68px; left: 50%; transform: translateX(-50%);
  padding: 10px 22px; z-index: 200; font-size: var(--fs-base); letter-spacing: 0.3px;
  background: var(--ink-900); color: #fff;
  border: none; border-radius: var(--r-full);
  box-shadow: var(--shadow-lg);
  transition: opacity 0.3s;
}

/* ==========================================================
   启动遮罩
   ========================================================== */
.boot-veil {
  position: fixed; inset: 0; z-index: 90; pointer-events: none;
  background: var(--bg-navy);
  display: flex; align-items: center; justify-content: center;
  flex-direction: column;
  overflow: hidden;
}
.boot-veil::before {
  content: '';
  position: absolute; inset: 0;
  background:
    radial-gradient(900px 500px at 18% -10%, rgba(47, 76, 121, 0.18), transparent 60%),
    radial-gradient(800px 460px at 85% -6%, rgba(224, 98, 54, 0.10), transparent 55%),
    radial-gradient(760px 560px at 50% 112%, rgba(47, 76, 121, 0.12), transparent 60%);
}
/* 柔和扫光：入场后缓慢掠过 */
.boot-veil::after {
  content: '';
  position: absolute; top: 0; bottom: 0;
  left: -45%;
  width: 42%;
  transform: skewX(-18deg);
  background: linear-gradient(90deg, transparent, rgba(224, 98, 54, 0.15), transparent);
  animation: veilSweep 2.6s cubic-bezier(0.4, 0, 0.2, 1) forwards;
}
@keyframes veilSweep {
  0%   { left: -45%; }
  100% { left: 130%; }
}
.boot-scanline, .boot-grid { display: none; }
.intro-gear {
  width: 64px; height: 64px;
  margin-bottom: 24px;
  animation: brandRing 6s linear infinite;
  filter: drop-shadow(0 0 12px rgba(47, 76, 121, 0.5));
}
.intro-gear svg { width: 100%; height: 100%; }
.boot-title { position: relative; display: flex; align-items: center; gap: 4px; }
.boot-title-line { width: 48px; height: 2px; margin: 0 14px; background: linear-gradient(90deg, transparent, var(--const-orange), transparent); }
.boot-title-char {
  font-family: var(--font-head);
  font-size: 40px; font-weight: 700;
  color: var(--text-white); letter-spacing: 6px;
}
.boot-title-space { width: 14px; }
.boot-sub {
  margin-top: 16px;
  font-size: var(--fs-xs); letter-spacing: 6px; color: var(--text-dim);
  white-space: nowrap;
  font-family: var(--font-mono);
  animation: bootSubExpand 1s ease 0.5s both;
}
@keyframes bootSubExpand {
  from { letter-spacing: 14px; }
  to   { letter-spacing: 6px; }
}

/* ==========================================================
   专注模式
   ========================================================== */
body.focus-mode .news-list { opacity: 0.35; filter: grayscale(0.4); transition: all 0.5s; }
body.focus-mode .ticker-wrap { opacity: 0.15; transition: all 0.5s; }
body.focus-mode .stock-list { opacity: 0.6; transition: all 0.5s; }
body.focus-mode .news-tabs { opacity: 0.4; }

/* ==========================================================
   LogoLoop 引擎
   ========================================================== */
.logoloop { position: relative; overflow: hidden; --logoloop-gap: 28px; --logoloop-logoHeight: 34px; }
.logoloop__track { display: flex; gap: var(--logoloop-gap); will-change: transform; width: max-content; }
.logoloop__list {
  display: flex; align-items: center; gap: var(--logoloop-gap);
  list-style: none; margin: 0; padding: 0; flex-shrink: 0;
}
.logoloop--fade {
  mask-image: linear-gradient(90deg, transparent, #000 10%, #000 90%, transparent);
  -webkit-mask-image: linear-gradient(90deg, transparent, #000 10%, #000 90%, transparent);
}

/* ==========================================================
   动态光晕跟随光标（GSAP 驱动，指针穿透）
   ========================================================== */
.cursor-glow {
  position: fixed;
  top: 0; left: 0;
  width: 480px; height: 480px;
  margin: -240px 0 0 -240px;
  z-index: 0;
  pointer-events: none;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(47, 76, 121, 0.22) 0%, rgba(224, 98, 54, 0.06) 40%, transparent 68%);
  will-change: transform;
  opacity: 0;
  transition: opacity 0.5s ease;
}
.cursor-glow.on { opacity: 1; }

/* ==========================================================
   NASA 终端数据块（`>` 前缀 + 闪烁光标）
   ========================================================== */
.nasa-term {
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  color: var(--text-dim);
  line-height: 2.2;
  letter-spacing: 0.5px;
}
.nasa-term .term-row { color: var(--text-dim); }
.nasa-term .term-row b, .nasa-term .term-row span { color: var(--text-white); font-weight: 500; }
.nasa-term .term-alert { color: var(--const-orange); font-weight: 700; }
.nasa-term .term-cursor {
  color: var(--const-orange);
  font-weight: bold;
  animation: termBlink 1s step-end infinite;
}
@keyframes termBlink { 50% { opacity: 0; } }

/* ==========================================================
   NASA 瞄准环（四角框）
   ========================================================== */
.nasa-reticle {
  position: relative;
  width: 16px; height: 16px;
  pointer-events: none;
}
.nasa-reticle::before, .nasa-reticle::after {
  content: '';
  position: absolute;
  border-color: var(--const-orange);
  border-style: solid;
}
.nasa-reticle::before { top: 0; left: 0; width: 6px; height: 6px; border-width: 1px 0 0 1px; }
.nasa-reticle::after { bottom: 0; right: 0; width: 6px; height: 6px; border-width: 0 1px 1px 0; }
.nasa-reticle .rc-2 { position: absolute; top: 0; right: 0; width: 6px; height: 6px; border-top: 1px solid var(--const-orange); border-right: 1px solid var(--const-orange); }
.nasa-reticle .rc-3 { position: absolute; bottom: 0; left: 0; width: 6px; height: 6px; border-bottom: 1px solid var(--const-orange); border-left: 1px solid var(--const-orange); }

/* ==========================================================
   NASA 雷达扫描线（旋转 conic 扫描）
   ========================================================== */
.nasa-radar {
  position: relative;
  width: 120px; height: 120px;
  border: 1px solid var(--line-color);
  border-radius: 50%;
  overflow: hidden;
  pointer-events: none;
}
.nasa-radar::before {
  content: '';
  position: absolute; inset: 0;
  border-radius: 50%;
  background: conic-gradient(from 0deg, rgba(47, 76, 121, 0.4), transparent 60deg, transparent);
  animation: radarSpin 4s linear infinite;
}
.nasa-radar::after {
  content: '';
  position: absolute; inset: 10px;
  border: 1px dashed var(--line-color);
  border-radius: 50%;
  opacity: 0.5;
}
.nasa-radar .radar-dot {
  position: absolute; left: 50%; top: 50%;
  width: 4px; height: 4px; margin: -2px;
  border-radius: 50%;
  background: var(--const-orange);
  box-shadow: 0 0 6px var(--const-orange);
  animation: radarBlip 4s ease-in-out infinite;
}
.nasa-radar .radar-dot:nth-child(2) { animation-delay: 1.3s; }
.nasa-radar .radar-dot:nth-child(3) { animation-delay: 2.6s; }
@keyframes radarSpin { to { transform: rotate(360deg); } }
@keyframes radarBlip {
  0%   { transform: translate(0, 0); opacity: 0; }
  12%  { opacity: 1; }
  40%  { transform: translate(26px, -20px); opacity: 0.7; }
  70%  { transform: translate(-18px, 16px); opacity: 0.5; }
  100% { transform: translate(0, 0); opacity: 0; }
}

/* ==========================================================
   浅色星际 · 星尘层（app.js 生成 .dust-star）
   每颗星自带 --tw/--dl（闪烁时长/延迟）与 --dr/--drl（漂移时长/延迟）
   ========================================================== */
#dustLayer {
  position: fixed; inset: 0; z-index: 0; pointer-events: none;
  overflow: hidden;
}
.dust-star {
  position: absolute;
  display: block;
  border-radius: 50%;
  background: currentColor;
  opacity: 0;
  box-shadow: 0 0 6px 1px currentColor;
  animation:
    dustTwinkle var(--tw, 4s) ease-in-out infinite,
    dustDrift var(--dr, 38s) linear infinite;
  animation-delay: var(--dl, 0s), var(--drl, 0s);
}
@keyframes dustTwinkle {
  0%, 100% { opacity: 0; transform: scale(0.7); }
  18%      { opacity: 0.6;  transform: scale(1); }
  40%      { opacity: 0.22; }
  62%      { opacity: 0.45; transform: scale(0.9); }
  82%      { opacity: 0.08; }
}
@keyframes dustDrift {
  0%   { transform: translate3d(0, 0, 0); }
  50%  { transform: translate3d(14px, -10px, 0); }
  100% { transform: translate3d(0, 0, 0); }
}

/* 隐藏旧特效层（保留 #dustLayer 星尘与 .magic-bento-card 已清空） */
#lights, .bg-aura, .bg-vignette, .scanlines, .mouse-glow, .magic-bento-card, .mb-spotlight {
  display: none !important;
}

/* ==========================================================
   屏保视图（星系背景 + 四周仪表盘，中央留空给 3D 地球）
   ========================================================== */
.screensaver-view {
  position: fixed;
  top: 0; left: 0; right: 0; bottom: 0;
  z-index: 80;
  background: transparent;
  overflow: hidden;
  cursor: pointer;
}
.screensaver-view .ss-head {
  position: absolute;
  top: 18px; left: 50%;
  transform: translateX(-50%);
  text-align: center;
  pointer-events: none;
  z-index: 2;
}
.screensaver-view .ss-title {
  font-family: var(--font-head);
  font-size: var(--fs-lg);
  letter-spacing: 6px;
  color: var(--text-white);
  text-shadow: 0 0 20px rgba(47, 76, 121, 0.6);
}
.screensaver-view .ss-hint {
  display: block;
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  color: var(--text-dim);
  letter-spacing: 2px;
  margin-top: 6px;
}
.ss-gauge {
  position: absolute;
  width: 250px;
  padding: 14px 16px;
  border-radius: var(--r-sm);
  background: transparent;
  border: 1px solid var(--panel-border);
  box-shadow: var(--inner-line);
  transition: all 0.25s ease;
  cursor: pointer;
}
.ss-gauge:hover {
  border-color: var(--const-orange);
  box-shadow: 0 0 0 1px rgba(224, 98, 54, 0.3), 0 8px 30px rgba(0, 0, 0, 0.4);
  transform: translateY(-2px);
}
/* 四周分布：左上/右上/左下/右下，中央留空给地球（四角向内收拢） */
.ss-gauge-tl { top: 18%; left: 10%; }
.ss-gauge-tr { top: 18%; right: 10%; }
.ss-gauge-bl { bottom: 18%; left: 10%; }
.ss-gauge-br { bottom: 18%; right: 10%; }
/* 屏保自选股仪表加宽，容纳 3 只股票 */
#ssGaugeStock { width: 340px; }

/* ==========================================================
   响应式
   ========================================================== */
@media (max-width: 1200px) {
  .stage { grid-template-columns: 1fr 1fr; }
  .stage-col-right { grid-column: span 2; flex-direction: row; }
  .stage-col-right .panel { flex: 1; }
  /* 仪表盘保持 4 列同一水平线 */
  .cockpit { grid-template-columns: repeat(4, 1fr); }
  .gauge-card:nth-child(n+4) { grid-column: span 1; }
}
@media (max-width: 760px) {
  .stage { grid-template-columns: 1fr; }
  .stage-col-right { grid-column: span 1; flex-direction: column; }
  .marquee { flex-direction: column; align-items: flex-start; gap: 10px; }
  .marquee-right { width: 100%; justify-content: space-between; }
  .cockpit { grid-template-columns: repeat(2, 1fr); }
  .gauge-card:nth-child(5) { grid-column: span 2; }
  .ds-bars { flex-wrap: wrap; }
  .sidebar { flex-direction: row; width: auto; height: auto; overflow-x: auto; }
  .app-body { flex-direction: column; }
}

/* ==========================================================
   驾驶舱 · 精简模式（去掉仪表盘/行情/工作流特效元素）
   ========================================================== */
/* 仪表盘：去掉 hover 上浮/发光、顶部扫描线、标题竖条 */
.gauge-card { transition: none; }
.gauge-card:hover { border-color: var(--panel-border); box-shadow: var(--shadow-sm); transform: none; }
.gauge-card.clickable:hover { transform: none; }
.gauge-card::after { display: none; }
.gauge-card:hover::after { opacity: 0; }
.gauge-label::before { display: none; }
/* 自选股 chips：去掉涨跌阴影 */
.stock-chip .sc-pct { text-shadow: none; }
/* 行情 ChromaGrid：去掉 hover 位移/光晕/渐变光斑/鼠标光斑 */
.chroma-card { transition: none; }
.chroma-card:hover { transform: none; box-shadow: var(--shadow-sm); }
.chroma-card::before { display: none; }
.chroma-overlay { display: none !important; }
.chroma-fade { display: none !important; }
.chroma-stock-name { text-shadow: none; }
/* 工作流：去掉 hover 位移/左侧色条强调 */
.wf-item { transition: none; }
.wf-item:hover { box-shadow: var(--shadow-sm); border-left-color: var(--line-color); transform: none; }
.wf-run { transition: none; }
.wf-run:hover { background: transparent; color: var(--text-white); border-color: var(--line-color); }
/* 行情/工作流/待办行 hover 位移 */
.stock-card, .news-item, .todo-item { transition: none; }
.stock-card:hover, .news-item:hover { transform: none; box-shadow: var(--shadow-sm); }

/* ==========================================================
   行情窗口 · 静态股票行（替代 ChromaGrid 特效卡）
   ========================================================== */
.stock-list .stock-row-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  margin-bottom: 4px;
  border: 1px solid var(--line-color);
  border-radius: 4px;
  background: transparent;
}
.stock-row-item .sri-name {
  font-family: var(--font-head);
  font-size: 13px; font-weight: 600;
  color: var(--text-white);
  flex: 0 0 auto;
  max-width: 88px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.stock-row-item .sri-code {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-dim);
  flex: 1;
}
.stock-row-item .sri-price {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-white);
  font-variant-numeric: tabular-nums;
}
.stock-row-item .sri-pct {
  font-family: var(--font-head);
  font-size: 13px; font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.stock-row-item .sri-pct.up { color: var(--up); }
.stock-row-item .sri-pct.down { color: var(--down); }
.stock-rest { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }
.stock-rest.hidden { display: none; }

```

### 12.4 `js/app.js`（原码）

```
/* ============================================
   恒点工作站 · 前端逻辑
   API 由独立服务提供（端口 1999）
   ============================================ */

/* ---------- 鼠标跟随光晕（青色） ---------- */
(function mouseGlow() {
  const vignette = document.querySelector('.bg-vignette');
  if (!vignette) return;
  const glow = document.createElement('div');
  glow.className = 'mouse-glow';
  vignette.appendChild(glow);
  let gx = window.innerWidth / 2, gy = window.innerHeight / 3;
  let tx = gx, ty = gy;
  window.addEventListener('mousemove', e => { tx = e.clientX; ty = e.clientY; });
  (function follow() {
    gx += (tx - gx) * 0.06;
    gy += (ty - gy) * 0.06;
    glow.style.transform = `translate(${gx - 260}px, ${gy - 260}px)`;
    requestAnimationFrame(follow);
  })();
})();

/* ---------- 密集星尘背景（JS 生成，肉眼必见，不依赖 GPU） ---------- */
(function dustField() {
  const layer = document.getElementById('dustLayer');
  if (!layer) return;
  const COLORS = ['#3b82f6', '#2563eb', '#93c5fd', '#1d4ed8'];
  // 数量按面积比例，保证不同分辨率下密度一致
  const count = Math.floor(window.innerWidth * window.innerHeight / 6500);
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i++) {
    const s = document.createElement('i');
    s.className = 'dust-star';
    const size = 2 + Math.random() * 3; // 2~5px，更大更明显
    s.style.width = size + 'px';
    s.style.height = size + 'px';
    s.style.left = Math.random() * 100 + '%';
    s.style.top = Math.random() * 100 + '%';
    s.style.color = COLORS[Math.floor(Math.random() * COLORS.length)];
    // 大星星带光晕 + 更高基础亮度
    if (size > 3.5) {
      s.style.boxShadow = '0 0 10px 2px currentColor';
      s.style.opacity = '1';
    } else if (size > 2.8) {
      s.style.boxShadow = '0 0 6px 1px currentColor';
      s.style.opacity = '0.9';
    }
    s.style.setProperty('--tw', (2 + Math.random() * 4).toFixed(1) + 's');
    s.style.setProperty('--dl', (Math.random() * 4).toFixed(1) + 's');
    // 漂移速度 25~60s，错开起始
    s.style.setProperty('--dr', (25 + Math.random() * 35).toFixed(0) + 's');
    s.style.setProperty('--drl', (Math.random() * 20).toFixed(0) + 's');
    frag.appendChild(s);
  }
  layer.appendChild(frag);
})();

/* ---------- 极简入场动画（GSAP：内容轻柔浮现） ---------- */
(function gsapEntrance() {
  if (typeof gsap === 'undefined') return;

  // 品牌区逐字浮现
  gsap.set('.boot-title-char', { opacity: 0, y: 24 });
  gsap.set('.boot-sub', { opacity: 0 });

  const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
  tl.to('.boot-title-char', {
      opacity: 1, y: 0, duration: 0.35, stagger: 0.05, ease: 'back.out(1.6)'
    })
    .to('.boot-sub', { opacity: 1, y: 0, duration: 0.3 }, '-=0.15')
    .to('.boot-veil', { opacity: 0, duration: 0.35, ease: 'power2.inOut' }, '+=0.15')
    .set('.boot-veil', { display: 'none' })
    .from(['.marquee', '.cockpit', '.stage', '.statusbar', '.disk-strip'], {
      opacity: 0, y: 14, duration: 0.4, stagger: 0.05
    }, '-=0.1');
})();

/* ---------- 动态光晕跟随光标（GSAP 快速 setter，延时平滑） ---------- */
(function cursorGlow() {
  const el = document.getElementById('cursorGlow');
  if (!el || typeof gsap === 'undefined') return;
  const setX = gsap.quickSetter(el, 'x', 'px');
  const setY = gsap.quickSetter(el, 'y', 'px');
  let tx = window.innerWidth / 2, ty = window.innerHeight / 3;
  let cx = tx, cy = ty;
  let raf = null, started = false;
  function step() {
    // 柔性质点跟随：始终向目标移动剩余距离的 12%
    cx += (tx - cx) * 0.12;
    cy += (ty - cy) * 0.12;
    setX(cx); setY(cy);
    const settled = Math.abs(tx - cx) < 1 && Math.abs(ty - cy) < 1;
    if (!started && settled) { cancelAnimationFrame(raf); raf = null; return; }
    raf = requestAnimationFrame(step);
  }
  window.addEventListener('mousemove', (e) => {
    tx = e.clientX; ty = e.clientY;
    if (!started) {
      started = true;
      cx = tx; cy = ty; // 首次直接落位，避免从角落甩过来
      el.classList.add('on');
      raf = requestAnimationFrame(step);
    }
  }, { passive: true });
  window.addEventListener('mouseleave', () => { el.classList.remove('on'); started = false; });
})();

/* ---------- 时间与问候 ---------- */
function updateGreeting() {
  const now = new Date();
  const h = now.getHours();
  let greet = '晚上好';
  if (h < 6) greet = '夜深了';
  else if (h < 9) greet = '早上好';
  else if (h < 12) greet = '上午好';
  else if (h < 14) greet = '中午好';
  else if (h < 18) greet = '下午好';
  const weekday = ['日','一','二','三','四','五','六'][now.getDay()];
  const g = document.getElementById('greeting');
  if (g) g.textContent = `${greet}，老板`;
  const clock = document.getElementById('clock');
  if (clock) clock.textContent = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
  const date = document.getElementById('date');
  if (date) date.textContent = `${now.getMonth()+1}月${now.getDate()}日 周${weekday}`;
  setTimeout(updateGreeting, 30000);
}
const API_BASE = 'http://localhost:1999';
const API = {
  apps: () => fetch(`${API_BASE}/api/apps`).then(r => r.json()),
  launch: (name) => fetch(`${API_BASE}/api/launch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name })
  }).then(r => r.json()),
  stock: () => fetch(`${API_BASE}/api/stock`).then(r => r.json()),
  news: () => fetch(`${API_BASE}/api/news`).then(r => r.json()),
  knowledge: () => fetch(`${API_BASE}/api/knowledge`).then(r => r.json()),
  suggestions: () => fetch(`${API_BASE}/api/suggestions`).then(r => r.json()),
  approveSuggestion: (id) => fetch(`${API_BASE}/api/suggestions/${id}/approve`, { method: 'POST' }).then(r => r.json()),
  scan: () => fetch(`${API_BASE}/api/scan`, { method: 'POST' }).then(r => r.json()),
  saveWatchlist: (codes) => fetch(`${API_BASE}/api/watchlist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ codes })
  }).then(r => r.json()),
  chatConfig: () => fetch(`${API_BASE}/api/chat/config`).then(r => r.json()),
  saveChatConfig: (payload) => fetch(`${API_BASE}/api/chat/config`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  }).then(r => r.json()),
  chatModels: (providerId) => fetch(`${API_BASE}/api/chat/models`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ providerId })
  }).then(r => r.json())
};

let appData = { apps: [], habits: [] };
let newsData = [];

/* ---------- 应用启动器（LineSidebar 竖列） ---------- */
function getAppIcon(name) {
  const map = {
    '微信': '💬', 'WeChat': '💬', 'AutoCAD': '📐', 'CAD': '📐',
    'EPLAN': '⚡', 'eplan': '⚡', 'Photoshop': '🎨', '剪映': '🎬',
    '剪映专业版': '🎬', 'Edge': '🌐', 'Claude': '🧩', 'Kimi': '🔎',
    'Excel': '📊', 'Word': '📄', 'WPS': '📄', 'Python': '🐍',
    'Docker': '🐳', 'GitHub': '🐙', '百度网盘': '☁️', '夸克': '🚀',
    'EV录屏': '📹', 'Ollama': '🧠', 'Visual Studio Code': '💻', 'VS Code': '💻',
    '东方财富': '📈', '同花顺': '📈', 'pdfFactory': '📃', 'WPS Office': '📃',
    '文件管理器': '🗂', 'CC Switch': '🎛', 'Steam': '🎮'
  };
  for (const k in map) if (name.includes(k)) return map[k];
  return '📦';
}

function appIconHtml(app) {
  // 真实图标优先（走 API 服务 1999），缺失回退 emoji
  if (app.icon) return `<img class="app-img" src="${API_BASE}/icons/${app.icon.split('/').pop()}" alt="" loading="lazy" onerror="this.style.display='none'">`;
  return getAppIcon(app.name);
}

let appSidebar = null;

function renderApps() {
  const wrap = document.getElementById('appGrid');
  if (!wrap) return;
  const list = appData.apps;
  // 排序：习惯次数高的在前
  const habitMap = {};
  (appData.habits || []).forEach(h => habitMap[h.name] = h.count);
  const sorted = [...list].sort((a, b) => (habitMap[b.name] || 0) - (habitMap[a.name] || 0));
  renderAppSidebar(wrap, sorted, habitMap);
}

/* LineSidebar · 线条导航侧栏（原生 JS 版，从 React 转写）
   指针悬停逐项逼近 + marker 竖线 + 索引号 + rAF 指数平滑 */
function renderAppSidebar(container, apps, habitMap) {
  if (appSidebar) appSidebar.dispose();
  const root = document.createElement('nav');
  root.className = 'line-sidebar line-sidebar--markers line-sidebar--scale-tick';
  root.style.setProperty('--accent-color', '#2563eb');
  root.style.setProperty('--text-color', '#475569');
  root.style.setProperty('--marker-color', '#94a3b8');
  root.style.setProperty('--marker-length', '60px');
  root.style.setProperty('--max-shift', '30px');
  root.style.setProperty('--item-gap', '2px');
  root.style.setProperty('--font-size', '1rem');
  const ul = document.createElement('ul');
  ul.className = 'line-sidebar__list';
  root.appendChild(ul);
  container.innerHTML = '';
  container.appendChild(root);

  const itemEls = [];
  const targets = [];
  const current = [];
  let rafId = null;
  let last = 0;
  let activeIndex = -1;

  // 渲染项
  apps.forEach((app, index) => {
    const li = document.createElement('li');
    li.className = 'line-sidebar__item';
    li.dataset.index = index;
    li.innerHTML = `
      <span class="line-sidebar__marker" aria-hidden="true"></span>
      <span class="line-sidebar__label">
        <span class="line-sidebar__icon">${appIconHtml(app)}</span>
        <span class="line-sidebar__text">${app.name}</span>
        ${(habitMap[app.name] || 0) ? `<span class="line-sidebar__count">${habitMap[app.name]}</span>` : ''}
      </span>`;
    li.addEventListener('click', () => {
      activeIndex = index;
      setActive(index);
      launchApp(app.name);
    });
    ul.appendChild(li);
    itemEls.push(li);
    targets.push(0);
    current.push(0);
  });

  function setActive(i) {
    itemEls.forEach((el, idx) => el.classList.toggle('active', idx === i));
  }

  // rAF 指数平滑逼近 --effect
  const FALLOFF = p => p * p * (3 - 2 * p); // smooth
  function runFrame(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const tau = 0.1; // 100ms 平滑
    const k = 1 - Math.exp(-dt / tau);
    let moving = false;
    for (let i = 0; i < itemEls.length; i++) {
      const el = itemEls[i];
      const target = Math.max(targets[i] || 0, activeIndex === i ? 1 : 0);
      const cur = current[i] || 0;
      const next = cur + (target - cur) * k;
      const settled = Math.abs(target - next) < 0.0015;
      current[i] = settled ? target : next;
      el.style.setProperty('--effect', current[i].toFixed(4));
      if (!settled) moving = true;
    }
    rafId = moving ? requestAnimationFrame(runFrame) : null;
  }
  function startLoop() {
    if (rafId != null) return;
    last = performance.now();
    rafId = requestAnimationFrame(runFrame);
  }

  ul.addEventListener('pointermove', (e) => {
    const rect = ul.getBoundingClientRect();
    const pointerY = e.clientY - rect.top;
    const proximity = 100;
    for (let i = 0; i < itemEls.length; i++) {
      const el = itemEls[i];
      const center = el.offsetTop + el.offsetHeight / 2;
      const distance = Math.abs(pointerY - center);
      targets[i] = FALLOFF(Math.max(0, 1 - distance / proximity));
    }
    startLoop();
  });
  ul.addEventListener('pointerleave', () => {
    for (let i = 0; i < targets.length; i++) targets[i] = 0;
    startLoop();
  });

  appSidebar = {
    dispose() {
      if (rafId != null) cancelAnimationFrame(rafId);
      container.innerHTML = '';
    }
  };
}

function filterApps(q) {
  const wrap = document.getElementById('appGrid');
  const list = appData.apps.filter(a => a.name.toLowerCase().includes(q.toLowerCase()));
  if (appSidebar) appSidebar.dispose();
  const habitMap = {};
  (appData.habits || []).forEach(h => habitMap[h.name] = h.count);
  renderAppSidebar(wrap, list, habitMap);
  if (!list.length) wrap.innerHTML = '<div class="stock-empty" style="padding:18px">未找到匹配应用</div>';
}

async function launchApp(name) {
  const r = await API.launch(name);
  if (r.ok) {
    toast(r.already ? `${name} 已在运行` : `已启动 ${name}`);
    loadApps(); // 刷新习惯计数
  } else {
    toast(`启动失败: ${r.error || '未知错误'}`, 'error');
  }
}

async function rescanDesktop() {
  toast('正在重新扫描桌面…');
  await API.scan();
  await loadApps();
  toast('扫描完成');
}

/* ---------- 今日待办 ---------- */
async function loadTodos() {
  try {
    const res = await fetch(`${API_BASE}/api/todos`).then(r => r.json());
    renderTodos(res.todos || []);
    renderMiniTodos(res.todos || []);
    updateTodoGauge(res.todos || []);
  } catch { /* 静默 */ }
}

/* ---------- 勿扰/专注模式 ---------- */
function toggleFocusMode(on) {
  const status = document.getElementById('wfStatus');
  if (on) {
    // 专注中：隐藏干扰项、变淡资讯、状态栏提示
    document.body.classList.add('focus-mode');
    if (status) status.textContent = '专注模式 · 勿扰';
  } else {
    document.body.classList.remove('focus-mode');
    if (status) status.textContent = '系统在线';
  }
  toast(on ? '已开启专注模式' : '已退出专注模式');
}

/* ============================================
   ChromaGrid · 色彩网格卡片（原生 JS 版，从 React+GSAP 转写）
   鼠标光晕跟随（--x/--y 全局光斑）+ 卡片边框高光（--mouse-x/--mouse-y）
   股票卡片用网格布局，滚动浏览
   ============================================ */
function createChromaGrid(container, opts = {}) {
  const {
    items = [],            // [{title, subtitle, price, change, borderColor, gradient, onClick}]
    radius = 300,
    columns = 3,
    damping = 0.45,
    fadeOut = 0.6,
    ease = 'power3.out',
    onCardClick = null,
    hiddenItems = [],      // 折叠的卡片（点"展开"后追加）
    onExpand = null
  } = opts;
  if (typeof gsap === 'undefined') return null;

  const root = document.createElement('div');
  root.className = 'chroma-grid';
  root.style.setProperty('--r', radius + 'px');
  root.style.setProperty('--cols', columns);
  container.appendChild(root);

  const pos = { x: 0, y: 0 };
  let setX = null, setY = null;

  function makeCard(item) {
    const card = document.createElement('article');
    card.className = 'chroma-card';
    card.style.setProperty('--card-border', item.borderColor || 'transparent');
    card.style.setProperty('--card-gradient', item.gradient || 'linear-gradient(145deg, #2563eb, #eff6ff)');
    card.style.cursor = item.onClick ? 'pointer' : 'default';
    card.innerHTML = `
      <div class="chroma-img-wrapper">
        <div class="chroma-stock-name">${item.title || ''}</div>
      </div>
      <footer class="chroma-info">
        <span class="handle ${item.change >= 0 ? 'up' : 'down'}">${item.price !== undefined ? item.price.toFixed(2) : ''} ${item.change !== undefined && item.change !== null ? (item.change >= 0 ? '+' : '') + item.change.toFixed(2) + '%' : ''}</span>
        <p class="role">${item.subtitle || ''}</p>
      </footer>`;
    card.addEventListener('mousemove', (e) => {
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--mouse-x', (e.clientX - rect.left) + 'px');
      card.style.setProperty('--mouse-y', (e.clientY - rect.top) + 'px');
    });
    card.addEventListener('click', () => {
      if (item.onClick) item.onClick(item);
      else if (onCardClick) onCardClick(item);
    });
    return card;
  }

  // 显示卡片
  const cardsEl = [];
  items.forEach(item => { const c = makeCard(item); root.appendChild(c); cardsEl.push(c); });

  // 折叠卡片（隐藏）
  const hiddenEl = [];
  if (hiddenItems.length) {
    hiddenItems.forEach(item => { const c = makeCard(item); c.classList.add('chroma-hidden'); root.appendChild(c); hiddenEl.push(c); });
    // 展开/收起切换按钮
    const more = document.createElement('div');
    more.className = 'chroma-more';
    let expanded = false;
    const updateLabel = () => {
      more.innerHTML = `<span class="cg-more-text">${expanded ? '收起 ▴' : `展开其余 ${hiddenItems.length} 只 ▾`}</span>`;
    };
    updateLabel();
    more.addEventListener('click', () => {
      expanded = !expanded;
      hiddenEl.forEach(c => c.classList.toggle('chroma-hidden', !expanded));
      updateLabel();
      if (onExpand) onExpand(expanded);
    });
    root.appendChild(more);
  }

  // 全局光斑层 + 淡出层（精简模式：不再渲染特效层）
  // const overlay = document.createElement('div');
  // const fade = document.createElement('div');
  // root.appendChild(overlay);
  // root.appendChild(fade);

  return {
    root,
    dispose() {
      root.remove();
    }
  };
}

/* ---------- 股票（ChromaGrid 色彩网格） ---------- */
async function loadStock() {
  const loader = document.getElementById('stockLoader');
  if (loader) loader.style.display = 'block';
  const data = await API.stock();
  if (loader) loader.style.display = 'none';
  renderStockSummary(data);
  // 同步屏保自选股仪表
  syncScreensaverStock();
  const list = document.getElementById('stockList');
  if (!data.quotes || !data.quotes.length) {
    list.innerHTML = `<div class="stock-empty">暂无自选股，<a href="#" onclick="openWatchlist()">点击配置</a></div>`;
    document.getElementById('stockStatus').textContent = '未配置';
    return;
  }
  document.getElementById('stockStatus').textContent = `${data.quotes.length} 只`;
  // 清掉旧的实例
  if (window.__stockChromaGrid) { window.__stockChromaGrid.dispose(); window.__stockChromaGrid = null; }
  list.innerHTML = '';
  // 简单静态行情列表（无特效组件）
  const shown = data.quotes.slice(0, 3);
  const hidden = data.quotes.slice(3);
  const renderRow = (q) => {
    const cls = (q.changePct || 0) >= 0 ? 'up' : 'down';
    const sign = (q.changePct || 0) >= 0 ? '+' : '';
    const pct = q.changePct != null ? q.changePct.toFixed(2) + '%' : '--';
    return `<div class="stock-row-item" title="${q.name}">
      <span class="sri-name">${q.name || q.code || '?'}</span>
      <span class="sri-code">${q.code || ''}</span>
      <span class="sri-price">${q.price != null ? q.price.toFixed(2) : '--'}</span>
      <span class="sri-pct ${cls}">${sign}${pct}</span>
    </div>`;
  };
  list.innerHTML = shown.map(renderRow).join('') +
    (hidden.length ? `<div class="stock-more" onclick="this.nextElementSibling.classList.toggle('hidden');this.textContent=this.textContent.includes('展开')?'收起 ▴':'展开其余 ${hidden.length} 只 ▾'"><span class="cg-more-text">展开其余 ${hidden.length} 只 ▾</span></div><div class="stock-rest hidden">${hidden.map(renderRow).join('')}</div>` : '');
}

/* ---------- 资讯跑马灯（logoloop 驱动） ---------- */
function renderTicker() {
  const mount = document.getElementById('tickerMount');
  if (!mount || typeof window.__createLogoLoop !== 'function') return;
  const items = (newsData || []).slice(0, 14);
  if (!items.length) { mount.innerHTML = '<span style="color:#5a6575;padding:0 12px;font-size:12px;">暂无资讯</span>'; return; }
  const loop = window.__createLogoLoop({
    items: items.map(n => ({
      label: n.title,
      html: `<span class="t-cat">${n.cat}</span>${n.title}`,
      cat: n.cat
    })),
    speed: 42,
    direction: 'left',
    logoHeight: 24,
    gap: 4,
    pauseOnHover: true,
    fadeOut: false,
    className: ''
  });
  mount.innerHTML = '';
  mount.appendChild(loop.root);
}

function openWatchlist() {
  document.getElementById('watchlistModal').classList.add('show');
  document.getElementById('watchlistInput').focus();
}

/* ---------- 关闭工作台：结束后端 node 进程并关窗 ---------- */
async function shutdownWorkstation() {
  if (!confirm('确定关闭工作台？\n将结束后台的 Node-RED 和 API 服务。')) return;
  try {
    const r = await fetch(`${API_BASE}/api/shutdown`, { method: 'POST' });
    if (!r.ok) { toast('关闭失败：' + r.status, 'error'); return; }
    toast('已关闭，正在退出…');
    setTimeout(() => window.close(), 1200);
  } catch (e) {
    // 服务已先行退出导致请求失败 → 直接关窗
    setTimeout(() => window.close(), 200);
  }
}
function closeWatchlist() { document.getElementById('watchlistModal').classList.remove('show'); }
async function saveWatchlist() {
  const raw = document.getElementById('watchlistInput').value;
  const codes = raw.split(/[,，\s]+/).map(s => s.trim()).filter(s => /^\d{6}$/.test(s));
  if (!codes.length) { toast('请输入 6 位股票代码', 'error'); return; }
  await API.saveWatchlist(codes);
  closeWatchlist();
  toast(`已保存 ${codes.length} 只自选股`);
  loadStock();
}

/* ---------- 新闻（仅底部跑马灯，资讯面板已换成工作流） ---------- */
async function loadNews() {
  const data = await API.news();
  newsData = data.items || [];
  renderTicker();
}

/* ---------- 工作流 ---------- */
async function loadWorkflows() {
  try {
    const res = await fetch(`${API_BASE}/api/workflows`).then(r => r.json());
    renderWorkflows(res.workflows || []);
  } catch {
    const list = document.getElementById('workflowList');
    if (list) list.innerHTML = '<div class="wf-empty">工作流数据加载失败</div>';
  }
}

function renderWorkflows(workflows) {
  const list = document.getElementById('workflowList');
  if (!list) return;
  document.getElementById('wfCount').textContent = workflows.length;
  updateWorkflowGauge(workflows);
  if (!workflows.length) {
    list.innerHTML = '<div class="wf-empty">暂无工作流。打开画布，拖拽节点搭建你的自动化流程。</div>';
    return;
  }
  list.innerHTML = workflows.map(w => {
    // 「新建项目」流程运行前需输入项目名 → 打开弹窗
    const runAction = w.id === 'tab-new-project'
      ? `onclick="openNewProject();event.stopPropagation()"`
      : `onclick="runWorkflow('${w.id}');event.stopPropagation()"`;
    return `
    <div class="wf-item" onclick="openWorkflow()" title="打开工作流画布">
      <div class="wf-icon">⚙️</div>
      <div class="wf-body">
        <div class="wf-name">${escapeHtml(w.name)}</div>
        <div class="wf-meta">${w.nodeCount} 个节点${w.disabled ? ' · 已停用' : ''}</div>
      </div>
      ${w.injectId ? `<button class="wf-run" ${runAction} title="运行此工作流">▶ 运行</button>` : ''}
      <div class="wf-arrow">→</div>
    </div>`;
  }).join('');
}

async function runWorkflow(tabId) {
  try {
    const r = await fetch(`${API_BASE}/api/workflows/${tabId}/run`, { method: 'POST' }).then(r => r.json());
    toast(r.ok ? '工作流已触发，正在启动…' : (r.error || '运行失败'), r.ok ? 'ok' : 'error');
  } catch { toast('运行失败', 'error'); }
}

/* ---------- 新建项目 ---------- */
async function openNewProject() {
  const modal = document.getElementById('newProjectModal');
  if (!modal) return;
  modal.classList.add('show');
  const input = document.getElementById('projectNameInput');
  if (input) input.focus();
  // 预览下一个编号
  try {
    const r = await fetch(`${API_BASE}/api/project/next`).then(r => r.json());
    const tip = document.getElementById('projectNumTip');
    if (tip && r.number) tip.innerHTML = `下一个编号：<b>${r.number}</b>`;
  } catch { /* 静默 */ }
}
function closeNewProject() { document.getElementById('newProjectModal').classList.remove('show'); }

async function confirmNewProject() {
  const input = document.getElementById('projectNameInput');
  const name = input.value.trim();
  if (!name) { toast('请输入项目名称', 'error'); input.focus(); return; }
  try {
    // 走工作流链路：触发「新建项目」流程并携带项目名
    const r = await fetch(`${API_BASE}/api/workflows/tab-new-project/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    }).then(r => r.json());
    if (r.ok) {
      closeNewProject();
      input.value = '';
      toast(`项目「${name}」已创建`);
    } else {
      toast(r.error || '创建失败', 'error');
    }
  } catch { toast('创建失败', 'error'); }
}

/* ---------- 今日待办 ---------- */
async function loadTodos() {
  try {
    const res = await fetch(`${API_BASE}/api/todos`).then(r => r.json());
    renderTodos(res.todos || []);
    renderMiniTodos(res.todos || []);
    updateTodoGauge(res.todos || []);
  } catch { /* 静默 */ }
}

/* 完整待办页 */
function renderTodos(todos) {
  const list = document.getElementById('todoList');
  if (!list) return;
  const open = todos.filter(t => !t.done);
  const done = todos.filter(t => t.done);
  document.getElementById('todoCount').textContent = open.length;
  const render = (t) => `
    <div class="todo-item ${t.done ? 'done' : ''}">
      <div class="todo-check" onclick="toggleTodo('${t.id}')">✓</div>
      <span class="todo-text">${escapeHtml(t.text)}</span>
      <span class="todo-badges">${todoBadges(t)}</span>
      <span class="todo-src ${t.source}">${t.source === 'auto' ? '自动' : '手动'}</span>
      <button class="todo-del" onclick="deleteTodo('${t.id}')" title="删除">✕</button>
    </div>`;
  list.innerHTML = [...open, ...done].map(render).join('') ||
    '<div class="file-empty">暂无待办。可从建议自动生成，或手动新增。</div>';
}

/* 右栏迷你待办（今日待办） */
function renderMiniTodos(todos) {
  const list = document.getElementById('miniTodoList');
  if (!list) return;
  const open = todos.filter(t => !t.done);
  const done = todos.filter(t => t.done);
  const count = document.getElementById('miniTodoCount');
  if (count) count.textContent = open.length;
  const render = (t) => `
    <div class="todo-item ${t.done ? 'done' : ''}">
      <div class="todo-check" onclick="toggleTodo('${t.id}')">✓</div>
      <span class="todo-text">${escapeHtml(t.text)}</span>
      <span class="todo-badges">${todoBadges(t)}</span>
      <button class="todo-del" onclick="deleteTodo('${t.id}')" title="删除">✕</button>
    </div>`;
  list.innerHTML = [...open, ...done].map(render).join('') ||
    '<div class="suggest-empty">今日暂无待办。点击下方「从建议生成」，或到待办页手动新增。</div>';
}

function repeatLabel(t) {
  const c = t.repeatConfig || {};
  if (t.repeat === 'daily') return '每天';
  if (t.repeat === 'weekly') return '每周' + ['日', '一', '二', '三', '四', '五', '六'][c.weekday ?? 1];
  if (t.repeat === 'monthly') return '每月' + (c.dayOfMonth ?? 1) + '日';
  if (t.repeat === 'yearly') return '每年' + (c.monthDay?.month ?? 1) + '月' + (c.monthDay?.day ?? 1) + '日';
  return '';
}

function todoBadges(t) {
  const p = [];
  if (t.priority === 'high') p.push('<span class="todo-badge pri-high">高</span>');
  if (t.priority === 'low') p.push('<span class="todo-badge pri-low">低</span>');
  if (t.urgent) p.push('<span class="todo-badge urgent">⚠️急</span>');
  if (t.repeat) p.push(`<span class="todo-badge repeat">↻ ${repeatLabel(t)}</span>`);
  if (t.nextDue) p.push(`<span class="todo-badge due">${t.nextDue}</span>`);
  return p.join('');
}

/* ---------- 建议 ---------- */
async function loadSuggestions() {
  const data = await API.suggestions();
  const list = document.getElementById('suggestList');
  const pending = (data.suggestions || []).filter(s => s.status === 'pending');
  document.getElementById('suggestCount').textContent = pending.length;
  if (!pending.length) {
    list.innerHTML = '<div class="suggest-empty">暂无新建议。系统会持续观察你的工作习惯。</div>';
    return;
  }
  list.innerHTML = pending.map(s => `
    <div class="suggest-item">
      <div class="reason">${s.reason}</div>
      <div class="actions">
        <button class="neon-btn sm" onclick="approveSuggestion('${s.id}')"><span class="hoverEffect"><div></div></span>采纳</button>
        <button class="ghost-btn" onclick="dismissSuggestion(this)">忽略</button>
      </div>
    </div>`).join('');
}
async function approveSuggestion(id) {
  const r = await API.approveSuggestion(id);
  if (r.ok) { toast('已采纳并生成工作流'); loadSuggestions(); }
  else toast('操作失败', 'error');
}
function dismissSuggestion(btn) {
  btn.closest('.suggest-item').remove();
  document.getElementById('suggestCount').textContent =
    Math.max(0, parseInt(document.getElementById('suggestCount').textContent) - 1);
}

/* ---------- 语音输入 ---------- */
window.voiceInput = function() {
  const btn = document.getElementById('btnVoice');
  if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
    toast('当前浏览器不支持语音识别', 'error');
    return;
  }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const rec = new SR();
  rec.lang = 'zh-CN';
  rec.interimResults = false;
  btn.classList.add('listening');
  rec.onresult = (e) => {
    const text = e.results[0][0].transcript;
    btn.classList.remove('listening');
    toast(`识别：${text}`);
  };
  rec.onerror = () => { btn.classList.remove('listening'); toast('语音识别失败', 'error'); };
  rec.onend = () => btn.classList.remove('listening');
  rec.start();
};

/* ---------- 工作流画布 ---------- */
function openWorkflow() { window.open('/admin', '_blank'); }

/* ---------- 驾驶舱仪表渲染 ---------- */

/* 待办进度环 */
function updateTodoGauge(todos) {
  const ring = document.getElementById('todoRing');
  const doneEl = document.getElementById('todoDoneNum');
  const totalEl = document.getElementById('todoTotalNum');
  const pctEl = document.getElementById('todoPct');
  if (!ring) return;
  const total = todos.length;
  const done = todos.filter(t => t.done).length;
  const pct = total ? done / total : 0;
  if (doneEl) doneEl.textContent = done;
  if (totalEl) totalEl.textContent = '/' + total;
  if (pctEl) pctEl.textContent = total ? Math.round(pct * 100) + '% 已完成' : '暂无待办';
  ring.style.setProperty('--pct', pct);
  const bar = ring.querySelector('.ring-bar');
  if (bar) bar.classList.toggle('done', total > 0 && pct >= 1);
}

/* 行情摘要：显示前 3 只自选股名称 + 涨跌幅 */
function renderStockSummary(data) {
  const el = document.getElementById('stockSummary');
  if (!el) return;
  const quotes = data.quotes || [];
  if (!quotes.length) {
    el.innerHTML = '<span class="gauge-num dim">--</span>';
    return;
  }
  const top3 = quotes.slice(0, 3);
  el.innerHTML = top3.map(q => {
    const cls = (q.changePct || 0) >= 0 ? 'up' : 'down';
    const sign = (q.changePct || 0) >= 0 ? '+' : '';
    return `<span class="stock-chip"><span class="sc-name">${q.name || q.code || '?'}</span><span class="sc-pct ${cls}">${sign}${(q.changePct || 0).toFixed(2)}%</span></span>`;
  }).join('');
}

/* 工作流仪表 */
function updateWorkflowGauge(workflows) {
  const num = document.getElementById('wfNum');
  const state = document.getElementById('wfState');
  if (!num || !state) return;
  num.textContent = workflows.length;
  const active = workflows.filter(w => !w.disabled).length;
  state.textContent = active === workflows.length ? '全部在线' : `${active}/${workflows.length} 启用`;
}

/* 磁盘占用条 */
function renderDiskStrip(drives) {
  const bars = document.getElementById('diskBars');
  const total = document.getElementById('diskTotal');
  if (!bars || !drives.length) return;
  const items = drives.map(d => {
    const used = d.size ? Math.round((1 - d.free / d.size) * 100) : 0;
    return { ...d, used };
  });
  bars.innerHTML = items.map(d => `
    <div class="ds-item ${d.used >= 90 ? 'crit' : d.used >= 75 ? 'full' : ''}" title="${d.name} · 已用 ${d.used}% · 剩 ${d.free}G">
      <span class="ds-name">${d.id.replace(':', '')}</span>
      <span class="ds-bar"><i style="width:${d.used}%"></i></span>
      <span class="ds-pct">${d.used}%</span>
    </div>`).join('');
  const sumSize = items.reduce((s, d) => s + d.size, 0);
  const sumFree = items.reduce((s, d) => s + d.free, 0);
  if (total) total.textContent = `共 ${sumSize.toFixed(0)}G · 剩 ${sumFree.toFixed(0)}G`;
}

/* 系统服务状态：API(1999) + Node-RED(1880) */
async function checkServices() {
  const apiDot = document.getElementById('svcApi');
  const nrDot = document.getElementById('svcNr');
  const text = document.getElementById('svcText');
  const ping = async (url, noCors) => {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3000);
      // 跨源（预览等场景）用 no-cors 只探测可达性，避免被 CORS 拦截误报离线
      const r = await fetch(url, { signal: ctrl.signal, mode: noCors ? 'no-cors' : 'cors' });
      clearTimeout(t);
      return noCors ? true : r.ok;
    } catch { return false; }
  };
  const [apiOk, nrOk] = await Promise.all([ping(`${API_BASE}/api/apps`, false), ping('http://localhost:1880/', true)]);
  if (apiDot) { apiDot.classList.toggle('ok', apiOk); apiDot.classList.toggle('bad', !apiOk); apiDot.setAttribute('data-title', apiOk ? 'API 服务 · 正常' : 'API 服务 · 异常'); }
  if (nrDot) { nrDot.classList.toggle('ok', nrOk); nrDot.classList.toggle('bad', !nrOk); nrDot.setAttribute('data-title', nrOk ? 'Node-RED · 正常' : 'Node-RED · 离线'); }
  if (text) text.textContent = apiOk && nrOk ? '全部正常' : apiOk ? 'Node-RED 离线' : nrOk ? 'API 异常' : '服务异常';
}

/* ---------- 刷新 ---------- */
function refreshAll() {
  toast('正在刷新…');
  loadApps();
  loadTodos();
  loadStock();
  loadNews();
  loadSuggestions();
}

/* ---------- 加载 ---------- */
async function loadApps() {
  const data = await API.apps();
  appData = data;
  renderApps();
}

/* ---------- Toast ---------- */
function toast(msg, type = 'ok') {
  let t = document.getElementById('toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    t.style.cssText = 'position:fixed;top:20px;left:50%;transform:translateX(-50%);padding:10px 22px;border-radius:10px;background:rgba(20,26,48,0.9);border:1px solid rgba(255,255,255,0.15);color:#e6e9f2;font-size:14px;z-index:200;backdrop-filter:blur(10px);box-shadow:0 8px 24px rgba(0,0,0,0.4);transition:opacity 0.3s;';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.style.borderColor = type === 'error' ? 'rgba(248,113,113,0.5)' : 'rgba(255,255,255,0.15)';
  t.style.opacity = '1';
  clearTimeout(t._timer);
  t._timer = setTimeout(() => { t.style.opacity = '0'; }, 2600);
}

/* ---------- 启动 ---------- */
document.addEventListener('DOMContentLoaded', () => {
  // 启动扫描动画结束后移除遮罩（避免遮挡点击）
  const veil = document.getElementById('bootVeil');
  if (veil) {
    setTimeout(() => {
      veil.style.display = 'none';
    }, 3700); // 与 GSAP 入场时序对齐
  }
  // 兜底：无论 GSAP 入场动画是否完成，2.5 秒后强制内容可见
  // （GSAP rAF 在后台标签会被节流，动画可能卡在 opacity:0）
  setTimeout(() => {
    ['.marquee', '.cockpit', '.stage', '.statusbar', '.disk-strip'].forEach(sel => {
      document.querySelectorAll(sel).forEach(el => {
        el.style.opacity = '1';
        el.style.transform = 'none';
      });
    });
  }, 2500);
  updateGreeting();
  loadApps();
  loadTodos();
  loadStock();
  loadNews();
  loadWorkflows();
  loadSuggestions();
  checkServices();
  setInterval(checkServices, 5 * 60 * 1000);
  // 15 分钟自动刷新新闻
  setInterval(loadNews, 15 * 60 * 1000);
  // 股票行情 10 分钟自动刷新
  setInterval(loadStock, 10 * 60 * 1000);
  // 30 秒自动刷新磁盘（U盘即插即显）
  refreshDrives();
  setInterval(refreshDrives, 30000);
  loadRecentDirs();
  checkChatConfig();
  // 默认打开屏保视图，同步其仪表盘数据
  syncScreensaver();
});

/* ============================================
   多视图切换
   ============================================ */
function switchView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.icon-btn').forEach(n => n.classList.remove('active'));
  const v = document.getElementById('view-' + name);
  if (v) v.classList.add('active');
  const nav = document.querySelector(`.icon-btn[data-view="${name}"]`);
  if (nav) nav.classList.add('active');
  // 首次进入时加载数据
  if (name === 'files') { refreshDrives(true); loadRecentDirs(); }
  if (name === 'todos') { loadTodos(); }
  if (name === 'chat') { checkChatConfig(true); }
  // 3D 行星背景只属于屏保：离开屏保暂停渲染（GPU 3D 负载大幅下降）
  if (name === 'screensaver') { window.__earthBgResume?.(); syncScreensaver(); }
  else { window.__earthBgPause?.(); }
}

/* ============================================
   屏保视图
   ============================================ */
function syncScreensaver() {
  // 待办进度环
  const ssRing = document.getElementById('ssTodoRing');
  const ssDone = document.getElementById('ssTodoDoneNum');
  const ssTotal = document.getElementById('ssTodoTotalNum');
  const ssPct = document.getElementById('ssTodoPct');
  if (ssRing) {
    const homeRing = document.getElementById('todoRing');
    if (homeRing) {
      const pct = homeRing.style.getPropertyValue('--pct') || '0';
      ssRing.style.setProperty('--pct', pct);
      const bar = ssRing.querySelector('.ring-bar');
      if (bar && homeRing.querySelector('.ring-bar')) bar.classList.toggle('done', homeRing.querySelector('.ring-bar').classList.contains('done'));
    }
    if (ssDone) ssDone.textContent = document.getElementById('todoDoneNum')?.textContent || '0';
    if (ssTotal) ssTotal.textContent = document.getElementById('todoTotalNum')?.textContent || '/0';
    if (ssPct) ssPct.textContent = document.getElementById('todoPct')?.textContent || '';
  }
  // 股票（前 3 只）
  syncScreensaverStock();
  // 工作流
  const ssWf = document.getElementById('ssWfNum');
  const ssWfState = document.getElementById('ssWfState');
  if (ssWf) ssWf.textContent = document.getElementById('wfNum')?.textContent || '0';
  if (ssWfState) ssWfState.textContent = document.getElementById('wfState')?.textContent || '—';
  // 系统服务
  const ssApi = document.getElementById('ssSvcApi');
  const ssNr = document.getElementById('ssSvcNr');
  const ssText = document.getElementById('ssSvcText');
  if (ssApi) {
    const homeApi = document.getElementById('svcApi');
    if (homeApi) {
      ssApi.classList.toggle('ok', homeApi.classList.contains('ok'));
      ssApi.classList.toggle('bad', homeApi.classList.contains('bad'));
      ssApi.setAttribute('data-title', homeApi.getAttribute('data-title') || '');
    }
  }
  if (ssNr) {
    const homeNr = document.getElementById('svcNr');
    if (homeNr) {
      ssNr.classList.toggle('ok', homeNr.classList.contains('ok'));
      ssNr.classList.toggle('bad', homeNr.classList.contains('bad'));
      ssNr.setAttribute('data-title', homeNr.getAttribute('data-title') || '');
    }
  }
  if (ssText) ssText.textContent = document.getElementById('svcText')?.textContent || '检测中…';
}

/* 屏保自选股仪表：同步驾驶舱的前 3 只股票 chips */
function syncScreensaverStock() {
  const ssStock = document.getElementById('ssStockSummary');
  if (!ssStock) return;
  ssStock.innerHTML = document.getElementById('stockSummary')?.innerHTML || '<span class="gauge-num dim">--</span>';
}

function exitScreensaver(e) {
  // 点击空白处返回驾驶舱；仪表卡内的点击已 stopPropagation
  switchView('home');
}

/* ============================================
   全局搜（腾讯电脑管家）
   ============================================ */
async function openGlobalSearch() {
  try {
    const r = await fetch(`${API_BASE}/api/launch`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '全局搜-快速启动器' })
    }).then(r => r.json());
    toast(r.ok ? '已打开全局搜' : '打开失败', r.ok ? 'ok' : 'error');
  } catch { toast('打开失败', 'error'); }
}

async function openFilePath(p) {
  try {
    const r = await fetch(`${API_BASE}/api/open`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: p })
    }).then(r => r.json());
    toast(r.ok ? '已打开' : '打开失败');
  } catch { toast('打开失败', 'error'); }
}

/* ---------- 最近打开的文件夹（读 Windows Recent 记录） ---------- */
const RECENT_DIRS_MAX = 20;
let recentDirs = [];

async function loadRecentDirs() {
  try {
    const r = await fetch(`${API_BASE}/api/recent-dirs`).then(r => r.json());
    recentDirs = (r.dirs || []).slice(0, RECENT_DIRS_MAX);
  } catch { recentDirs = []; }
  renderRecentDirs();
}

function renderRecentDirs() {
  const list = document.getElementById('recentDirsList');
  if (!list) return;
  const dirs = recentDirs;
  const count = document.getElementById('recentDirsCount');
  if (count) count.textContent = dirs.length;
  if (!dirs.length) {
    list.innerHTML = '<div class="file-empty">暂无最近打开的文件夹。从资源管理器打开文件夹后会记录于此。</div>';
    return;
  }
  list.innerHTML = dirs.map(d => `
    <div class="recent-dir" data-path="${escapeHtml(d.path)}" title="双击在资源管理器打开 · ${escapeHtml(d.path)}">
      <span class="recent-dir-icon">📂</span>
      <span class="recent-dir-name">${escapeHtml(d.name || d.path.split(/[\\/]/).pop() || d.path)}</span>
      <span class="recent-dir-path">${escapeHtml(d.path)}</span>
    </div>`).join('');
  bindRecentDirs(list);
}

/* 事件委托：单击浏览 / 双击系统打开（用 data-path 避免路径转义问题） */
function bindRecentDirs(list) {
  if (list.dataset.bound) return;
  list.dataset.bound = '1';
  list.addEventListener('click', (e) => {
    const el = e.target.closest('.recent-dir');
    if (el) browseDrive(el.dataset.path);
  });
  list.addEventListener('dblclick', (e) => {
    const el = e.target.closest('.recent-dir');
    if (el) { e.stopPropagation(); openRecentDir(el.dataset.path); }
  });
}

async function openRecentDir(p) {
  try {
    const r = await fetch(`${API_BASE}/api/open`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: p })
    }).then(r => r.json());
    if (r.ok) toast(`已在资源管理器打开 ${p}`);
    else toast('打开失败', 'error');
  } catch { toast('打开失败', 'error'); }
}

/* ============================================
   磁盘浏览（自动刷新）
   ============================================ */
let driveStack = [];

async function refreshDrives(showToast) {
  try {
    const res = await fetch(`${API_BASE}/api/drives`).then(r => r.json());
    renderDrives(res.drives || []);
    renderDiskStrip(res.drives || []);
    if (showToast) toast('磁盘已刷新');
  } catch { /* 静默 */ }
}

function renderDrives(drives) {
  const grid = document.getElementById('driveGrid');
  if (!grid) return;
  document.getElementById('driveStatus').textContent = `${drives.length} 个磁盘`;
  grid.innerHTML = drives.map(d => {
    const usedPct = d.size ? Math.round((1 - d.free / d.size) * 100) : 0;
    return `
      <div class="drive-card ${d.type === 'removable' ? 'removable' : ''}"
        data-path="${d.id}\"
        title="单击浏览 · 双击在资源管理器打开">
        <span class="dc-icon">${d.type === 'removable' ? '💾' : '🖴'}</span>
        <span class="dc-name">${d.name} (${d.id})</span>
        <span class="dc-detail">${d.size}G · 剩 ${d.free}G</span>
        <span class="dc-bar"><i style="width:${usedPct}%"></i></span>
      </div>`;
  }).join('') || '<div class="file-empty">未检测到磁盘</div>';
  bindDriveGrid(grid);
}

/* 事件委托：单击浏览 / 双击系统打开 */
function bindDriveGrid(grid) {
  if (grid.dataset.bound) return;
  grid.dataset.bound = '1';
  grid.addEventListener('click', (e) => {
    const card = e.target.closest('.drive-card');
    if (card) browseDrive(card.dataset.path);
  });
  grid.addEventListener('dblclick', (e) => {
    const card = e.target.closest('.drive-card');
    if (card) { e.stopPropagation(); openDrive(card.dataset.path); }
  });
}

/* 双击：在系统资源管理器中打开磁盘 */
async function openDrive(p) {
  try {
    const r = await fetch(`${API_BASE}/api/open`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: p })
    }).then(r => r.json());
    if (r.ok) toast(`已在资源管理器打开 ${p}`);
    else toast('打开失败', 'error');
  } catch { toast('打开失败', 'error'); }
}

async function browseDrive(p) {
  try {
    const res = await fetch(`${API_BASE}/api/drives/list?p=${encodeURIComponent(p)}`).then(r => r.json());
    const entries = res.entries || [];
    driveStack.push(p);
    renderBreadcrumb();
    renderDriveEntries(p, entries);
  } catch { toast('无法打开', 'error'); }
}

function renderBreadcrumb() {
  const bc = document.getElementById('driveBreadcrumb');
  if (!bc) return;
  bc.innerHTML = '<a onclick="driveStack=[];renderBreadcrumb();refreshDrives()">磁盘</a>' +
    driveStack.map((d, i) => ` / <a onclick="goDriveDepth(${i})">${d.replace(/\\/g, '')}</a>`).join('');
}

function goDriveDepth(i) {
  // 回到第 i 层
  const target = driveStack[i];
  const depth = driveStack.length - i;
  for (let k = 0; k < depth; k++) driveStack.pop();
  if (target) browseDrive(target);
}

function renderDriveEntries(p, entries) {
  const box = document.getElementById('driveEntries');
  if (!box) return;
  if (!entries.length) { box.innerHTML = '<div class="file-empty">空目录</div>'; return; }
  box.innerHTML = entries.map(e => `
    <div class="drive-entry" onclick="openDriveEntry('${(e.path || '').replace(/'/g, "\\'")}', ${e.isDir})">
      <span class="de-icon">${e.isDir ? '📁' : '📄'}</span>
      <span class="de-name">${e.name}</span>
      <span class="de-size">${e.isDir ? '' : formatSize(e.size)}</span>
    </div>`).join('');
}

function openDriveEntry(p, isDir) {
  if (isDir) browseDrive(p);
  else openFilePath(p);
}

function formatSize(bytes) {
  if (bytes == null) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB';
  return (bytes / 1073741824).toFixed(1) + ' GB';
}

/* ---------- 待办事项：操作 ---------- */
function escapeHtml(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

async function addTodo() {
  const input = document.getElementById('todoInput');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  const payload = { text };
  const priority = document.getElementById('todoPriority');
  if (priority) payload.priority = priority.value;
  const urgent = document.getElementById('todoUrgent');
  if (urgent) payload.urgent = urgent.checked;
  const repeat = document.getElementById('todoRepeat');
  if (repeat && repeat.value) {
    payload.repeat = repeat.value;
    if (repeat.value === 'weekly') payload.repeatConfig = { weekday: Number(document.getElementById('todoWeekday').value) };
    else if (repeat.value === 'monthly') payload.repeatConfig = { dayOfMonth: Number(document.getElementById('todoDayOfMonth').value) };
    else if (repeat.value === 'yearly') payload.repeatConfig = { monthDay: { month: Number(document.getElementById('todoMonth').value), day: Number(document.getElementById('todoDayOfYear').value) } };
  } else {
    const due = document.getElementById('todoDue');
    if (due && due.value) payload.nextDue = due.value;
  }
  try {
    await fetch(`${API_BASE}/api/todos`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
    }).then(r => r.json());
    loadTodos();
    toast('已添加待办');
  } catch { toast('添加失败', 'error'); }
}

function onRepeatChange() {
  const rep = document.getElementById('todoRepeat').value;
  document.querySelectorAll('.repeat-opt').forEach(el => {
    el.hidden = el.dataset.repeat !== rep;
  });
}

async function toggleTodo(id) {
  try {
    await fetch(`${API_BASE}/api/todos/${id}/toggle`, { method: 'POST' }).then(r => r.json());
    loadTodos();
  } catch {}
}

async function deleteTodo(id) {
  try {
    await fetch(`${API_BASE}/api/todos/${id}`, { method: 'DELETE' });
    loadTodos();
  } catch {}
}

async function generateTodos() {
  try {
    const r = await fetch(`${API_BASE}/api/todos/generate`, { method: 'POST' }).then(r => r.json());
    loadTodos();
    toast(r.added ? `已从建议生成 ${r.added} 条待办` : '没有新的建议可生成');
  } catch { toast('生成失败', 'error'); }
}

/* ============================================
   Claude 对话
   ============================================ */
const chatCtx = [];
let chatMeta = { providers: [], currentProvider: 'claude', currentModel: '' };

async function checkChatConfig(showPrompt) {
  try {
    const r = await API.chatConfig();
    chatMeta = {
      providers: r.providers || [],
      currentProvider: r.currentProvider || 'claude',
      currentModel: r.currentModel || ''
    };
    renderChatSelects();
    const status = document.getElementById('chatStatus');
    if (status) status.textContent = r.configured ? '已连接' : '未配置 Key';
    // 仅用户主动进入对话页且未配置时弹设置面板（替代原来的 prompt）
    if (!r.configured && showPrompt) openChatSettings();
  } catch { /* 静默 */ }
}

function renderChatSelects() {
  const pSel = document.getElementById('chatProvider');
  const mSel = document.getElementById('chatModel');
  if (!pSel || !mSel) return;
  pSel.innerHTML = chatMeta.providers.map(p =>
    `<option value="${p.id}" ${p.id === chatMeta.currentProvider ? 'selected' : ''}>${escapeHtml(p.label)}</option>`
  ).join('') || '<option value="claude">Claude</option>';
  renderModelOptions();
}

function renderModelOptions() {
  const mSel = document.getElementById('chatModel');
  if (!mSel) return;
  const provider = chatMeta.providers.find(p => p.id === chatMeta.currentProvider);
  const models = provider?.models || [];
  mSel.innerHTML = models.map(m =>
    `<option value="${m.id}" ${m.id === chatMeta.currentModel ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
  ).join('') + '<option value="__custom__">自定义模型…</option>';
}

async function onProviderChange(providerId) {
  chatMeta.currentProvider = providerId;
  const p = chatMeta.providers.find(x => x.id === providerId);
  chatMeta.currentModel = p?.models?.[0]?.id || '';
  renderModelOptions();
  await API.saveChatConfig({ currentProvider: providerId, currentModel: chatMeta.currentModel });
  checkChatConfig();
  toast('已切换供应商');
}

async function onModelChange(modelId) {
  if (modelId === '__custom__') {
    const custom = window.prompt('输入自定义模型名（如 Ollama 拉取的模型）：', '');
    if (!custom || !custom.trim()) { renderModelOptions(); return; }
    chatMeta.currentModel = custom.trim();
  } else {
    chatMeta.currentModel = modelId;
  }
  renderModelOptions();
  await API.saveChatConfig({ currentModel: chatMeta.currentModel });
}

function openChatSettings() {
  renderSettingsList();
  document.getElementById('chatSettingsModal').classList.add('show');
}
function closeChatSettings() {
  document.getElementById('chatSettingsModal').classList.remove('show');
}

function renderSettingsList() {
  const list = document.getElementById('settingsProviderList');
  if (!list) return;
  list.innerHTML = chatMeta.providers.map(p => `
    <div class="settings-item" data-provider="${p.id}">
      <div class="settings-label">${escapeHtml(p.label)}
        <button class="ghost-btn sm model-pull" data-pull="${p.id}" onclick="pullModels('${p.id}')">🔄 拉取模型</button>
      </div>
      <input type="password" class="settings-key" data-key="${p.id}" placeholder="API Key（留空则不修改）" autocomplete="off">
      <div class="settings-models">
        <select class="chat-select settings-model" data-model="${p.id}">
          ${p.models.map(m => `<option value="${m.id}" ${m.id === chatMeta.currentModel && p.id === chatMeta.currentProvider ? 'selected' : ''}>${escapeHtml(m.label)}</option>`).join('')}
          <option value="__custom__">自定义…</option>
        </select>
        <span class="pull-result" data-result="${p.id}"></span>
      </div>
    </div>`).join('');
}

async function pullModels(providerId) {
  const btn = document.querySelector(`[data-pull="${providerId}"]`);
  const res = document.querySelector(`[data-result="${providerId}"]`);
  if (btn) { btn.disabled = true; btn.textContent = '拉取中…'; }
  try {
    const r = await API.chatModels(providerId);
    if (!r.ok || !Array.isArray(r.models)) {
      if (res) res.textContent = '拉取失败，已用内置列表';
      toast('拉取失败：' + (r.error || '未知错误'), 'error');
      return;
    }
    // 合并远程 + 本地，按 id 去重（远程优先）
    const seen = new Set();
    const merged = [];
    for (const m of r.models) if (!seen.has(m.id)) { seen.add(m.id); merged.push(m); }
    for (const m of (chatMeta.providers.find(x => x.id === providerId)?.models || [])) {
      if (!seen.has(m.id)) { seen.add(m.id); merged.push(m); }
    }
    const prov = chatMeta.providers.find(x => x.id === providerId);
    if (prov) prov.models = merged;
    const sel = document.querySelector(`.settings-model[data-model="${providerId}"]`);
    if (sel) sel.innerHTML = merged.map(m => `<option value="${m.id}">${escapeHtml(m.label)}</option>`).join('') + '<option value="__custom__">自定义…</option>';
    renderChatSelects();
    await API.saveChatConfig({ providerId, models: merged });
    if (res) res.textContent = `已拉取 ${r.models.length} 个模型`;
    toast(`已拉取 ${r.models.length} 个模型`);
  } catch (e) {
    if (res) res.textContent = '拉取失败，已用内置列表';
    toast('拉取失败', 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '🔄 拉取模型'; }
  }
}

async function saveChatSettings() {
  const updates = [];
  document.querySelectorAll('.settings-item').forEach(item => {
    const pid = item.dataset.provider;
    const keyInput = item.querySelector(`.settings-key[data-key="${pid}"]`);
    const key = keyInput ? keyInput.value.trim() : '';
    if (key) updates.push(API.saveChatConfig({ providerId: pid, apiKey: key }));
    const modelSel = item.querySelector(`.settings-model[data-model="${pid}"]`);
    if (modelSel && modelSel.value === '__custom__') {
      const custom = window.prompt('自定义模型名：', '');
      if (custom && custom.trim()) updates.push(API.saveChatConfig({ currentModel: custom.trim() }));
    } else if (modelSel) {
      updates.push(API.saveChatConfig({ currentProvider: pid, currentModel: modelSel.value }));
    }
  });
  await Promise.all(updates);
  closeChatSettings();
  toast('设置已保存');
  checkChatConfig();
}

async function sendChat() {
  const input = document.getElementById('chatInput');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  const box = document.getElementById('chatMessages');
  box.querySelector('.chat-empty')?.remove();
  box.insertAdjacentHTML('beforeend', `<div class="msg user">${escapeHtml(text)}</div>`);
  chatCtx.push({ role: 'user', content: text });
  box.scrollTop = box.scrollHeight;
  const sendBtn = document.getElementById('chatSendBtn');
  if (sendBtn) sendBtn.disabled = true;
  try {
    const res = await fetch(`${API_BASE}/api/chat`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: chatCtx.slice(-10),
        providerId: chatMeta.currentProvider,
        model: chatMeta.currentModel
      })
    }).then(r => r.json());
    if (res.reply) {
      box.insertAdjacentHTML('beforeend', `<div class="msg assistant">${escapeHtml(res.reply)}</div>`);
      chatCtx.push({ role: 'assistant', content: res.reply });
    } else if (res.error) {
      box.insertAdjacentHTML('beforeend', `<div class="msg error">${escapeHtml(res.error)}</div>`);
      if (res.needsKey) openChatSettings();
    }
  } catch (e) {
    box.insertAdjacentHTML('beforeend', `<div class="msg error">连接失败</div>`);
  }
  if (sendBtn) sendBtn.disabled = false;
  box.scrollTop = box.scrollHeight;
}

function initChat() {
  const box = document.getElementById('chatMessages');
  if (!box) return;
  // 清掉静态提示，避免被替换
}


```

### 12.5 `js/letter-glitch.js`（原码）

```
/* ============================================
   LetterGlitch 字符故障雨（React Bits · 原生 JS 版）
   满屏随机字符矩阵，周期性随机替换字符+颜色，带暗角
   ============================================ */
(function letterGlitchBg() {
  // 品牌区故障字：挂在顶栏标题 #glitchTitle 上
  const container = document.getElementById('glitchTitle');
  if (!container) return;

  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100%;height:100%;position:absolute;inset:0;';
  container.appendChild(canvas);

  // 配置（青蓝故障字）
  const glitchColors = ['#2563eb', '#3b82f6', '#93c5fd'];
  const glitchSpeed = 60;
  const centerVignette = false;
  const outerVignette = false;
  const smooth = true;
  const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$&*';

  const lettersAndSymbols = Array.from(characters);
  const fontSize = 12;
  const charWidth = 10;
  const charHeight = 16;

  let letters = [];
  let grid = { columns: 0, rows: 0 };
  let context = null;
  let lastGlitchTime = Date.now();
  let animationId = null;

  const getRandomChar = () => lettersAndSymbols[Math.floor(Math.random() * lettersAndSymbols.length)];
  const getRandomColor = () => glitchColors[Math.floor(Math.random() * glitchColors.length)];

  const hexToRgb = hex => {
    const shorthandRegex = /^#?([a-f\d])([a-f\d])([a-f\d])$/i;
    hex = hex.replace(shorthandRegex, (m, r, g, b) => r + r + g + g + b + b);
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result
      ? { r: parseInt(result[1], 16), g: parseInt(result[2], 16), b: parseInt(result[3], 16) }
      : null;
  };

  const interpolateColor = (start, end, factor) => {
    const result = {
      r: Math.round(start.r + (end.r - start.r) * factor),
      g: Math.round(start.g + (end.g - start.g) * factor),
      b: Math.round(start.b + (end.b - start.b) * factor)
    };
    return `rgb(${result.r}, ${result.g}, ${result.b})`;
  };

  const calculateGrid = (width, height) => ({
    columns: Math.ceil(width / charWidth),
    rows: Math.ceil(height / charHeight)
  });

  const initializeLetters = (columns, rows) => {
    grid = { columns, rows };
    const totalLetters = columns * rows;
    letters = Array.from({ length: totalLetters }, () => ({
      char: getRandomChar(),
      color: getRandomColor(),
      targetColor: getRandomColor(),
      colorProgress: 1
    }));
  };

  const drawLetters = () => {
    if (!context || letters.length === 0) return;
    const ctx = context;
    const { width, height } = canvas.getBoundingClientRect();
    ctx.clearRect(0, 0, width, height);
    ctx.font = `${fontSize}px monospace`;
    ctx.textBaseline = 'top';

    letters.forEach((letter, index) => {
      const x = (index % grid.columns) * charWidth;
      const y = Math.floor(index / grid.columns) * charHeight;
      ctx.fillStyle = letter.color;
      ctx.fillText(letter.char, x, y);
    });
  };

  const resizeCanvas = () => {
    const dpr = window.devicePixelRatio || 1;
    const rect = container.getBoundingClientRect();

    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;

    if (context) context.setTransform(dpr, 0, 0, dpr, 0, 0);

    const { columns, rows } = calculateGrid(rect.width, rect.height);
    initializeLetters(columns, rows);
    drawLetters();
  };

  const updateLetters = () => {
    if (!letters || letters.length === 0) return;
    const updateCount = Math.max(1, Math.floor(letters.length * 0.05));

    for (let i = 0; i < updateCount; i++) {
      const index = Math.floor(Math.random() * letters.length);
      if (!letters[index]) continue;
      letters[index].char = getRandomChar();
      letters[index].targetColor = getRandomColor();
      if (!smooth) {
        letters[index].color = letters[index].targetColor;
        letters[index].colorProgress = 1;
      } else {
        letters[index].colorProgress = 0;
      }
    }
  };

  const handleSmoothTransitions = () => {
    let needsRedraw = false;
    letters.forEach(letter => {
      if (letter.colorProgress < 1) {
        letter.colorProgress += 0.05;
        if (letter.colorProgress > 1) letter.colorProgress = 1;
        const startRgb = hexToRgb(letter.color);
        const endRgb = hexToRgb(letter.targetColor);
        if (startRgb && endRgb) {
          letter.color = interpolateColor(startRgb, endRgb, letter.colorProgress);
          needsRedraw = true;
        }
      }
    });
    if (needsRedraw) drawLetters();
  };

  const animate = () => {
    const now = Date.now();
    if (now - lastGlitchTime >= glitchSpeed) {
      updateLetters();
      drawLetters();
      lastGlitchTime = now;
    }
    if (smooth) handleSmoothTransitions();
    animationId = requestAnimationFrame(animate);
  };

  // ---------- 初始化 ----------
  context = canvas.getContext('2d');
  resizeCanvas();
  animate();

  let resizeTimeout;
  const handleResize = () => {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(() => {
      cancelAnimationFrame(animationId);
      resizeCanvas();
      animate();
    }, 100);
  };
  window.addEventListener('resize', handleResize);

  // 暗角层
  if (outerVignette) {
    const v = document.createElement('div');
    v.style.cssText =
      'position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;' +
      'background:radial-gradient(circle, rgba(0,0,0,0) 60%, rgba(0,0,0,1) 100%);';
    container.appendChild(v);
  }
  if (centerVignette) {
    const v = document.createElement('div');
    v.style.cssText =
      'position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;' +
      'background:radial-gradient(circle, rgba(0,0,0,0.8) 0%, rgba(0,0,0,0) 60%);';
    container.appendChild(v);
  }

  window.__letterGlitchCleanup = () => {
    cancelAnimationFrame(animationId);
    window.removeEventListener('resize', handleResize);
  };
})();

```

### 12.6 `js/logoloop.js`（原码）

```
/* ============================================
   LogoLoop 无限循环跑带（React Bits · 原生 JS 版）
   平滑速度缓动、无缝循环、hover 暂停、边缘淡出
   用于应用图标无限滚动流
   ============================================ */
(function initLogoLoop() {
  const CONFIG = { SMOOTH_TAU: 0.25, MIN_COPIES: 2, COPY_HEADROOM: 2 };

  function buildTrack(opts) {
    const opt = Object.assign({
      items: [],          // 图标项数组 {id, label, icon(html)}
      speed: 80,          // 像素/秒
      direction: 'left',  // left | right
      logoHeight: 34,
      gap: 28,
      pauseOnHover: true,
      hoverSpeed: 0,      // 0 = hover 暂停
      fadeOut: true,
      className: ''
    }, opts);

    // 结构
    const root = document.createElement('div');
    root.className = `logoloop ${opt.className}`;
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', '应用图标流');

    const track = document.createElement('div');
    track.className = 'logoloop__track';
    root.appendChild(track);

    // 状态
    const state = {
      seqWidth: 0,
      copyCount: CONFIG.MIN_COPIES,
      offset: 0,
      velocity: 0,
      lastTime: null,
      isHovered: false,
      raf: null
    };

    // 渲染一组
    function renderList(isFirst) {
      const ul = document.createElement('ul');
      ul.className = 'logoloop__list';
      if (isFirst) ul.setAttribute('data-seq', 'true');
      opt.items.forEach((item, i) => {
        const li = document.createElement('li');
        li.className = 'logoloop__item';
        li.innerHTML = item.html || item.icon || '';
        li.title = item.label || '';
        li.dataset.label = item.label || '';
        ul.appendChild(li);
      });
      return ul;
    }

    function buildCopies(count) {
      track.innerHTML = '';
      for (let i = 0; i < count; i++) {
        track.appendChild(renderList(i === 0));
      }
    }

    // 计算尺寸
    function updateDimensions() {
      const containerWidth = root.clientWidth || window.innerWidth;
      const seq = track.querySelector('[data-seq]');
      const seqWidth = seq ? seq.getBoundingClientRect().width : containerWidth;
      if (seqWidth > 0) {
        state.seqWidth = Math.ceil(seqWidth);
        const copiesNeeded = Math.ceil(containerWidth / seqWidth) + CONFIG.COPY_HEADROOM;
        const newCount = Math.max(CONFIG.MIN_COPIES, copiesNeeded);
        if (newCount !== state.copyCount) {
          state.copyCount = newCount;
          buildCopies(newCount);
          // 重算第一组宽度（复制后可能变化）
          const seq2 = track.querySelector('[data-seq]');
          state.seqWidth = Math.ceil(seq2 ? seq2.getBoundingClientRect().width : state.seqWidth);
        }
      }
    }

    // 动画循环（速度缓动 + 无缝取模）
    const directionSign = opt.direction === 'left' ? 1 : -1;
    function animate(timestamp) {
      state.raf = requestAnimationFrame(animate);
      if (state.lastTime === null) { state.lastTime = timestamp; return; }
      const deltaTime = Math.max(0, (timestamp - state.lastTime) / 1000);
      state.lastTime = timestamp;

      const target = state.isHovered && opt.pauseOnHover ? 0 : opt.speed;
      const easingFactor = 1 - Math.exp(-deltaTime / CONFIG.SMOOTH_TAU);
      state.velocity += (target - state.velocity) * easingFactor;

      if (state.seqWidth > 0) {
        state.offset += state.velocity * directionSign * deltaTime;
        state.offset = ((state.offset % state.seqWidth) + state.seqWidth) % state.seqWidth;
        track.style.transform = `translate3d(${-state.offset}px, 0, 0)`;
      }
    }

    // 事件
    if (opt.pauseOnHover) {
      root.addEventListener('mouseenter', () => { state.isHovered = true; });
      root.addEventListener('mouseleave', () => { state.isHovered = false; });
    }

    // 初始化
    buildCopies(CONFIG.MIN_COPIES);
    // 等渲染后量宽度
    requestAnimationFrame(() => {
      updateDimensions();
      state.lastTime = null;
      state.raf = requestAnimationFrame(animate);
    });

    // resize 监听
    let resizeTimeout;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimeout);
      resizeTimeout = setTimeout(updateDimensions, 100);
    });

    return {
      root,
      destroy() {
        cancelAnimationFrame(state.raf);
        window.removeEventListener('resize', updateDimensions);
      }
    };
  }

  window.__createLogoLoop = buildTrack;
})();

```

### 12.7 `favicon.svg`（原码）

```
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#6366f1"/>
      <stop offset="1" stop-color="#22d3ee"/>
    </linearGradient>
  </defs>
  <rect width="32" height="32" rx="8" fill="url(#g)"/>
  <text x="16" y="22" font-size="18" text-anchor="middle" fill="#fff" font-family="sans-serif">⚡</text>
</svg>

```

### 12.8 验收补充（合并进 §9）

- 15. ✅ 首页/文件/待办/对话四视图与作者界面一致：顶栏品牌与时间、左侧玻璃导航、驾驶舱四仪表、三栏内容、磁盘条、底部状态栏、资讯跑马灯、故障标题。
- 16. ✅ 浏览器控制台无 404（gsap.min.js / 字体 / three / simplex-noise 全部加载成功），无红色报错。
- 17. ✅ 断网刷新页面，界面字体、动画、背景照常（依赖全在本地 vendor）。
