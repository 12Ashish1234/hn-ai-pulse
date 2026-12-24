const MOTION_THEMES = new Set(["aurora", "daybreak", "tokenflow", "doom", "thor", "matrix", "synthwave", "deep-sea"]);
const MATRIX_GLYPHS = "01アイウエオカキクケコサシスセソタチツテトナニヌネノABCDEF";
const AI_TOKENS = [
  "attn", "∇", "softmax", "q·kᵀ", "kv", "ctx", "embed", "fp8",
  "σ(x)", "λ", "loss", "0.94", "128k", "gelu", "logit", "tok",
  "MoE", "RoPE", "norm", "bf16", "π", "cos", "relu", "Δw",
];

const reducedMotionQuery =
  typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

let canvas = null;
let ctx = null;
let width = 0;
let height = 0;
let dpr = 1;
let activeTheme = null;
let rafId = null;
let lastTime = 0;
let elapsed = 0;
let scrollY = 0;
let lastScrollY = 0;
let scrollBoost = 0;

// Theme particle states
let auroraParticles = [];
let auroraBeams = [];
let daybreakParticles = [];
let daybreakRibbons = [];
const DOOM_BG_URL = "/static/assets/doom-bg.jpg";
const DOOM_HAND_U = 0.625;
const DOOM_HAND_V = 0.775;

const THOR_BG_URL = "/static/assets/thor-bg.jpg";
const THOR_EYE_L = { u: 0.4901, v: 0.1916 };
const THOR_EYE_R = { u: 0.5253, v: 0.1963 };
const THOR_AXE = { u: 0.2096, v: 0.6331 };

// Measured anchor waypoints traced directly along the painted lightning streaks in thor-bg.jpg
const THOR_BOLTS = [
  {
    name: "leftSky",
    primary: true,
    jitter: 14,
    pts: [
      [0.19, 0.0],
      [0.22, 0.036],
      [0.23, 0.072],
      [0.27, 0.108],
      [0.275, 0.144],
      [0.285, 0.18],
      [0.285, 0.252],
      [0.305, 0.288],
      [0.335, 0.324],
      [0.29, 0.36],
    ],
  },
  {
    name: "leftForkAxe",
    primary: true,
    sparkSource: true,
    jitter: 11,
    pts: [
      [0.29, 0.36],
      [0.292, 0.426],
      [0.282, 0.48],
      [0.282, 0.507],
      [0.278, 0.561],
      [0.245, 0.606],
      [0.217, 0.652],
      [0.2096, 0.6331],
    ],
  },
  {
    name: "leftArm",
    arm: true,
    sparkSource: true,
    jitter: 9,
    pts: [
      [0.335, 0.324],
      [0.35, 0.351],
      [0.345, 0.532],
      [0.335, 0.604],
      [0.315, 0.64],
      [0.27, 0.712],
      [0.26, 0.784],
      [0.235, 0.856],
      [0.235, 0.892],
    ],
  },
  {
    name: "leftNeckFork",
    jitter: 8,
    pts: [
      [0.335, 0.324],
      [0.372, 0.292],
      [0.41, 0.272],
      [0.435, 0.255],
    ],
  },
  {
    name: "rightSky",
    primary: true,
    jitter: 15,
    pts: [
      [0.985, 0.036],
      [0.975, 0.072],
      [0.96, 0.108],
      [0.95, 0.144],
      [0.935, 0.18],
      [0.935, 0.216],
      [0.94, 0.288],
      [0.94, 0.324],
      [0.935, 0.35],
      [0.915, 0.396],
      [0.905, 0.422],
    ],
  },
  {
    name: "midRightSky",
    jitter: 12,
    pts: [
      [0.797, 0.215],
      [0.815, 0.242],
      [0.807, 0.269],
      [0.805, 0.296],
      [0.812, 0.35],
      [0.78, 0.377],
      [0.76, 0.404],
      [0.748, 0.43],
    ],
  },
  {
    name: "rightArm",
    arm: true,
    sparkSource: true,
    jitter: 10,
    pts: [
      [0.65, 0.457],
      [0.645, 0.565],
      [0.67, 0.619],
      [0.703, 0.673],
      [0.728, 0.726],
      [0.738, 0.78],
      [0.745, 0.834],
      [0.755, 0.888],
      [0.765, 0.969],
    ],
  },
  {
    name: "legLeft",
    arm: true,
    jitter: 7,
    pts: [
      [0.38, 0.82],
      [0.38, 0.847],
      [0.38, 0.874],
      [0.37, 0.901],
      [0.365, 0.928],
      [0.36, 0.982],
    ],
  },
  {
    name: "legRight",
    arm: true,
    jitter: 7,
    pts: [
      [0.605, 0.855],
      [0.605, 0.901],
      [0.608, 0.928],
      [0.616, 0.965],
    ],
  },
];

let tokenStreams = [];
let doomEmbers = [];
let doomHandParticles = [];
let doomWisps = [];
let doomImg = null;
let doomImgLoaded = false;
let doomImgFailed = false;
let thorBoltStates = [];
let thorSparks = [];
let thorRain = [];
let thorImg = null;
let thorImgLoaded = false;
let thorImgFailed = false;
let thorStormCooldown = 0.8;
let thorAmbientFlash = 0;
let matrixColumns = [];
let synthStars = [];
let seaBubbles = [];

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function initAuroraState() {
  auroraParticles = Array.from({ length: 68 }, () => ({
    x: rand(0, width),
    y: rand(0, height),
    vx: rand(-10, 14),
    vy: rand(-34, -14),
    r: rand(1.1, 2.6),
    phase: rand(0, Math.PI * 2),
    color: Math.random() < 0.45 ? "56, 189, 248" : Math.random() < 0.78 ? "192, 132, 252" : "45, 212, 191",
  }));
  auroraBeams = [
    { x: -300, y: height * 0.22, speed: 340, delay: 0.4 },
    { x: -450, y: height * 0.64, speed: 290, delay: 3.2 },
  ];
}

function initMatrixState() {
  const colSpacing = 22;
  const count = Math.max(20, Math.ceil(width / colSpacing));
  matrixColumns = Array.from({ length: count }, (_, i) => ({
    x: i * colSpacing + 6,
    y: rand(-height, height),
    speed: rand(85, 210),
    len: Math.floor(rand(10, 24)),
    stepTimer: rand(0, 0.15),
    chars: Array.from({ length: 24 }, () =>
      MATRIX_GLYPHS[Math.floor(Math.random() * MATRIX_GLYPHS.length)]
    ),
  }));
}

function initSynthState() {
  synthStars = Array.from({ length: 85 }, () => ({
    x: rand(0, width),
    y: rand(0, height * 0.48),
    r: rand(0.6, 1.9),
    phase: rand(0, Math.PI * 2),
    speed: rand(1.2, 3.0),
  }));
}

function initSeaState() {
  seaBubbles = Array.from({ length: 50 }, () => ({
    x: rand(0, width),
    y: rand(0, height),
    r: rand(2, 9),
    vy: rand(24, 72),
    swayAmp: rand(10, 28),
    swayFreq: rand(0.6, 1.6),
    phase: rand(0, Math.PI * 2),
    tint: Math.random() < 0.6 ? "34, 211, 238" : "52, 211, 153",
  }));
}

function initDaybreakState() {
  daybreakParticles = Array.from({ length: 58 }, () => ({
    x: rand(0, width),
    y: rand(0, height),
    vx: rand(-12, 16),
    vy: rand(-26, -10),
    r: rand(1.4, 3.0),
    phase: rand(0, Math.PI * 2),
    color: Math.random() < 0.4 ? "79, 70, 229" : Math.random() < 0.75 ? "14, 165, 233" : "244, 114, 182",
  }));
  daybreakRibbons = [
    { x: -320, y: height * 0.28, speed: 300, delay: 0.6 },
    { x: -460, y: height * 0.72, speed: 250, delay: 3.4 },
  ];
}

function initTokenflowState() {
  tokenStreams = Array.from({ length: 38 }, () => {
    const depth = rand(0.35, 1.0);
    return {
      x: rand(0, width),
      y: rand(0, height),
      vy: rand(14, 34) * depth,
      vx: rand(-5, 5),
      depth,
      phase: rand(0, Math.PI * 2),
      swayAmp: rand(6, 18) * depth,
      text: AI_TOKENS[Math.floor(Math.random() * AI_TOKENS.length)],
      color: Math.random() < 0.42 ? "167, 139, 250" : Math.random() < 0.74 ? "251, 146, 60" : "56, 189, 248",
    };
  });
}

function ensureDoomImage() {
  if (doomImg || doomImgFailed || typeof Image === "undefined") return;
  doomImg = new Image();
  doomImg.onload = () => {
    doomImgLoaded = true;
    if (activeTheme === "doom") drawFrame(0.008);
  };
  doomImg.onerror = () => {
    doomImgFailed = true;
  };
  doomImg.src = DOOM_BG_URL;
}

function resetDoomHandParticle(p, prewarm = false) {
  p.maxLife = rand(1.15, 2.55);
  p.age = prewarm ? rand(0, p.maxLife) : 0;
  p.ox = rand(-22, 22);
  p.oy = rand(-10, 10);
  // Upward-left drift follows the painted emerald energy rising toward Doom's chest
  p.vx = rand(-52, 22);
  p.vy = rand(52, 168);
  p.r = rand(1.1, 3.2);
  p.swayAmp = rand(10, 34);
  p.swayFreq = rand(1.8, 3.9);
  p.phase = rand(0, Math.PI * 2);
  p.goldTint = Math.random() < 0.14;
  p.spiralBias = rand(-0.6, 0.35);
}

function resetDoomWisp(w, prewarm = false) {
  w.maxLife = rand(1.4, 2.8);
  w.age = prewarm ? rand(0, w.maxLife) : 0;
  w.ox = rand(-24, 24);
  w.oy = rand(-8, 12);
  w.vx = rand(-38, 12);
  w.vy = rand(38, 92);
  w.rStart = rand(16, 28);
  w.rEnd = rand(46, 86);
  w.swayAmp = rand(8, 22);
  w.phase = rand(0, Math.PI * 2);
  w.alpha = rand(0.07, 0.13);
}

function initDoomState() {
  ensureDoomImage();

  // Ambient sparse background specks so the full frame breathes without overpowering cards
  doomEmbers = Array.from({ length: 28 }, () => {
    const roll = Math.random();
    const color = roll < 0.68 ? "34, 197, 94" : roll < 0.88 ? "234, 179, 8" : "203, 213, 225";
    return {
      x: rand(0, width),
      y: rand(0, height),
      vy: rand(14, 42),
      vx: rand(-8, 8),
      r: rand(0.8, 2.1),
      phase: rand(0, Math.PI * 2),
      swayAmp: rand(8, 22),
      color,
    };
  });

  // Hand-origin magic sparks & arcane embers
  doomHandParticles = Array.from({ length: 84 }, () => {
    const p = {};
    resetDoomHandParticle(p, true);
    return p;
  });

  // Soft curling emerald flame wisps drifting upward from the cupped palm
  doomWisps = Array.from({ length: 18 }, () => {
    const w = {};
    resetDoomWisp(w, true);
    return w;
  });
}

function thorHash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function ensureThorImage() {
  if (thorImg || thorImgFailed || typeof Image === "undefined") return;
  thorImg = new Image();
  thorImg.onload = () => {
    thorImgLoaded = true;
    if (activeTheme === "thor") drawFrame(0.008);
  };
  thorImg.onerror = () => {
    thorImgFailed = true;
  };
  thorImg.src = THOR_BG_URL;
}

function resetThorSpark(sp, prewarm = false) {
  const srcBolts = THOR_BOLTS.filter((b) => b.sparkSource);
  const bolt = srcBolts[Math.floor(Math.random() * srcBolts.length)];
  const useAxe = Math.random() < 0.24;
  if (useAxe) {
    sp.u = THOR_AXE.u + rand(-0.015, 0.02);
    sp.v = THOR_AXE.v + rand(-0.02, 0.02);
  } else {
    const idx = Math.floor(Math.random() * bolt.pts.length);
    sp.u = bolt.pts[idx][0] + rand(-0.01, 0.01);
    sp.v = bolt.pts[idx][1] + rand(-0.01, 0.01);
  }
  sp.maxLife = rand(0.28, 0.85);
  sp.age = prewarm ? rand(0, sp.maxLife) : 0;
  sp.vx = rand(-85, 85);
  sp.vy = rand(-110, 45);
  sp.r = rand(0.9, 2.2);
  sp.white = Math.random() < 0.35;
}

function initThorState() {
  ensureThorImage();

  thorBoltStates = THOR_BOLTS.map((b, idx) => ({
    bolt: b,
    surge: idx === 0 ? 0.55 : 0,
    nextStrike: b.primary ? rand(0.5, 2.8) : rand(0.9, 4.2),
    pulsePos: rand(0, 1),
    pulseSpeed: b.primary ? rand(0.45, 0.82) : rand(0.35, 0.7),
    seed: (idx + 1) * 19.37,
  }));

  thorStormCooldown = rand(1.1, 2.5);
  thorAmbientFlash = 0;

  thorSparks = Array.from({ length: 48 }, () => {
    const sp = {};
    resetThorSpark(sp, true);
    return sp;
  });

  thorRain = Array.from({ length: 68 }, () => ({
    x: rand(-0.15 * width, 1.15 * width),
    y: rand(-height * 0.1, height),
    len: rand(24, 58),
    speed: rand(560, 980),
    alpha: rand(0.045, 0.13),
    w: rand(0.6, 1.25),
  }));
}

function initStatesForTheme(theme) {
  if (theme === "aurora") initAuroraState();
  else if (theme === "daybreak") initDaybreakState();
  else if (theme === "tokenflow") initTokenflowState();
  else if (theme === "doom") initDoomState();
  else if (theme === "thor") initThorState();
  else if (theme === "matrix") initMatrixState();
  else if (theme === "synthwave") initSynthState();
  else if (theme === "deep-sea") initSeaState();
}

function resizeCanvas() {
  if (!canvas || !ctx) return;
  width = window.innerWidth;
  height = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (activeTheme) initStatesForTheme(activeTheme);
}

function drawAurora(dt) {
  ctx.fillStyle = "#050711";
  ctx.fillRect(0, 0, width, height);

  // Flowing radial aurora orbs along smooth Lissajous paths
  const orbs = [
    {
      x: width * (0.28 + 0.24 * Math.sin(elapsed * 0.42)),
      y: height * (0.24 + 0.16 * Math.cos(elapsed * 0.34)),
      r: Math.max(width, height) * 0.42,
      c1: "rgba(56, 189, 248, 0.30)",
      c2: "rgba(56, 189, 248, 0.08)",
    },
    {
      x: width * (0.72 + 0.22 * Math.cos(elapsed * 0.36 + 1.1)),
      y: height * (0.36 + 0.2 * Math.sin(elapsed * 0.28)),
      r: Math.max(width, height) * 0.38,
      c1: "rgba(168, 85, 247, 0.28)",
      c2: "rgba(168, 85, 247, 0.07)",
    },
    {
      x: width * (0.48 + 0.26 * Math.sin(elapsed * 0.25 + 2.4)),
      y: height * (0.78 + 0.14 * Math.cos(elapsed * 0.31)),
      r: Math.max(width, height) * 0.34,
      c1: "rgba(20, 184, 166, 0.24)",
      c2: "rgba(20, 184, 166, 0.06)",
    },
  ];
  for (const orb of orbs) {
    const grad = ctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.r);
    grad.addColorStop(0, orb.c1);
    grad.addColorStop(0.45, orb.c2);
    grad.addColorStop(1, "rgba(5, 7, 17, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  // Subtle drifting grid with gentle scroll parallax
  const step = 48;
  const gx = (elapsed * 10) % step;
  const gy = (elapsed * 10 - scrollY * 0.12) % step;
  const startY = gy > 0 ? gy - step : gy;
  ctx.strokeStyle = "rgba(129, 140, 248, 0.065)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = gx - step; x <= width + step; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = startY; y <= height + step; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  // Drifting glowing particles + subtle neural/constellation links
  const boostFactor = 1 + scrollBoost * 2.2;
  for (const p of auroraParticles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt * boostFactor;
    if (p.y < -12) {
      p.y = height + 12;
      p.x = rand(0, width);
    } else if (p.y > height + 12) {
      p.y = -12;
    }
    if (p.x < -12) p.x = width + 12;
    else if (p.x > width + 12) p.x = -12;
  }

  ctx.lineWidth = 0.7;
  for (let i = 0; i < auroraParticles.length; i++) {
    const a = auroraParticles[i];
    for (let j = i + 1; j < auroraParticles.length; j++) {
      const b = auroraParticles[j];
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 12100) {
        const alpha = (1 - Math.sqrt(d2) / 110) * 0.16;
        ctx.strokeStyle = `rgba(125, 211, 252, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  }

  for (const p of auroraParticles) {
    const twinkle = 0.55 + 0.45 * Math.sin(elapsed * 2.4 + p.phase);
    ctx.fillStyle = `rgba(${p.color}, ${(twinkle * 0.9).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sweeping diagonal light beams
  for (const beam of auroraBeams) {
    if (beam.delay > 0) {
      beam.delay -= dt;
      continue;
    }
    beam.x += beam.speed * dt;
    beam.y -= beam.speed * 0.28 * dt;
    if (beam.x > width + 320 || beam.y < -180) {
      beam.x = -260;
      beam.y = rand(height * 0.28, height * 0.92);
      beam.delay = rand(1.5, 4.0);
      continue;
    }
    const ex = beam.x + 210;
    const ey = beam.y - 59;
    const g = ctx.createLinearGradient(beam.x, beam.y, ex, ey);
    g.addColorStop(0, "rgba(56, 189, 248, 0)");
    g.addColorStop(0.55, "rgba(56, 189, 248, 0.72)");
    g.addColorStop(0.85, "rgba(192, 132, 252, 0.85)");
    g.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.strokeStyle = g;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(beam.x, beam.y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  }
}

function drawMatrix(dt) {
  ctx.fillStyle = "#020804";
  ctx.fillRect(0, 0, width, height);

  const fontSize = 14;
  ctx.font = `500 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textBaseline = "top";
  const boostFactor = 1 + scrollBoost * 1.4;

  for (const col of matrixColumns) {
    col.y += col.speed * dt * boostFactor;
    col.stepTimer += dt;
    if (col.stepTimer > 0.12) {
      col.stepTimer = 0;
      const idx = Math.floor(Math.random() * col.chars.length);
      col.chars[idx] = MATRIX_GLYPHS[Math.floor(Math.random() * MATRIX_GLYPHS.length)];
    }

    const totalHeight = col.len * fontSize;
    if (col.y - totalHeight > height) {
      col.y = rand(-totalHeight, -fontSize);
      col.speed = rand(85, 210);
    }

    for (let i = 0; i < col.len; i++) {
      const cy = col.y - i * fontSize;
      if (cy < -fontSize || cy > height + fontSize) continue;
      const ch = col.chars[i % col.chars.length];
      if (i === 0) {
        ctx.fillStyle = "rgba(220, 252, 231, 0.96)";
      } else {
        const fade = Math.max(0.06, 1 - i / col.len);
        ctx.fillStyle = `rgba(0, 255, 102, ${(fade * 0.62).toFixed(3)})`;
      }
      ctx.fillText(ch, col.x, cy);
    }
  }

  // Sweeping CRT scanline
  const scanY = ((elapsed * 160) % (height + 160)) - 120;
  const sg = ctx.createLinearGradient(0, scanY, 0, scanY + 120);
  sg.addColorStop(0, "rgba(0, 255, 102, 0)");
  sg.addColorStop(0.5, "rgba(0, 255, 102, 0.08)");
  sg.addColorStop(1, "rgba(0, 255, 102, 0)");
  ctx.fillStyle = sg;
  ctx.fillRect(0, scanY, width, 120);
}

function drawSynthwave(dt) {
  const horizonY = height * 0.48;
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "#090214");
  sky.addColorStop(0.46, "#1f083b");
  sky.addColorStop(0.52, "#3b0a4d");
  sky.addColorStop(1, "#0d031c");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Twinkling sky stars
  for (const s of synthStars) {
    const twinkle = 0.4 + 0.6 * Math.sin(elapsed * s.speed + s.phase);
    ctx.fillStyle = `rgba(245, 208, 254, ${(twinkle * 0.78).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Pulsing retro sliced sun
  const sunR = Math.min(width, height) * 0.21;
  const cx = width * 0.5;
  const cy = horizonY - sunR * 0.14;
  const halo = ctx.createRadialGradient(cx, cy, sunR * 0.55, cx, cy, sunR * 1.9);
  halo.addColorStop(0, `rgba(255, 42, 133, ${(0.34 + 0.08 * Math.sin(elapsed * 1.6)).toFixed(3)})`);
  halo.addColorStop(1, "rgba(13, 3, 28, 0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, sunR * 1.9, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, sunR, 0, Math.PI * 2);
  ctx.clip();
  const sunGrad = ctx.createLinearGradient(cx, cy - sunR, cx, cy + sunR);
  sunGrad.addColorStop(0, "#fde047");
  sunGrad.addColorStop(0.5, "#ff2a85");
  sunGrad.addColorStop(1, "#7e22ce");
  ctx.fillStyle = sunGrad;
  ctx.fillRect(cx - sunR, cy - sunR, sunR * 2, sunR * 2);
  // Horizontal retro cutouts
  ctx.fillStyle = "#190631";
  for (let i = 0; i < 5; i++) {
    const sliceY = cy + sunR * (0.1 + i * 0.17);
    const sliceH = 2.5 + i * 2.2;
    ctx.fillRect(cx - sunR, sliceY, sunR * 2, sliceH);
  }
  ctx.restore();

  // Floor backdrop
  ctx.fillStyle = "#0b0219";
  ctx.fillRect(0, horizonY, width, height - horizonY);

  // Perspective vanishing-point grid
  const vanishX = width * 0.5 + Math.sin(elapsed * 0.25) * (width * 0.04);
  const floorH = height - horizonY;
  ctx.lineWidth = 1.25;

  // Radial perspective lines
  ctx.strokeStyle = "rgba(255, 42, 133, 0.34)";
  ctx.beginPath();
  for (let i = -14; i <= 14; i++) {
    const bottomX = vanishX + i * (width / 10);
    ctx.moveTo(vanishX, horizonY);
    ctx.lineTo(bottomX, height);
  }
  ctx.stroke();

  // Moving horizontal depth lines
  const speed = 0.55 + scrollBoost * 0.9;
  const phase = (elapsed * speed) % 1;
  ctx.strokeStyle = "rgba(0, 229, 255, 0.42)";
  const lineCount = 16;
  ctx.beginPath();
  for (let i = 0; i < lineCount; i++) {
    const t = (i + phase) / lineCount;
    const depth = t * t; // perspective foreshortening
    const y = horizonY + depth * floorH;
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  // Horizon glow line
  ctx.strokeStyle = "rgba(0, 229, 255, 0.72)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  ctx.lineTo(width, horizonY);
  ctx.stroke();
}

function drawDeepSea(dt) {
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, "#020c1b");
  bg.addColorStop(0.5, "#031528");
  bg.addColorStop(1, "#010811");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Undulating bioluminescent wave ribbons
  const waves = [
    { baseY: height * 0.22, amp: 32, freq: 0.0042, speed: 0.85, color: "rgba(34, 211, 238, 0.14)" },
    { baseY: height * 0.52, amp: 44, freq: 0.0033, speed: -0.65, color: "rgba(52, 211, 153, 0.12)" },
    { baseY: height * 0.78, amp: 36, freq: 0.0048, speed: 0.55, color: "rgba(14, 165, 233, 0.14)" },
  ];

  for (const w of waves) {
    ctx.beginPath();
    ctx.moveTo(0, height);
    const step = 24;
    const shift = scrollY * 0.06;
    for (let x = 0; x <= width + step; x += step) {
      const y =
        w.baseY +
        Math.sin(x * w.freq + elapsed * w.speed) * w.amp +
        Math.cos(x * w.freq * 0.5 - elapsed * w.speed * 0.7) * (w.amp * 0.45) -
        (shift % 80);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fillStyle = w.color;
    ctx.fill();
  }

  // Rising glowing bubbles / plankton
  const boostFactor = 1 + scrollBoost * 2.0;
  for (const b of seaBubbles) {
    b.y -= b.vy * dt * boostFactor;
    if (b.y < -20) {
      b.y = height + 20;
      b.x = rand(0, width);
    }
    const drawX = b.x + Math.sin(elapsed * b.swayFreq + b.phase) * b.swayAmp;
    const g = ctx.createRadialGradient(drawX - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.1, drawX, b.y, b.r);
    g.addColorStop(0, "rgba(255, 255, 255, 0.75)");
    g.addColorStop(0.55, `rgba(${b.tint}, 0.38)`);
    g.addColorStop(1, `rgba(${b.tint}, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(drawX, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawDaybreak(dt) {
  const base = ctx.createLinearGradient(0, 0, width, height);
  base.addColorStop(0, "#f8fafc");
  base.addColorStop(0.5, "#f1f5ff");
  base.addColorStop(1, "#f0f9ff");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);

  // Soft pastel mesh-gradient orbs (Apple / Stripe inspired)
  const orbs = [
    {
      x: width * (0.24 + 0.24 * Math.sin(elapsed * 0.4)),
      y: height * (0.22 + 0.16 * Math.cos(elapsed * 0.32)),
      r: Math.max(width, height) * 0.44,
      c1: "rgba(56, 189, 248, 0.28)",
      c2: "rgba(56, 189, 248, 0.08)",
    },
    {
      x: width * (0.76 + 0.2 * Math.cos(elapsed * 0.35 + 1.2)),
      y: height * (0.34 + 0.18 * Math.sin(elapsed * 0.28)),
      r: Math.max(width, height) * 0.42,
      c1: "rgba(129, 140, 248, 0.26)",
      c2: "rgba(129, 140, 248, 0.07)",
    },
    {
      x: width * (0.5 + 0.25 * Math.sin(elapsed * 0.26 + 2.5)),
      y: height * (0.78 + 0.14 * Math.cos(elapsed * 0.31)),
      r: Math.max(width, height) * 0.38,
      c1: "rgba(251, 146, 60, 0.20)",
      c2: "rgba(244, 114, 182, 0.08)",
    },
  ];
  for (const orb of orbs) {
    const grad = ctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.r);
    grad.addColorStop(0, orb.c1);
    grad.addColorStop(0.5, orb.c2);
    grad.addColorStop(1, "rgba(248, 250, 252, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  // Delicate architectural grid with gentle scroll parallax
  const step = 52;
  const gx = (elapsed * 9) % step;
  const gy = (elapsed * 9 - scrollY * 0.1) % step;
  const startY = gy > 0 ? gy - step : gy;
  ctx.strokeStyle = "rgba(99, 102, 241, 0.075)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = gx - step; x <= width + step; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = startY; y <= height + step; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  // Floating pastel constellation particles
  const boostFactor = 1 + scrollBoost * 2.1;
  for (const p of daybreakParticles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt * boostFactor;
    if (p.y < -12) {
      p.y = height + 12;
      p.x = rand(0, width);
    } else if (p.y > height + 12) {
      p.y = -12;
    }
    if (p.x < -12) p.x = width + 12;
    else if (p.x > width + 12) p.x = -12;
  }

  ctx.lineWidth = 0.8;
  for (let i = 0; i < daybreakParticles.length; i++) {
    const a = daybreakParticles[i];
    for (let j = i + 1; j < daybreakParticles.length; j++) {
      const b = daybreakParticles[j];
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 12100) {
        const alpha = (1 - Math.sqrt(d2) / 110) * 0.14;
        ctx.strokeStyle = `rgba(79, 70, 229, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  }

  for (const p of daybreakParticles) {
    const pulse = 0.45 + 0.45 * Math.sin(elapsed * 2.1 + p.phase);
    ctx.fillStyle = `rgba(${p.color}, ${pulse.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft sunlit shimmer streaks
  for (const beam of daybreakRibbons) {
    if (beam.delay > 0) {
      beam.delay -= dt;
      continue;
    }
    beam.x += beam.speed * dt;
    beam.y -= beam.speed * 0.26 * dt;
    if (beam.x > width + 340 || beam.y < -180) {
      beam.x = -280;
      beam.y = rand(height * 0.3, height * 0.92);
      beam.delay = rand(1.8, 4.2);
      continue;
    }
    const ex = beam.x + 220;
    const ey = beam.y - 57;
    const g = ctx.createLinearGradient(beam.x, beam.y, ex, ey);
    g.addColorStop(0, "rgba(79, 70, 229, 0)");
    g.addColorStop(0.5, "rgba(79, 70, 229, 0.36)");
    g.addColorStop(0.85, "rgba(14, 165, 233, 0.42)");
    g.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.strokeStyle = g;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(beam.x, beam.y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  }
}

function drawTokenflow(dt) {
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, "#08070d");
  bg.addColorStop(0.5, "#0d0a16");
  bg.addColorStop(1, "#09080f");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Soft silky ambient AI aura waves (warm coral, soft violet, electric sky)
  const curtains = [
    {
      x: width * (0.28 + 0.18 * Math.sin(elapsed * 0.32)),
      y: height * (0.28 + 0.12 * Math.cos(elapsed * 0.25)),
      r: Math.max(width, height) * 0.44,
      c: "rgba(139, 92, 246, 0.22)",
    },
    {
      x: width * (0.72 + 0.16 * Math.cos(elapsed * 0.29 + 1.4)),
      y: height * (0.48 + 0.14 * Math.sin(elapsed * 0.22)),
      r: Math.max(width, height) * 0.4,
      c: "rgba(251, 146, 60, 0.16)",
    },
    {
      x: width * (0.46 + 0.2 * Math.sin(elapsed * 0.24 + 2.8)),
      y: height * (0.82 + 0.1 * Math.cos(elapsed * 0.3)),
      r: Math.max(width, height) * 0.36,
      c: "rgba(56, 189, 248, 0.16)",
    },
  ];
  for (const k of curtains) {
    const g = ctx.createRadialGradient(k.x, k.y, 0, k.x, k.y, k.r);
    g.addColorStop(0, k.c);
    g.addColorStop(0.5, k.c.replace(/[\d.]+\)$/, "0.05)"));
    g.addColorStop(1, "rgba(8, 7, 13, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  }

  // Flowing silky horizontal attention ribbons
  for (let r = 0; r < 3; r++) {
    const baseY = height * (0.24 + r * 0.27);
    const hue = r === 0 ? "167, 139, 250" : r === 1 ? "251, 146, 60" : "56, 189, 248";
    ctx.beginPath();
    const step = 32;
    for (let x = 0; x <= width + step; x += step) {
      const y =
        baseY +
        Math.sin(x * 0.0036 + elapsed * (0.6 + r * 0.18) + r * 2.1) * 34 +
        Math.cos(x * 0.0018 - elapsed * 0.35 + scrollY * 0.002) * 18;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(${hue}, 0.14)`;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Floating translucent LLM token pills with depth parallax
  const boostFactor = 1 + scrollBoost * 1.9;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";

  for (const tok of tokenStreams) {
    tok.y -= tok.vy * dt * boostFactor;
    tok.x += tok.vx * dt;
    if (tok.y < -36) {
      tok.y = height + 36;
      tok.x = rand(24, width - 24);
      tok.text = AI_TOKENS[Math.floor(Math.random() * AI_TOKENS.length)];
    }
    if (tok.x < -40) tok.x = width + 40;
    else if (tok.x > width + 40) tok.x = -40;

    const drawX = tok.x + Math.sin(elapsed * 0.75 + tok.phase) * tok.swayAmp;
    const parallaxOffset = ((scrollY * 0.14 * tok.depth) % (height + 80));
    let drawY = tok.y - parallaxOffset * 0.15;
    if (drawY < -36) drawY += height + 72;

    const fontSize = Math.round(10 + tok.depth * 3);
    ctx.font = `500 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
    const alpha = (0.14 + tok.depth * 0.28) * (0.75 + 0.25 * Math.sin(elapsed * 1.6 + tok.phase));
    const padX = 7 + tok.depth * 2;
    const pillW = ctx.measureText(tok.text).width + padX * 2;
    const pillH = fontSize + 9;
    const rx = drawX - pillW / 2;
    const ry = drawY - pillH / 2;
    const rad = pillH / 2;

    // Rounded token chip outline
    ctx.beginPath();
    ctx.roundRect(rx, ry, pillW, pillH, rad);
    ctx.fillStyle = `rgba(${tok.color}, ${(alpha * 0.22).toFixed(3)})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(${tok.color}, ${(alpha * 0.55).toFixed(3)})`;
    ctx.lineWidth = 0.85;
    ctx.stroke();

    ctx.fillStyle = `rgba(${tok.color}, ${Math.min(0.68, alpha * 1.45).toFixed(3)})`;
    ctx.fillText(tok.text, drawX, drawY + 0.5);
  }
  ctx.textAlign = "start";
}

function drawDoom(dt) {
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#020604";
  ctx.fillRect(0, 0, width, height);

  // Compute exact object-fit: cover geometry so Doom's hand anchor stays pixel-locked
  let handX = width * DOOM_HAND_U;
  let handY = height * DOOM_HAND_V;
  let s = Math.max(0.65, Math.min(1.5, height / 900));

  if (doomImgLoaded && doomImg && doomImg.naturalWidth > 0) {
    const imgW = doomImg.naturalWidth;
    const imgH = doomImg.naturalHeight;
    const baseScale = Math.max(width / imgW, height / imgH);
    const zoom = 1.05 + 0.02 * Math.sin(elapsed * 0.14);
    const scale = baseScale * zoom;
    const drawW = imgW * scale;
    const drawH = imgH * scale;
    const ox = (width - drawW) * 0.5;
    const rawOy = (height - drawH) * 0.5 - Math.min(height * 0.035, scrollY * 0.02);
    const oy = Math.min(0, Math.max(height - drawH, rawOy));

    ctx.save();
    ctx.globalAlpha = 0.48;
    ctx.drawImage(doomImg, ox, oy, drawW, drawH);
    ctx.restore();

    handX = ox + drawW * DOOM_HAND_U;
    handY = oy + drawH * DOOM_HAND_V;
    s = Math.max(0.65, Math.min(1.6, drawH / 1050));
  } else {
    // Fallback emerald ambience while artwork loads
    const fallback = ctx.createRadialGradient(handX, handY, 0, handX, handY, Math.max(width, height) * 0.55);
    fallback.addColorStop(0, "rgba(34, 197, 94, 0.24)");
    fallback.addColorStop(0.5, "rgba(16, 100, 56, 0.10)");
    fallback.addColorStop(1, "rgba(2, 6, 4, 0)");
    ctx.fillStyle = fallback;
    ctx.fillRect(0, 0, width, height);
  }

  // Subtle reading scrim: gently darker down the card column, slightly open at the edges
  const sideVig = ctx.createRadialGradient(
    width * 0.5,
    height * 0.46,
    Math.min(width, height) * 0.12,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.72
  );
  sideVig.addColorStop(0, "rgba(2, 7, 4, 0.34)");
  sideVig.addColorStop(0.58, "rgba(2, 7, 4, 0.22)");
  sideVig.addColorStop(1, "rgba(1, 4, 2, 0.52)");
  ctx.fillStyle = sideVig;
  ctx.fillRect(0, 0, width, height);

  // Light top & bottom edge gradients for crisp header separation and grounding
  const topFade = ctx.createLinearGradient(0, 0, 0, height * 0.22);
  topFade.addColorStop(0, "rgba(2, 6, 4, 0.52)");
  topFade.addColorStop(1, "rgba(2, 6, 4, 0)");
  ctx.fillStyle = topFade;
  ctx.fillRect(0, 0, width, height * 0.22);

  const botFade = ctx.createLinearGradient(0, height * 0.78, 0, height);
  botFade.addColorStop(0, "rgba(2, 6, 4, 0)");
  botFade.addColorStop(1, "rgba(2, 6, 4, 0.36)");
  ctx.fillStyle = botFade;
  ctx.fillRect(0, height * 0.78, width, height * 0.22);

  const boostFactor = 1 + scrollBoost * 1.6;
  const pulse = 0.92 + 0.1 * Math.sin(elapsed * 3.2) + 0.05 * Math.sin(elapsed * 7.1);

  // Additive hand-magic layers anchored directly to Doctor Doom's glowing palm
  ctx.save();
  ctx.globalCompositeOperation = "lighter";

  // 1. Soft flickering emerald aura blooming from the cupped hand
  const auraR = 135 * s * pulse;
  const aura = ctx.createRadialGradient(handX, handY - 8 * s, 0, handX, handY - 8 * s, auraR);
  aura.addColorStop(0, "rgba(220, 252, 231, 0.34)");
  aura.addColorStop(0.24, "rgba(74, 222, 128, 0.25)");
  aura.addColorStop(0.55, "rgba(22, 163, 74, 0.11)");
  aura.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(handX, handY - 8 * s, auraR, 0, Math.PI * 2);
  ctx.fill();

  const coreR = 42 * s * (0.9 + 0.14 * Math.sin(elapsed * 6.3));
  const core = ctx.createRadialGradient(handX, handY - 4 * s, 0, handX, handY - 4 * s, coreR);
  core.addColorStop(0, "rgba(240, 253, 244, 0.48)");
  core.addColorStop(0.45, "rgba(134, 239, 172, 0.24)");
  core.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(handX, handY - 4 * s, coreR, 0, Math.PI * 2);
  ctx.fill();

  // 2. Subtle tilted arcane rune arcs hovering just above the palm
  ctx.save();
  ctx.translate(handX - 2 * s, handY - 12 * s);
  ctx.rotate(-0.18);
  ctx.scale(1, 0.38);
  ctx.rotate(elapsed * 0.65);
  ctx.strokeStyle = "rgba(74, 222, 128, 0.26)";
  ctx.lineWidth = 1.6 * s;
  for (let a = 0; a < 3; a++) {
    const start = a * ((Math.PI * 2) / 3);
    ctx.beginPath();
    ctx.arc(0, 0, 56 * s, start, start + 1.15);
    ctx.stroke();
  }
  ctx.restore();

  // 3. Curling emerald flame wisps rising from the palm toward his chest
  for (const w of doomWisps) {
    w.age += dt * (0.95 + scrollBoost * 0.45);
    if (w.age >= w.maxLife) resetDoomWisp(w, false);

    const t = w.age / w.maxLife;
    const fade = Math.sin(t * Math.PI);
    const wx =
      handX +
      (w.ox + w.vx * w.age + Math.sin(elapsed * 2.1 + w.phase + t * 2.4) * w.swayAmp) * s;
    const wy = handY - (w.oy * 0.4 + w.vy * w.age) * s;
    const wr = (w.rStart + (w.rEnd - w.rStart) * t) * s;
    const alpha = w.alpha * fade;

    const wg = ctx.createRadialGradient(wx, wy, 0, wx, wy, wr);
    wg.addColorStop(0, `rgba(134, 239, 172, ${(alpha * 0.8).toFixed(3)})`);
    wg.addColorStop(0.42, `rgba(34, 197, 94, ${(alpha * 0.55).toFixed(3)})`);
    wg.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.arc(wx, wy, wr, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. Rising arcane particles & sparks streaming out of Doom's hand
  for (const p of doomHandParticles) {
    p.age += dt * (0.92 + scrollBoost * 0.65);
    if (p.age >= p.maxLife) resetDoomHandParticle(p, false);

    const t = p.age / p.maxLife;
    const fade = t < 0.12 ? t / 0.12 : Math.pow(1 - (t - 0.12) / 0.88, 1.15);
    const drift = p.vx * p.age + p.spiralBias * t * t * 75;
    const sway = Math.sin(elapsed * p.swayFreq + p.phase + t * 3.0) * p.swayAmp * t;
    const px = handX + (p.ox + drift + sway) * s;
    const py = handY + (p.oy - p.vy * p.age) * s;

    let color;
    if (t < 0.2) color = "220, 252, 231"; // hot white-mint near palm
    else if (p.goldTint && t > 0.55) color = "234, 179, 8"; // rare Latverian gold spark
    else if (t < 0.62) color = "74, 222, 128"; // bright emerald flame
    else color = "22, 163, 74"; // trailing deep emerald

    const flicker = 0.72 + 0.28 * Math.sin(elapsed * 8.5 + p.phase);
    const alpha = Math.max(0, Math.min(1, fade * flicker));
    const pr = p.r * s * (1.05 - t * 0.35);
    const haloR = pr * 3.8;

    const pg = ctx.createRadialGradient(px, py, 0, px, py, haloR);
    pg.addColorStop(0, `rgba(${color}, ${(alpha * 0.95).toFixed(3)})`);
    pg.addColorStop(0.32, `rgba(${color}, ${(alpha * 0.42).toFixed(3)})`);
    pg.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.arc(px, py, haloR, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // 5. Sparse ambient drifting motes across the rest of the backdrop
  for (const e of doomEmbers) {
    e.y -= e.vy * dt * boostFactor;
    e.x += e.vx * dt;
    if (e.y < -16) {
      e.y = height + 16;
      e.x = rand(0, width);
    }
    if (e.x < -16) e.x = width + 16;
    else if (e.x > width + 16) e.x = -16;

    const dx = e.x + Math.sin(elapsed * 1.1 + e.phase) * e.swayAmp;
    const flicker = 0.35 + 0.45 * Math.sin(elapsed * 2.8 + e.phase);
    const glowR = e.r * 3.0;
    const eg = ctx.createRadialGradient(dx, e.y, 0, dx, e.y, glowR);
    eg.addColorStop(0, `rgba(${e.color}, ${(flicker * 0.72).toFixed(3)})`);
    eg.addColorStop(0.45, `rgba(${e.color}, ${(flicker * 0.2).toFixed(3)})`);
    eg.addColorStop(1, `rgba(${e.color}, 0)`);
    ctx.fillStyle = eg;
    ctx.beginPath();
    ctx.arc(dx, e.y, glowR, 0, Math.PI * 2);
    ctx.fill();
  }
}

function buildThorPolyline(pts, ox, oy, drawW, drawH, jitterPx, tickSeed, s) {
  const out = [];
  const subSteps = 2;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = ox + pts[i][0] * drawW;
    const ay = oy + pts[i][1] * drawH;
    const bx = ox + pts[i + 1][0] * drawW;
    const by = oy + pts[i + 1][1] * drawH;
    const dx = bx - ax;
    const dy = by - ay;
    const segLen = Math.hypot(dx, dy) || 1;
    const nx = -dy / segLen;
    const ny = dx / segLen;

    if (i === 0) out.push([ax, ay]);
    for (let k = 1; k < subSteps; k++) {
      const f = k / subSteps;
      const offset = (thorHash(tickSeed + i * 7.13 + k * 3.71) - 0.5) * 2 * jitterPx * s;
      out.push([ax + dx * f + nx * offset, ay + dy * f + ny * offset]);
    }
    const endJitter =
      i === pts.length - 2
        ? 0
        : (thorHash(tickSeed + i * 11.41 + 1.9) - 0.5) * jitterPx * 0.65 * s;
    out.push([bx + nx * endJitter, by + ny * endJitter]);
  }
  return out;
}

function strokePolyline(poly) {
  if (poly.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(poly[0][0], poly[0][1]);
  for (let i = 1; i < poly.length; i++) {
    ctx.lineTo(poly[i][0], poly[i][1]);
  }
  ctx.stroke();
}

function drawThor(dt) {
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#02060c";
  ctx.fillRect(0, 0, width, height);

  // Update bolt surges & periodic thunderstrikes
  const stormBoost = 1 + scrollBoost * 0.9;
  let peakSurge = 0;
  for (const st of thorBoltStates) {
    st.pulsePos = (st.pulsePos + dt * st.pulseSpeed * stormBoost) % 1;
    st.surge = Math.max(0, st.surge - dt * (st.bolt.primary ? 2.4 : 3.2));
    st.nextStrike -= dt * (1 + scrollBoost * 0.55);
    if (st.nextStrike <= 0) {
      st.surge = st.bolt.primary ? rand(0.75, 1.0) : rand(0.48, 0.85);
      st.nextStrike = st.bolt.primary ? rand(2.2, 4.9) : rand(1.7, 4.4);
      st.seed += rand(1.5, 9.5);
      if (st.bolt.primary && st.surge > 0.82) {
        thorAmbientFlash = Math.max(thorAmbientFlash, st.surge * 0.22);
      }
    }
    if (st.surge > peakSurge) peakSurge = st.surge;
  }

  thorStormCooldown -= dt;
  if (thorStormCooldown <= 0) {
    // Synchronized sky strike across left or right side for God of Thunder drama
    const strikeLeft = Math.random() < 0.62;
    for (const st of thorBoltStates) {
      if (
        (strikeLeft && (st.bolt.name === "leftSky" || st.bolt.name === "leftForkAxe")) ||
        (!strikeLeft && (st.bolt.name === "rightSky" || st.bolt.name === "midRightSky"))
      ) {
        st.surge = 1.0;
        st.seed += 5.3;
      }
    }
    thorAmbientFlash = 0.24;
    thorStormCooldown = rand(4.6, 8.2);
  }
  thorAmbientFlash = Math.max(0, thorAmbientFlash - dt * 1.45);

  // Exact object-fit: cover geometry matching doom theme so all lightning streaks stay locked
  let ox = 0;
  let oy = 0;
  let drawW = width;
  let drawH = height;
  let s = Math.max(0.65, Math.min(1.6, height / 900));

  if (thorImgLoaded && thorImg && thorImg.naturalWidth > 0) {
    const imgW = thorImg.naturalWidth;
    const imgH = thorImg.naturalHeight;
    const baseScale = Math.max(width / imgW, height / imgH);
    const zoom = 1.045 + 0.016 * Math.sin(elapsed * 0.13);
    const scale = baseScale * zoom;
    drawW = imgW * scale;
    drawH = imgH * scale;
    ox = (width - drawW) * 0.5;
    const rawOy = (height - drawH) * 0.5 - Math.min(height * 0.03, scrollY * 0.02);
    oy = Math.min(0, Math.max(height - drawH, rawOy));
    s = Math.max(0.65, Math.min(1.6, drawH / 1040));

    // Base artwork layer
    ctx.save();
    ctx.globalAlpha = 0.44;
    ctx.drawImage(thorImg, ox, oy, drawW, drawH);

    // Subtle additive enhancement pass during strikes so painted lightning & clouds light up
    const flashBoost = Math.min(0.24, thorAmbientFlash * 0.8 + peakSurge * 0.11);
    if (flashBoost > 0.01) {
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = flashBoost;
      ctx.drawImage(thorImg, ox, oy, drawW, drawH);
    }
    ctx.restore();
  } else {
    const fallback = ctx.createRadialGradient(width * 0.5, height * 0.3, 0, width * 0.5, height * 0.3, Math.max(width, height) * 0.6);
    fallback.addColorStop(0, "rgba(56, 189, 248, 0.25)");
    fallback.addColorStop(1, "rgba(2, 6, 12, 0)");
    ctx.fillStyle = fallback;
    ctx.fillRect(0, 0, width, height);
  }

  // Balanced reading scrim: protects card readability while keeping outer storm bolts crisp
  const vig = ctx.createRadialGradient(
    width * 0.5,
    height * 0.48,
    Math.min(width, height) * 0.1,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.74
  );
  vig.addColorStop(0, "rgba(2, 7, 15, 0.34)");
  vig.addColorStop(0.55, "rgba(2, 7, 15, 0.18)");
  vig.addColorStop(1, "rgba(1, 4, 10, 0.5)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  const topFade = ctx.createLinearGradient(0, 0, 0, height * 0.2);
  topFade.addColorStop(0, "rgba(2, 6, 12, 0.54)");
  topFade.addColorStop(1, "rgba(2, 6, 12, 0)");
  ctx.fillStyle = topFade;
  ctx.fillRect(0, 0, width, height * 0.2);

  const botFade = ctx.createLinearGradient(0, height * 0.8, 0, height);
  botFade.addColorStop(0, "rgba(2, 6, 12, 0)");
  botFade.addColorStop(1, "rgba(2, 6, 12, 0.38)");
  ctx.fillStyle = botFade;
  ctx.fillRect(0, height * 0.8, width, height * 0.2);

  // Electric storm-bolt & plasma glow passes (additive, zero CSS blur)
  const animTick = Math.floor(elapsed * 20);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const st of thorBoltStates) {
    const b = st.bolt;
    const simmer = 0.26 + 0.14 * Math.sin(elapsed * 6.5 + st.seed);
    const active = Math.min(1, simmer + st.surge * 0.95);
    const flicker =
      st.surge > 0.12
        ? 0.55 + 0.45 * thorHash(animTick * 1.3 + st.seed)
        : 0.72 + 0.28 * Math.sin(elapsed * 11 + st.seed);
    const power = active * flicker;

    const poly = buildThorPolyline(
      b.pts,
      ox,
      oy,
      drawW,
      drawH,
      b.jitter * (0.35 + st.surge * 0.85),
      st.seed + animTick * 0.91,
      s
    );

    // Wide electric blue halo over the painted lightning path
    ctx.strokeStyle = `rgba(14, 165, 233, ${(power * 0.24).toFixed(3)})`;
    ctx.lineWidth = (b.primary ? 13 : 8.5) * s * (0.85 + st.surge * 0.55);
    strokePolyline(poly);

    // Mid cyan plasma arc
    ctx.strokeStyle = `rgba(125, 211, 252, ${(power * 0.48).toFixed(3)})`;
    ctx.lineWidth = (b.primary ? 4.4 : 2.9) * s;
    strokePolyline(poly);

    // Crisp hot white-ice core during active crackles
    if (power > 0.22) {
      ctx.strokeStyle = `rgba(240, 249, 255, ${(Math.min(0.95, power * 0.82)).toFixed(3)})`;
      ctx.lineWidth = (b.primary ? 1.75 : 1.15) * s;
      strokePolyline(poly);
    }

    // Traveling surge pulse racing down the painted bolt
    if (poly.length > 1) {
      const fIdx = st.pulsePos * (poly.length - 1);
      const i0 = Math.floor(fIdx);
      const i1 = Math.min(poly.length - 1, i0 + 1);
      const frac = fIdx - i0;
      const px = poly[i0][0] + (poly[i1][0] - poly[i0][0]) * frac;
      const py = poly[i0][1] + (poly[i1][1] - poly[i0][1]) * frac;
      const pr = (b.primary ? 46 : 30) * s;
      const pg = ctx.createRadialGradient(px, py, 0, px, py, pr);
      pg.addColorStop(0, "rgba(224, 242, 254, 0.55)");
      pg.addColorStop(0.35, "rgba(56, 189, 248, 0.28)");
      pg.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Occasional micro-fork branching off surging primary bolts
    if (st.surge > 0.42 && poly.length > 3) {
      const branchIdx = Math.floor(
        1 + thorHash(st.seed + animTick * 0.37) * (poly.length - 2)
      );
      const start = poly[branchIdx];
      const side = thorHash(st.seed + branchIdx + animTick * 0.13) < 0.5 ? -1 : 1;
      const forkPts = [[start[0], start[1]]];
      let fx = start[0];
      let fy = start[1];
      for (let k = 1; k <= 3; k++) {
        fx += side * (16 + thorHash(st.seed + k * 5.7 + animTick) * 26) * s;
        fy += (14 + thorHash(st.seed + k * 9.3 + animTick) * 28) * s;
        forkPts.push([fx, fy]);
      }
      ctx.strokeStyle = `rgba(125, 211, 252, ${(st.surge * 0.46).toFixed(3)})`;
      ctx.lineWidth = 2.6 * s;
      strokePolyline(forkPts);
      ctx.strokeStyle = `rgba(240, 249, 255, ${(st.surge * 0.65).toFixed(3)})`;
      ctx.lineWidth = 0.95 * s;
      strokePolyline(forkPts);
    }
  }

  // Thor's glowing electric eyes synced to storm surges
  const eyePulse = 0.55 + 0.22 * Math.sin(elapsed * 4.4) + peakSurge * 0.38;
  for (const eye of [THOR_EYE_L, THOR_EYE_R]) {
    const ex = ox + eye.u * drawW;
    const ey = oy + eye.v * drawH;
    const er = 26 * s * (0.9 + peakSurge * 0.28);
    const eg = ctx.createRadialGradient(ex, ey, 0, ex, ey, er);
    eg.addColorStop(0, `rgba(240, 249, 255, ${(Math.min(0.95, eyePulse * 0.72)).toFixed(3)})`);
    eg.addColorStop(0.32, `rgba(56, 189, 248, ${(Math.min(0.7, eyePulse * 0.42)).toFixed(3)})`);
    eg.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = eg;
    ctx.beginPath();
    ctx.arc(ex, ey, er, 0, Math.PI * 2);
    ctx.fill();
  }

  // Stormbreaker axe edge arc flare
  const ax = ox + THOR_AXE.u * drawW;
  const ay = oy + THOR_AXE.v * drawH;
  const axePulse = 0.6 + 0.22 * Math.sin(elapsed * 7.2) + peakSurge * 0.3;
  const axeR = 54 * s * (0.92 + peakSurge * 0.25);
  const ag = ctx.createRadialGradient(ax, ay, 0, ax, ay, axeR);
  ag.addColorStop(0, `rgba(224, 242, 254, ${(Math.min(0.9, axePulse * 0.58)).toFixed(3)})`);
  ag.addColorStop(0.35, `rgba(56, 189, 248, ${(Math.min(0.65, axePulse * 0.3)).toFixed(3)})`);
  ag.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = ag;
  ctx.beginPath();
  ctx.arc(ax, ay, axeR, 0, Math.PI * 2);
  ctx.fill();

  // Electric sparks popping off the lightning arms & Stormbreaker
  for (const sp of thorSparks) {
    sp.age += dt * (1 + scrollBoost * 0.5);
    if (sp.age >= sp.maxLife) resetThorSpark(sp, false);

    const t = sp.age / sp.maxLife;
    const alpha = Math.pow(1 - t, 1.35) * (0.55 + peakSurge * 0.45);
    const sx = ox + sp.u * drawW + sp.vx * sp.age * s;
    const sy = oy + sp.v * drawH + sp.vy * sp.age * s;
    const sr = sp.r * s * (1.1 - t * 0.5);
    const color = sp.white ? "240, 249, 255" : "56, 189, 248";

    const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr * 3.6);
    sg.addColorStop(0, `rgba(${color}, ${Math.min(1, alpha).toFixed(3)})`);
    sg.addColorStop(0.4, `rgba(56, 189, 248, ${(alpha * 0.4).toFixed(3)})`);
    sg.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(sx, sy, sr * 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // Ultra-subtle slanted driving rain matching the storm angle in the painting
  const rainSpeedBoost = 1 + scrollBoost * 0.65;
  ctx.lineWidth = 0.85;
  for (const r of thorRain) {
    r.y += r.speed * dt * rainSpeedBoost;
    r.x += r.speed * 0.24 * dt * rainSpeedBoost;
    if (r.y - r.len > height || r.x > width + 80) {
      r.x = rand(-0.2 * width, width * 1.05);
      r.y = rand(-r.len - 40, -10);
    }
    const alpha = r.alpha + thorAmbientFlash * 0.08;
    ctx.strokeStyle = `rgba(186, 230, 253, ${Math.min(0.24, alpha).toFixed(3)})`;
    ctx.lineWidth = r.w;
    ctx.beginPath();
    ctx.moveTo(r.x, r.y);
    ctx.lineTo(r.x - r.len * 0.24, r.y - r.len);
    ctx.stroke();
  }
}

function drawFrame(dt) {
  if (!ctx || !activeTheme) return;
  if (activeTheme === "aurora") drawAurora(dt);
  else if (activeTheme === "daybreak") drawDaybreak(dt);
  else if (activeTheme === "tokenflow") drawTokenflow(dt);
  else if (activeTheme === "doom") drawDoom(dt);
  else if (activeTheme === "thor") drawThor(dt);
  else if (activeTheme === "matrix") drawMatrix(dt);
  else if (activeTheme === "synthwave") drawSynthwave(dt);
  else if (activeTheme === "deep-sea") drawDeepSea(dt);
}

function tick(now) {
  if (!activeTheme || !MOTION_THEMES.has(activeTheme)) {
    rafId = null;
    return;
  }
  const dt = lastTime ? Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000)) : 0.016;
  lastTime = now;
  elapsed += dt;
  scrollBoost = Math.max(0, scrollBoost - dt * 2.8);

  drawFrame(dt);
  rafId = requestAnimationFrame(tick);
}

function stopLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  lastTime = 0;
}

function startLoop() {
  if (!activeTheme || !MOTION_THEMES.has(activeTheme)) return;
  if (reducedMotionQuery && reducedMotionQuery.matches) {
    drawFrame(0);
    return;
  }
  if (rafId === null && !document.hidden) {
    lastTime = 0;
    rafId = requestAnimationFrame(tick);
  }
}

function ensureInitialized() {
  if (canvas) return true;
  canvas = document.getElementById("motionCanvas");
  if (!canvas) return false;
  ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return false;

  scrollY = window.scrollY || 0;
  lastScrollY = scrollY;
  resizeCanvas();

  window.addEventListener("resize", resizeCanvas, { passive: true });
  window.addEventListener(
    "scroll",
    () => {
      const nextY = window.scrollY || 0;
      const delta = Math.abs(nextY - lastScrollY);
      scrollY = nextY;
      lastScrollY = nextY;
      scrollBoost = Math.min(1.8, scrollBoost + delta / 120);
      // Force an immediate frame sync during fast trackpad scrolling
      if (activeTheme && MOTION_THEMES.has(activeTheme)) {
        drawFrame(0.008);
      }
    },
    { passive: true }
  );
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopLoop();
    else startLoop();
  });
  return true;
}

export function setMotionTheme(theme) {
  if (!ensureInitialized()) return;
  if (!MOTION_THEMES.has(theme)) {
    activeTheme = null;
    stopLoop();
    canvas.style.display = "none";
    return;
  }

  const changed = activeTheme !== theme;
  activeTheme = theme;
  canvas.style.display = "block";
  if (changed) {
    initStatesForTheme(theme);
    drawFrame(0.016);
  }
  startLoop();
}
