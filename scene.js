/* Aeolus scene - one three.js stage shared by the landing acts and the lab.
   All three rotors are built once and cross-faded, so switching designs never
   rebuilds the scene. */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const VIEWS = {
  orbit: { pos: [22, 16, 30], target: [0, 8.6, 0] },
  wide: { pos: [30, 21, 40], target: [0, 8.8, 0] },
  front: { pos: [40, 10, 0.01], target: [0, 8.2, 0] },
  top: { pos: [0.01, 48, 0.01], target: [0, 6, 0] },
  close: { pos: [25, 18, 34], target: [0, 8.6, 0] },
};

/* the multi-rotor frame is wider than the single-rotor machines, so it needs
   its own orbit framing or the upper discs run out of the viewport */
const TYPE_VIEW = {
  MULTI: { pos: [34, 17, 15], target: [0, 12.4, 0] },
};

const CHORD = [[0,0.452],[0.08,0.452],[0.13,0.462],[0.18,0.522],[0.25,0.594],[0.34,0.566],[0.45,0.506],[0.56,0.442],[0.70,0.352],[0.82,0.266],[0.92,0.186],[1,0.106]];
const TWIST = [[0,0.26],[0.10,0.235],[0.18,0.20],[0.30,0.155],[0.45,0.11],[0.60,0.078],[0.75,0.05],[0.88,0.032],[1,0.02]];
const THICK = [[0,0.60],[0.07,0.55],[0.13,0.46],[0.20,0.33],[0.28,0.26],[0.5,0.21],[0.75,0.185],[1,0.165]];
const lerpTable = (table, t) => {
  for (let i = 1; i < table.length; i++) {
    const [t0, v0] = table[i - 1];
    const [t1, v1] = table[i];
    if (t <= t1) return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0 || 1);
  }
  return table[table.length - 1][1];
};

/* One blade: tapered and twisted, a cylindrical root that blends into an aerofoil,
   a swept tip and a little coning. Tubercles are a sine series on the leading edge
   of the outer span only, amplitude 10% chord and wavelength 0.42 chord, both
   inside the range reported in the literature. */
function hawtBlade(bio, material, R = 8.05) {
  const group = new THREE.Group();
  const rows = 180, cols = 26, r0 = 0.226;
  const positions = [], indices = [];
  for (let side = 0; side < 2; side++) {
    const offset = positions.length / 3;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows, r = r0 + (R - r0) * t;
      const chord = lerpTable(CHORD, t);
      const twist = lerpTable(TWIST, t);
      const ratio = lerpTable(THICK, t);
      /* a gentle bow along the span rather than a kink: the sweep term is
         smooth in t and the root transition blends over the first fifth */
      const sweep = 0.26 * Math.pow(t, 2.4) + 0.14 * Math.pow(t, 5.0);
      const cone = 0.075 * (r - r0);
      const rt = Math.min(1, t / 0.20);
      const round = 1 - rt * rt * (3 - 2 * rt);
      const le = 0.42 * chord;
      const tubercle = bio && t > 0.34
        ? 0.10 * chord * Math.sin((2 * Math.PI * (r - r0 - (R - r0) * 0.34)) / (0.42 * chord))
        : 0;
      for (let j = 0; j <= cols; j++) {
        const u = j / cols;
        const thick = 0.5 * ratio * chord * Math.sin(Math.PI * Math.pow(u, 0.86)) * (1 - 0.25 * u);
        const camber = 0.05 * chord * Math.sin(Math.PI * u) * (1 - round);
        const lead = u > 0.72 ? tubercle * Math.pow((u - 0.72) / 0.28, 1.4) : 0;
        /* owl trailing-edge serrations: a sawtooth notch along the trailing edge */
        const serration = bio && u < 0.14
          ? -0.055 * chord * (0.5 + 0.5 * Math.cos((2 * Math.PI * (r - r0)) / (0.5 * chord))) * Math.pow((0.14 - u) / 0.14, 0.7)
          : 0;
        const along = (u - 0.32) * chord + sweep + lead + serration;
        /* shark-skin riblets: a fine longitudinal ripple on the outer surface */
        const rib = bio && u > 0.3 && u < 0.78 ? 0.012 * Math.sin((2 * Math.PI * u) / 0.11) : 0;
        const sectionZ = (side === 0 ? 1 : -1) * (thick + camber + rib);
        const radius = 0.5 * ratio * chord * round;
        const px = cone + sectionZ * Math.cos(twist) - along * Math.sin(twist) * 0;
        const pz = along + sectionZ * Math.sin(twist) * 0;
        const cylX = 0.5 * ratio * chord * Math.cos(Math.PI * u) * round;
        positions.push(px + cylX, r, pz);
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
  const fillUp = new THREE.DirectionalLight(0xdfe8e4, 0.85);
  fillUp.position.set(-8, -6, 14);
  scene.add(fillUp);
  const rim = new THREE.DirectionalLight(0x9fc7d8, 1.1);
  rim.position.set(-18, 12, -14);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xdfe9ef, 0.85);
  fill.position.set(6, 10, 26);
  scene.add(fill);

  const steel = new THREE.MeshStandardMaterial({ color: 0xc9c6be, metalness: 0.55, roughness: 0.42 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2c29, metalness: 0.6, roughness: 0.38 });
  const accent = new THREE.MeshStandardMaterial({ color: 0xe4572e, metalness: 0.4, roughness: 0.45 });
  const bladeMat = (tint) => new THREE.MeshStandardMaterial({ color: tint, metalness: 0.12, roughness: 0.38, side: THREE.DoubleSide });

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

  /* ground disc, so every machine visibly stands on something */
  const gCanvas = document.createElement('canvas');
  gCanvas.width = gCanvas.height = 256;
  const gctx = gCanvas.getContext('2d');
  const gg = gctx.createRadialGradient(128, 128, 8, 128, 128, 126);
  gg.addColorStop(0, 'rgba(150,170,168,0.30)');
  gg.addColorStop(0.45, 'rgba(120,140,138,0.13)');
  gg.addColorStop(1, 'rgba(120,140,138,0)');
  gctx.fillStyle = gg;
  gctx.fillRect(0, 0, 256, 256);
  const groundDisc = new THREE.Mesh(
    new THREE.CircleGeometry(26, 64),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(gCanvas), transparent: true, depthWrite: false }),
  );
  groundDisc.rotation.x = -Math.PI / 2;
  groundDisc.position.y = 0.01;
  scene.add(groundDisc);

  /* turbines */
  const turbines = {};
  const makeHawt = (bio) => {
    const root = new THREE.Group();
    const towerMat = new THREE.MeshStandardMaterial({ color: 0xd5dbd6, roughness: 0.62, metalness: 0.06 });
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.247, 0.383, 11.49, 48), towerMat);
    tower.position.y = 5.745;
    root.add(tower);
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.383, 0.46, 0.3, 48), dark);
    plinth.position.y = 0.15;
    root.add(plinth);

    const yawHead = new THREE.Group();
    yawHead.position.y = 11.49;
    yawHead.rotation.z = 0.087;            /* five degrees of rotor tilt */
    root.add(yawHead);

    /* streamlined nacelle, revolved around the shaft axis */
    const profile = [
      [0.04, -0.95], [0.13, -0.90], [0.19, -0.76], [0.22, -0.48],
      [0.224, -0.12], [0.215, 0.22], [0.18, 0.52], [0.11, 0.74],
      [0.05, 0.85],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const nacelleGeo = new THREE.LatheGeometry(profile, 40);
    nacelleGeo.rotateZ(-Math.PI / 2);
    const nacelle = new THREE.Mesh(nacelleGeo, new THREE.MeshStandardMaterial({ color: 0x8d928c, roughness: 0.48, metalness: 0.25 }));
    yawHead.add(nacelle);

    const rotor = new THREE.Group();
    rotor.position.x = 0.95;
    yawHead.add(rotor);

    const hubGeo = new THREE.SphereGeometry(0.17, 32, 24);
    rotor.add(new THREE.Mesh(hubGeo, steel));
    if (bio) {
      /* samara-inspired hub cone: a fluted cone that spins up the flow at the root */
      const coneMat = new THREE.MeshStandardMaterial({ color: 0xf0eee7, roughness: 0.4, metalness: 0.15 });
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.46, 44), coneMat);
      cone.rotation.z = -Math.PI / 2;
      cone.position.x = 0.26;
      rotor.add(cone);
      for (let k = 0; k < 3; k++) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.012), coneMat);
        const a = (k / 3) * Math.PI * 2;
        fin.position.set(0.19, Math.cos(a) * 0.085, Math.sin(a) * 0.085);
        fin.rotation.x = -a;
        fin.rotation.z = 0.16;
        rotor.add(fin);
      }
    } else {
      const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.165, 0.42, 40), new THREE.MeshStandardMaterial({ color: 0xefede6, roughness: 0.45, metalness: 0.1 }));
      spinner.rotation.z = -Math.PI / 2;
      spinner.position.x = 0.24;
      rotor.add(spinner);
    }

    const mat = new THREE.MeshStandardMaterial({
      color: bio ? 0xeef3ef : 0xf4f2ec, roughness: 0.44, metalness: 0.12, side: THREE.DoubleSide,
      flatShading: false,
    });
    for (let i = 0; i < 3; i++) {
      const blade = hawtBlade(bio, mat);
      blade.rotation.x = (i * Math.PI * 2) / 3;
      rotor.add(blade);
    }
    return { root, rotor, yawHead, spinAxis: 'x' };
  };

  /* Multi-rotor: one tower, one frame, four smaller rotors in a two-by-two
     arrangement. Each rotor is a real rotor, not a decoration. */
  const makeMulti = () => {
    const root = new THREE.Group();
    const towerMat = new THREE.MeshStandardMaterial({ color: 0xd5dbd6, roughness: 0.62, metalness: 0.06 });
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.34, 9.0, 48), towerMat);
    tower.position.y = 4.5;
    root.add(tower);
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 0.3, 48), dark);
    plinth.position.y = 0.15;
    root.add(plinth);

    const frameMat = new THREE.MeshStandardMaterial({ color: 0xa9ada7, roughness: 0.6, metalness: 0.28 });
    /* A spine on the tower carrying two outriggers, one rotor at each end. The
       whole structure stands behind the rotor plane at x = -0.55, so no member
       crosses a disc. */
    const FRAME_X = -0.55, HZ = 4.7, BOT = 9.0, TOP = 18.0, R_MULTI = 4.2;
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.42, TOP - BOT + 0.5, 0.42), frameMat);
    spine.position.set(FRAME_X, (TOP + BOT) / 2, 0);
    root.add(spine);
    for (const y of [BOT, TOP]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 2 * HZ + 0.9), frameMat);
      arm.position.set(FRAME_X, y, 0);
      root.add(arm);
      for (const z of [-HZ, HZ]) {
        const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.55, 20), frameMat);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(FRAME_X, y, z);
        root.add(collar);
      }
    }
    const link = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.32, 0.32), frameMat);
    link.position.set(FRAME_X / 2, BOT, 0);
    root.add(link);

    const bladeMaterial = new THREE.MeshStandardMaterial({ color: 0xf4f2ec, roughness: 0.38, metalness: 0.1, side: THREE.DoubleSide });
    /* one head built once, then cloned four times, so all four rotors sit in the
       same plane at the same blade angle */
    const template = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), new THREE.MeshStandardMaterial({ color: 0x8d928c, roughness: 0.48, metalness: 0.25 }));
    body.scale.set(0.55, 0.21, 0.21);
    body.position.x = -0.5;
    template.add(body);
    const spin = new THREE.Group();
    spin.name = 'rotor';
    spin.position.x = 0.32;
    template.add(spin);
    spin.add(new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 16), steel));
    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.28, 28), new THREE.MeshStandardMaterial({ color: 0xefede6, roughness: 0.45, metalness: 0.1 }));
    spinner.rotation.z = -Math.PI / 2;
    spinner.position.x = 0.16;
    spin.add(spinner);
    for (let i = 0; i < 3; i++) {
      const blade = hawtBlade(false, bladeMaterial, R_MULTI);
      blade.rotation.x = (i * Math.PI * 2) / 3;
      spin.add(blade);
    }
    const rotors = [];
    for (const [y, z] of [[BOT, -HZ], [BOT, HZ], [TOP, -HZ], [TOP, HZ]]) {
      const head = template.clone(true);
      head.position.set(0.62, y, z);
      root.add(head);
      rotors.push(head.getObjectByName('rotor'));
    }
    return { root, rotor: rotors[0], rotors, yawHead: null, spinAxis: 'x' };
  };

  /* Downwind morphing rotor: same rotor plane as the conventional machine, moved
     behind the tower, with coned blades and a slim, light rotor. */
  const makeDownwind = () => {
    const built = makeHawt(false);
    const { root, yawHead } = built;
    const towerMat = new THREE.MeshStandardMaterial({ color: 0xd5dbd6, roughness: 0.62, metalness: 0.06 });
    yawHead.clear();
    const nacelle = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.62, 12, 24), new THREE.MeshStandardMaterial({ color: 0x8d928c, roughness: 0.48, metalness: 0.25 }));
    nacelle.rotation.z = Math.PI / 2;
    nacelle.position.x = 0.1;
    yawHead.add(nacelle);
    const rotor = new THREE.Group();
    rotor.position.x = -0.55;
    yawHead.add(rotor);
    rotor.add(new THREE.Mesh(new THREE.SphereGeometry(0.16, 26, 20), steel));
    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.4, 32), new THREE.MeshStandardMaterial({ color: 0xefede6, roughness: 0.45, metalness: 0.1 }));
    spinner.rotation.z = Math.PI / 2;
    spinner.position.x = -0.24;
    rotor.add(spinner);
    const lightBlade = new THREE.MeshStandardMaterial({ color: 0xeceee6, roughness: 0.5, metalness: 0.08, side: THREE.DoubleSide });
    for (let i = 0; i < 3; i++) {
      const blade = hawtBlade(false, lightBlade, 8.05);
      blade.scale.set(1, 1, 0.86);
      blade.rotation.set((i * Math.PI * 2) / 3, 0, 0.10);   /* coning */
      rotor.add(blade);
    }
    return { root, rotor, yawHead, spinAxis: 'x' };
  };

  turbines.HAWT = makeHawt(false);
  turbines.BIO_HAWT = makeHawt(true);
  turbines.MULTI = makeMulti();
  turbines.DOWNWIND = makeDownwind();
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
  const fade = { HAWT: 1, BIO_HAWT: 0, MULTI: 0, DOWNWIND: 0 };
  for (const key of Object.keys(turbines)) if (key !== 'HAWT') applyOpacity(turbines[key].root, 0);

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
      const spin = (state.rpm * Math.PI) / 1800 * 0.6 * state.timeScale * (dt / 0.016);
      for (const r of active.rotors || [active.rotor]) r.rotation[active.spinAxis] += spin;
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
      const radius = 33 + Math.sin(elapsed * 0.18) * 2.0;
      camera.position.set(Math.cos(heroAngle) * radius, 14 + Math.sin(elapsed * 0.22) * 1.4 - pointer.y * 1.6, Math.sin(heroAngle) * radius);
      tmpTarget.set(pointer.x * 2.2, 8.6 + pointer.y * 0.9, 0);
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
    setType(t) {
      state.type = t;
      if (!state.hero && TYPE_VIEW[t]) {
        const v = TYPE_VIEW[t];
        camTween = {
          t: 0, dur: 0.85,
          from: camera.position.clone(), to: new THREE.Vector3(...v.pos),
          fromT: controls.target.clone(), toT: new THREE.Vector3(...v.target),
        };
      }
    },
    setParams(p) { Object.assign(state, p); },
    setView(name) {
      const v = (name === 'orbit' && TYPE_VIEW[state.type]) || VIEWS[name] || VIEWS.orbit;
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
