# Orbital HUD Agent Skill

## Metadata
- Name: orbital-hud
- URL: https://themoonlightlabs.github.io/orbital-hud/
- Category: interactive_web_app / aerospace_telemetry

## Interface Specification
The web app executes client-side orbital trajectory simulation with deterministic physics:
- Input parameters: throttle (0.4 - 1.0), time-warp multiplier (1.0x - 10.0x), abort trigger.
- Computed telemetry: altitude (km), velocity (m/s), Mach, acceleration (G), dynamic pressure Q (kPa), downrange (km), apogee (km), perigee (km).
- All calculations occur in-browser via JavaScript numerical integration.
