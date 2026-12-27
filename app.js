/**
 * ARES-IX Orbital Launch Telemetry HUD
 * Autonomous Numerical Flight Integrator & Live Broadcast HUD
 */

(function () {
  "use strict";

  // Physics constants & Earth parameters
  const G = 6.6743e-11;
  const M_EARTH = 5.972e24;
  const R_EARTH = 6371000; // meters
  const MU = G * M_EARTH;

  // Vehicle Parameters (Two-Stage Orbital Rocket)
  // Stage 1: Titan-9 (9 engines, LOX/RP-1)
  const STAGE1_DRY_MASS = 25000; // kg
  const STAGE1_PROP_MASS = 410000; // kg
  const STAGE1_THRUST_SL = 7450000; // N (7,450 kN)
  const STAGE1_ISP_SL = 282; // s
  const STAGE1_ISP_VAC = 311; // s
  const STAGE1_BURN_TIME = 162; // s

  // Stage 2: Vacuum Orbiter (1 engine MVAC)
  const STAGE2_DRY_MASS = 4000; // kg
  const STAGE2_PROP_MASS = 92000; // kg
  const STAGE2_THRUST_VAC = 934000; // N (934 kN)
  const STAGE2_ISP_VAC = 348; // s
  const PAYLOAD_MASS = 8500; // kg

  // State Variables
  let simTime = 0; // seconds
  let timeWarp = 1.0;
  let running = true;
  let aborted = false;
  let throttle = 1.0; // 0.4 to 1.0

  let altitude = 0; // meters
  let downrange = 0; // meters
  let velocityX = 0; // m/s horizontal
  let velocityY = 0; // m/s vertical
  let pitchDeg = 90; // degrees from horizontal (90 = vertical up)
  let yawDeg = 97.4;
  let rollDeg = 0;

  let s1Propellant = STAGE1_PROP_MASS;
  let s2Propellant = STAGE2_PROP_MASS;
  let currentStage = 1; // 1 = Booster, 2 = Upper Stage, 3 = In Orbit
  let stage1Jettisoned = false;
  let secoReached = false;

  // Event sequence flags
  const eventsTriggered = {
    ignition: false,
    liftoff: false,
    maxq: false,
    meco: false,
    sep: false,
    ses1: false,
    seco: false,
  };

  // Trajectory history for canvas
  const trajectoryPoints = [];
  const maxPoints = 500;

  // Audio effects via Web Audio API
  let audioCtx = null;
  function initAudio() {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) audioCtx = new AudioContextClass();
    }
  }

  function playBeep(freq = 880, duration = 0.08, type = "sine") {
    if (!audioCtx) return;
    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.05, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch (e) {}
  }

  // DOM Elements
  const metClock = document.getElementById("met-clock");
  const valAltitude = document.getElementById("val-altitude");
  const valVelocity = document.getElementById("val-velocity");
  const valMach = document.getElementById("val-mach");
  const valAccel = document.getElementById("val-accel");
  const valQ = document.getElementById("val-q");
  const valDownrange = document.getElementById("val-downrange");

  const barAlt = document.getElementById("bar-alt");
  const barVel = document.getElementById("bar-vel");
  const barMach = document.getElementById("bar-mach");
  const barAccel = document.getElementById("bar-accel");
  const barQ = document.getElementById("bar-q");
  const barDownrange = document.getElementById("bar-downrange");

  const flightModeEl = document.getElementById("flight-mode");
  const imuAngles = document.getElementById("imu-angles");
  const footerPitch = document.getElementById("footer-pitch");

  const tankS1Lox = document.getElementById("tank-s1-lox");
  const tankS1Rp1 = document.getElementById("tank-s1-rp1");
  const pctS1Lox = document.getElementById("pct-s1-lox");
  const pctS1Rp1 = document.getElementById("pct-s1-rp1");
  const s1Thrust = document.getElementById("s1-thrust");
  const s1Status = document.getElementById("s1-status");

  const tankS2Lox = document.getElementById("tank-s2-lox");
  const tankS2Rp1 = document.getElementById("tank-s2-rp1");
  const pctS2Lox = document.getElementById("pct-s2-lox");
  const pctS2Rp1 = document.getElementById("pct-s2-rp1");
  const s2Thrust = document.getElementById("s2-thrust");
  const s2Status = document.getElementById("s2-status");
  const mvacNozzle = document.getElementById("mvac-nozzle");

  const throttleSlider = document.getElementById("throttle-slider");
  const throttleDisplay = document.getElementById("throttle-display");
  const btnLaunch = document.getElementById("btn-launch");
  const btnAbort = document.getElementById("btn-abort");
  const btnReset = document.getElementById("btn-reset");
  const logStream = document.getElementById("log-stream");
  const logCount = document.getElementById("log-count");

  const hudApogee = document.getElementById("hud-apogee");
  const hudPerigee = document.getElementById("hud-perigee");
  const hudOrbitalSpd = document.getElementById("hud-orbital-spd");
  const commLoss = document.getElementById("comm-loss");

  // Canvases
  const trajectoryCanvas = document.getElementById("trajectory-canvas");
  const trajCtx = trajectoryCanvas.getContext("2d");
  const navballCanvas = document.getElementById("navball-canvas");
  const navCtx = navballCanvas.getContext("2d");

  // Log counter
  let totalLogs = 0;
  function addLog(timeSec, msg, type = "") {
    totalLogs++;
    const row = document.createElement("div");
    row.className = "log-entry";

    const tFormatted = formatMET(timeSec);
    let classMsg = "log-msg";
    if (type) classMsg += " " + type;

    row.innerHTML = `<span class="log-t">${tFormatted}</span><span class="${classMsg}">${msg}</span>`;
    logStream.appendChild(row);
    logStream.scrollTop = logStream.scrollHeight;
    logCount.textContent = totalLogs + " EVENTS";
    if (type === "crit") playBeep(330, 0.3, "sawtooth");
    else playBeep(880, 0.05);
  }

  function formatMET(sec) {
    const s = Math.floor(sec);
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    const sign = sec >= 0 ? "T+" : "T-";
    const pad = (n) => (n < 10 ? "0" + n : n);
    return `${sign}${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }

  // Atmospheric Density (barometric formula approximation)
  function atmosphericDensity(h) {
    if (h > 100000) return 0;
    const rho0 = 1.225; // kg/m^3
    const scaleHeight = 8500; // m
    return rho0 * Math.exp(-h / scaleHeight);
  }

  // Setup initial mission events
  addLog(0, "FLIGHT COMPUTER ARMED // GUIDANCE GO", "highlight");
  addLog(0, "CRYOGENIC CHILLDOWN NOMINAL — ALL SYSTEMS GREEN");
  eventsTriggered.ignition = true;
  document.getElementById("badge-ignition").classList.add("complete");

  // Controls Event Listeners
  throttleSlider.addEventListener("input", function (e) {
    throttle = parseFloat(e.target.value) / 100;
    throttleDisplay.textContent = Math.round(throttle * 100) + "%";
    initAudio();
  });

  const warpButtons = document.querySelectorAll(".warp-btn");
  warpButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      initAudio();
      warpButtons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      timeWarp = parseFloat(btn.getAttribute("data-warp"));
      document.getElementById("warp-display").textContent = timeWarp.toFixed(1) + "×";
      addLog(simTime, `TIME WARP ENGAGED: ${timeWarp}×`);
    });
  });

  btnLaunch.addEventListener("click", () => {
    initAudio();
    if (!running && !aborted) {
      running = true;
      addLog(simTime, "COMMAND: RESUME FLIGHT PROFILE", "highlight");
    } else {
      addLog(simTime, "PRIMARY STAGE AUTONOMOUS ASCENT LOCKED", "highlight");
    }
  });

  btnAbort.addEventListener("click", () => {
    initAudio();
    aborted = true;
    running = false;
    currentStage = 0;
    addLog(simTime, "EMERGENCY ABORT TRIGGERED — ENGINE SAFING COMPLETE", "crit");
    document.getElementById("control-mode-badge").textContent = "ABORT SAFING";
    document.getElementById("control-mode-badge").style.borderColor = "var(--red-abort)";
    document.getElementById("control-mode-badge").style.color = "var(--red-abort)";
    s1Status.textContent = "ABORT SHUTDOWN";
    s1Status.className = "s-status jettisoned";
    s2Status.textContent = "INHIBITED";
    s2Status.className = "s-status jettisoned";
    document.querySelectorAll(".eng-dot").forEach((d) => d.classList.remove("on"));
    mvacNozzle.classList.remove("on");
  });

  btnReset.addEventListener("click", () => {
    window.location.reload();
  });

  // Physics Simulation Step
  let lastTimestamp = performance.now();
  function updatePhysics(dt) {
    if (!running || aborted) return;

    // Apply time warp
    const effectiveDt = dt * timeWarp;
    simTime += effectiveDt;

    // Mass calculation
    let currentMass = PAYLOAD_MASS;
    let thrust = 0;
    let isp = 300;

    const rho = atmosphericDensity(altitude);

    if (currentStage === 1) {
      // Stage 1 active
      currentMass += STAGE1_DRY_MASS + s1Propellant + STAGE2_DRY_MASS + s2Propellant;
      const ispRatio = Math.max(0, Math.min(1, altitude / 70000));
      isp = STAGE1_ISP_SL + ispRatio * (STAGE1_ISP_VAC - STAGE1_ISP_SL);

      const mdotNominal = STAGE1_THRUST_SL / (STAGE1_ISP_SL * 9.80665);
      const actualMdot = mdotNominal * throttle;
      const burned = actualMdot * effectiveDt;

      if (s1Propellant > burned) {
        s1Propellant -= burned;
        thrust = actualMdot * isp * 9.80665;
      } else {
        s1Propellant = 0;
        thrust = 0;
        currentStage = 2; // MECO & Stage 2 Transition
      }
    } else if (currentStage === 2) {
      // Stage 2 active
      currentMass += STAGE2_DRY_MASS + s2Propellant;
      isp = STAGE2_ISP_VAC;
      const mdotNominal = STAGE2_THRUST_VAC / (STAGE2_ISP_VAC * 9.80665);
      const actualMdot = mdotNominal * throttle;
      const burned = actualMdot * effectiveDt;

      if (s2Propellant > burned) {
        s2Propellant -= burned;
        thrust = actualMdot * isp * 9.80665;
      } else {
        s2Propellant = 0;
        thrust = 0;
        currentStage = 3; // SECO Orbit Achieved
        secoReached = true;
      }
    } else {
      // Coasts in orbit
      currentMass += STAGE2_DRY_MASS;
      thrust = 0;
    }

    // Gravity calculation
    const r = R_EARTH + altitude;
    const gLocal = MU / (r * r);

    // Gravity turn pitch program
    // Launch vertical up to 1.5km, then pitch over gradually towards 0 degrees (horizontal) by 160km
    if (altitude < 1200) {
      pitchDeg = 90;
    } else if (altitude < 180000) {
      const frac = Math.min(1, (altitude - 1200) / 150000);
      pitchDeg = 90 - Math.pow(frac, 0.65) * 88.5; // reaches ~1.5 deg above horizon
    } else {
      pitchDeg = Math.max(0, 1.5 - (altitude - 180000) / 100000);
    }

    const pitchRad = (pitchDeg * Math.PI) / 180;

    // Aerodynamic Drag
    const currentSpeed = Math.sqrt(velocityX * velocityX + velocityY * velocityY);
    const speedOfSound = 320; // m/s approximation
    const mach = currentSpeed / speedOfSound;

    const crossSectionArea = 10.5; // m^2
    const cd = mach > 0.9 && mach < 1.4 ? 0.42 : 0.28;
    const dynamicPressureQ = 0.5 * rho * currentSpeed * currentSpeed; // Pa
    const dragForce = dynamicPressureQ * crossSectionArea * cd; // N

    const dragX = currentSpeed > 0 ? (dragForce * (velocityX / currentSpeed)) : 0;
    const dragY = currentSpeed > 0 ? (dragForce * (velocityY / currentSpeed)) : 0;

    // Acceleration components
    const thrustX = thrust * Math.cos(pitchRad);
    const thrustY = thrust * Math.sin(pitchRad);

    // Centrifugal acceleration term for round Earth
    const centrifugalA = (velocityX * velocityX) / r;

    const accelX = (thrustX - dragX) / currentMass;
    const accelY = (thrustY - dragY) / currentMass - gLocal + centrifugalA;

    // Integrate velocities & positions
    velocityX += accelX * effectiveDt;
    velocityY += accelY * effectiveDt;

    altitude += velocityY * effectiveDt;
    downrange += velocityX * effectiveDt;

    const totalG = Math.sqrt(accelX * accelX + (accelY + gLocal) * (accelY + gLocal)) / 9.80665;

    // Milestone triggers
    if (simTime >= 2.0 && !eventsTriggered.liftoff) {
      eventsTriggered.liftoff = true;
      document.getElementById("badge-liftoff").classList.add("complete");
      addLog(simTime, "LIFTOFF CONFIRMED! TOWER CLEARED", "highlight");
    }

    if (dynamicPressureQ > 32000 && !eventsTriggered.maxq) {
      eventsTriggered.maxq = true;
      document.getElementById("badge-maxq").classList.add("complete");
      addLog(simTime, `MAX-Q: VEHICLE PASSING MAXIMUM DYNAMIC PRESSURE (${(dynamicPressureQ / 1000).toFixed(1)} KPA)`, "highlight");
    }

    if (currentStage === 2 && !eventsTriggered.meco) {
      eventsTriggered.meco = true;
      document.getElementById("badge-meco").classList.add("complete");
      addLog(simTime, "MECO — MAIN ENGINE CUTOFF", "highlight");
      s1Status.textContent = "BOOSTER MECO";
      s1Status.className = "s-status standby";
      document.querySelectorAll(".eng-dot").forEach((d) => d.classList.remove("on"));
    }

    if (currentStage === 2 && simTime > 165 && !eventsTriggered.sep) {
      eventsTriggered.sep = true;
      stage1Jettisoned = true;
      document.getElementById("badge-sep").classList.add("complete");
      addLog(simTime, "STAGE 1 PNEUMATIC SEPARATION CONFIRMED", "highlight");
      s1Status.textContent = "BOOSTER JETTISONED";
      s1Status.className = "s-status jettisoned";
    }

    if (currentStage === 2 && simTime > 168 && !eventsTriggered.ses1) {
      eventsTriggered.ses1 = true;
      document.getElementById("badge-ses").classList.add("complete");
      addLog(simTime, "SES-1: SECOND STAGE VACUUM ENGINE IGNITION", "highlight");
      s2Status.textContent = "MVAC FIRING";
      s2Status.className = "s-status active";
      mvacNozzle.classList.add("on");
    }

    if (secoReached && !eventsTriggered.seco) {
      eventsTriggered.seco = true;
      document.getElementById("badge-orbit").classList.add("complete");
      addLog(simTime, "SECO-1: SECOND STAGE CUTOFF — NOMINAL POLAR ORBIT INSERTION!", "highlight");
      s2Status.textContent = "ORBIT INSERTION";
      s2Status.className = "s-status active";
      mvacNozzle.classList.remove("on");
      flightModeEl.textContent = "ORBITAL OPERATIONS";
      flightModeEl.style.color = "var(--green-nominal)";
    }

    // Orbital calculations (Vis-Viva equation)
    const currentV = Math.sqrt(velocityX * velocityX + velocityY * velocityY);
    // Specific orbital energy epsilon = v^2/2 - mu/r
    const epsilon = (currentV * currentV) / 2 - MU / r;
    let semiMajorAxis = 0;
    let apogeeKm = altitude / 1000;
    let perigeeKm = -6371;

    if (epsilon < 0) {
      semiMajorAxis = -MU / (2 * epsilon);
      // Specific angular momentum h = r * v_horizontal
      const hMomentum = r * Math.abs(velocityX);
      const eccentricitySq = 1 + (2 * epsilon * hMomentum * hMomentum) / (MU * MU);
      const eccentricity = Math.sqrt(Math.max(0, eccentricitySq));
      const rApogee = semiMajorAxis * (1 + eccentricity);
      const rPerigee = semiMajorAxis * (1 - eccentricity);
      apogeeKm = (rApogee - R_EARTH) / 1000;
      perigeeKm = (rPerigee - R_EARTH) / 1000;
    }

    // Record trajectory point
    trajectoryPoints.push({
      downrange: downrange / 1000, // km
      altitude: altitude / 1000, // km
      stage: currentStage,
    });
    if (trajectoryPoints.length > maxPoints) trajectoryPoints.shift();

    // Render Metrics into HUD
    renderHUD({
      altKm: altitude / 1000,
      velMs: currentSpeed,
      mach: mach,
      gForce: totalG,
      qKpa: dynamicPressureQ / 1000,
      downrangeKm: downrange / 1000,
      thrustKn: thrust / 1000,
      apogeeKm: Math.max(0, apogeeKm),
      perigeeKm: perigeeKm,
    });
  }

  function renderHUD(data) {
    metClock.textContent = formatMET(simTime);
    valAltitude.textContent = data.altKm.toFixed(1);
    valVelocity.textContent = Math.round(data.velMs);
    valMach.textContent = data.mach.toFixed(2);
    valAccel.textContent = data.gForce.toFixed(2);
    valQ.textContent = data.qKpa.toFixed(1);
    valDownrange.textContent = data.downrangeKm.toFixed(1);

    // Bars
    barAlt.style.width = Math.min(100, (data.altKm / 420) * 100) + "%";
    barVel.style.width = Math.min(100, (data.velMs / 8000) * 100) + "%";
    barMach.style.width = Math.min(100, (data.mach / 25) * 100) + "%";
    barAccel.style.width = Math.min(100, (data.gForce / 5) * 100) + "%";
    barQ.style.width = Math.min(100, (data.qKpa / 40) * 100) + "%";
    barDownrange.style.width = Math.min(100, (data.downrangeKm / 1200) * 100) + "%";

    // Attitude readout
    imuAngles.textContent = `P: ${pitchDeg >= 0 ? "+" : ""}${Math.round(pitchDeg)}° | Y: 097° | R: 000°`;
    footerPitch.textContent = pitchDeg.toFixed(1) + "°";

    // Tanks
    const pctS1 = Math.max(0, Math.min(100, Math.round((s1Propellant / STAGE1_PROP_MASS) * 100)));
    tankS1Lox.style.height = pctS1 + "%";
    tankS1Rp1.style.height = pctS1 + "%";
    pctS1Lox.textContent = pctS1 + "%";
    pctS1Rp1.textContent = pctS1 + "%";

    const pctS2 = Math.max(0, Math.min(100, Math.round((s2Propellant / STAGE2_PROP_MASS) * 100)));
    tankS2Lox.style.height = pctS2 + "%";
    tankS2Rp1.style.height = pctS2 + "%";
    pctS2Lox.textContent = pctS2 + "%";
    pctS2Rp1.textContent = pctS2 + "%";

    if (currentStage === 1) {
      s1Thrust.textContent = Math.round(data.thrustKn).toLocaleString();
      s2Thrust.textContent = "0";
    } else if (currentStage === 2) {
      s1Thrust.textContent = "0";
      s2Thrust.textContent = Math.round(data.thrustKn).toLocaleString();
    } else {
      s1Thrust.textContent = "0";
      s2Thrust.textContent = "0";
    }

    // Orbital readouts
    hudApogee.textContent = data.apogeeKm.toFixed(1) + " KM";
    hudPerigee.textContent = (data.perigeeKm > 0 ? "+" : "") + data.perigeeKm.toFixed(1) + " KM";
    hudOrbitalSpd.textContent = Math.round(data.velMs) + " M/S";

    // Random comm latency flicker
    commLoss.textContent = `COMM LOSS: ${(Math.random() * 0.05).toFixed(2)}s`;
  }

  // Draw Artificial Horizon / Navball
  function drawNavball() {
    const w = navballCanvas.width;
    const h = navballCanvas.height;
    navCtx.clearRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h / 2;
    const r = 58;

    navCtx.save();
    navCtx.beginPath();
    navCtx.arc(cx, cy, r, 0, Math.PI * 2);
    navCtx.clip();

    // Pitch offset
    // 90 deg = sky full (cy + r)
    // 0 deg = horizon at center (cy)
    const pitchOffset = ((pitchDeg - 45) / 45) * (r * 0.85);

    // Sky half
    navCtx.fillStyle = "#023e8a";
    navCtx.fillRect(cx - r, cy - r, r * 2, r * 2);

    // Ground half (below horizon)
    navCtx.fillStyle = "#7f4f24";
    navCtx.beginPath();
    navCtx.rect(cx - r, cy + pitchOffset, r * 2, r * 2);
    navCtx.fill();

    // Horizon line
    navCtx.strokeStyle = "#ffffff";
    navCtx.lineWidth = 2;
    navCtx.beginPath();
    navCtx.moveTo(cx - r, cy + pitchOffset);
    navCtx.lineTo(cx + r, cy + pitchOffset);
    navCtx.stroke();

    // Pitch ladder lines
    navCtx.strokeStyle = "rgba(255, 255, 255, 0.4)";
    navCtx.lineWidth = 1;
    for (let deg = -60; deg <= 90; deg += 30) {
      if (deg === 0) continue;
      const ladderY = cy + pitchOffset - (deg / 45) * (r * 0.85);
      if (ladderY > cy - r && ladderY < cy + r) {
        navCtx.beginPath();
        navCtx.moveTo(cx - 20, ladderY);
        navCtx.lineTo(cx + 20, ladderY);
        navCtx.stroke();
      }
    }

    navCtx.restore();

    // Outer ring
    navCtx.strokeStyle = "rgba(0, 240, 255, 0.6)";
    navCtx.lineWidth = 2;
    navCtx.beginPath();
    navCtx.arc(cx, cy, r, 0, Math.PI * 2);
    navCtx.stroke();
  }

  // Draw 2D Trajectory Profile & Earth Curvature
  function drawTrajectory() {
    const w = trajectoryCanvas.width;
    const h = trajectoryCanvas.height;
    trajCtx.clearRect(0, 0, w, h);

    // Background starfield dots
    trajCtx.fillStyle = "rgba(255, 255, 255, 0.2)";
    for (let i = 0; i < 40; i++) {
      const sx = ((i * 97) % w);
      const sy = ((i * 139) % (h - 80));
      trajCtx.fillRect(sx, sy, 1.5, 1.5);
    }

    // Coordinate conversion
    // X axis: 0 to 1200 km downrange -> map to 40 .. w - 40
    // Y axis: 0 to 450 km altitude -> map to h - 50 .. 40
    const padL = 50;
    const padR = w - 40;
    const padB = h - 40;
    const padT = 30;

    const maxDownrangeKm = 1200;
    const maxAltitudeKm = 450;

    function toScreenX(km) {
      return padL + (km / maxDownrangeKm) * (padR - padL);
    }
    function toScreenY(km) {
      return padB - (km / maxAltitudeKm) * (padB - padT);
    }

    // Grid lines
    trajCtx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    trajCtx.lineWidth = 1;
    trajCtx.setLineDash([4, 4]);

    for (let alt = 100; alt <= 400; alt += 100) {
      const y = toScreenY(alt);
      trajCtx.beginPath();
      trajCtx.moveTo(padL, y);
      trajCtx.lineTo(padR, y);
      trajCtx.stroke();

      trajCtx.fillStyle = "rgba(0, 240, 255, 0.4)";
      trajCtx.font = "9px monospace";
      trajCtx.fillText(`${alt} KM`, 10, y + 3);
    }

    for (let dr = 200; dr <= 1000; dr += 200) {
      const x = toScreenX(dr);
      trajCtx.beginPath();
      trajCtx.moveTo(x, padT);
      trajCtx.lineTo(x, padB);
      trajCtx.stroke();

      trajCtx.fillStyle = "rgba(255, 255, 255, 0.3)";
      trajCtx.fillText(`${dr} KM`, x - 15, padB + 16);
    }
    trajCtx.setLineDash([]);

    // Target Orbit Dotted Reference Arc (420 km circular)
    trajCtx.strokeStyle = "rgba(0, 255, 136, 0.4)";
    trajCtx.lineWidth = 1.5;
    trajCtx.setLineDash([6, 6]);
    trajCtx.beginPath();
    trajCtx.moveTo(padL, toScreenY(420));
    trajCtx.lineTo(padR, toScreenY(420));
    trajCtx.stroke();
    trajCtx.setLineDash([]);
    trajCtx.fillStyle = "var(--green-nominal)";
    trajCtx.fillText("TARGET ORBIT: 420 KM", padR - 140, toScreenY(420) - 6);

    // Kármán Line (100 KM)
    trajCtx.strokeStyle = "rgba(255, 183, 3, 0.3)";
    trajCtx.lineWidth = 1;
    trajCtx.beginPath();
    trajCtx.moveTo(padL, toScreenY(100));
    trajCtx.lineTo(padR, toScreenY(100));
    trajCtx.stroke();
    trajCtx.fillStyle = "rgba(255, 183, 3, 0.6)";
    trajCtx.fillText("KÁRMÁN LINE (100 KM SPACE BOUNDARY)", padL + 10, toScreenY(100) - 4);

    // Earth Horizon / Surface Arc
    trajCtx.fillStyle = "#0c1d3b";
    trajCtx.beginPath();
    trajCtx.moveTo(padL, padB);
    trajCtx.lineTo(padR, padB);
    trajCtx.lineTo(padR, h);
    trajCtx.lineTo(padL, h);
    trajCtx.closePath();
    trajCtx.fill();

    trajCtx.strokeStyle = "#00f0ff";
    trajCtx.lineWidth = 2;
    trajCtx.beginPath();
    trajCtx.moveTo(padL, padB);
    trajCtx.lineTo(padR, padB);
    trajCtx.stroke();

    // Actual Vehicle Flight Path Arc
    if (trajectoryPoints.length > 1) {
      trajCtx.beginPath();
      trajCtx.strokeStyle = "rgba(0, 240, 255, 0.9)";
      trajCtx.lineWidth = 2.5;
      trajCtx.shadowColor = "#00f0ff";
      trajCtx.shadowBlur = 10;

      for (let i = 0; i < trajectoryPoints.length; i++) {
        const p = trajectoryPoints[i];
        const sx = toScreenX(p.downrange);
        const sy = toScreenY(p.altitude);
        if (i === 0) trajCtx.moveTo(sx, sy);
        else trajCtx.lineTo(sx, sy);
      }
      trajCtx.stroke();
      trajCtx.shadowBlur = 0;

      // Current Vehicle Position Marker
      const latest = trajectoryPoints[trajectoryPoints.length - 1];
      const curX = toScreenX(latest.downrange);
      const curY = toScreenY(latest.altitude);

      // Rocket Icon / Reticle
      trajCtx.fillStyle = "#ff0055";
      trajCtx.beginPath();
      trajCtx.arc(curX, curY, 5, 0, Math.PI * 2);
      trajCtx.fill();

      trajCtx.strokeStyle = "#ffffff";
      trajCtx.lineWidth = 1.5;
      trajCtx.beginPath();
      trajCtx.arc(curX, curY, 8, 0, Math.PI * 2);
      trajCtx.stroke();

      // Velocity Vector Arrow
      const arrowLength = 22;
      const arrowAngle = (pitchDeg * Math.PI) / 180;
      const endX = curX + arrowLength * Math.cos(arrowAngle);
      const endY = curY - arrowLength * Math.sin(arrowAngle);

      trajCtx.strokeStyle = "#ffb703";
      trajCtx.lineWidth = 2;
      trajCtx.beginPath();
      trajCtx.moveTo(curX, curY);
      trajCtx.lineTo(endX, endY);
      trajCtx.stroke();

      // Vehicle Tag
      trajCtx.fillStyle = "#ffffff";
      trajCtx.font = "bold 10px monospace";
      trajCtx.fillText("ARES-IX", curX + 12, curY + 4);
    }
  }

  // Animation Loop
  function tick(timestamp) {
    const dt = Math.min(0.1, (timestamp - lastTimestamp) / 1000);
    lastTimestamp = timestamp;

    updatePhysics(dt);
    drawNavball();
    drawTrajectory();

    requestAnimationFrame(tick);
  }

  requestAnimationFrame(tick);
})();
