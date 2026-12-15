/* Aeolus scene - one three.js stage shared by the landing acts and the lab.
   All three rotors are built once and cross-faded, so switching designs never
   rebuilds the scene. */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const VIEWS = {
  orbit: { pos: [23, 18, 31], target: [0, 8.6, 0] },
  wide: { pos: [34, 24, 44], target: [0, 8.6, 0] },
  front: { pos: [38, 11, 0.01], target: [0, 7.4, 0] },
  top: { pos: [0.01, 40, 0.01], target: [0, 5, 0] },
  close: { pos: [26, 17, 34], target: [0, 8.6, 0] },
};

function hawtBlade(bio, material) {
  const group = new THREE.Group();
  const positions = [], indices = [];
  const rows = 64, cols = 18, r0 = 0.72, r1 = 8.05;
  for (let side = 0; side < 2; side++) {
    const offset = positions.length / 3;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows, r = r0 + (r1 - r0) * t;
      const chord = 0.2 + 1.02 * Math.pow(1 - t, 0.72);
      const sweep = 0.12 * Math.sin(t * Math.PI * 0.85) + 0.22 * t * t;
      const twist = (1 - t) * 0.19;
      for (let j = 0; j <= cols; j++) {
        const u = j / cols;
        const thickness = (0.13 * Math.pow(1 - t, 0.55) + 0.008) * Math.sin(Math.PI * u);
        const camber = 0.045 * Math.sin(Math.PI * u) * (1 - t * 0.3);
        const tubercle = bio ? 0.11 * Math.sin(((r - r0) * Math.PI * 2) / 1.18) * Math.exp(-u * 9) : 0;
        const chordPos = (u - 0.3) * chord + sweep + tubercle;
        const sectionZ = (side === 0 ? 1 : -1) * (thickness + camber);
        positions.push(sectionZ * Math.cos(twist), r, chordPos + sectionZ * Math.sin(twist));
      }
    }
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const q = offset + i * (cols + 1) + j, n = q + cols + 1;
        if (side === 0) indices.push(q, n, q + 1, q + 1, n, n + 1);
        else indices.push(q, q + 1, n, q + 1, n + 1, n);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  group.add(new THREE.Mesh(geo, material));
  const fairing = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 16), material);
  fairing.position.y = 0.68;
  group.add(fairing);
  return group;
}

export function createScene(host, opts = {}) {
  const state = {
    type: opts.type || 'HAWT', rpm: 0, wind: 8, direction: 0, turbulence: 8,
    running: false, yawMode: 'auto', timeScale: 1, hero: !!opts.hero, scroll: 0,
  };
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0b0d0c, 0.012);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);
  camera.position.set(...VIEWS.orbit.pos);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearAlpha(0);
  host.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.target.set(...VIEWS.orbit.target);
  controls.minDistance = 18;
  controls.maxDistance = 70;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.enablePan = false;
  if (opts.hero) {
    controls.enabled = false;
  }

  scene.add(new THREE.HemisphereLight(0xc6dae8, 0x171b1d, 1.7));
  const key = new THREE.DirectionalLight(0xfff4e8, 2.5);
  key.position.set(14, 26, 16);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fc7d8, 1.1);
  rim.position.set(-18, 12, -14);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xdfe9ef, 0.85);
  fill.position.set(6, 10, 26);
  scene.add(fill);

  const steel = new THREE.MeshStandardMaterial({ color: 0xc9c6be, metalness: 0.55, roughness: 0.42 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2c29, metalness: 0.6, roughness: 0.38 });
  const accent = new THREE.MeshStandardMaterial({ color: 0xe4572e, metalness: 0.4, roughness: 0.45 });
  const bladeMat = (tint) => new THREE.MeshStandardMaterial({ color: tint, metalness: 0.18, roughness: 0.42, side: THREE.DoubleSide });

  /* ground: faint survey rings, no heavy grid */
  const ground = new THREE.Group();
  const ringMat = new THREE.LineBasicMaterial({ color: 0x2b3a3c, transparent: true, opacity: 0.55 });
  for (let i = 1; i <= 6; i++) {
    const r = i * 6;
    const pts = [];
    for (let a = 0; a <= 64; a++) {
      const t = (a / 64) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(t) * r, 0, Math.sin(t) * r));
    }
    ground.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ringMat));
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const pts = [new THREE.Vector3(Math.cos(a) * 2, 0, Math.sin(a) * 2), new THREE.Vector3(Math.cos(a) * 36, 0, Math.sin(a) * 36)];
    ground.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ringMat));
  }
  scene.add(ground);

  /* soft contact shadow */
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = shadowCanvas.height = 128;
  const sctx = shadowCanvas.getContext('2d');
  const grad = sctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 128, 128);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 30),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shadowCanvas), transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  scene.add(shadow);

  /* turbines */
  const turbines = {};
  const makeHawt = (bio) => {
    const root = new THREE.Group();
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.58, 10.5, 40), steel);
    tower.position.y = 5.25;
    root.add(tower);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.7, 0.2, 40), dark);
    base.position.y = 0.1;
    root.add(base);
    const yawHead = new THREE.Group();
    yawHead.position.y = 10.5;
    root.add(yawHead);
    const nacelle = new THREE.Mesh(new THREE.SphereGeometry(1, 36, 26), dark);
    nacelle.scale.set(2.35, 0.58, 0.72);
    nacelle.position.x = -0.25;
    yawHead.add(nacelle);
    const housing = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 22), steel);
    housing.scale.set(0.72, 0.43, 0.53);
    housing.position.x = -1.85;
    yawHead.add(housing);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1.2, 24), steel);
    shaft.rotation.z = Math.PI / 2;
    shaft.position.x = 1.65;
    yawHead.add(shaft);
    const rotor = new THREE.Group();
    rotor.position.x = 2.35;
    yawHead.add(rotor);
    rotor.add(new THREE.Mesh(new THREE.SphereGeometry(0.72, 32, 24), steel));
    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.25, 36), bio ? bladeMat(0xe4ece8) : bladeMat(0xe8e6e0));
    spinner.rotation.z = -Math.PI / 2;
    spinner.position.x = 0.72;
    rotor.add(spinner);
    const mat = bio ? bladeMat(0xeaf2ee) : bladeMat(0xf3f1eb);
    for (let i = 0; i < 3; i++) {
      const blade = hawtBlade(bio, mat);
      blade.rotation.x = (i * Math.PI * 2) / 3;
      rotor.add(blade);
    }
    return { root, rotor, yawHead, spinAxis: 'x' };
  };
  const makeVawt = () => {
    const root = new THREE.Group();
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 15.4, 32), steel);
    mast.position.y = 8;
    root.add(mast);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 1, 0.34, 40), dark);
    foot.position.y = 0.62;
    root.add(foot);
    const rotor = new THREE.Group();
    rotor.position.y = 8;
    root.add(rotor);
    const mat = bladeMat(0xe8e6e0);
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      const blade = new THREE.Group();
      const pos = [], idx = [];
      const rows = 64, cols = 20, H = 7.5, W = 1.48;
      for (let face = 0; face < 2; face++) {
        const offset = pos.length / 3;
        for (let r = 0; r <= rows; r++) {
          const t = r / rows, y = (t - 0.5) * H, twist = t * Math.PI;
          const ca = Math.cos(twist), sa = Math.sin(twist);
          for (let c = 0; c <= cols; c++) {
            const u = c / cols, local = (u - 0.5) * W;
            const thickness = (0.105 * Math.sin(Math.PI * u) + 0.012) * (0.82 + 0.18 * Math.sin(Math.PI * t));
            const camber = 0.035 * Math.sin(Math.PI * u);
            const sign = face === 0 ? 1 : -1;
            const chordX = local * ca, chordZ = local * sa;
            const normalX = -sa, normalZ = ca;
            const bulge = sign * (thickness + camber);
            pos.push(side * (2.72 + chordX + normalX * bulge), y, chordZ + normalZ * bulge);
          }
        }
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const a = offset + r * (cols + 1) + c, b = a + cols + 1;
            if (face === 0) idx.push(a, b, a + 1, a + 1, b, b + 1);
            else idx.push(a, a + 1, b, a + 1, b + 1, b);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      blade.add(new THREE.Mesh(g, mat));
      rotor.add(blade);
    }
    for (const y of [4.18, 11.82]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.15, 5.35, 20), steel);
      arm.rotation.z = Math.PI / 2;
      arm.position.y = y;
      root.add(arm);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.32, 28), accent);
      collar.position.y = y;
      root.add(collar);
    }
    return { root, rotor, yawHead: null, spinAxis: 'y' };
  };

  turbines.HAWT = makeHawt(false);
  turbines.BIO_HAWT = makeHawt(true);
  turbines.VAWT = makeVawt();
  for (const key of Object.keys(turbines)) {
    scene.add(turbines[key].root);
  }

  /* wind field */
  const windField = new THREE.Group();
  scene.add(windField);
  const dotMat = new THREE.MeshBasicMaterial({ color: 0x8fd6cf, transparent: true, opacity: 0.75 });
  const streakMat = new THREE.MeshBasicMaterial({ color: 0x9fe0d8, transparent: true, opacity: 0.42 });
  const dots = [], streaks = [];
  for (let i = 0; i < 90; i++) {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(i % 6 === 0 ? 0.055 : 0.032, 6, 6), dotMat);
    dot.position.set(-26 + Math.random() * 52, 1 + Math.random() * 16, -12 + Math.random() * 24);
    dot.userData = { speed: 0.55 + Math.random() * 0.6, baseY: dot.position.y, baseZ: dot.position.z, phase: Math.random() * Math.PI * 2 };
    windField.add(dot);
    dots.push(dot);
  }
  for (let i = 0; i < 46; i++) {
    const len = 2 + Math.random() * 4;
    const streak = new THREE.Mesh(new THREE.BoxGeometry(len, 0.02, 0.02), streakMat);
    streak.position.set(-26 + Math.random() * 52, 1.4 + Math.random() * 15, -10 + Math.random() * 20);
    streak.userData = { speed: 0.7 + Math.random() * 0.7, len };
    windField.add(streak);
    streaks.push(streak);
  }

  /* cross-fade helper */
  function applyOpacity(root, value) {
    root.traverse((o) => {
      if (!o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        m.transparent = value < 0.999;
        m.opacity = value;
        m.depthWrite = value > 0.6;
      }
      o.visible = value > 0.01;
    });
  }
  const fade = { HAWT: 1, BIO_HAWT: 0, VAWT: 0 };
  applyOpacity(turbines.BIO_HAWT.root, 0);
  applyOpacity(turbines.VAWT.root, 0);

  let yawAngle = 0, fieldAngle = 0, elapsed = 0, frame = null;
  let camTween = null;
  let pointer = { x: 0, y: 0 };
  let heroAngle = 0.7;

  function resize() {
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    host.dataset.size = w + 'x' + h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    /* keep the horizontal field of view usable on portrait screens */
    const base = THREE.MathUtils.degToRad(38 / 2);
    camera.fov = camera.aspect < 1
      ? Math.min(74, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(base) / Math.max(0.45, camera.aspect))))
      : 38;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  const onPointer = (e) => {
    const r = host.getBoundingClientRect();
    pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointer.y = ((e.clientY - r.top) / r.height) * 2 - 1;
  };
  host.addEventListener('pointermove', onPointer);

  const tmpTarget = new THREE.Vector3();
  function animate() {
    frame = requestAnimationFrame(animate);
    const dt = Math.min(0.05, clockDelta());
    elapsed += dt;
    controls.update();

    /* fade between turbines */
    for (const key of Object.keys(turbines)) {
      const goal = key === state.type ? 1 : 0;
      if (fade[key] !== goal) {
        fade[key] += (goal - fade[key]) * Math.min(1, dt * 8);
        if (Math.abs(goal - fade[key]) < 0.03) fade[key] = goal;
        applyOpacity(turbines[key].root, fade[key]);
      }
    }

    const active = turbines[state.type];
    if (state.running) {
      active.rotor.rotation[active.spinAxis] += (state.rpm * Math.PI) / 1800 * 0.6 * state.timeScale * (dt / 0.016);
    }
    if (active.yawHead) {
      const goal = state.yawMode === 'fixed' ? 0 : -THREE.MathUtils.degToRad(state.direction);
      let d = ((goal - yawAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      yawAngle += d * Math.min(1, dt * 1.6);
      active.yawHead.rotation.y = yawAngle;
    }

    /* wind direction and speed */
    const target = Math.PI - THREE.MathUtils.degToRad(state.direction);
    let fd = ((target - fieldAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    fieldAngle += fd * Math.min(1, dt * 2.2);
    windField.rotation.y = fieldAngle;
    const flow = (0.02 + Math.max(0, state.wind) * 0.0026) * (1 + state.scroll * 2.2) * 60 * dt;
    const strength = Math.max(0, Math.min(1, (state.turbulence || 0) / 30));
    for (const dot of dots) {
      const u = dot.userData;
      dot.position.x += flow * u.speed;
      if (dot.position.x > 27) dot.position.x = -27;
      const phase = elapsed * (1.1 + strength * 2.4) + u.phase;
      dot.position.y = u.baseY + Math.sin(phase + u.phase) * strength * 0.8;
      dot.position.z = u.baseZ + Math.cos(phase * 0.8 + u.phase) * strength * 0.8;
    }
    for (const line of streaks) {
      line.position.x += flow * line.userData.speed;
      if (line.position.x > 27) line.position.x = -27 - line.userData.len;
      line.rotation.x = Math.sin(elapsed * 0.8 + line.position.x * 0.12) * strength * 0.12;
    }

    /* hero camera drift */
    if (state.hero) {
      heroAngle += dt * 0.055;
      const radius = 36 + Math.sin(elapsed * 0.18) * 2.4;
      camera.position.set(Math.cos(heroAngle) * radius, 14.5 + Math.sin(elapsed * 0.22) * 1.6 - pointer.y * 1.8, Math.sin(heroAngle) * radius);
      tmpTarget.set(pointer.x * 2.6, 8.8 + pointer.y * 1.0, 0);
      camera.lookAt(tmpTarget);
    } else if (camTween) {
      camTween.t = Math.min(1, camTween.t + dt / camTween.dur);
      const e = 1 - Math.pow(1 - camTween.t, 3);
      camera.position.lerpVectors(camTween.from, camTween.to, e);
      controls.target.lerpVectors(camTween.fromT, camTween.toT, e);
      if (camTween.t >= 1) camTween = null;
    }

    renderer.render(scene, camera);
  }

  let last = performance.now();
  function clockDelta() {
    const now = performance.now();
    const d = (now - last) / 1000;
    last = now;
    return d;
  }

  let active = true;
  const onVisibility = () => {
    if (document.hidden) stop();
    else if (active) start();
  };
  function stop() {
    if (frame) cancelAnimationFrame(frame);
    frame = null;
  }
  function start() {
    if (frame || !active) return;
    last = performance.now();
    animate();
  }
  document.addEventListener('visibilitychange', onVisibility);
  animate();

  return {
    setType(t) { state.type = t; },
    setParams(p) { Object.assign(state, p); },
    setView(name) {
      const v = VIEWS[name] || VIEWS.orbit;
      camTween = {
        t: 0, dur: 0.85,
        from: camera.position.clone(), to: new THREE.Vector3(...v.pos),
        fromT: controls.target.clone(), toT: new THREE.Vector3(...v.target),
      };
    },
    setHero(on) { state.hero = on; controls.enabled = !on; },
    setActive(on) { active = on; if (on) start(); else stop(); },
    setScroll(v) { state.scroll = Math.max(0, Math.min(1, v)); },
    resetCamera() {
      camera.position.set(...VIEWS.orbit.pos);
      controls.target.set(...VIEWS.orbit.target);
      camTween = null;
    },
    destroy() {
      if (frame) cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', onVisibility);
      host.removeEventListener('pointermove', onPointer);
      ro.disconnect();
      controls.dispose();
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
    },
  };
}
