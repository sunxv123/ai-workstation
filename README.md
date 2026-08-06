# AI 智能工作台（AI Workstation）

一个运行在 **Windows 本机**的个人电脑总入口：桌面应用启动器、待办管理、股票行情、知识抽取、多模型 AI 对话，以及基于 Node-RED 的自动化工作流画布。深色 + 玻璃拟态 UI，无构建步骤，全部本地运行。

## 功能

- 🛰️ **驾驶舱**：桌面应用扫描 + 习惯计数排序的启动侧栏，真实图标展示，单实例守护
- 📁 **文件**：磁盘浏览、跨磁盘文件搜索、最近打开目录（Windows Recent 跳转列表）
- ✅ **待办**：周期/优先级/紧急标记，AI 生成建议一键转待办
- 💬 **对话**：多供应商 AI 对话（Claude / 通义千问 / DeepSeek 等，OpenAI 兼容 + Anthropic 协议），API Key 本地存储
- 📈 **行情**：东方财富 / 通达信 / 手动三来源自选股，腾讯财经行情接口
- 📚 **知识**：从指定知识库目录随机抽取"今日知识"片段
- 🔄 **工作流**：Node-RED 画布 + 浏览器触发运行（如"一键启动微信+企业微信"、"新建项目"）

## 架构

```
┌─────────────────────────────────────────────┐
│  浏览器  http://localhost:1880/             │
│  （原生 HTML/CSS/JS + 图标按钮侧栏）          │
└──────────────┬───────────────┬──────────────┘
               │               │
   Node-RED (1880)      API 服务 (1999, api-server.js)
   静态首页 + /admin    /api/apps /api/launch /api/chat
   工作流画布 + 触发      /api/todos /api/projects ...
```

- **Node-RED**（端口 1880）：托管静态首页 + 工作流画布 `/admin`，工作流注入节点可被 API 触发
- **API 服务**（端口 1999）：`api-server.js`，纯 Node 内置模块，无 Express
- **数据**：`data/` 目录下 JSON 文件（应用列表/习惯/待办/聊天历史等）

## 快速开始

要求：Node.js 18+（本地开发使用 Node 24），Windows 10/11。

```bash
# 1. 安装依赖（仅 node-red）
npm install

# 2. 复制环境变量示例并按需填写（个人路径配置）
copy .env.example .env

# 3. 启动
npm start
# 或双击 scripts\start-workstation.bat
```

启动后浏览器打开 http://localhost:1880/ ，工作流画布在 http://localhost:1880/admin/ ，业务 API 在 http://localhost:1999/ 。

### 环境变量（`.env`）

| 变量 | 说明 |
|---|---|
| `PROJECT_ROOT` | 新建项目根目录（未配置则项目功能停用） |
| `PROJECT_TEMPLATE_ROOT` | 项目骨架模板目录（编号文件夹所在） |
| `KB_ROOT` | 知识库目录，"今日知识"随机抽取 |
| `TDX_WATCH_FILE` | 通达信自选股文件（行情来源回退） |
| `WORKSTATION_PYTHON` | Python 可执行文件路径 |
| `EM_CONFIG_USER` | 东方财富客户端用户配置目录 |
| `SINGLE_INSTANCE_EXES` | 需单实例守护的应用进程名（逗号分隔） |
| `FIXED_APPS_JSON` | 导航栏固定应用 JSON 数组（不随桌面重扫丢失） |
| `NR_ADMIN_PASS` | （可选）Node-RED 画布访问密码，设置后访问 `/admin` 需登录（推荐直接在界面「画布密码」弹窗设置，立即生效） |
| `NR_ADMIN_USER` | （可选）画布登录用户名，默认 `admin` |
| `AES_SECRET` | （可选）API Key 加密密钥，设置后密钥 AES-256 加密存储 |

## 安全说明

- **API Key** 存放在 `data/config.json`，该文件已在 `.gitignore` 中，**不会**提交到仓库
- 首页对话弹窗中配置的 Key 仅保存到本地 `data/config.json`，前端接口返回时不含 Key 值
- **可选加密**：设置环境变量 `AES_SECRET` 后，API Key 将以 AES-256 加密存储于 `data/config.json`，明文不落盘
- 服务**仅监听本机**（`127.0.0.1`），局域网内其他设备无法访问工作台和画布
- **可选画布密码**：在首页「工作流 → 🔒 画布密码」弹窗中设置/修改/取消，**立即生效无需重启**（凭证存 `data/canvas-auth.json`，bcrypt 加密，已 gitignore）。也可用环境变量 `NR_ADMIN_PASS` 配置（界面设置的密码优先于环境变量）
- Claude 的 Key 缺省时也可通过环境变量 `ANTHROPIC_API_KEY` 提供
- 仓库内置 GitHub Actions 密钥扫描（gitleaks），任何 push 都会自动检查泄露

## 目录结构

```
├── api-server.js          # 业务 API（端口 1999）
├── flows.json             # Node-RED 工作流定义
├── settings.js            # Node-RED 配置
├── server/                # 后端模块（apps/chat/stock/todos/projects...）
├── public/                # 前端（index.html/css/js）
├── scripts/               # 启动脚本（start-workstation.bat 等）
├── data/                  # 运行时数据（gitignore）
└── docs/                  # 设计文档
```

## 致谢

- [Node-RED](https://nodered.org/) — 工作流引擎
- NASA 3D 行星背景基于 [OGL](https://github.com/oframe/ogl) / Three.js 衍生
- 行情数据来自腾讯财经公开接口
