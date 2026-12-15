import { createScene } from './scene.js';
import { SITES } from './sites.js';
import { steadyState, DEFAULTS } from './engine.js';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- header shadow ---------- */
const head = document.getElementById('head');
const darkSections = [...document.querySelectorAll('.acts, .honesty')];
const onScrollHead = () => {
  head.classList.toggle('scrolled', window.scrollY > 8);
  const y = 34;
  const overDark = darkSections.some((s) => {
    const r = s.getBoundingClientRect();
    return r.top <= y && r.bottom >= y;
  });
  head.classList.toggle('on-dark', overDark);
};
window.addEventListener('scroll', onScrollHead, { passive: true });
onScrollHead();

/* ---------- hero scene ---------- */
const site = SITES[0];
const heroParams = { ...DEFAULTS, wind: site.ws100, density: site.rho, turbulence: site.turb, site: site.id };
const heroState = steadyState('HAWT', heroParams);
document.getElementById('hero-rpm').textContent = heroState.rpm.toFixed(1);
document.getElementById('hero-wind').textContent = heroParams.wind.toFixed(1) + ' m/s';

const heroScene = createScene(document.getElementById('hero-canvas'), { hero: true, type: 'HAWT' });
heroScene.setParams({ running: true, rpm: heroState.rpm, wind: heroParams.wind, turbulence: heroParams.turbulence, timeScale: 1, direction: 0 });

const heroHost = document.getElementById('hero-stage');
new IntersectionObserver(([e]) => heroScene.setActive(e.isIntersecting), { threshold: 0.05 }).observe(heroHost);

/* ---------- acts ---------- */
const actsSection = document.getElementById('acts');
const scrollHost = document.getElementById('acts-scroll');
const actsEls = [...document.querySelectorAll('.act')];
const railBtns = [...document.querySelectorAll('#acts-rail button')];
const TYPES = ['HAWT', 'BIO_HAWT', 'MULTI', 'DOWNWIND'];
let actsScene = null;
let currentAct = 0;

function ensureActsScene() {
  if (actsScene) return actsScene;
  actsScene = createScene(document.getElementById('acts-canvas'), { type: 'HAWT' });
  actsScene.setParams({ running: true, rpm: steadyState('HAWT', heroParams).rpm, wind: heroParams.wind, turbulence: heroParams.turbulence, timeScale: 1 });
  return actsScene;
}

const actsObserver = new IntersectionObserver(([e]) => {
  if (e.isIntersecting) {
    const s = ensureActsScene();
    s.setActive(true);
    heroScene.setActive(false);
  } else if (actsScene) {
    actsScene.setActive(false);
    heroScene.setActive(!document.hidden && isInView(heroHost));
  }
}, { threshold: 0.02 });
actsObserver.observe(actsSection);

function isInView(el) {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < window.innerHeight;
}

function setAct(i, instant) {
  if (i === currentAct && !instant) return;
  currentAct = i;
  actsEls.forEach((el, k) => el.classList.toggle('active', k === i));
  railBtns.forEach((b, k) => b.classList.toggle('on', k === i));
  const s = ensureActsScene();
  s.setType(TYPES[i]);
  s.setParams({ rpm: steadyState(TYPES[i], heroParams).rpm, turbulence: heroParams.turbulence });
  s.setView(i === 1 || i === 2 ? 'close' : 'wide');
}

let lastScrollY = window.scrollY;
function updateActs() {
  const rect = scrollHost.getBoundingClientRect();
  const total = rect.height - window.innerHeight;
  const progress = Math.max(0, Math.min(1, -rect.top / Math.max(1, total)));
  const idx = progress < 0.28 ? 0 : progress < 0.52 ? 1 : progress < 0.76 ? 2 : 3;
  if (idx !== currentAct) setAct(idx);
  if (actsScene) {
    const vel = Math.min(0.6, Math.abs(window.scrollY - lastScrollY) / 90);
    actsScene.setScroll(vel + progress * 0.15);
  }
  lastScrollY = window.scrollY;
}
let rafPending = false;
window.addEventListener('scroll', () => {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => { rafPending = false; updateActs(); });
}, { passive: true });
updateActs();

railBtns.forEach((b) => b.addEventListener('click', () => {
  const i = Number(b.dataset.go);
  const rect = scrollHost.getBoundingClientRect();
  const top = window.scrollY + rect.top;
  const total = rect.height - window.innerHeight;
  const target = top + total * [0.10, 0.38, 0.63, 0.88][i];
  window.scrollTo({ top: target, behavior: reduceMotion ? 'auto' : 'smooth' });
}));

/* ---------- reveal ---------- */
const reveals = document.querySelectorAll('.reveal');
if (reduceMotion) reveals.forEach((el) => el.classList.add('in'));
else {
  const ro = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('in'); ro.unobserve(e.target); }
    });
  }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
  reveals.forEach((el) => ro.observe(el));
}

/* ---------- site chips and map pins ---------- */
const chips = document.getElementById('site-chips');
const picks = ['khavda', 'hornsea', 'patagonia'];
picks.forEach((id) => {
  const s = SITES.find((x) => x.id === id);
  const el = document.createElement('span');
  el.innerHTML = `${s.name.split(',')[0]} <b>${s.ws100.toFixed(1)}</b> m/s`;
  chips.appendChild(el);
});

const pins = document.getElementById('map-pins');
SITES.forEach((s) => {
  const a = document.createElement('a');
  a.href = `lab.html?site=${s.id}`;
  a.className = 'map-pin';
  a.style.left = `${((s.lon + 180) / 360) * 100}%`;
  a.style.top = `${((90 - s.lat) / 180) * 100}%`;
  a.title = `${s.name} · ${s.ws100.toFixed(1)} m/s at 100 m`;
  a.setAttribute('aria-label', `${s.name}, ${s.ws100.toFixed(1)} metres per second`);
  const label = document.createElement('span');
  label.textContent = `${s.name.split(',')[0]} ${s.ws100.toFixed(1)}`;
  a.appendChild(label);
  pins.appendChild(a);
});
document.getElementById('map-count').textContent = `${SITES.length} sites`;
