# AI Workstation Optimization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement and verify TASK-001 through TASK-019 from the approved AI Workstation execution specification.

**Architecture:** Keep the raw CommonJS HTTP application and introduce focused library boundaries for authentication, atomic JSON storage, route matching, and Node-RED workflows. Deliver security and stability first, migrate existing and Feature A modules onto those boundaries, then add performance work, quality gates, documentation, and the complete channel-to-todo flow.

**Tech Stack:** Node.js 22.x, CommonJS, Node.js built-in `node:test`, raw `http`, Windows PowerShell, Node-RED 4.1.13, bcryptjs 2.4.x, ESLint 9, Prettier.

## Global Constraints

- Keep every runtime JavaScript file in CommonJS; do not add ESM imports.
- Keep the API bound to `127.0.0.1:1999` and Node-RED on port 1880.
- Keep raw `http.createServer`; do not add Express, Fastify, a database, or a frontend framework.
- Never delete `data/` or modify existing runtime JSON during automated tests.
- Do not modify `flows.json` except for the TASK-001 token-header migration explicitly required by the source specification.
- Install packages locally only; never install global packages.
- Preserve current response payloads unless a numbered task explicitly changes them.
- Use the approved Feature A source at `C:/SoftwareSpace/WorkSpace/WorkBuddy/demo02/_analysis/ai-workstation/` only as import input.
- Follow red-green-refactor for every production behavior and make one verified commit per numbered task.

## File Map

- `server/lib/auth.js`: token persistence, request authentication, localhost CORS, and path policy.
- `server/lib/store.js`: JSON reads, atomic writes, and per-file update serialization.
- `server/lib/router.js`: exact and parameterized route matching without business logic.
- `api-server.js`: HTTP process entry point, route declarations, and endpoint handlers.
- `server/workflows.js`: the only Node-RED flow reader and trigger adapter.
- `server/channels/*.js`, `server/orchestrator.js`, `server/task-parser.js`, `server/inbox.js`, `server/channel-routes.js`: Feature A channel-to-task pipeline.
- `public/js/inbox.js`: inbox interactions and resilient polling.
- `server/test/*.test.js`: isolated unit and integration tests; fixtures live under OS temp directories.
- `scripts/bench.js`: repeatable cache and event-loop responsiveness checks.

---

## Phase 0: Security and Stability

### TASK-003: Declare bcryptjs Directly

**Files:** Modify `package.json`, `package-lock.json`; test with dependency resolution commands.

**Interfaces:** Consumes `require('bcryptjs')` in `settings.js` and `api-server.js`. Produces a direct `bcryptjs@^2.4.3` runtime dependency.

- [ ] Add a failing dependency assertion and run it:

```powershell
node -e "const p=require('./package.json'); if(!p.dependencies.bcryptjs) process.exit(1)"
```

Expected: exit 1 because `bcryptjs` is not declared.

- [ ] Run `npm install bcryptjs@^2.4.3 --save`, then verify `package.json` and the lockfile contain a direct dependency.
- [ ] Run `npm ls bcryptjs` and `node -e "require('bcryptjs'); console.log('OK')"`; both must exit 0.
- [ ] Commit only dependency manifests with `git commit -m "fix: declare bcryptjs runtime dependency"`.

### TASK-001: Add API Token, Localhost CORS, and Path Policy

**Files:** Create `server/lib/auth.js`, `server/test/auth.test.js`; modify `api-server.js`, `settings.js`, `flows.json`, `.gitignore`.

**Interfaces:** Produces `ensureToken(): string`, `checkAuth(req, res, options?): boolean`, `corsHeaders(req): object`, and `isAllowedPath(value): boolean`. `checkAuth` accepts `{ webhook: boolean }`; tokenless non-webhook calls remain transition-compatible and log once per request.

- [ ] Write failing tests proving token creation is stable, localhost origins are echoed, an evil origin maps to `null`, bearer and `X-API-Token` credentials work, and traversal/system paths fail:

```js
assert.strictEqual(auth.ensureToken(), auth.ensureToken());
assert.strictEqual(auth.corsHeaders(request('https://evil.example'))['Access-Control-Allow-Origin'], 'null');
assert.strictEqual(auth.isAllowedPath('C:\\Windows\\System32\\config\\SAM'), false);
assert.strictEqual(auth.isAllowedPath('..\\secret.txt'), false);
```

- [ ] Run `node --test server/test/auth.test.js`; expect module-not-found or missing-export failures.
- [ ] Implement `auth.js` with a 24-byte random hex token, atomic first creation, timing-safe comparisons for equal-length tokens, localhost-only origins, and explicit path validation. Change response helpers to receive `req` and add `X-API-Token` to allowed headers.
- [ ] Call `checkAuth` before ordinary API handlers, preserve the documented transition mode, pass the token in Node-RED HTTP request nodes, and ignore `data/.api-token`.
- [ ] Run `node --test server/test/auth.test.js`, start a disposable API process, and verify CORS plus `/api/open` and `/api/drives/list` rejection with HTTP assertions.
- [ ] Commit with `git commit -m "feat: harden local API access"`.

### TASK-002: Reject Prototype-Chain Configuration Keys

**Files:** Create `server/test/chat.test.js`; modify `server/chat.js`, `api-server.js`.

**Interfaces:** `saveConfig(updates)` throws `Error('invalid config key: <key>')` for empty, non-alphanumeric, `__proto__`, `constructor`, or `prototype` segments. The config endpoint returns 400 for an invalid `providerId`.

- [ ] Add failing tests that call `saveConfig` with `providers.__proto__.apiKey` and `providers.constructor.prototype.polluted`, then assert `{}` has no `polluted` property. Add a valid `providers.claude-1.apiKey` case.
- [ ] Run `node --test server/test/chat.test.js`; expect malicious inputs to be accepted before the fix.
- [ ] Add `FORBIDDEN_KEYS`, validate every dot-path segment before traversing, and validate `providerId` before building update keys in the route handler.
- [ ] Run the focused test and an HTTP attack test; expect 400 and a clean `Object.prototype`.
- [ ] Commit with `git commit -m "fix: block prototype-chain config keys"`.

### TASK-004: Make File Search Non-Blocking

**Files:** Create `server/test/files.test.js`; modify `server/files.js`.

**Interfaces:** Export `searchFiles(q, rootDir, limit = 40, timeoutMs = 6000): Promise<Array<SearchResult>>`; keep `searchAll(q)` response shape unchanged.

- [ ] Create a temporary directory tree and a failing test that starts `searchFiles`, schedules a zero-delay timer, and asserts the timer fires before traversal completes. Also assert depth, exclusion, timeout, and limit behavior.
- [ ] Run `node --test server/test/files.test.js`; confirm the responsiveness assertion fails against synchronous traversal.
- [ ] Replace search-path `readdirSync` calls with `fs.promises.readdir`, yield with `setImmediate` between directories, and clear the timeout in `finally`.
- [ ] Run the focused test and `rg -n "readdirSync" server/files.js`; no search traversal may use it.
- [ ] Commit with `git commit -m "perf: make file search asynchronous"`.

### TASK-012: Materialize and Secure Channel Server Modules

**Files:** Create `server/channels/base.js`, `server/channels/feishu.js`, `server/channels/webhook.js`, `server/inbox.js`, `server/orchestrator.js`, `server/task-parser.js`, `server/channel-routes.js`, `server/test/channel-routes.test.js`; modify `server/lib/auth.js` if the route contract needs a response callback.

**Interfaces:** `channelRoutes.handle(req, res, sendJson, readBody): Promise<boolean>` returns true only when it owns the route. Feishu webhook handling requires a configured verification token and compares it to the incoming token before dispatch.

- [ ] Write failing route tests for missing modules, unauthenticated channel/inbox calls, absent Feishu verification configuration, and mismatched Feishu tokens.
- [ ] Run `node --test server/test/channel-routes.test.js`; expect module-not-found before source materialization.
- [ ] Import the seven server files from the approved Feature A source, then route protected operations through `checkAuth` and verify Feishu tokens before parsing or persistence. Do not integrate `channelRoutes.handle` into `api-server.js` yet.
- [ ] Re-run the focused tests; expect protected failures to return 401 or 403 without processing a message.
- [ ] Commit with `git commit -m "feat: add authenticated channel pipeline modules"`.

## Phase 1: Shared Infrastructure and Performance

### TASK-005: Add Atomic JSON Storage

**Files:** Create `server/lib/store.js`, `server/test/store.test.js`.

**Interfaces:** Produce `readJson(file, fallback)`, `writeJsonAtomic(file, data)`, `updateJson(file, updater, fallback): Promise<unknown>`, and `updateJsonSync(file, updater, fallback)`.

- [ ] Write failing tests for missing/corrupt fallback, valid reads, parent-directory creation, temp-file rename, updater exceptions, and 20 concurrent increments without loss.
- [ ] Run `node --test server/test/store.test.js`; expect module-not-found.
- [ ] Implement normalized-path promise chains and same-directory temp files named with PID plus random bytes. Remove completed locks in `finally`; never swallow write or updater errors.
- [ ] Run the focused test twice to catch leaked locks and stale temp files.
- [ ] Commit with `git commit -m "feat: add atomic JSON storage"`.

### TASK-006: Migrate Existing Modules to Shared Storage

**Files:** Modify `server/todos.js`, `server/chat.js`, `server/apps.js`, `server/learning.js`, `api-server.js`, and their focused tests.

**Interfaces:** Consumers import `readJson`, `writeJsonAtomic`, or `updateJsonSync` from `server/lib/store.js`; externally used exports such as `apps.readJson` remain as aliases during this refactor.

- [ ] Add regression tests for todo creation/toggle, chat history append, app habit increments, learning reads, watchlist writes, and canvas-auth reads/writes against a temporary data directory.
- [ ] Run the focused tests against current modules and record their passing baseline; add a structural assertion that intentionally fails while local `function readJson` definitions remain.
- [ ] Replace local storage helpers and raw JSON read-modify-write blocks with store calls. Add a test-only data-root seam read before module constants are initialized.
- [ ] Run focused tests and `rg -n "function readJson|function writeJson" server`; only `server/lib/store.js` may define the shared functions.
- [ ] Commit with `git commit -m "refactor: centralize JSON persistence"`.

### TASK-013: Migrate Feature A to Shared Storage

**Files:** Modify `server/inbox.js`, `server/channels/feishu.js`, `server/channel-routes.js`, `server/test/inbox.test.js`.

**Interfaces:** Feature A modules consume the TASK-005 store API; channel routes contain no direct `fs.readFileSync` or `fs.writeFileSync` calls.

- [ ] Write failing tests for concurrent inbox additions, settings updates, and Feishu config updates with no lost fields.
- [ ] Run `node --test server/test/inbox.test.js`; confirm a concurrency assertion fails against raw read/write behavior.
- [ ] Replace local helpers with `store.readJson`, `store.writeJsonAtomic`, and `store.updateJsonSync`; preserve existing file schemas and item IDs.
- [ ] Run the focused tests and `rg -n "readFileSync|writeFileSync" server/channel-routes.js`; the search must return no matches.
- [ ] Commit with `git commit -m "refactor: use atomic storage in channel pipeline"`.

### TASK-007: Replace the API If-Chain with a Route Table

**Files:** Create `server/lib/router.js`, `server/test/router.test.js`; modify `api-server.js`.

**Interfaces:** `createRouter(routes)` accepts ordered `{ method, path, handler }` records. Paths may contain `:param`; dispatch places decoded values in `context.params` and returns false when no route matches.

- [ ] Write failing tests for exact routes, `:id` segments, method mismatch, URI decoding, route ordering, and unmatched paths.
- [ ] Run `node --test server/test/router.test.js`; expect module-not-found.
- [ ] Implement escaped path compilation and move API conditions into an ordered `ROUTES` table while keeping business handlers small. Guard startup with `require.main === module` and export the server factory for integration tests.
- [ ] Run router tests and endpoint smoke tests for apps, workflows, projects, todos, chat, files, running, stock, news, and canvas auth. Run `(Get-Content api-server.js).Count`; target at most 200 lines.
- [ ] Commit with `git commit -m "refactor: use declarative API routes"`.

### TASK-008: Add winact Listing and Running Cache

**Files:** Modify `server/winact.cs`, generated `server/winact.exe` only if compilation is available, `server/running.js`; create `server/test/running.test.js`.

**Interfaces:** `winact.exe --list` emits UTF-8 JSON window records. `createRunningService(dependencies)` produces `listRunning(knownApps)` with a 2000 ms cache and PowerShell fallback; singleton `listRunning` and `activate` remain exported.

- [ ] Write failing dependency-injected tests for cold lookup, cache hit, TTL expiry, concurrent cache sharing, and winact failure fallback.
- [ ] Run `node --test server/test/running.test.js`; expect missing factory/cache behavior.
- [ ] Add `--list` to `winact.cs`, parse its JSON in `running.js`, and implement a shared in-flight promise plus two-second cache. Keep the current PowerShell code as fallback.
- [ ] Run focused tests. If `csc` is available, compile and run `server/winact.exe --list`; otherwise verify source compilation syntax and record the manual build command.
- [ ] Commit with `git commit -m "perf: cache running window discovery"`.

### TASK-009: Fetch and Cache News in Parallel

**Files:** Modify `server/news.js`; create `server/test/news.test.js`.

**Interfaces:** `createNewsService({ fetchImpl, now, ttlMs })` returns `fetchNews()`; the singleton uses a 300000 ms TTL and preserves the public array result.

- [ ] Write failing tests with delayed fake feeds proving requests start before any finishes, one feed failure does not fail the aggregate, a cache hit performs no fetch, and TTL expiry refreshes.
- [ ] Run `node --test server/test/news.test.js`; confirm serial timing or missing-factory failure.
- [ ] Fetch all sources through `Promise.allSettled`, flatten successful results in source order, cap the final list at 30, and cache only completed results.
- [ ] Run focused tests and `node scripts/bench.js --news` after TASK-015 adds the benchmark script.
- [ ] Commit with `git commit -m "perf: parallelize and cache news feeds"`.

### TASK-010: Upgrade API-Key Encryption to AES-256-GCM

**Files:** Modify `server/chat.js`, `server/test/chat.test.js`.

**Interfaces:** `encryptKey(value)` writes `gcm:<iv>:<tag>:<ciphertext>` using a SHA-256-derived key; `decryptKey(value)` accepts new GCM values, legacy `enc:<iv>:<ciphertext>` values, and unencrypted strings.

- [ ] Add failing round-trip, nonce uniqueness, tampered-tag rejection, wrong-secret rejection, and legacy-CBC decryption tests using a fixed test secret.
- [ ] Run `node --test server/test/chat.test.js`; confirm new-format assertions fail.
- [ ] Implement 12-byte IV AES-256-GCM encryption and authenticated decryption. Keep the legacy CBC branch read-only and write only GCM on subsequent saves.
- [ ] Run focused tests and inspect a temporary saved config to prove it contains `gcm:` and no plaintext key.
- [ ] Commit with `git commit -m "feat: authenticate stored API key encryption"`.

### TASK-011: Parameterize PowerShell Execution

**Files:** Modify `api-server.js`, `server/files.js`, `server/running.js`; create `server/test/powershell.test.js`.

**Interfaces:** Dynamic values travel through `execFile` argument positions or environment variables. Static PowerShell scripts read those values through `$args` or process environment; no request value is concatenated into a command string.

- [ ] Add failing source and injected-executor tests using values containing quotes, pipes, semicolons, and `$()`; assert the executor receives the value as a distinct argument and the script remains constant.
- [ ] Run `node --test server/test/powershell.test.js`; confirm current interpolation is detected.
- [ ] Convert open, activation, and shutdown process calls to static scripts plus argument arrays. Validate numeric PIDs and handles before execution.
- [ ] Run focused tests and manually open a harmless temporary directory through `/api/open`; do not invoke shutdown against the user's running session.
- [ ] Commit with `git commit -m "fix: isolate PowerShell command parameters"`.

### TASK-014: Add Inbox Poll Backoff and Secret Masking

**Files:** Create `public/js/inbox.js`, `server/test/inbox-ui.test.js`; modify `server/channel-routes.js`.

**Interfaces:** Polling starts at 30000 ms, doubles failures to a 300000 ms cap, resets to 5000 ms after success, and slows successful empty polling to at most 30000 ms. GET config responses expose `hasAppSecret` only.

- [ ] Write a failing VM-based browser-script test with fake timers for `30000, 60000, 120000, 240000, 300000` failure scheduling and a success reset. Assert serialized route responses never contain an `appSecret` value.
- [ ] Run `node --test server/test/inbox-ui.test.js`; expect missing UI module.
- [ ] Import the approved inbox UI, replace fixed intervals with recursive scheduling, expose no secret-bearing config object, and keep UI initialization idempotent.
- [ ] Run focused tests and a static `rg -n "appSecret" public/js/inbox.js server/channel-routes.js` review; every server occurrence must be input-only or boolean masking.
- [ ] Commit with `git commit -m "feat: make inbox polling resilient"`.

### TASK-015: Add Quality and Benchmark Commands

**Files:** Create `eslint.config.js`, `.prettierrc`, `.prettierignore`, `scripts/bench.js`; modify `package.json`, `package-lock.json`.

**Interfaces:** Provide `npm test`, `npm run lint`, `npm run lint:fix`, `npm run format`, `npm run format:check`, `npm run bench`, and `npm run dev`.

- [ ] Add a failing package-script assertion for all required commands and run it with `node -e`.
- [ ] Install ESLint 9 and Prettier locally, add CommonJS-aware flat config, ignore vendor/runtime/generated binaries, and implement benchmark modes for search responsiveness, running cache, and news cache.
- [ ] Run `npm run lint`; fix errors without behavior changes. Run `npm run format` only on task-owned source and configuration files, not the unrelated user document.
- [ ] Run `npm test`, `npm run lint`, `npm run format:check`, and `npm run bench`; all must exit 0.
- [ ] Commit with `git commit -m "chore: add project quality commands"`.

### TASK-016: Complete Core Unit Coverage

**Files:** Expand `server/test/todos.test.js`, `store.test.js`, `chat.test.js`, `inbox.test.js`, `task-parser.test.js`; modify production modules only when a newly exposed defect has a failing regression test.

**Interfaces:** Tests use `node:test`, OS temporary directories, and public module behavior. Minimums are todos 10 cases, store 5, chat 5, inbox 5, and parser date/fallback coverage.

- [ ] Add the missing cases for recurrence boundaries, sort stability, CRUD, corrupt files, concurrent writes, encryption errors, unsafe keys, inbox transitions, idempotence, expiry, auto-create, Chinese relative dates, assignees, and low-confidence fallback.
- [ ] Run each test file separately and observe every new behavior fail before implementing its minimal production correction.
- [ ] Apply only the corrections demonstrated by those failures, then rerun each focused file until green.
- [ ] Run `npm test -- --test-reporter=spec`; require zero failures and no runtime-data writes.
- [ ] Commit with `git commit -m "test: cover core workstation behavior"`.

## Phase 2: Documentation, Abstraction, and Feature Integration

### TASK-017: Write Developer and Data Documentation

**Files:** Create `docs/dev-guide.md`, `docs/data-format.md`, `docs/build-winact.md`; modify `README.md` where commands or dependencies are stale.

**Interfaces:** Documentation names every npm command and every persisted JSON shape implemented by the final code.

- [ ] Generate current command and exported-shape evidence with `npm run`, `rg -n "_FILE|DATA_DIR" server`, and representative temporary test fixtures.
- [ ] Write the three documents with architecture, endpoint extension steps, provider extension steps, all data fields, secret handling, winact prerequisites, compile command, and `--list` protocol.
- [ ] Run a documentation assertion checking each file has at least 50 lines and every package script is named in `docs/dev-guide.md`.
- [ ] Compare documented schemas to constructors in todos, chat, inbox, apps, history, and canvas-auth code; correct discrepancies.
- [ ] Commit with `git commit -m "docs: add workstation developer guides"`.

### TASK-018: Isolate Node-RED Behind a Workflow Adapter

**Files:** Create `server/workflows.js`, `server/test/workflows.test.js`; modify `api-server.js`, `server/learning.js`.

**Interfaces:** Export `list(): Workflow[]`, `trigger(id, params): Promise<{ok: true}>`, and `createLauncher(workflowId, defaultParams): Function`. Only this module reads `flows.json` or calls `localhost:1880`.

- [ ] Write failing tests with a temporary flows file and fake fetch for tab mapping, absent workflows, missing inject nodes, parameter encoding, non-2xx Node-RED responses, and launcher overrides.
- [ ] Run `node --test server/test/workflows.test.js`; expect module-not-found.
- [ ] Implement the adapter and replace direct flow reads/fetches in API and learning modules.
- [ ] Run focused tests and `rg -n "flows\.json|localhost:1880" --glob "*.js"`; matches outside `server/workflows.js` must be configuration comments or tests only.
- [ ] Commit with `git commit -m "refactor: isolate Node-RED workflows"`.

### TASK-019: Integrate and Prove Feature A End to End

**Files:** Modify `api-server.js`, `public/index.html`, `.gitignore`; expand `server/test/feature-a.test.js` and relevant Feature A modules.

**Interfaces:** `channelRoutes.handle` runs before ordinary routes. The inbox UI script loads once. Runtime files `data/inbox.json`, `data/inbox-settings.json`, and `data/.api-token` remain ignored.

- [ ] Write a failing integration test that starts the exported API server on an ephemeral localhost port, posts a normalized webhook message, lists the pending inbox, approves its ID, and observes exactly one todo with `source: 'channel:test'`. Add auto-create and rejection branches.
- [ ] Run `node --test server/test/feature-a.test.js`; confirm routing or UI integration is missing.
- [ ] Delegate channel and inbox URLs to `channelRoutes.handle`, load `js/inbox.js` before `</body>`, add explicit ignore entries, and make approval idempotent so duplicate requests cannot create duplicate todos.
- [ ] Run the focused E2E test, full `npm test`, lint, formatting check, benchmark, dependency checks, structural searches, and non-destructive API smoke suite.
- [ ] Start the application with `npm start`, verify both ports respond, exercise the browser inbox flow, and stop only the processes started for verification.
- [ ] Commit with `git commit -m "feat: integrate channel inbox workflow"`.

## Final Completion Audit

- [ ] Map every TASK-001 through TASK-019 `DONE WHEN` item from the source plan to a file, focused test, command output, or reproducible Windows manual check.
- [ ] Confirm `git status --short` contains only the pre-existing unrelated user file and no generated runtime artifacts.
- [ ] Run fresh final commands: `npm test`, `npm run lint`, `npm run format:check`, `npm run bench`, `npm ls bcryptjs`, and `node -e "require('bcryptjs'); console.log('OK')"`.
- [ ] Run structural checks for duplicate JSON helpers, synchronous search traversal, direct channel filesystem access, raw Node-RED coupling, wildcard CORS, and leaked secrets.
- [ ] Review `git diff master...HEAD` for scope, secret material, accidental data changes, generated artifacts, and compatibility regressions.
