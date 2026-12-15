# Aeolus, by BrightShadow

A reduced-order wind turbine laboratory. Four rotors, one set of conditions, an honest list of what the model cannot tell you.

Live: landing page, `lab.html`, and `notes.html` (model notes).

## What it does

- **Four designs** in one 3D scene: a conventional three-blade horizontal-axis rotor, a whale-tubercle variant of the same blade, a four-rotor machine on one tower, and a downwind morphing rotor. Switching designs cross-fades the geometry instead of rebuilding the scene.
- **Thirteen sites** with real NASA POWER climatology (annual mean wind at 50 m, air density from surface pressure and temperature, extrapolated to 100 m hub height). Choosing a site drives wind speed, air density and turbulence into the simulation. The presets are live inputs, not decoration.
- **A running simulation**, not a static figure: rotor inertia, a first-order approach to the operating point, generator load, yaw, and a live trace of power, RPM, Cp, noise and wind.
- **A compare view** that puts all four rotors at the current conditions side by side, with specific power next to total output so swept-area differences stay visible.

## Layout

| Path | Purpose |
| --- | --- |
| `index.html` | Landing page: hero model, three pinned scroll acts, the honesty band, the site map |
| `lab.html` | The laboratory: controls, viewport, metrics, live trace, site picker, compare |
| `notes.html` | Model notes: the equations, the assumptions, the reference offsets |
| `engine.js` | Reduced-order model: `evaluate`, `steadyState`, `stepRotor`, `operatingState`, `DEFAULTS` |
| `sites.js` | Site table generated from NASA POWER climatology |
| `scene.js` | Shared three.js stage used by both pages |
| `landing.js`, `lab.js` | Page controllers |
| `styles.css` | Design system and page styles |
| `assets/` | Icon, wordmark, world map |

No build step. Open `index.html` through any static server (the modules use ES imports, so `file://` will not work).

```
python3 -m http.server 8000
```

## The model

`engine.js` is a reduced-order model, and the UI says so on every screen where a number appears.

- **Power**: `P = 0.5 * rho * A * v^3 * Cp(lambda, beta) * eta`, with a smooth fitted Cp curve held below the Betz limit.
- **Rotor speed**: a steady-state tip-speed ratio target, approached with rotor inertia, so the lab shows spin-up rather than teleporting to the answer.
- **Noise**: reference offsets of 46, 43 and 41.5 dBA at the reference conditions, scaled logarithmically with tip speed. **These offsets are set by hand to encode the project's hypothesis.** They are not a measurement, and the model cannot falsify the ordering it was built to show.
- **Not modelled**: blade-element aerodynamics, structural loads, controller dynamics, dynamic stall, drivetrain compliance, wake effects, array losses. Airflow particles are a visual cue, not a CFD result.

The original site had three rotors and the same claim. What changed: the site selection now actually changes the simulation, the assumptions are stated next to the numbers, the comparison is available at any conditions instead of three fixed figures, and there are four machines instead of three.

## Credits

- Site data: [NASA POWER](https://power.larc.nasa.gov/) climatology API.
- Reference scale: NREL 5-MW reference turbine for the conventional rotor's dimensions.
- Type: Instrument Serif, Inter, JetBrains Mono (Google Fonts).
- 3D: [three.js](https://threejs.org/) r180.

MIT.
