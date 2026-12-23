const MOTION_THEMES = new Set(["aurora", "daybreak", "tokenflow", "matrix", "synthwave", "deep-sea"]);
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
let tokenStreams = [];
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

function initStatesForTheme(theme) {
  if (theme === "aurora") initAuroraState();
  else if (theme === "daybreak") initDaybreakState();
  else if (theme === "tokenflow") initTokenflowState();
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

function drawFrame(dt) {
  if (!ctx || !activeTheme) return;
  if (activeTheme === "aurora") drawAurora(dt);
  else if (activeTheme === "daybreak") drawDaybreak(dt);
  else if (activeTheme === "tokenflow") drawTokenflow(dt);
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
