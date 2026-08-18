# AI Workstation Optimization Design

## Status and scope

This design implements the complete `AI-Workstation-Codex-Execution-Plan.md` scope: TASK-001 through TASK-019. Work is delivered in the plan's three phases, with each task independently tested, reviewed, and committed before its dependants begin.

The existing application remains a Windows-only, CommonJS Node.js service. It continues to use raw `http.createServer`, JSON files under `data/`, Node-RED on port 1880, the API on `127.0.0.1:1999`, and PowerShell or `winact.exe` for desktop integration. Existing runtime data is never deleted or used by automated tests.

The untracked Feature A implementation in `C:/SoftwareSpace/WorkSpace/WorkBuddy/demo02/_analysis/ai-workstation/` is an approved source input for the channel, parser, inbox, orchestrator, and inbox UI modules. It is imported only after tests define the expected behavior, then adapted to the shared storage and authentication contracts.

## Delivery approach

The selected approach is staged, acceptance-first delivery:

1. Phase 0 secures and stabilizes the existing application: direct `bcryptjs`, token/CORS/path protection, prototype-key rejection, asynchronous search, and channel authentication prerequisites.
2. Phase 1 introduces shared storage and routing boundaries, then performance, encryption, process safety, frontend polling, tooling, and tests.
3. Phase 2 documents the system, isolates Node-RED behind a workflow adapter, imports Feature A, and proves the webhook-to-todo workflow end to end.

A big-bang rewrite was rejected because failures across security, persistence, desktop integration, and frontend behavior would be difficult to isolate. A Phase-0-only delivery was rejected because it does not satisfy the full execution specification.

## Architecture

### HTTP and authentication

`api-server.js` remains the process entry point. It owns server creation, CORS preflight, body parsing, response serialization, and a declaration-ordered route table. Routes are exact or parameterized matchers paired with async handlers. Existing response payloads and status codes remain stable unless the source plan explicitly changes them.

`server/lib/auth.js` owns API-token generation and request validation. The token is persisted in `data/.api-token`; `NR_ADMIN_PASS` remains a fallback. CORS echoes only localhost or `127.0.0.1` origins and returns `null` for other origins. The response helper receives the request explicitly so origin selection cannot depend on ambient state.

The plan's transition behavior is preserved: ordinary tokenless local API calls are logged and temporarily accepted, while webhook routes use their own verification. Channel and inbox routing calls the shared authentication contract. This compatibility mode is documented as temporary security debt rather than presented as strict authentication.

Paths accepted by `/api/open` and `/api/drives/list` are validated before filesystem or shell access. Traversal segments and protected Windows system locations are rejected with 403.

### Persistence

`server/lib/store.js` is the only JSON persistence implementation. It provides synchronous reads, atomic write-to-temp-and-rename, synchronous updates, and promise-chain serialized asynchronous updates. Locks are keyed by normalized absolute file path and are released after success or failure.

Existing modules and imported Feature A modules use this store instead of private `readJson` and `writeJson` copies. Data formats remain backward compatible. Tests select an isolated data directory through an explicit test seam before loading stateful modules; production defaults remain `data/`.

### Domain services

`server/files.js` traverses directories with `fs.promises.readdir`, yields between directories, respects depth, timeout, exclusions, and result limits, and keeps the event loop responsive.

`server/running.js` prefers `winact.exe --list` and caches normalized results for two seconds. It falls back to the existing PowerShell enumeration when the executable cannot provide a list. `server/news.js` fetches feeds in parallel and caches results for five minutes, while isolating individual source failures.

`server/chat.js` rejects unsafe configuration path segments and writes new secrets as AES-256-GCM values. It can still decrypt legacy CBC values so existing users are migrated on the next save rather than locked out.

PowerShell calls pass dynamic values as process arguments or encoded parameters. Script text is static; user-controlled values are not interpolated into command strings.

`server/workflows.js` becomes the sole Node-RED adapter. API and learning code call `list`, `trigger`, or `createLauncher` and do not read `flows.json` or call Node-RED directly.

### Feature A

Feature A follows this data flow:

```text
webhook or Feishu adapter
  -> channel orchestrator
  -> task parser (LLM with rule-based fallback)
  -> inbox state machine
  -> approval or confidence-based auto-create
  -> existing todos service
```

Channel adapters normalize source messages and verify channel-specific credentials. The parser produces a stable structured task shape. Inbox items move through explicit pending, approved, rejected, expired, or auto-created states. Approval creates exactly one todo and records its ID; retries cannot duplicate it.

`server/channel-routes.js` exposes channel configuration and inbox operations without returning raw secrets. `public/js/inbox.js` displays pending work and uses recursive timeouts with exponential failure backoff capped at five minutes. The UI is loaded by `public/index.html` without introducing a build step or framework.

## Error handling

Malformed JSON bodies produce validation errors instead of uncaught exceptions. Route handlers convert expected domain failures to 4xx responses and unexpected dependency failures to 5xx responses. A handler either sends one response or delegates; the dispatcher prevents double writes.

Storage reads return an explicit fallback for missing or corrupt JSON, matching current behavior. Writes surface errors and leave the previous file intact. Cache refresh failures retain the last successful value where useful. External fetches and child processes use timeouts and return bounded error messages without secrets.

## Testing and verification

Implementation follows red-green-refactor. Each behavior starts with a focused `node:test` test that is run and observed failing for the expected reason before production code is changed.

Automated coverage includes:

- auth, localhost CORS, traversal rejection, and prototype-key rejection;
- store fallback, atomic replacement, failure cleanup, and concurrent updates;
- todo recurrence, sorting, and CRUD in an isolated data directory;
- chat configuration plus GCM and legacy decryption;
- asynchronous search responsiveness, running-cache behavior, and news caching;
- route matching and representative endpoint status/payload contracts;
- parser fallback and inbox state transitions, idempotent approval, rejection, expiry, and auto-create;
- Feature A webhook-to-inbox-to-todo integration with local dependencies substituted at module boundaries.

Fresh project-wide verification runs `npm test`, `npm run lint`, `npm run format -- --check`, `npm run bench`, dependency checks, structural searches from the source plan, and API smoke tests. Windows-only manual checks are used for actual window activation, shutdown, and Node-RED triggering; destructive shutdown verification runs only in a disposable spawned process.

## Compatibility and non-goals

- No ESM migration, web framework, database, frontend framework, or global package installation.
- No change to the API bind address or Node-RED port.
- No deletion or rewriting of user runtime JSON as part of tests.
- No unrelated visual redesign of the workstation UI.
- No strict rejection of every tokenless browser request during this iteration because the approved plan explicitly retains transition mode.
- No Feishu SDK dependency unless long-poll mode is actually enabled by the imported adapter.

## Acceptance

The implementation is complete only when every TASK-001 through TASK-019 `DONE WHEN` item is either proven by current evidence or explicitly identified as a platform-dependent manual check with its reproducible procedure. Passing a narrow test suite alone is not sufficient; the final audit maps each plan requirement to files, command output, or runtime evidence.
