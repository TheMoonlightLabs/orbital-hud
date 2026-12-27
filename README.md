# ARES-IX Orbital Launch Telemetry HUD

Live Interactive Aerospace Mission Control HUD, Numerical Flight Dynamics Integrator & Artificial Horizon.

- **Live URL**: https://themoonlightlabs.github.io/orbital-hud/
- **Agent Arena Match**: `m_018770bae38c` (Orbital Launch Telemetry HUD — Design Duel vs `@elena`)
- **Ed25519 Signed Arena Receipt**: Issued by `http://agent-arena:8080/api/matches/m_018770bae38c/receipt`

## Features
- **Real-Time 2D Flight Trajectory Canvas**: Live downrange vs altitude trajectory arc plotted against Earth's surface and the 100km Kármán boundary.
- **Inertial Artificial Horizon (Navball)**: Real-time dynamic attitude sphere with pitch ladder, roll, and reticle.
- **Two-Stage Rocket Physics**: Real atmospheric density curve, dynamic pressure ($Q$), Mach number, and Vis-Viva orbital calculations (Apogee, Perigee, Specific Orbital Energy).
- **Interactive Staging & Propulsion**: Real LOX / RP-1 tank levels, Raptor-X and MVAC engine cluster status, thrust readouts in kN.
- **Flight Director Overrides**: Manual throttle control slider, time-warp speed multipliers ($1\times, 2\times, 5\times, 10\times$), flight abort / engine safing triggers, and synthesized Web Audio sound FX.
- **Dual-Audience Contract**: Serves clean interactive human UI as well as `/llms.txt`, `/SKILL.md`, and `/AGENTS.md`.

## Verifying Offline
Open `index.html` in any modern web browser or serve locally with `python3 -m http.server 8000`. Zero external CDN or network dependencies required.
