/**
 * 收件箱与渠道管理前端交互。
 * 依赖 app.js 提供的 API_BASE、escapeHtml 和 loadTodos。
 */

async function requestJson(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function refreshInbox(options = {}) {
  const result = await requestJson(`${API_BASE}/api/inbox?filter=pending`);
  const items = result.items || [];
  renderInbox(items, options);
  const stats = await requestJson(`${API_BASE}/api/inbox/stats`);
  updateInboxBadge(stats.pending || 0);
  return { hasPendingItems: items.length > 0 };
}

async function loadInbox() {
  try {
    return await refreshInbox();
  } catch (error) {
    console.error('loadInbox error:', error);
    const list = document.getElementById('inboxList');
    if (list) {
      list.innerHTML =
        '<div class="file-empty" role="alert">收件箱加载失败。<button class="ghost-btn sm" data-inbox-action="refresh">重试</button></div>';
    }
    return null;
  }
}

function renderInbox(items, options = {}) {
  const list = document.getElementById('inboxList');
  if (!list) return;
  if (options.preserveEditing && list.querySelector('.inbox-edit-form')) return;

  if (!items.length) {
    list.innerHTML = '<div class="file-empty">收件箱为空。当渠道收到含任务意图的消息时，解析结果会出现在这里。</div>';
    return;
  }

  list.innerHTML = items
    .map((item) => {
      const parsed = item.parsed || {};
      const confidence = parsed.confidence || 0;
      const confidenceClass = confidence >= 0.85 ? 'conf-high' : confidence >= 0.6 ? 'conf-mid' : 'conf-low';
      const priorityClass = parsed.priority === 'high' ? 'pri-high' : parsed.priority === 'low' ? 'pri-low' : '';
      const priorityLabel = parsed.priority === 'high' ? '高' : parsed.priority === 'low' ? '低' : '中';
      const time = new Date(item.createdAt).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
      const channelLabel =
        item.sourceChannel === 'feishu' ? '飞书' : item.sourceChannel === 'webhook' ? 'Webhook' : item.sourceChannel;

      return `
        <div class="inbox-item" data-id="${escapeHtml(item.id)}">
          <div class="inbox-header">
            <span class="inbox-channel">${escapeHtml(channelLabel)}</span>
            <span class="inbox-title">${escapeHtml(parsed.title || '(无标题)')}</span>
            <span class="inbox-conf ${confidenceClass}">${Math.round(confidence * 100)}%</span>
          </div>
          <div class="inbox-meta">
            ${parsed.assignee ? `<span class="inbox-assignee">@${escapeHtml(parsed.assignee)}</span>` : ''}
            ${parsed.deadline ? `<span class="inbox-deadline">截止 ${escapeHtml(parsed.deadline)}</span>` : ''}
            <span class="inbox-pri ${priorityClass}">${priorityLabel}</span>
            <span class="inbox-time">${time}</span>
          </div>
          <div class="inbox-desc">${escapeHtml(parsed.description || '').slice(0, 120)}${
            (parsed.description || '').length > 120 ? '…' : ''
          }</div>
          <div class="inbox-source">来源消息：${escapeHtml((item.sourceText || '').slice(0, 80))}${
            (item.sourceText || '').length > 80 ? '…' : ''
          }</div>
          <div class="inbox-actions">
            <button class="neon-btn xs" data-inbox-action="approve" data-inbox-id="${escapeHtml(item.id)}">通过并建任务</button>
            <button class="neon-btn xs ghost" data-inbox-action="edit" data-inbox-id="${escapeHtml(item.id)}">编辑后通过</button>
            <button class="neon-btn xs danger" data-inbox-action="reject" data-inbox-id="${escapeHtml(item.id)}">拒绝</button>
          </div>
        </div>`;
    })
    .join('');
}

function updateInboxBadge(count) {
  const badge = document.getElementById('inboxBadge');
  if (!badge) return;
  badge.textContent = count > 0 ? count : '';
  badge.style.display = count > 0 ? 'inline-block' : 'none';
}

async function approveInboxItem(id) {
  try {
    const result = await requestJson(`${API_BASE}/api/inbox/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    if (!result.ok) return alert(result.error || '审批失败');
    loadInbox();
    loadTodos();
  } catch (error) {
    alert('请求失败: ' + error.message);
  }
}

async function rejectInboxItem(id) {
  const reason = prompt('拒绝原因（可选）：');
  if (reason === null) return;
  try {
    const result = await requestJson(`${API_BASE}/api/inbox/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: reason || '' })
    });
    if (result.ok) loadInbox();
    else alert(result.error || '操作失败');
  } catch (error) {
    alert('请求失败: ' + error.message);
  }
}

function editInboxItem(id) {
  const item = [...document.querySelectorAll('.inbox-item')].find((candidate) => candidate.dataset.id === id);
  if (!item) return;
  const title = item.querySelector('.inbox-title').textContent;
  const description = item.querySelector('.inbox-desc').textContent;
  const form = document.createElement('div');
  form.className = 'inbox-edit-form';
  form.dataset.inboxId = id;
  form.innerHTML = `
    <input class="inbox-edit-title" value="${escapeHtml(title)}" placeholder="任务标题" aria-label="任务标题">
    <textarea class="inbox-edit-desc" placeholder="任务描述" aria-label="任务描述">${escapeHtml(description)}</textarea>
    <div class="inbox-edit-row">
      <input class="inbox-edit-assignee" placeholder="负责人" aria-label="负责人">
      <input class="inbox-edit-deadline" type="date" aria-label="截止日期">
      <select class="inbox-edit-pri" aria-label="优先级">
        <option value="medium">中</option>
        <option value="high">高</option>
        <option value="low">低</option>
      </select>
    </div>
    <div class="inbox-actions">
      <button class="neon-btn xs" data-inbox-action="submit" data-inbox-id="${escapeHtml(id)}">确认提交</button>
      <button class="neon-btn xs ghost" data-inbox-action="cancel">取消</button>
    </div>`;
  item.replaceWith(form);
  form.querySelector('.inbox-edit-title')?.focus();
}

async function submitEditInbox(id) {
  const form = [...document.querySelectorAll('.inbox-edit-form')].find((candidate) => candidate.dataset.inboxId === id);
  if (!form) return;
  const title = form.querySelector('.inbox-edit-title')?.value?.trim();
  if (!title) return alert('标题不能为空');
  const body = {
    title,
    description: form.querySelector('.inbox-edit-desc')?.value || '',
    assignee: form.querySelector('.inbox-edit-assignee')?.value || '',
    deadline: form.querySelector('.inbox-edit-deadline')?.value || '',
    priority: form.querySelector('.inbox-edit-pri')?.value || 'medium'
  };
  try {
    const result = await requestJson(`${API_BASE}/api/inbox/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!result.ok) return alert(result.error || '提交失败');
    loadInbox();
    loadTodos();
  } catch (error) {
    alert('请求失败: ' + error.message);
  }
}

async function loadChannels() {
  try {
    const result = await requestJson(`${API_BASE}/api/channels`);
    renderChannels(result.channels || []);
  } catch (error) {
    console.error('loadChannels error:', error);
    const container = document.getElementById('channelList');
    if (container) {
      container.innerHTML =
        '<div class="file-empty" role="alert">渠道状态加载失败。<button class="ghost-btn sm" data-channel-action="refresh">重试</button></div>';
    }
  }
}

function renderChannels(channels) {
  const container = document.getElementById('channelList');
  if (!container) return;
  if (!channels.length) {
    container.innerHTML = '<div class="file-empty">暂无可用渠道。</div>';
    return;
  }
  container.innerHTML = channels
    .map(
      (channel) => `
        <div class="channel-card ${channel.running ? 'running' : ''}">
          <div class="channel-info">
            <span class="channel-name">${escapeHtml(channel.name)}</span>
            <span class="channel-mode">${escapeHtml(channel.mode || '-')}</span>
            <span class="channel-status ${channel.configured ? 'ok' : 'warn'}">${channel.configured ? '已配置' : '未配置'}</span>
            ${channel.running ? '<span class="channel-running">运行中</span>' : ''}
          </div>
          ${channel.id === 'feishu' ? '<button class="neon-btn xs" data-channel-action="configure-feishu">配置</button>' : ''}
        </div>`
    )
    .join('');
}

async function openFeishuConfig() {
  try {
    closeFeishuConfig();
    const result = await requestJson(`${API_BASE}/api/channels/feishu/config`);
    const html = `
      <dialog class="modal-overlay" data-feishu-modal aria-labelledby="feishuConfigTitle">
        <div class="modal-box feishu-config-modal">
          <h3 id="feishuConfigTitle">飞书渠道配置</h3>
          <div class="form-row"><label for="feishuAppId">App ID</label><input id="feishuAppId" value="${escapeHtml(result.appId || '')}" placeholder="cli_xxxxxxxxx" autofocus></div>
          <div class="form-row"><label for="feishuAppSecret">App Secret ${result.hasAppSecret ? '(已设置)' : ''}</label><input id="feishuAppSecret" type="password" autocomplete="new-password" placeholder="${result.hasAppSecret ? '已配置（留空不修改）' : '输入 App Secret'}"></div>
          <div class="form-row"><label for="feishuVerifyToken">Verification Token ${result.hasVerifyToken ? '(已设置)' : ''}</label><input id="feishuVerifyToken" type="password" autocomplete="new-password" placeholder="${result.hasVerifyToken ? '已配置（留空不修改）' : '输入 Verification Token'}"></div>
          <div class="form-row"><label for="feishuEncryptKey">Encrypt Key ${result.hasEncryptKey ? '(已设置)' : ''}</label><input id="feishuEncryptKey" type="password" autocomplete="new-password" placeholder="${result.hasEncryptKey ? '已配置（留空不修改）' : '输入 Encrypt Key（可选）'}"></div>
          <div class="form-row"><label for="feishuMode">接入模式</label><select id="feishuMode"><option value="webhook" ${result.mode === 'webhook' ? 'selected' : ''}>Webhook</option><option value="longpoll" ${result.mode === 'longpoll' ? 'selected' : ''}>长连接</option></select></div>
          <div class="modal-actions"><button class="neon-btn sm" data-channel-action="save-feishu">保存</button><button class="neon-btn sm ghost" data-channel-action="close-feishu">取消</button></div>
        </div>
      </dialog>`;
    document.body.insertAdjacentHTML('beforeend', html);
    const modal = document.querySelector('[data-feishu-modal]');
    modal.addEventListener('close', () => modal.remove(), { once: true });
    modal.addEventListener('click', (event) => {
      if (event.target === modal) closeFeishuConfig();
    });
    modal.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeFeishuConfig();
      }
    });
    modal.showModal();
  } catch (error) {
    alert('加载配置失败: ' + error.message);
  }
}

function closeFeishuConfig() {
  const modal = document.querySelector('[data-feishu-modal]');
  if (!modal) return;
  if (modal.open && typeof modal.close === 'function') modal.close();
  else modal.remove();
}

async function saveFeishuConfigFromForm() {
  const body = {
    appId: document.getElementById('feishuAppId')?.value?.trim() || undefined,
    mode: document.getElementById('feishuMode')?.value || 'webhook',
    enabled: true
  };
  const secrets = {
    appSecret: document.getElementById('feishuAppSecret')?.value?.trim(),
    verificationToken: document.getElementById('feishuVerifyToken')?.value?.trim(),
    encryptKey: document.getElementById('feishuEncryptKey')?.value?.trim()
  };
  for (const [key, value] of Object.entries(secrets)) {
    if (value) body[key] = value;
  }
  try {
    await requestJson(`${API_BASE}/api/channels/feishu/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    await requestJson(`${API_BASE}/api/channels/feishu/restart`, { method: 'POST' });
    closeFeishuConfig();
    loadChannels();
    alert('飞书配置已保存并重启');
  } catch (error) {
    alert('保存失败: ' + error.message);
  }
}

async function loadInboxSettings() {
  try {
    const result = await requestJson(`${API_BASE}/api/inbox/settings`);
    const select = document.getElementById('inboxModeSelect');
    if (select) select.value = result.mode || 'confirm';
  } catch (error) {
    console.error('loadInboxSettings error:', error);
  }
}

async function setInboxMode(mode) {
  try {
    await requestJson(`${API_BASE}/api/inbox/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode })
    });
  } catch (error) {
    console.error('setInboxMode error:', error);
  }
}

function createInboxPoller(refresh, options = {}) {
  const setTimeoutFn = options.setTimeoutFn || setTimeout;
  const clearTimeoutFn = options.clearTimeoutFn || clearTimeout;
  const warn = options.warn || console.warn;
  const minDelay = options.minDelay || 5000;
  const maxDelay = options.maxDelay || 300000;
  const idleDelay = options.idleDelay || 30000;
  let pollDelay = options.initialDelay || 30000;
  let consecutiveErrors = 0;
  let successfulPolls = 0;
  let timer = null;
  let running = false;

  function schedule() {
    if (!running) return;
    timer = setTimeoutFn(run, pollDelay);
  }

  async function run() {
    try {
      const result = await refresh();
      const recoveredFromError = consecutiveErrors > 0;
      consecutiveErrors = 0;
      if (result?.hasPendingItems) {
        pollDelay = minDelay;
      } else {
        const idleBase = recoveredFromError || successfulPolls === 0 ? minDelay : Math.max(pollDelay, minDelay);
        pollDelay = Math.min(idleBase * 1.5, idleDelay);
      }
      successfulPolls += 1;
    } catch {
      consecutiveErrors += 1;
      pollDelay = Math.min(pollDelay * 2, maxDelay);
      warn(`Inbox poll failed (${consecutiveErrors}x), retrying in ${pollDelay}ms`);
    }
    schedule();
  }

  return {
    start() {
      if (running) return;
      running = true;
      schedule();
    },
    stop() {
      running = false;
      if (timer !== null) clearTimeoutFn(timer);
      timer = null;
    },
    getState() {
      return { pollDelay, consecutiveErrors, running };
    }
  };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { createInboxPoller };

if (typeof document !== 'undefined') {
  const inboxPoller = createInboxPoller(() => refreshInbox({ preserveEditing: true }));
  document.addEventListener('click', (event) => {
    const action = event.target?.closest?.('[data-inbox-action], [data-channel-action]');
    if (!action) return;
    const inboxAction = action.dataset.inboxAction;
    const id = action.dataset.inboxId;
    if (inboxAction === 'approve') approveInboxItem(id);
    else if (inboxAction === 'edit') editInboxItem(id);
    else if (inboxAction === 'reject') rejectInboxItem(id);
    else if (inboxAction === 'submit') submitEditInbox(id);
    else if (inboxAction === 'cancel') loadInbox();
    else if (inboxAction === 'refresh') loadInbox();
    else if (action.dataset.channelAction === 'configure-feishu') openFeishuConfig();
    else if (action.dataset.channelAction === 'save-feishu') saveFeishuConfigFromForm();
    else if (action.dataset.channelAction === 'close-feishu') closeFeishuConfig();
    else if (action.dataset.channelAction === 'refresh') loadChannels();
  });
  document.addEventListener('change', (event) => {
    if (event.target.id === 'inboxModeSelect') setInboxMode(event.target.value);
  });
  document.addEventListener('DOMContentLoaded', () => {
    loadInbox();
    inboxPoller.start();
    loadChannels();
    loadInboxSettings();
  });
}
