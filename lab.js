import { createScene } from './scene.js';
import { DEFAULTS, TYPES, MODELS, evaluate, steadyState, stepRotor, operatingState } from './engine.js';
import { SITES, SOURCE } from './sites.js';

const $ = (id) => document.getElementById(id);
const nf = new Intl.NumberFormat('en-US');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const params = new URLSearchParams(location.search);
const startSite = SITES.find((s) => s.id === params.get('site')) || SITES[0];

const state = {
  type: TYPES.includes(params.get('type')) ? params.get('type') : 'HAWT',
  p: { ...DEFAULTS, site: startSite.id, wind: startSite.ws100, density: startSite.rho, turbulence: startSite.turb },
  running: false,
  timeScale: 1,
  clock: 0,
  omega: 0,
  energy: 0,
  trace: [],
  plot: 'power',
  view: 'orbit',
};

/* ---------- scene ---------- */
const scene = createScene($('lab-canvas'), { type: state.type });
scene.setParams({ running: false, rpm: 0, wind: state.p.wind, turbulence: state.p.turbulence, direction: state.p.direction, yawMode: state.p.yawMode, timeScale: 1 });

/* ---------- controls ---------- */
const sliders = {
  wind: { el: $('wind'), out: $('wind-out'), fmt: (v) => `${v.toFixed(1)} m/s`, min: 0, max: 25 },
  turb: { el: $('turb'), out: $('turb-out'), fmt: (v) => `${Math.round(v)}%`, min: 0, max: 30 },
  density: { el: $('density'), out: $('density-out'), fmt: (v) => v.toFixed(3), min: 0.9, max: 1.35 },
  load: { el: $('load'), out: $('load-out'), fmt: (v) => `${Math.round(v * 100)}%`, min: 0.2, max: 1 },
};

function paintSlider(key) {
  const s = sliders[key];
  const v = s.el.value;
  const pct = ((v - s.min) / (s.max - s.min)) * 100;
  s.el.style.setProperty('--fill', `${pct}%`);
  s.out.textContent = s.fmt(Number(v));
}

Object.entries(sliders).forEach(([key, s]) => {
  s.el.addEventListener('input', () => {
    state.p[key === 'turb' ? 'turbulence' : key] = Number(s.el.value);
    paintSlider(key);
    scene.setParams({ wind: state.p.wind, turbulence: state.p.turbulence });
  });
  paintSlider(key);
});

document.querySelectorAll('[data-wind]').forEach((b) => b.addEventListener('click', () => {
  const v = Number(b.dataset.wind);
  state.p.wind = v;
  sliders.wind.el.value = v;
  paintSlider('wind');
  scene.setParams({ wind: v });
}));

document.querySelectorAll('#yaw [data-yaw]').forEach((b) => b.addEventListener('click', () => {
  state.p.yawMode = b.dataset.yaw;
  document.querySelectorAll('#yaw [data-yaw]').forEach((x) => x.classList.toggle('on', x === b));
  scene.setParams({ yawMode: state.p.yawMode });
}));

/* dial */
const dial = $('dial');
const ticks = $('dial-ticks');
for (let i = 0; i < 36; i++) {
  const a = (i / 36) * Math.PI * 2;
  const major = i % 9 === 0;
  const r1 = major ? 40 : 44, r2 = 48;
  const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  l.setAttribute('x1', 60 + Math.sin(a) * r1);
  l.setAttribute('y1', 60 - Math.cos(a) * r1);
  l.setAttribute('x2', 60 + Math.sin(a) * r2);
  l.setAttribute('y2', 60 - Math.cos(a) * r2);
  l.setAttribute('class', major ? 'tick-major' : 'tick');
  ticks.appendChild(l);
}
function setDirection(deg) {
  state.p.direction = ((Math.round(deg) % 360) + 360) % 360;
  $('needle').setAttribute('transform', `rotate(${state.p.direction} 60 60)`);
  dial.setAttribute('aria-valuenow', state.p.direction);
  $('hud-dir').textContent = `${state.p.direction}°`;
  scene.setParams({ direction: state.p.direction });
}
function dialFromEvent(e) {
  const r = dial.getBoundingClientRect();
  const x = e.clientX - (r.left + r.width / 2);
  const y = e.clientY - (r.top + r.height / 2);
  setDirection((Math.atan2(x, -y) * 180) / Math.PI);
}
dial.addEventListener('pointerdown', (e) => { dial.setPointerCapture(e.pointerId); dialFromEvent(e); });
dial.addEventListener('pointermove', (e) => { if (e.buttons === 1) dialFromEvent(e); });
dial.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); setDirection(state.p.direction + 5); }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); setDirection(state.p.direction - 5); }
});
setDirection(state.p.direction);

/* views */
function setView(v) {
  state.view = v;
  scene.setView(v);
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
}
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

/* turbine switch */
function setType(t) {
  state.type = t;
  state.omega = 0;
  state.clock = 0;
  state.trace = [];
  state.energy = 0;
  scene.setType(t);
  scene.setParams({ rpm: 0 });
  document.querySelectorAll('.switcher [data-type]').forEach((b) => b.classList.toggle('on', b.dataset.type === t));
  const m = MODELS[t];
  $('hud-name').textContent = m.name;
  $('hud-sub').textContent = m.sub;
  $('scale-out').textContent = t === 'MULTI' ? '72 m x4' : '126 m';
  $('yaw-block').style.display = '';
  $('m-cp-sub').textContent = 'Betz limit 0.593';
  drawChart(true);
}
document.querySelectorAll('.switcher [data-type]').forEach((b) => b.addEventListener('click', () => setType(b.dataset.type)));

/* transport */
const playBtn = $('play');
function setRunning(on) {
  state.running = on;
  playBtn.classList.toggle('playing', on);
  $('play-label').textContent = on ? 'Pause' : 'Start';
  $('play-icon').innerHTML = on ? '<rect x="2" y="1" width="3" height="10"/><rect x="7" y="1" width="3" height="10"/>' : '<path d="M2 1 L11 6 L2 11 Z"/>';
  scene.setParams({ running: on });
  if (!on) scene.setParams({ rpm: 0 });
  $('status').classList.toggle('live', on);
  $('status').querySelector('span').textContent = on ? 'Running' : 'Idle';
}
playBtn.addEventListener('click', () => setRunning(!state.running));

document.querySelectorAll('#speed [data-speed]').forEach((b) => b.addEventListener('click', () => {
  state.timeScale = Number(b.dataset.speed);
  document.querySelectorAll('#speed [data-speed]').forEach((x) => x.classList.toggle('on', x === b));
  scene.setParams({ timeScale: state.timeScale });
}));

$('reset').addEventListener('click', () => {
  setRunning(false);
  state.clock = 0; state.omega = 0; state.energy = 0; state.trace = [];
  state.p.wind = startSite.ws100; state.p.density = startSite.rho; state.p.turbulence = startSite.turb;
  state.p.direction = 0; state.p.load = 0.75; state.p.yawMode = 'auto';
  sliders.wind.el.value = state.p.wind; sliders.density.el.value = state.p.density;
  sliders.turb.el.value = state.p.turbulence; sliders.load.el.value = state.p.load;
  ['wind', 'density', 'turb', 'load'].forEach(paintSlider);
  setDirection(0);
  document.querySelectorAll('#yaw [data-yaw]').forEach((x) => x.classList.toggle('on', x.dataset.yaw === 'auto'));
  setType(state.type);
  scene.setParams({ wind: state.p.wind, turbulence: state.p.turbulence, density: state.p.density, load: state.p.load });
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'BUTTON'].includes(document.activeElement.tagName)) {
    e.preventDefault();
    setRunning(!state.running);
  }
});

/* ---------- simulation ---------- */
let last = performance.now();
let graphLast = 0;
function tick() {
  const now = performance.now();
  const dt = Math.min(0.06, (now - last) / 1000);
  last = now;
  if (state.running) {
    const simDt = dt * state.timeScale;
    state.clock += simDt;
    const out = stepRotor(state.type, state.p, { omega: state.omega }, simDt, state.clock - simDt);
    state.omega = out.omega;
    state.energy += out.electrical * simDt / 3600;
    scene.setParams({ rpm: out.rpm });
    if (state.clock - graphLast >= 0.25) {
      graphLast = state.clock;
      state.trace.push({ power: out.electrical / 1000, rpm: out.rpm, cp: out.cp * 100, noise: out.noise, wind: out.wind });
      if (state.trace.length > 80) state.trace.shift();
      drawChart();
    }
  }
  render();
  requestAnimationFrame(tick);
}

function fmtPower(w) {
  if (w >= 1e6) return (w / 1e6).toFixed(2) + ' MW';
  if (w >= 1000) return nf.format(Math.round(w / 1000)) + ' kW';
  return Math.round(w) + ' W';
}

function render() {
  const live = state.running;
  const out = live ? evaluate(state.type, state.p, { omega: state.omega }, state.clock) : steadyState(state.type, state.p);
  $('m-power').textContent = out.electrical >= 1000 ? nf.format(Math.round(out.electrical / 1000)) : out.electrical.toFixed(0);
  $('m-power').nextElementSibling.textContent = out.electrical >= 1000 ? 'kW' : 'W';
  $('m-power-sub').textContent = live ? 'live output' : 'steady-state estimate';
  $('m-rpm').textContent = out.rpm.toFixed(2);
  $('m-rpm-sub').textContent = `tip speed ${out.tipSpeed.toFixed(1)} m/s`;
  $('m-cp').textContent = out.cp.toFixed(3);
  $('m-noise').textContent = out.noise.toFixed(1);

  $('r-windpower').textContent = fmtPower(out.windPower);
  $('r-rotor').textContent = fmtPower(out.rotorPower);
  $('r-eff').textContent = ((out.cp * out.etaDrive * out.etaGen * state.p.load) * 100).toFixed(1) + ' %';
  $('r-tsr').textContent = out.tsr.toFixed(2);
  $('r-area').textContent = nf.format(Math.round(out.area)) + ' m²';
  $('r-energy').textContent = (state.energy / 1000).toFixed(3) + ' kWh';
  $('r-mass').textContent = Math.round(out.rotorMass) + ' t';
  $('r-load').textContent = Math.round(out.towerLoad) + ' MN m';
  $('t-clock').textContent = state.clock.toFixed(1) + ' s';
  $('t-energy').textContent = (state.energy / 1000).toFixed(3) + ' kWh';
  $('hud-wind').textContent = out.wind.toFixed(1) + ' m/s';
  $('hud-rpm').textContent = out.rpm.toFixed(1) + ' rpm';

  const st = operatingState(out, live, false);
  $('state-label').textContent = st.label;
  const box = $('state-box');
  box.className = 'state-box ' + (st.tone === 'good' ? 'good' : st.tone === 'warn' ? 'warn' : '');
  $('state-note').textContent = !live
    ? 'Idle. Values above are the model steady state at these conditions; press start to spin the rotor up.'
    : out.shutdown
      ? `Wind must stay between ${out.cutIn} and ${out.cutOut} m/s for the rotor to generate.`
      : `Yaw factor ${(out.yawFactor * 100).toFixed(0)}% · generator load ${Math.round(state.p.load * 100)}% · ${state.timeScale}× time.`;
}

/* ---------- chart ---------- */
const chart = $('chart');
const cctx = chart.getContext('2d');
const PLOT = {
  power: { key: 'power', unit: 'kW', color: '#ff6a3d' },
  rpm: { key: 'rpm', unit: 'rpm', color: '#edeae2' },
  cp: { key: 'cp', unit: '%', color: '#8fd6cf' },
  noise: { key: 'noise', unit: 'dBA', color: '#e8c07a' },
  wind: { key: 'wind', unit: 'm/s', color: '#8fd6cf' },
};
document.querySelectorAll('#chart-tabs [data-plot]').forEach((b) => b.addEventListener('click', () => {
  state.plot = b.dataset.plot;
  document.querySelectorAll('#chart-tabs [data-plot]').forEach((x) => x.classList.toggle('on', x === b));
  drawChart(true);
}));

function drawChart(clear) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = chart.clientWidth || 400, h = chart.clientHeight || 130;
  if (chart.width !== w * dpr || chart.height !== h * dpr) {
    chart.width = w * dpr; chart.height = h * dpr;
  }
  cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cctx.clearRect(0, 0, w, h);
  const conf = PLOT[state.plot];
  const data = state.trace;
  $('chart-empty').style.display = data.length < 2 ? 'grid' : 'none';

  /* grid */
  cctx.strokeStyle = 'rgba(237,234,226,0.07)';
  cctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = (h - 18) * (i / 4) + 2;
    cctx.beginPath(); cctx.moveTo(0, y); cctx.lineTo(w, y); cctx.stroke();
  }
  if (data.length < 2) return;

  const values = data.map((d) => d[conf.key]);
  let max = Math.max(...values), min = Math.min(...values);
  if (max - min < 1e-6) { max += 1; min -= 1; }
  const pad = (max - min) * 0.15;
  max += pad; min = Math.max(0, min - pad);
  const X = (i) => (i / (data.length - 1)) * (w - 2) + 1;
  const Y = (v) => (h - 18) - ((v - min) / (max - min)) * (h - 26);

  /* fill */
  const grad = cctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, conf.color + '38');
  grad.addColorStop(1, conf.color + '00');
  cctx.beginPath();
  cctx.moveTo(X(0), Y(values[0]));
  values.forEach((v, i) => cctx.lineTo(X(i), Y(v)));
  cctx.lineTo(X(values.length - 1), h - 18);
  cctx.lineTo(X(0), h - 18);
  cctx.closePath();
  cctx.fillStyle = grad;
  cctx.fill();

  /* line */
  cctx.beginPath();
  values.forEach((v, i) => (i ? cctx.lineTo(X(i), Y(v)) : cctx.moveTo(X(i), Y(v))));
  cctx.strokeStyle = conf.color;
  cctx.lineWidth = 1.6;
  cctx.stroke();

  /* labels */
  cctx.fillStyle = 'rgba(237,234,226,0.42)';
  cctx.font = '9px "JetBrains Mono", monospace';
  cctx.fillText(`${max.toFixed(1)} ${conf.unit}`, 2, 10);
  cctx.fillText(min.toFixed(1), 2, h - 20);
  cctx.textAlign = 'right';
  cctx.fillText('NOW', w - 2, h - 20);
  cctx.textAlign = 'left';
}

/* ---------- sites ---------- */
const siteModal = $('site-modal');
function openSite() {
  buildSiteList();
  siteModal.hidden = false;
}
$('site-btn').addEventListener('click', openSite);

function applySite(s) {
  state.p.site = s.id;
  state.p.wind = s.ws100;
  state.p.density = s.rho;
  state.p.turbulence = s.turb;
  sliders.wind.el.value = s.ws100; sliders.density.el.value = s.rho; sliders.turb.el.value = s.turb;
  ['wind', 'density', 'turb'].forEach(paintSlider);
  $('site-name').textContent = s.name;
  $('site-wind').textContent = s.ws100.toFixed(1) + ' m/s';
  scene.setParams({ wind: s.ws100, turbulence: s.turb });
  siteModal.hidden = true;
}

let siteBuilt = false;
function buildSiteList() {
  if (siteBuilt) return;
  siteBuilt = true;
  const list = $('site-list');
  const pins = $('modal-pins');
  SITES.forEach((s) => {
    const b = document.createElement('button');
    b.className = 'site-item' + (s.id === state.p.site ? ' on' : '');
    b.dataset.site = s.id;
    b.innerHTML = `<span class="nm">${s.name}</span><span class="ws">${s.ws100.toFixed(1)} m/s</span><span class="ct">${s.country}${s.offshore ? ' · offshore' : ''}</span><span class="ct" style="text-align:right">${s.ws50.toFixed(1)} at 50 m</span>`;
    b.addEventListener('click', () => {
      applySite(s);
      document.querySelectorAll('.site-item').forEach((x) => x.classList.toggle('on', x.dataset.site === s.id));
      document.querySelectorAll('.site-map .pin').forEach((p) => p.classList.toggle('on', p.dataset.site === s.id));
    });
    b.addEventListener('mouseenter', () => document.querySelectorAll('.site-map .pin').forEach((p) => p.classList.toggle('on', p.dataset.site === s.id)));
    list.appendChild(b);

    const pin = document.createElement('button');
    pin.className = 'pin' + (s.id === state.p.site ? ' on' : '');
    pin.dataset.site = s.id;
    pin.style.cssText = `position:absolute;left:${((s.lon + 180) / 360) * 100}%;top:${((90 - s.lat) / 180) * 100}%;width:9px;height:9px;border-radius:50%;margin:-4.5px 0 0 -4.5px;background:${s.id === state.p.site ? 'var(--accent)' : 'var(--text-45)'};border:0;padding:0;cursor:pointer`;
    pin.title = s.name;
    pin.addEventListener('click', () => {
      applySite(s);
      document.querySelectorAll('.site-item').forEach((x) => x.classList.toggle('on', x.dataset.site === s.id));
      document.querySelectorAll('.site-map .pin').forEach((p) => {
        const on = p.dataset.site === s.id;
        p.classList.toggle('on', on);
        p.style.background = on ? 'var(--accent)' : 'var(--text-45)';
      });
    });
    pins.appendChild(pin);
  });
}

/* ---------- compare ---------- */
const compareModal = $('compare-modal');
$('compare-btn').addEventListener('click', () => {
  const rows = TYPES.map((t) => ({ t, out: steadyState(t, state.p) }));
  const maxPower = Math.max(...rows.map((r) => r.out.electrical));
  const maxNoise = Math.max(...rows.map((r) => r.out.noise));
  $('cmp-conditions').textContent = `${state.p.wind.toFixed(1)} m/s, ${state.p.density.toFixed(3)} kg/m³, ${Math.round(state.p.turbulence)}% turbulence, ${Math.round(state.p.load * 100)}% load`;
  $('compare-cols').innerHTML = rows.map(({ t, out }) => {
    const m = MODELS[t];
    return `<div class="cmp-col">
      <h3>${m.name}</h3>
      <div class="sub">${m.sub}</div>
      <div class="big">${fmtPower(out.electrical)}</div>
      <div class="bar"><i style="width:${maxPower ? (out.electrical / maxPower) * 100 : 0}%"></i></div>
      <div class="row"><span>Specific power</span><b>${(out.electrical / out.area).toFixed(1)} W/m²</b></div>
      <div class="row"><span>Est. noise</span><b>${out.noise.toFixed(1)} dBA</b></div>
      <div class="bar wind"><i style="width:${maxNoise ? (out.noise / maxNoise) * 100 : 0}%"></i></div>
      <div class="row"><span>Rotor speed</span><b>${out.rpm.toFixed(2)} rpm</b></div>
      <div class="row"><span>Power coefficient</span><b>${out.cp.toFixed(3)}</b></div>
      <div class="row"><span>Swept area</span><b>${nf.format(Math.round(out.area))} m²</b></div>
      <div class="row"><span>Rotor mass</span><b>${Math.round(out.rotorMass)} t</b></div>
      <div class="row"><span>Tower base load</span><b>${Math.round(out.towerLoad)} MN m</b></div>
    </div>`;
  }).join('');
  compareModal.hidden = false;
});

document.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', () => {
  siteModal.hidden = true;
  compareModal.hidden = true;
}));
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { siteModal.hidden = true; compareModal.hidden = true; }
});

/* ---------- boot ---------- */
$('site-name').textContent = startSite.name;
$('site-wind').textContent = startSite.ws100.toFixed(1) + ' m/s';
setType(state.type);
render();
drawChart();
requestAnimationFrame(tick);
window.addEventListener('resize', () => drawChart());
