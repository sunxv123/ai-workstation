# AI Workstation 开发指南

## 运行环境

AI Workstation 面向 Windows 10/11，后端统一使用 CommonJS。推荐使用 Node.js 22 或更高版本。
项目没有前端构建步骤，Node-RED 直接托管 `public/` 下的静态资源。

```powershell
npm install
npm run dev
```

启动完成后可访问：

- 首页：`http://127.0.0.1:1880/`
- Node-RED 画布：`http://127.0.0.1:1880/admin/`
- 业务 API：`http://127.0.0.1:1999/api/apps`

两个服务都只监听本机回环地址。不要将 `uiHost` 或 API 监听地址改为 `0.0.0.0`。

## 常用命令

| 命令                   | 用途                                            |
| ---------------------- | ----------------------------------------------- |
| `npm run dev`          | 同时启动 Node-RED 与 API 服务                   |
| `npm start`            | 与 `npm run dev` 相同，用于正常启动             |
| `npm run scan`         | 重新扫描桌面和开始菜单应用                      |
| `npm test`             | 运行 Node.js 内置测试套件                       |
| `npm run lint`         | 运行 ESLint；现有前端全局函数会产生已知 warning |
| `npm run lint:fix`     | 自动修复可安全修复的 lint 问题                  |
| `npm run format`       | 使用 Prettier 格式化受管源码                    |
| `npm run format:check` | 检查格式但不写文件                              |
| `npm run bench`        | 运行搜索、窗口发现和新闻缓存基准                |

## 架构

`scripts/start-all.js` 启动两个独立进程：

1. Node-RED 使用 1880 端口，提供静态首页和 `/admin` 工作流画布。
2. `api-server.js` 使用 1999 端口，提供本机业务 API。

`api-server.js` 负责 HTTP 生命周期、CORS、令牌校验和统一错误处理。
`server/api-routes.js` 定义普通业务处理器和声明式 `ROUTES` 表。
`server/lib/router.js` 匹配静态路径和 `:param` 动态路径。
`server/workflows.js` 隔离 Node-RED 定义文件、触发请求和热部署细节。
领域模块位于 `server/`，持久化统一经过 `server/lib/store.js`。

主要目录：

```text
api-server.js          HTTP 服务器入口
settings.js            Node-RED 设置和画布鉴权
server/                领域模块、路由和共享库
server/channels/       飞书与通用 Webhook 适配器
server/test/           node:test 测试
public/                原生 HTML、CSS、JavaScript
scripts/               启动和基准脚本
data/                  本机运行时数据，不提交到 Git
flows.json             Node-RED 工作流定义
```

## 添加 API 端点

1. 在 `server/api-routes.js` 中编写 `async function handler(req, res, context)`。
2. 通过 `context.readBody(req)` 读取 JSON 请求体。
3. 使用本文件已有的 `json(req, res, context, status, body)` 返回响应。
4. 向 `ROUTES` 数组添加 `{ method, path, handler }`。
5. 动态段使用 `/api/items/:id`，值从 `context.params.id` 读取。
6. 在 `server/test/api-routes.test.js` 添加成功、输入错误和未找到用例。

普通路由会自动经过 API 令牌认证。Webhook 等需要独立签名校验的入口归属于
`server/channel-routes.js`，不要在业务处理器中绕过认证。

## 添加 AI 供应商

供应商协议差异集中在 `server/providers.js`：

1. 向 `PROVIDERS` 添加唯一 `id`、显示名称、基础 URL 和默认模型。
2. 实现该供应商的 `buildHeaders`、`buildBody` 与 `parseResponse`。
3. 若支持远程模型列表，在 `MODELS_ENDPOINTS` 与列表解析逻辑中登记。
4. 不要把 API Key 写进源码；Key 由 `server/chat.js` 从本机配置读取。
5. 为请求结构、响应解析和错误分支添加测试。

配置路径只允许字母、数字、下划线和连字符，并拒绝原型链关键字。

## 测试约定

测试使用 Node.js 内置 `node:test` 与 `node:assert/strict`，不使用额外框架。
涉及持久化的测试必须先设置 `WORKSTATION_DATA_DIR` 到 `os.tmpdir()` 下的新目录，
再 `require()` 被测模块，并在测试结束后删除临时目录和环境变量。

```powershell
# 全量
npm test -- --test-reporter=spec

# 单文件
node --test --test-reporter=spec server/test/todos.test.js
```

行为变更遵循测试先行：先观察测试因预期原因失败，再写最小修复，最后运行全量门禁。

## 本地配置与安全

个人路径和密钥放在 `.env` 或 `data/`，两者均已忽略。可从 `.env.example` 开始配置。
API 令牌位于 `data/.api-token`，Node-RED Function 节点通过全局上下文读取它。
设置 `AES_SECRET` 后，聊天 API Key 使用 AES-256-GCM 认证加密存储。

不要提交 `data/*.json`、`.env`、日志、Node-RED 会话文件或构建产物。
修改完至少运行 `npm test`、`npm run lint` 和 `npm run format:check`。
