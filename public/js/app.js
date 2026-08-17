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
  let gx = window.innerWidth / 2,
    gy = window.innerHeight / 3;
  let tx = gx,
    ty = gy;
  window.addEventListener('mousemove', (e) => {
    tx = e.clientX;
    ty = e.clientY;
  });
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
  const count = Math.floor((window.innerWidth * window.innerHeight) / 6500);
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
    opacity: 1,
    y: 0,
    duration: 0.35,
    stagger: 0.05,
    ease: 'back.out(1.6)'
  })
    .to('.boot-sub', { opacity: 1, y: 0, duration: 0.3 }, '-=0.15')
    .to('.boot-veil', { opacity: 0, duration: 0.35, ease: 'power2.inOut' }, '+=0.15')
    .set('.boot-veil', { display: 'none' })
    .from(
      ['.marquee', '.cockpit', '.stage', '.statusbar', '.disk-strip'],
      {
        opacity: 0,
        y: 14,
        duration: 0.4,
        stagger: 0.05
      },
      '-=0.1'
    );
})();

/* ---------- 动态光晕跟随光标（GSAP 快速 setter，延时平滑） ---------- */
(function cursorGlow() {
  const el = document.getElementById('cursorGlow');
  if (!el || typeof gsap === 'undefined') return;
  const setX = gsap.quickSetter(el, 'x', 'px');
  const setY = gsap.quickSetter(el, 'y', 'px');
  let tx = window.innerWidth / 2,
    ty = window.innerHeight / 3;
  let cx = tx,
    cy = ty;
  let raf = null,
    started = false;
  function step() {
    // 柔性质点跟随：始终向目标移动剩余距离的 12%
    cx += (tx - cx) * 0.12;
    cy += (ty - cy) * 0.12;
    setX(cx);
    setY(cy);
    const settled = Math.abs(tx - cx) < 1 && Math.abs(ty - cy) < 1;
    if (!started && settled) {
      cancelAnimationFrame(raf);
      raf = null;
      return;
    }
    raf = requestAnimationFrame(step);
  }
  window.addEventListener(
    'mousemove',
    (e) => {
      tx = e.clientX;
      ty = e.clientY;
      if (!started) {
        started = true;
        cx = tx;
        cy = ty; // 首次直接落位，避免从角落甩过来
        el.classList.add('on');
        raf = requestAnimationFrame(step);
      }
    },
    { passive: true }
  );
  window.addEventListener('mouseleave', () => {
    el.classList.remove('on');
    started = false;
  });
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
  const weekday = ['日', '一', '二', '三', '四', '五', '六'][now.getDay()];
  const g = document.getElementById('greeting');
  if (g) g.textContent = `${greet}，老板`;
  const clock = document.getElementById('clock');
  if (clock)
    clock.textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const date = document.getElementById('date');
  if (date) date.textContent = `${now.getMonth() + 1}月${now.getDate()}日 周${weekday}`;
  setTimeout(updateGreeting, 30000);
}
const API_BASE = 'http://localhost:1999';
const API = {
  apps: () => fetch(`${API_BASE}/api/apps`).then((r) => r.json()),
  launch: (name) =>
    fetch(`${API_BASE}/api/launch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    }).then((r) => r.json()),
  stock: () => fetch(`${API_BASE}/api/stock`).then((r) => r.json()),
  news: () => fetch(`${API_BASE}/api/news`).then((r) => r.json()),
  knowledge: () => fetch(`${API_BASE}/api/knowledge`).then((r) => r.json()),
  suggestions: () => fetch(`${API_BASE}/api/suggestions`).then((r) => r.json()),
  approveSuggestion: (id) =>
    fetch(`${API_BASE}/api/suggestions/${id}/approve`, { method: 'POST' }).then((r) => r.json()),
  scan: () => fetch(`${API_BASE}/api/scan`, { method: 'POST' }).then((r) => r.json()),
  saveWatchlist: (codes) =>
    fetch(`${API_BASE}/api/watchlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ codes })
    }).then((r) => r.json()),
  chatConfig: () => fetch(`${API_BASE}/api/chat/config`).then((r) => r.json()),
  saveChatConfig: (payload) =>
    fetch(`${API_BASE}/api/chat/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then((r) => r.json()),
  chatModels: (providerId) =>
    fetch(`${API_BASE}/api/chat/models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId })
    }).then((r) => r.json()),
  canvasAuthStatus: () => fetch(`${API_BASE}/api/canvas-auth`).then((r) => r.json()),
  saveCanvasAuth: (payload) =>
    fetch(`${API_BASE}/api/canvas-auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then((r) => r.json())
};

let appData = { apps: [], habits: [] };
let newsData = [];

/* ---------- 应用启动器（LineSidebar 竖列） ---------- */
function getAppIcon(name) {
  const map = {
    微信: '💬',
    WeChat: '💬',
    AutoCAD: '📐',
    CAD: '📐',
    EPLAN: '⚡',
    eplan: '⚡',
    Photoshop: '🎨',
    剪映: '🎬',
    剪映专业版: '🎬',
    Edge: '🌐',
    Claude: '🧩',
    Kimi: '🔎',
    Excel: '📊',
    Word: '📄',
    WPS: '📄',
    Python: '🐍',
    Docker: '🐳',
    GitHub: '🐙',
    百度网盘: '☁️',
    夸克: '🚀',
    EV录屏: '📹',
    Ollama: '🧠',
    'Visual Studio Code': '💻',
    'VS Code': '💻',
    东方财富: '📈',
    同花顺: '📈',
    pdfFactory: '📃',
    'WPS Office': '📃',
    文件管理器: '🗂',
    'CC Switch': '🎛',
    Steam: '🎮'
  };
  for (const k in map) if (name.includes(k)) return map[k];
  return '📦';
}

function appIconHtml(app) {
  // 真实图标优先（走 API 服务 1999），缺失回退 emoji
  if (app.icon)
    return `<img class="app-img" src="${API_BASE}/icons/${app.icon.split('/').pop()}" alt="" loading="lazy" onerror="this.style.display='none'">`;
  return getAppIcon(app.name);
}

let appSidebar = null;

function renderApps() {
  const wrap = document.getElementById('appGrid');
  if (!wrap) return;
  const list = appData.apps;
  // 排序：习惯次数高的在前
  const habitMap = {};
  (appData.habits || []).forEach((h) => (habitMap[h.name] = h.count));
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
        ${habitMap[app.name] || 0 ? `<span class="line-sidebar__count">${habitMap[app.name]}</span>` : ''}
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
  const FALLOFF = (p) => p * p * (3 - 2 * p); // smooth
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
  const list = appData.apps.filter((a) => a.name.toLowerCase().includes(q.toLowerCase()));
  if (appSidebar) appSidebar.dispose();
  const habitMap = {};
  (appData.habits || []).forEach((h) => (habitMap[h.name] = h.count));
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
    const res = await fetch(`${API_BASE}/api/todos`).then((r) => r.json());
    renderTodos(res.todos || []);
    renderMiniTodos(res.todos || []);
    updateTodoGauge(res.todos || []);
  } catch {
    /* 静默 */
  }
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
    items = [], // [{title, subtitle, price, change, borderColor, gradient, onClick}]
    radius = 300,
    columns = 3,
    damping = 0.45,
    fadeOut = 0.6,
    ease = 'power3.out',
    onCardClick = null,
    hiddenItems = [], // 折叠的卡片（点"展开"后追加）
    onExpand = null
  } = opts;
  if (typeof gsap === 'undefined') return null;

  const root = document.createElement('div');
  root.className = 'chroma-grid';
  root.style.setProperty('--r', radius + 'px');
  root.style.setProperty('--cols', columns);
  container.appendChild(root);

  const pos = { x: 0, y: 0 };
  const setX = null,
    setY = null;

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
      card.style.setProperty('--mouse-x', e.clientX - rect.left + 'px');
      card.style.setProperty('--mouse-y', e.clientY - rect.top + 'px');
    });
    card.addEventListener('click', () => {
      if (item.onClick) item.onClick(item);
      else if (onCardClick) onCardClick(item);
    });
    return card;
  }

  // 显示卡片
  const cardsEl = [];
  items.forEach((item) => {
    const c = makeCard(item);
    root.appendChild(c);
    cardsEl.push(c);
  });

  // 折叠卡片（隐藏）
  const hiddenEl = [];
  if (hiddenItems.length) {
    hiddenItems.forEach((item) => {
      const c = makeCard(item);
      c.classList.add('chroma-hidden');
      root.appendChild(c);
      hiddenEl.push(c);
    });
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
      hiddenEl.forEach((c) => c.classList.toggle('chroma-hidden', !expanded));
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
  if (window.__stockChromaGrid) {
    window.__stockChromaGrid.dispose();
    window.__stockChromaGrid = null;
  }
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
  list.innerHTML =
    shown.map(renderRow).join('') +
    (hidden.length
      ? `<div class="stock-more" onclick="this.nextElementSibling.classList.toggle('hidden');this.textContent=this.textContent.includes('展开')?'收起 ▴':'展开其余 ${hidden.length} 只 ▾'"><span class="cg-more-text">展开其余 ${hidden.length} 只 ▾</span></div><div class="stock-rest hidden">${hidden.map(renderRow).join('')}</div>`
      : '');
}

/* ---------- 资讯跑马灯（logoloop 驱动） ---------- */
function renderTicker() {
  const mount = document.getElementById('tickerMount');
  if (!mount || typeof window.__createLogoLoop !== 'function') return;
  const items = (newsData || []).slice(0, 14);
  if (!items.length) {
    mount.innerHTML = '<span style="color:#5a6575;padding:0 12px;font-size:12px;">暂无资讯</span>';
    return;
  }
  const loop = window.__createLogoLoop({
    items: items.map((n) => ({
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
    if (!r.ok) {
      toast('关闭失败：' + r.status, 'error');
      return;
    }
    toast('已关闭，正在退出…');
    setTimeout(() => window.close(), 1200);
  } catch (e) {
    // 服务已先行退出导致请求失败 → 直接关窗
    setTimeout(() => window.close(), 200);
  }
}
function closeWatchlist() {
  document.getElementById('watchlistModal').classList.remove('show');
}
async function saveWatchlist() {
  const raw = document.getElementById('watchlistInput').value;
  const codes = raw
    .split(/[,，\s]+/)
    .map((s) => s.trim())
    .filter((s) => /^\d{6}$/.test(s));
  if (!codes.length) {
    toast('请输入 6 位股票代码', 'error');
    return;
  }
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
    const res = await fetch(`${API_BASE}/api/workflows`).then((r) => r.json());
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
  list.innerHTML = workflows
    .map((w) => {
      // 「新建项目」流程运行前需输入项目名 → 打开弹窗
      const runAction =
        w.id === 'tab-new-project'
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
    })
    .join('');
}

async function runWorkflow(tabId) {
  try {
    const r = await fetch(`${API_BASE}/api/workflows/${tabId}/run`, { method: 'POST' }).then((r) => r.json());
    toast(r.ok ? '工作流已触发，正在启动…' : r.error || '运行失败', r.ok ? 'ok' : 'error');
  } catch {
    toast('运行失败', 'error');
  }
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
    const r = await fetch(`${API_BASE}/api/project/next`).then((r) => r.json());
    const tip = document.getElementById('projectNumTip');
    if (tip && r.number) tip.innerHTML = `下一个编号：<b>${r.number}</b>`;
  } catch {
    /* 静默 */
  }
}
function closeNewProject() {
  document.getElementById('newProjectModal').classList.remove('show');
}

async function confirmNewProject() {
  const input = document.getElementById('projectNameInput');
  const name = input.value.trim();
  if (!name) {
    toast('请输入项目名称', 'error');
    input.focus();
    return;
  }
  try {
    // 走工作流链路：触发「新建项目」流程并携带项目名
    const r = await fetch(`${API_BASE}/api/workflows/tab-new-project/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    }).then((r) => r.json());
    if (r.ok) {
      closeNewProject();
      input.value = '';
      toast(`项目「${name}」已创建`);
    } else {
      toast(r.error || '创建失败', 'error');
    }
  } catch {
    toast('创建失败', 'error');
  }
}

/* ---------- 今日待办 ---------- */
async function loadTodos() {
  try {
    const res = await fetch(`${API_BASE}/api/todos`).then((r) => r.json());
    renderTodos(res.todos || []);
    renderMiniTodos(res.todos || []);
    updateTodoGauge(res.todos || []);
  } catch {
    /* 静默 */
  }
}

/* 完整待办页 */
function renderTodos(todos) {
  const list = document.getElementById('todoList');
  if (!list) return;
  const open = todos.filter((t) => !t.done);
  const done = todos.filter((t) => t.done);
  document.getElementById('todoCount').textContent = open.length;
  const render = (t) => {
    const fromChannel = String(t.source || '').startsWith('channel:');
    const sourceClass = fromChannel ? 'channel' : t.source === 'auto' ? 'auto' : 'manual';
    const sourceLabel = fromChannel ? '渠道' : t.source === 'auto' ? '自动' : '手动';
    return `
      <div class="todo-item ${t.done ? 'done' : ''}">
        <div class="todo-check" onclick="toggleTodo('${t.id}')">✓</div>
        <span class="todo-text">${escapeHtml(t.text)}</span>
        <span class="todo-badges">${todoBadges(t)}</span>
        <span class="todo-src ${sourceClass}">${sourceLabel}</span>
        <button class="todo-del" onclick="deleteTodo('${t.id}')" title="删除">✕</button>
      </div>`;
  };
  list.innerHTML =
    [...open, ...done].map(render).join('') || '<div class="file-empty">暂无待办。可从建议自动生成，或手动新增。</div>';
}

/* 右栏迷你待办（今日待办） */
function renderMiniTodos(todos) {
  const list = document.getElementById('miniTodoList');
  if (!list) return;
  const open = todos.filter((t) => !t.done);
  const done = todos.filter((t) => t.done);
  const count = document.getElementById('miniTodoCount');
  if (count) count.textContent = open.length;
  const render = (t) => `
    <div class="todo-item ${t.done ? 'done' : ''}">
      <div class="todo-check" onclick="toggleTodo('${t.id}')">✓</div>
      <span class="todo-text">${escapeHtml(t.text)}</span>
      <span class="todo-badges">${todoBadges(t)}</span>
      <button class="todo-del" onclick="deleteTodo('${t.id}')" title="删除">✕</button>
    </div>`;
  list.innerHTML =
    [...open, ...done].map(render).join('') ||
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
  const pending = (data.suggestions || []).filter((s) => s.status === 'pending');
  document.getElementById('suggestCount').textContent = pending.length;
  if (!pending.length) {
    list.innerHTML = '<div class="suggest-empty">暂无新建议。系统会持续观察你的工作习惯。</div>';
    return;
  }
  list.innerHTML = pending
    .map(
      (s) => `
    <div class="suggest-item">
      <div class="reason">${s.reason}</div>
      <div class="actions">
        <button class="neon-btn sm" onclick="approveSuggestion('${s.id}')"><span class="hoverEffect"><div></div></span>采纳</button>
        <button class="ghost-btn" onclick="dismissSuggestion(this)">忽略</button>
      </div>
    </div>`
    )
    .join('');
}
async function approveSuggestion(id) {
  const r = await API.approveSuggestion(id);
  if (r.ok) {
    toast('已采纳并生成工作流');
    loadSuggestions();
  } else toast('操作失败', 'error');
}
function dismissSuggestion(btn) {
  btn.closest('.suggest-item').remove();
  document.getElementById('suggestCount').textContent = Math.max(
    0,
    parseInt(document.getElementById('suggestCount').textContent) - 1
  );
}

/* ---------- 语音输入 ---------- */
window.voiceInput = function () {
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
  rec.onerror = () => {
    btn.classList.remove('listening');
    toast('语音识别失败', 'error');
  };
  rec.onend = () => btn.classList.remove('listening');
  rec.start();
};

/* ---------- 工作流画布 ---------- */
function openWorkflow() {
  window.open('/admin', '_blank');
}

/* ---------- 驾驶舱仪表渲染 ---------- */

/* 待办进度环 */
function updateTodoGauge(todos) {
  const ring = document.getElementById('todoRing');
  const doneEl = document.getElementById('todoDoneNum');
  const totalEl = document.getElementById('todoTotalNum');
  const pctEl = document.getElementById('todoPct');
  if (!ring) return;
  const total = todos.length;
  const done = todos.filter((t) => t.done).length;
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
  el.innerHTML = top3
    .map((q) => {
      const cls = (q.changePct || 0) >= 0 ? 'up' : 'down';
      const sign = (q.changePct || 0) >= 0 ? '+' : '';
      return `<span class="stock-chip"><span class="sc-name">${q.name || q.code || '?'}</span><span class="sc-pct ${cls}">${sign}${(q.changePct || 0).toFixed(2)}%</span></span>`;
    })
    .join('');
}

/* 工作流仪表 */
function updateWorkflowGauge(workflows) {
  const num = document.getElementById('wfNum');
  const state = document.getElementById('wfState');
  if (!num || !state) return;
  num.textContent = workflows.length;
  const active = workflows.filter((w) => !w.disabled).length;
  state.textContent = active === workflows.length ? '全部在线' : `${active}/${workflows.length} 启用`;
}

/* 磁盘占用条 */
function renderDiskStrip(drives) {
  const bars = document.getElementById('diskBars');
  const total = document.getElementById('diskTotal');
  if (!bars || !drives.length) return;
  const items = drives.map((d) => {
    const used = d.size ? Math.round((1 - d.free / d.size) * 100) : 0;
    return { ...d, used };
  });
  bars.innerHTML = items
    .map(
      (d) => `
    <div class="ds-item ${d.used >= 90 ? 'crit' : d.used >= 75 ? 'full' : ''}" title="${d.name} · 已用 ${d.used}% · 剩 ${d.free}G">
      <span class="ds-name">${d.id.replace(':', '')}</span>
      <span class="ds-bar"><i style="width:${d.used}%"></i></span>
      <span class="ds-pct">${d.used}%</span>
    </div>`
    )
    .join('');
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
    } catch {
      return false;
    }
  };
  const [apiOk, nrOk] = await Promise.all([ping(`${API_BASE}/api/apps`, false), ping('http://localhost:1880/', true)]);
  if (apiDot) {
    apiDot.classList.toggle('ok', apiOk);
    apiDot.classList.toggle('bad', !apiOk);
    apiDot.setAttribute('data-title', apiOk ? 'API 服务 · 正常' : 'API 服务 · 异常');
  }
  if (nrDot) {
    nrDot.classList.toggle('ok', nrOk);
    nrDot.classList.toggle('bad', !nrOk);
    nrDot.setAttribute('data-title', nrOk ? 'Node-RED · 正常' : 'Node-RED · 离线');
  }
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
    t.style.cssText =
      'position:fixed;top:20px;left:50%;transform:translateX(-50%);padding:10px 22px;border-radius:10px;background:rgba(20,26,48,0.9);border:1px solid rgba(255,255,255,0.15);color:#e6e9f2;font-size:14px;z-index:200;backdrop-filter:blur(10px);box-shadow:0 8px 24px rgba(0,0,0,0.4);transition:opacity 0.3s;';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.style.borderColor = type === 'error' ? 'rgba(248,113,113,0.5)' : 'rgba(255,255,255,0.15)';
  t.style.opacity = '1';
  clearTimeout(t._timer);
  t._timer = setTimeout(() => {
    t.style.opacity = '0';
  }, 2600);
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
    ['.marquee', '.cockpit', '.stage', '.statusbar', '.disk-strip'].forEach((sel) => {
      document.querySelectorAll(sel).forEach((el) => {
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
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.querySelectorAll('.icon-btn').forEach((n) => n.classList.remove('active'));
  const v = document.getElementById('view-' + name);
  if (v) v.classList.add('active');
  const nav = document.querySelector(`.icon-btn[data-view="${name}"]`);
  if (nav) nav.classList.add('active');
  // 首次进入时加载数据
  if (name === 'files') {
    refreshDrives(true);
    loadRecentDirs();
  }
  if (name === 'todos') {
    loadTodos();
  }
  if (name === 'chat') {
    checkChatConfig(true);
  }
  // 3D 行星背景只属于屏保：离开屏保暂停渲染（GPU 3D 负载大幅下降）
  if (name === 'screensaver') {
    window.__earthBgResume?.();
    syncScreensaver();
  } else {
    window.__earthBgPause?.();
  }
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
      if (bar && homeRing.querySelector('.ring-bar'))
        bar.classList.toggle('done', homeRing.querySelector('.ring-bar').classList.contains('done'));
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
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '全局搜-快速启动器' })
    }).then((r) => r.json());
    toast(r.ok ? '已打开全局搜' : '打开失败', r.ok ? 'ok' : 'error');
  } catch {
    toast('打开失败', 'error');
  }
}

async function openFilePath(p) {
  try {
    const r = await fetch(`${API_BASE}/api/open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: p })
    }).then((r) => r.json());
    toast(r.ok ? '已打开' : '打开失败');
  } catch {
    toast('打开失败', 'error');
  }
}

/* ---------- 最近打开的文件夹（读 Windows Recent 记录） ---------- */
const RECENT_DIRS_MAX = 20;
let recentDirs = [];

async function loadRecentDirs() {
  try {
    const r = await fetch(`${API_BASE}/api/recent-dirs`).then((r) => r.json());
    recentDirs = (r.dirs || []).slice(0, RECENT_DIRS_MAX);
  } catch {
    recentDirs = [];
  }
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
  list.innerHTML = dirs
    .map(
      (d) => `
    <div class="recent-dir" data-path="${escapeHtml(d.path)}" title="双击在资源管理器打开 · ${escapeHtml(d.path)}">
      <span class="recent-dir-icon">📂</span>
      <span class="recent-dir-name">${escapeHtml(d.name || d.path.split(/[\\/]/).pop() || d.path)}</span>
      <span class="recent-dir-path">${escapeHtml(d.path)}</span>
    </div>`
    )
    .join('');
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
    if (el) {
      e.stopPropagation();
      openRecentDir(el.dataset.path);
    }
  });
}

async function openRecentDir(p) {
  try {
    const r = await fetch(`${API_BASE}/api/open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: p })
    }).then((r) => r.json());
    if (r.ok) toast(`已在资源管理器打开 ${p}`);
    else toast('打开失败', 'error');
  } catch {
    toast('打开失败', 'error');
  }
}

/* ============================================
   磁盘浏览（自动刷新）
   ============================================ */
const driveStack = [];

async function refreshDrives(showToast) {
  try {
    const res = await fetch(`${API_BASE}/api/drives`).then((r) => r.json());
    renderDrives(res.drives || []);
    renderDiskStrip(res.drives || []);
    if (showToast) toast('磁盘已刷新');
  } catch {
    /* 静默 */
  }
}

function renderDrives(drives) {
  const grid = document.getElementById('driveGrid');
  if (!grid) return;
  document.getElementById('driveStatus').textContent = `${drives.length} 个磁盘`;
  grid.innerHTML =
    drives
      .map((d) => {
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
      })
      .join('') || '<div class="file-empty">未检测到磁盘</div>';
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
    if (card) {
      e.stopPropagation();
      openDrive(card.dataset.path);
    }
  });
}

/* 双击：在系统资源管理器中打开磁盘 */
async function openDrive(p) {
  try {
    const r = await fetch(`${API_BASE}/api/open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: p })
    }).then((r) => r.json());
    if (r.ok) toast(`已在资源管理器打开 ${p}`);
    else toast('打开失败', 'error');
  } catch {
    toast('打开失败', 'error');
  }
}

async function browseDrive(p) {
  try {
    const res = await fetch(`${API_BASE}/api/drives/list?p=${encodeURIComponent(p)}`).then((r) => r.json());
    const entries = res.entries || [];
    driveStack.push(p);
    renderBreadcrumb();
    renderDriveEntries(p, entries);
  } catch {
    toast('无法打开', 'error');
  }
}

function renderBreadcrumb() {
  const bc = document.getElementById('driveBreadcrumb');
  if (!bc) return;
  bc.innerHTML =
    '<a onclick="driveStack=[];renderBreadcrumb();refreshDrives()">磁盘</a>' +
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
  if (!entries.length) {
    box.innerHTML = '<div class="file-empty">空目录</div>';
    return;
  }
  box.innerHTML = entries
    .map(
      (e) => `
    <div class="drive-entry" onclick="openDriveEntry('${(e.path || '').replace(/'/g, "\\'")}', ${e.isDir})">
      <span class="de-icon">${e.isDir ? '📁' : '📄'}</span>
      <span class="de-name">${e.name}</span>
      <span class="de-size">${e.isDir ? '' : formatSize(e.size)}</span>
    </div>`
    )
    .join('');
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
function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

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
    if (repeat.value === 'weekly')
      payload.repeatConfig = { weekday: Number(document.getElementById('todoWeekday').value) };
    else if (repeat.value === 'monthly')
      payload.repeatConfig = { dayOfMonth: Number(document.getElementById('todoDayOfMonth').value) };
    else if (repeat.value === 'yearly')
      payload.repeatConfig = {
        monthDay: {
          month: Number(document.getElementById('todoMonth').value),
          day: Number(document.getElementById('todoDayOfYear').value)
        }
      };
  } else {
    const due = document.getElementById('todoDue');
    if (due && due.value) payload.nextDue = due.value;
  }
  try {
    await fetch(`${API_BASE}/api/todos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then((r) => r.json());
    loadTodos();
    toast('已添加待办');
  } catch {
    toast('添加失败', 'error');
  }
}

function onRepeatChange() {
  const rep = document.getElementById('todoRepeat').value;
  document.querySelectorAll('.repeat-opt').forEach((el) => {
    el.hidden = el.dataset.repeat !== rep;
  });
}

async function toggleTodo(id) {
  try {
    await fetch(`${API_BASE}/api/todos/${id}/toggle`, { method: 'POST' }).then((r) => r.json());
    loadTodos();
  } catch {
    /* The next refresh will reconcile a failed toggle. */
  }
}

async function deleteTodo(id) {
  try {
    await fetch(`${API_BASE}/api/todos/${id}`, { method: 'DELETE' });
    loadTodos();
  } catch {
    /* The next refresh will reconcile a failed deletion. */
  }
}

async function generateTodos() {
  try {
    const r = await fetch(`${API_BASE}/api/todos/generate`, { method: 'POST' }).then((r) => r.json());
    loadTodos();
    toast(r.added ? `已从建议生成 ${r.added} 条待办` : '没有新的建议可生成');
  } catch {
    toast('生成失败', 'error');
  }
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
  } catch {
    /* 静默 */
  }
}

function renderChatSelects() {
  const pSel = document.getElementById('chatProvider');
  const mSel = document.getElementById('chatModel');
  if (!pSel || !mSel) return;
  pSel.innerHTML =
    chatMeta.providers
      .map(
        (p) =>
          `<option value="${p.id}" ${p.id === chatMeta.currentProvider ? 'selected' : ''}>${escapeHtml(p.label)}</option>`
      )
      .join('') || '<option value="claude">Claude</option>';
  renderModelOptions();
}

function renderModelOptions() {
  const mSel = document.getElementById('chatModel');
  if (!mSel) return;
  const provider = chatMeta.providers.find((p) => p.id === chatMeta.currentProvider);
  const models = provider?.models || [];
  mSel.innerHTML =
    models
      .map(
        (m) =>
          `<option value="${m.id}" ${m.id === chatMeta.currentModel ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
      )
      .join('') + '<option value="__custom__">自定义模型…</option>';
}

async function onProviderChange(providerId) {
  chatMeta.currentProvider = providerId;
  const p = chatMeta.providers.find((x) => x.id === providerId);
  chatMeta.currentModel = p?.models?.[0]?.id || '';
  renderModelOptions();
  await API.saveChatConfig({ currentProvider: providerId, currentModel: chatMeta.currentModel });
  checkChatConfig();
  toast('已切换供应商');
}

async function onModelChange(modelId) {
  if (modelId === '__custom__') {
    const custom = window.prompt('输入自定义模型名（如 Ollama 拉取的模型）：', '');
    if (!custom || !custom.trim()) {
      renderModelOptions();
      return;
    }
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

/* ---------- 画布密码（/admin 访问控制，保存后立即生效） ---------- */
async function openCanvasAuth() {
  document.getElementById('canvasAuthModal').classList.add('show');
  const statusEl = document.getElementById('canvasAuthStatus');
  const userInput = document.getElementById('canvasAuthUser');
  document.getElementById('canvasAuthPass').value = '';
  try {
    const st = await API.canvasAuthStatus();
    if (st.enabled && st.source === 'file') {
      statusEl.textContent = `已开启（界面设置），当前用户名：${st.username}`;
      userInput.value = st.username;
    } else if (st.enabled && st.source === 'env') {
      statusEl.textContent = `已开启（来自 .env 配置），当前用户名：${st.username}。在此保存新密码后将以此为准`;
      userInput.value = st.username;
    } else {
      statusEl.textContent = '未开启：画布无需密码（服务仅本机可访问）';
      userInput.value = 'admin';
    }
  } catch {
    statusEl.textContent = '状态查询失败，请确认 API 服务已启动';
  }
}
function closeCanvasAuth() {
  document.getElementById('canvasAuthModal').classList.remove('show');
}
async function saveCanvasAuth() {
  const username = document.getElementById('canvasAuthUser').value.trim() || 'admin';
  const password = document.getElementById('canvasAuthPass').value;
  if (!password) {
    toast('请输入新密码；想去掉密码请点「取消密码」', 'error');
    return;
  }
  if (password.length < 6) {
    toast('密码至少 6 位', 'error');
    return;
  }
  const r = await API.saveCanvasAuth({ username, password });
  if (r.ok) {
    toast('画布密码已更新，立即生效');
    closeCanvasAuth();
  } else {
    toast('保存失败：' + (r.error || '未知错误'), 'error');
  }
}
async function disableCanvasAuth() {
  if (!confirm('确定取消画布密码？取消后打开画布不再需要登录（仍仅本机可访问）')) return;
  const r = await API.saveCanvasAuth({ password: '' });
  if (r.ok) {
    toast(r.enabled ? '已清除界面密码，但 .env 中仍配置了密码，继续生效' : '画布密码已取消');
    closeCanvasAuth();
  } else {
    toast('操作失败', 'error');
  }
}

function renderSettingsList() {
  const list = document.getElementById('settingsProviderList');
  if (!list) return;
  list.innerHTML = chatMeta.providers
    .map(
      (p) => `
    <div class="settings-item" data-provider="${p.id}">
      <div class="settings-label">${escapeHtml(p.label)}
        <button class="ghost-btn sm model-pull" data-pull="${p.id}" onclick="pullModels('${p.id}')">🔄 拉取模型</button>
      </div>
      <input type="password" class="settings-key" data-key="${p.id}" placeholder="API Key（留空则不修改）" autocomplete="off">
      <div class="settings-models">
        <select class="chat-select settings-model" data-model="${p.id}">
          ${p.models.map((m) => `<option value="${m.id}" ${m.id === chatMeta.currentModel && p.id === chatMeta.currentProvider ? 'selected' : ''}>${escapeHtml(m.label)}</option>`).join('')}
          <option value="__custom__">自定义…</option>
        </select>
        <span class="pull-result" data-result="${p.id}"></span>
      </div>
    </div>`
    )
    .join('');
}

async function pullModels(providerId) {
  const btn = document.querySelector(`[data-pull="${providerId}"]`);
  const res = document.querySelector(`[data-result="${providerId}"]`);
  if (btn) {
    btn.disabled = true;
    btn.textContent = '拉取中…';
  }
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
    for (const m of r.models)
      if (!seen.has(m.id)) {
        seen.add(m.id);
        merged.push(m);
      }
    for (const m of chatMeta.providers.find((x) => x.id === providerId)?.models || []) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        merged.push(m);
      }
    }
    const prov = chatMeta.providers.find((x) => x.id === providerId);
    if (prov) prov.models = merged;
    const sel = document.querySelector(`.settings-model[data-model="${providerId}"]`);
    if (sel)
      sel.innerHTML =
        merged.map((m) => `<option value="${m.id}">${escapeHtml(m.label)}</option>`).join('') +
        '<option value="__custom__">自定义…</option>';
    renderChatSelects();
    await API.saveChatConfig({ providerId, models: merged });
    if (res) res.textContent = `已拉取 ${r.models.length} 个模型`;
    toast(`已拉取 ${r.models.length} 个模型`);
  } catch (e) {
    if (res) res.textContent = '拉取失败，已用内置列表';
    toast('拉取失败', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '🔄 拉取模型';
    }
  }
}

async function saveChatSettings() {
  const updates = [];
  document.querySelectorAll('.settings-item').forEach((item) => {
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
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: chatCtx.slice(-10),
        providerId: chatMeta.currentProvider,
        model: chatMeta.currentModel
      })
    }).then((r) => r.json());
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
