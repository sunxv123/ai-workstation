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
