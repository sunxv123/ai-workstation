/* ============================================
   LogoLoop 无限循环跑带（React Bits · 原生 JS 版）
   平滑速度缓动、无缝循环、hover 暂停、边缘淡出
   用于应用图标无限滚动流
   ============================================ */
(function initLogoLoop() {
  const CONFIG = { SMOOTH_TAU: 0.25, MIN_COPIES: 2, COPY_HEADROOM: 2 };

  function buildTrack(opts) {
    const opt = Object.assign(
      {
        items: [], // 图标项数组 {id, label, icon(html)}
        speed: 80, // 像素/秒
        direction: 'left', // left | right
        logoHeight: 34,
        gap: 28,
        pauseOnHover: true,
        hoverSpeed: 0, // 0 = hover 暂停
        fadeOut: true,
        className: ''
      },
      opts
    );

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
      if (state.lastTime === null) {
        state.lastTime = timestamp;
        return;
      }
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
      root.addEventListener('mouseenter', () => {
        state.isHovered = true;
      });
      root.addEventListener('mouseleave', () => {
        state.isHovered = false;
      });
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
