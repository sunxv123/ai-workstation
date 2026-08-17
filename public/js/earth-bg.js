/* ==========================================
   NASA-Punk Earth · 全屏 3D 行星背景
   1:1 复刻自 NASA-Punk Observatory (scripts/planets/earth.js)
   仅改交互层：PointerEvent 绑定 #earthBg 容器，滚轮缩放
   ========================================== */
(function nasaEarthBG() {
  const container = document.getElementById('earthBg');
  if (!container || typeof THREE === 'undefined' || typeof SimplexNoise === 'undefined') return;

  // ============ Three.js 场景 ============
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 1000);

  const INITIAL_ZOOM = 25;
  camera.position.z = INITIAL_ZOOM;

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
    const landPos = [];
    const landColors = [];
    const noiseGen = new SimplexNoise('seed-terra-firma-v2');

    const colLandBase = new THREE.Color('#3e6b48');
    const colLandHigh = new THREE.Color('#9abf8a');
    const colPeak = new THREE.Color('#ffffff');

    for (let i = 0; i < landParticles; i++) {
      const rBase = 5.0;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);

      const x = rBase * Math.sin(phi) * Math.cos(theta);
      const y = rBase * Math.sin(phi) * Math.sin(theta);
      const z = rBase * Math.cos(phi);

      let n = 0;
      n += noiseGen.noise3D(x * 0.15, y * 0.15, z * 0.15) * 1.2;
      n += noiseGen.noise3D(x * 0.6, y * 0.6, z * 0.6) * 0.25;

      if (n > 0.1) {
        const h = (n - 0.1) * 1.2;
        const reliefScale = 0.06;
        const rMod = rBase + Math.max(0, h) * reliefScale;
        const scale = rMod / rBase;
        landPos.push(x * scale, y * scale, z * scale);

        const c = new THREE.Color();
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
      size: 0.045,
      vertexColors: true,
      transparent: true,
      opacity: 0.9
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
    const cloudPos = [];
    const cloudGen = new SimplexNoise('cloud-layer-v3');

    for (let i = 0; i < cloudParticles; i++) {
      const r = 5 + 0.2 + Math.random() * 0.1;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const x = r * Math.sin(phi) * Math.cos(theta);
      const y = r * Math.sin(phi) * Math.sin(theta);
      const z = r * Math.cos(phi);

      let n = cloudGen.noise3D(x * 0.15, y * 0.1, z * 0.15);
      n += 0.4 * cloudGen.noise3D(x * 0.8, y * 0.8, z * 0.8);

      if (n > 0.3) cloudPos.push(x, y, z);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(cloudPos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.06,
      transparent: true,
      opacity: 0.35
    });
    cloudGroup.add(new THREE.Points(geo, mat));
  }
  createClouds();

  // ============ C. LEO 卫星群（4 条轨道） ============
  const leoSats = [];

  function createLEOSatellites() {
    const colors = [0xffffff, 0xe06236, 0x7da5c6, 0xffffff];
    const radii = [6.0, 6.5, 5.8, 7.0];
    const speeds = [0.005, -0.003, 0.006, 0.002];
    const inclinations = [0, Math.PI / 2, Math.PI / 4, -Math.PI / 6];

    for (let i = 0; i < 4; i++) {
      const orbitContainer = new THREE.Group();
      orbitContainer.rotation.z = inclinations[i];
      leoGroup.add(orbitContainer);

      const curve = new THREE.EllipseCurve(0, 0, radii[i], radii[i], 0, 2 * Math.PI, false, 0);
      const geometry = new THREE.BufferGeometry().setFromPoints(curve.getPoints(64));
      const line = new THREE.Line(
        geometry,
        new THREE.LineDashedMaterial({
          color: colors[i],
          opacity: 0.15,
          transparent: true,
          dashSize: 0.3,
          gapSize: 0.3
        })
      );
      line.computeLineDistances();
      line.rotation.x = Math.PI / 2;
      orbitContainer.add(line);

      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.05, 0.05),
        new THREE.MeshBasicMaterial({ color: colors[i] })
      );
      orbitContainer.add(mesh);
      leoSats.push({ mesh, radius: radii[i], speed: speeds[i], angle: Math.random() * Math.PI * 2 });
    }
  }
  createLEOSatellites();

  // ============ D. 月球（1200 粒子） ============
  const moonBodyGroup = new THREE.Group();
  moonSystemGroup.add(moonBodyGroup);
  let moonAngle = 0;
  const moonRadius = 8.5;

  function createMoon() {
    const curve = new THREE.EllipseCurve(0, 0, moonRadius, moonRadius, 0, 2 * Math.PI, false, 0);
    const geometry = new THREE.BufferGeometry().setFromPoints(curve.getPoints(128));
    const orbitLine = new THREE.Line(
      geometry,
      new THREE.LineDashedMaterial({
        color: 0xaaaaaa,
        opacity: 0.08,
        transparent: true,
        dashSize: 0.5,
        gapSize: 0.5
      })
    );
    orbitLine.computeLineDistances();
    orbitLine.rotation.x = Math.PI / 2;
    moonSystemGroup.add(orbitLine);

    const moonParticles = 1200;
    const mPos = [];
    const mColors = [];
    const moonGen = new SimplexNoise('luna-v2-refined');

    const colMaria = new THREE.Color('#1f242b');
    const colHigh = new THREE.Color('#e6e8eb');
    const colRegolith = new THREE.Color('#7a7e85');

    for (let i = 0; i < moonParticles; i++) {
      const r = 0.8;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const x = r * Math.sin(phi) * Math.cos(theta);
      const y = r * Math.sin(phi) * Math.sin(theta);
      const z = r * Math.cos(phi);
      mPos.push(x, y, z);

      const n = moonGen.noise3D(x * 2.5, y * 2.5, z * 2.5);
      const nDetail = moonGen.noise3D(x * 6.0, y * 6.0, z * 6.0) * 0.3;
      const val = (n + nDetail + 1) / 2;
      const c = new THREE.Color();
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
    const moonPoints = new THREE.Points(
      moonGeo,
      new THREE.PointsMaterial({
        size: 0.045,
        vertexColors: true,
        transparent: true,
        opacity: 1.0
      })
    );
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
    try {
      container.setPointerCapture(e.pointerId);
    } catch (err) {
      /* Pointer capture is optional. */
    }
  });

  container.addEventListener('pointermove', (e) => {
    if (!State.isDragging) return;
    const dx = e.clientX - State.prev.x;
    const dy = e.clientY - State.prev.y;
    State.targetRotationY += dx * 0.005;
    State.targetRotationX += dy * 0.005;
    State.prev = { x: e.clientX, y: e.clientY };
  });

  container.addEventListener('pointerup', () => {
    State.isDragging = false;
  });
  container.addEventListener('pointercancel', () => {
    State.isDragging = false;
  });

  // 滚轮缩放
  container.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      State.initialZ *= 1 + e.deltaY * 0.001;
      State.initialZ = Math.max(12, Math.min(60, State.initialZ));
    },
    { passive: false }
  );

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
  window.__earthBgPause = () => {
    running = false;
  };
  window.__earthBgResume = () => {
    if (!running) {
      running = true;
      lastFrameTime = 0;
      animate();
    }
  };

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
    leoSats.forEach((sat) => {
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
