# AI Workstation 运行时数据格式

## 总则

运行时数据位于 `data/`，默认被 Git 忽略。多数文件首次写入时自动创建；缺失或 JSON
损坏时，读取层会返回模块定义的安全回退值。写入由 `server/lib/store.js` 使用同目录临时
文件和原子重命名完成。

测试可用 `WORKSTATION_DATA_DIR` 改写多数数据根目录。`news-sources.json`、
`stock-watchlist.json` 和 `settings.js` 中的画布路径目前仍直接指向仓库 `data/`。

## `todos.json`

顶层是待办数组：

```json
[
  {
    "id": "t1786980000000abcd",
    "text": "提交季度报告",
    "done": false,
    "priority": "high",
    "urgent": true,
    "repeat": "weekly",
    "repeatConfig": { "weekday": 1 },
    "nextDue": "2026-08-24",
    "source": "manual",
    "createdAt": "2026-08-18T01:00:00.000Z",
    "doneAt": null
  }
]
```

`priority` 为 `high`、`medium` 或 `low`。`repeat` 为 `daily`、`weekly`、`monthly`、
`yearly` 或 `null`。周、月、年的配置分别使用 `weekday`、`dayOfMonth`、
`monthDay: { month, day }`。`nextDue` 是本地日历日期 `YYYY-MM-DD`。

## `config.json`

聊天供应商配置是对象：

```json
{
  "providers": {
    "qwen": {
      "apiKey": "gcm:<iv>:<tag>:<ciphertext>",
      "models": [{ "id": "model-id", "name": "显示名称" }]
    }
  },
  "currentProvider": "qwen",
  "currentModel": "model-id"
}
```

设置 `AES_SECRET` 时，`apiKey` 使用 `gcm:` 格式的 AES-256-GCM 密文。旧版 `enc:`
AES-CBC 值仍可读取，并会在下次保存时迁移。未设置密钥时为兼容旧部署可能保存明文，
因此此文件始终按敏感文件处理，任何 GET API 都不得返回 Key。

## `chat-history.json`

顶层是最多 200 条消息的数组。每项为 `{ role, content, ts }`，其中 `role` 通常是
`user` 或 `assistant`，`ts` 为 ISO 8601 时间。历史查询默认返回最后 50 条。

## `inbox.json`

顶层是最多 500 条渠道任务审计记录：

```json
[
  {
    "id": "inb1786980000000abcd",
    "status": "pending",
    "sourceChannel": "webhook",
    "sourceMessageId": "message-123",
    "sourceSender": "张三",
    "sourceText": "明天提交报告",
    "sourceTimestamp": 1786980000000,
    "sourceMetadata": {},
    "parsed": {
      "title": "提交报告",
      "description": "明天提交报告",
      "assignee": "",
      "deadline": "2026-08-19",
      "priority": "medium",
      "tags": [],
      "confidence": 0.9,
      "reason": "明确任务意图"
    },
    "createdAt": "2026-08-18T01:00:00.000Z",
    "approvedAt": null,
    "approvedBy": null,
    "todoId": null,
    "rejectReason": null
  }
]
```

`status` 的状态流为 `pending` 到 `approved`、`rejected` 或 `expired`。审批成功后
`todoId` 指向 `todos.json` 中的记录。重复审批返回原 `todoId`，不会创建第二条待办。

## `inbox-settings.json`

对象字段包括：`mode`、`confidenceThreshold`、`expireHours` 和 `enableChannels`。
`mode` 为 `confirm`、`auto` 或 `auto_all`。`enableChannels` 按渠道 ID 保存布尔开关。

## `apps.json` 与 `habits.json`

`apps.json` 是扫描结果数组，每项为：

```json
{
  "name": "应用名",
  "path": "C:\\path\\shortcut.lnk",
  "target": "C:\\path\\application.exe",
  "icon": "icons/application.png",
  "category": "common"
}
```

`habits.json` 是 `{ name, count, lastUsed, days, times }` 数组。`days` 保存星期编号
0 到 6，`times` 保存最近最多 200 个启动小时 0 到 23。

## `canvas-auth.json`

对象格式为 `{ "username": "admin", "passwordHash": "<bcrypt hash>" }`。
这里只保存 bcrypt 哈希，不保存画布明文密码。删除文件会恢复到环境变量凭据或无密码模式。

## 其他 JSON 数据

- `suggestions.json`：建议数组，字段包括 `id`、`type`、`name`、`reason`、`action`、
  `status`、`createdAt`，审批后可含 `approvedAt`。
- `stock-watchlist.json`：六位证券代码字符串数组，例如 `["600000", "000001"]`。
- `news-sources.json`：RSS 来源数组；每项使用分类 `id`、显示名 `name` 和地址 `rss`。
- `memory/daily-learning.json`：`{ date, entry }` 的每日知识缓存。
- `channels/feishu.json`：飞书 `appId`、`appSecret`、`verificationToken`、`encryptKey`、
  `mode`、`enabled`、`autoReply`。这是敏感文件，API 只能返回密钥存在性布尔值。
- `.api-token`：48 位十六进制 API 令牌，不是 JSON，但同样属于敏感运行时数据。

`flows.json` 位于仓库根目录，不属于 `data/`。它由 Node-RED 管理，不应使用普通数据
迁移脚本随意改写。

## 兼容性规则

新增字段应提供读取默认值，避免旧文件升级失败。修改写入格式时应保留读取旧格式的迁移
路径。不要手工编辑正在运行的服务所使用的数据文件；应通过 API 或停止服务后修改。
