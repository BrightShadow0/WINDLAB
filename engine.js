/* Aeolus engine - reduced-order rotor model.
   Same physics as the original WindLab: Cp(lambda) curve, tip-speed control,
   cut-in/cut-out, yaw penalty, and a turbine-only acoustic estimate whose
   reference offsets encode the project's hypothesis rather than a measurement. */

export const DEFAULTS = {
  wind: 7.1, direction: 0, turbulence: 12, density: 1.168, load: 0.75,
  yawMode: 'auto', running: false, site: 'khavda',
};

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const rad = (d) => (d * Math.PI) / 180;
const TWO_PI = Math.PI * 2;

export const MODELS = {
  HAWT: {
    key: 'HAWT', short: 'Conventional', name: 'Conventional HAWT',
    sub: 'Three-blade horizontal axis',
    radius: 63, area: Math.PI * 63 ** 2, cutIn: 3, cutOut: 25, cpPeak: 0.46,
    tsrOpt: 7.4, width: 4.5, drive: 0.94, gen: 0.93, maxRpm: 12.1, minRpm: 6.9,
    responseTime: 24, spinUp: 0.42, refDb: 46, rotorMass: 110, towerLoad: 100,
    claim: 'The baseline every other design is measured against: a 126 m rotor on a 90 m tower, running between 6.9 and 12.1 RPM.',
    caveat: 'Not a reproduction of the NREL 5-MW aero-servo-elastic model. No blade-element aerodynamics, no structural loads, no controller dynamics.',
  },
  BIO_HAWT: {
    key: 'BIO_HAWT', short: 'Bio-inspired', name: 'Tubercle HAWT',
    sub: 'Whale-inspired leading edge',
    radius: 63, area: Math.PI * 63 ** 2, cutIn: 3, cutOut: 25, cpPeak: 0.46,
    tsrOpt: 7.4, width: 4.5, drive: 0.94, gen: 0.93, maxRpm: 12.1, minRpm: 6.9,
    responseTime: 24, spinUp: 0.42, refDb: 43, rotorMass: 110, towerLoad: 100,
    claim: 'Humpback flipper tubercles along the leading edge. The aerodynamic assumptions are identical to the conventional rotor, so any difference here is acoustic only.',
    caveat: 'The tubercles are illustrative geometry. No aerodynamic or energy-yield benefit is claimed, and the published serration research uses different blades.',
  },
  MULTI: {
    key: 'MULTI', short: 'Multi-rotor', name: 'Multi-rotor',
    sub: 'Four rotors on one tower',
    radius: 36, area: 4 * Math.PI * 36 ** 2, cutIn: 3, cutOut: 25, cpPeak: 0.46,
    tsrOpt: 7.4, width: 4.5, drive: 0.93, gen: 0.93, maxRpm: 22, minRpm: 7,
    responseTime: 16, spinUp: 0.7, refDb: 49.5, arrayLoss: 0.07,
    rotorMass: 4 * 45, towerLoad: 132,
    claim: 'Four 72 m rotors on a shared frame and tower: 30% more swept area than one 126 m rotor, with a wake penalty between the rotors.',
    caveat: 'The 7% array loss is an assumption about interference, not a measurement. No frame stiffness, no individual rotor control, no differential loading.',
  },
  DOWNWIND: {
    key: 'DOWNWIND', short: 'Downwind', name: 'Downwind morphing rotor',
    sub: 'Coned, ultralight, downwind',
    radius: 63, area: Math.PI * 63 ** 2, cutIn: 3, cutOut: 25, cpPeak: 0.46,
    tsrOpt: 7.4, width: 4.5, drive: 0.94, gen: 0.93, maxRpm: 12.1, minRpm: 6.9,
    responseTime: 22, spinUp: 0.44, refDb: 46.5,
    rotorMass: 62, towerLoad: 58,
    claim: 'A downwind rotor with coned, ultralight blades. At the same swept area it makes the same power; the gain is in rotor mass and tower load.',
    caveat: 'The mass and load figures are assumptions for a concept rotor, not a design study. No aeroelastic tailoring is modelled, and the power curve is identical to the conventional rotor on purpose.',
  },
};
export const TYPES = ['HAWT', 'BIO_HAWT', 'MULTI', 'DOWNWIND'];
export const modelParameters = (t) => MODELS[t] || MODELS.HAWT;

const cpAt = (tsr, type) => {
  const m = modelParameters(type);
  const raw = m.cpPeak * Math.exp(-Math.pow((tsr - m.tsrOpt) / m.width, 2)) * (1 - Math.exp(-Math.max(0, tsr) / 1.15));
  return clamp(raw, 0, type === 'VAWT' ? 0.45 : 0.593);
};

/* Tubercle modifier: a fitted factor, not measured data.
   Direction and rough size come from Ke et al., Energy 239 (2022) 122186, a CFD
   study of tubercles on the NREL Phase VI blade: performance drops at or below
   7 m/s, and tubercles covering the outer 60% of the span clear the backflow
   region and pay off at higher wind. The review in Energy Sources Part A
   (2024, doi:10.1080/15567036.2024.2321294) reports the same shape, with
   amplitude the dominant parameter and the large gains in post-stall flow.
   The curve below is deliberately small at the low end: the literature's big
   numbers come from post-stall angles, not from rated operation. */
const TUBERCLE_CURVE = [
  [0, -0.035], [4, -0.035], [6, -0.012], [7, 0], [9, 0], [11, 0],
  [12, 0.01], [14, 0.04], [17, 0.08], [20, 0.12], [30, 0.14],
];
export function tubercleFactor(wind) {
  const v = Math.max(0, wind);
  for (let i = 1; i < TUBERCLE_CURVE.length; i++) {
    const [v0, f0] = TUBERCLE_CURVE[i - 1];
    const [v1, f1] = TUBERCLE_CURVE[i];
    if (v <= v1) return f0 + ((f1 - f0) * (v - v0)) / (v1 - v0);
  }
  return TUBERCLE_CURVE[TUBERCLE_CURVE.length - 1][1];
}

const yawFactor = (type, p) =>
  type === 'VAWT' || p.yawMode !== 'fixed' ? 1 : Math.pow(Math.max(0, Math.cos(rad(Math.abs(((p.direction + 180) % 360) - 180)))), 1.88);

export function effectiveWind(p, time = 0) {
  const intensity = clamp((p.turbulence || 0) / 100, 0, 0.3);
  const gust = 0.62 * Math.sin(time * 0.32) + 0.38 * Math.sin(time * 0.11 + 1.2);
  return Math.max(0, p.wind * (1 + intensity * 0.18 * gust));
}

function estimateAcoustic(type, p, { wind, rpm, tsr, cp, yaw }) {
  const m = modelParameters(type);
  if (rpm < 0.15 || wind < 0.3) return 0;
  const referenceRpm = (m.tsrOpt * Math.max(wind, m.cutIn)) / m.radius * 60 / TWO_PI;
  const speedRatio = clamp(rpm / Math.max(referenceRpm, 1), 0.01, 1);
  const rotorSpeedEffect = 20 * Math.log10(speedRatio);
  const windEffect = 8 * Math.log10(Math.max(wind, 1) / 8);
  const turbulenceEffect = 2.5 * Math.sqrt(clamp((p.turbulence || 0) / 30, 0, 1));
  const cpEffect = 2.5 * Math.sqrt(clamp(cp / Math.max(m.cpPeak, 0.01), 0, 1));
  const yawEffect = type !== 'VAWT' ? 2.5 * (1 - clamp(yaw, 0, 1)) : 0;
  const tsrRatio = tsr / Math.max(m.tsrOpt, 0.1);
  const dynamicStallEffect = type === 'VAWT' && tsrRatio > 0 ? 2.2 * clamp((0.55 - tsrRatio) / 0.55, 0, 1) : 0;
  const bioReduction = type === 'BIO_HAWT' ? 2.6 * clamp((speedRatio - 0.8) / 0.45, 0, 1) : 0;
  return clamp(m.refDb + rotorSpeedEffect + windEffect + turbulenceEffect + cpEffect + yawEffect + dynamicStallEffect - bioReduction, 20, 90);
}

export function evaluate(type, p, state = { omega: 0 }, time = 0) {
  const m = modelParameters(type);
  const v = effectiveWind(p, time);
  const rho = clamp(p.density || 1.225, 0.8, 1.4);
  const omega = Math.max(0, state.omega || 0);
  const shutdown = v < m.cutIn || v >= m.cutOut;
  const windPower = 0.5 * rho * m.area * v ** 3;
  const tsr = v > 0 ? (omega * m.radius) / v : 0;
  const yaw = yawFactor(type, p);
  const tubercle = type === 'BIO_HAWT' ? 1 + tubercleFactor(v) : 1;
  /* shark-skin riblets: a small skin-friction gain, flat across the range */
  const riblets = type === 'BIO_HAWT' ? 1.012 : 1;
  /* samara hub cone: better starting torque, so it lifts the bottom of the curve
     rather than the peak */
  const samara = type === 'BIO_HAWT' && tsr > 0
    ? 1 + 0.09 * clamp(1 - tsr / Math.max(m.tsrOpt, 0.1), 0, 1)
    : 1;
  const cp = shutdown ? 0 : clamp(cpAt(tsr, type) * yaw * tubercle * riblets * samara, 0, 0.593);
  const arrayLoss = type === 'MULTI' ? 1 - (m.arrayLoss || 0) : 1;
  const rotorPower = windPower * cp * arrayLoss;
  const electrical = shutdown ? 0 : rotorPower * m.drive * m.gen * clamp(p.load, 0, 1);
  const rpm = (omega * 60) / TWO_PI;
  const noise = estimateAcoustic(type, p, { wind: v, rpm, tsr, cp, yaw });
  return {
    type, area: m.area, windPower, rotorPower, electrical, cp, tubercle, riblets, samara, arrayLoss, etaDrive: m.drive, etaGen: m.gen,
    rotorMass: m.rotorMass, towerLoad: m.towerLoad,
    rpm, omega, tsr, yawFactor: yaw, tipSpeed: omega * m.radius, noise, shutdown,
    cutIn: m.cutIn, cutOut: m.cutOut, wind: v,
  };
}

/* Steady state at the current conditions: the speed controller drives the rotor to
   tsrOpt * v / R, bounded by the design's RPM limits. Used for the idle readout and
   for the three-way comparison, so the page never shows a wall of zeros. */
export function steadyState(type, p) {
  const m = modelParameters(type);
  const v = effectiveWind(p, 0);
  const targetRpm = clamp(((m.tsrOpt * v) / m.radius) * 60 / TWO_PI, m.minRpm, m.maxRpm);
  return evaluate(type, p, { omega: (targetRpm * TWO_PI) / 60 }, 0);
}

export function stepRotor(type, p, previous, dt, time = 0) {
  const m = modelParameters(type);
  const steps = Math.max(1, Math.ceil(Math.max(0, dt) / 0.02));
  const h = Math.max(0, dt) / steps;
  let omega = Math.max(0, previous.omega || 0);
  for (let i = 0; i < steps; i++) {
    const v = effectiveWind(p, time + i * h);
    if (v < m.cutIn || v >= m.cutOut) {
      omega *= Math.exp(-h / (v >= m.cutOut ? 2.5 : 4.5));
      continue;
    }
    const targetRpm = clamp(((m.tsrOpt * v) / m.radius) * 60 / TWO_PI, m.minRpm, m.maxRpm);
    const target = (targetRpm * TWO_PI) / 60;
    const maxStep = (m.spinUp * TWO_PI) / 60 * h;
    omega += clamp(target - omega, -maxStep, maxStep);
    omega = clamp(omega, 0, m.maxRpm * (TWO_PI / 60) * 1.03);
  }
  return evaluate(type, p, { omega }, time + dt);
}

export function operatingState(out, running, paused) {
  if (paused) return { label: 'Paused', tone: 'idle' };
  if (!running) return { label: 'Idle', tone: 'idle' };
  if (out.wind < out.cutIn) return { label: 'Below cut-in', tone: 'warn' };
  if (out.wind >= out.cutOut) return { label: 'Protective shutdown', tone: 'warn' };
  if (out.electrical <= 0.01 || out.cp < 0.05) return { label: 'Low output', tone: 'warn' };
  return { label: 'Generating', tone: 'good' };
}
