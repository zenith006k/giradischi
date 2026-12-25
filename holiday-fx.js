// holiday-fx.js
// Effetto neve in stile Netflix: fiocchi morbidi con sfocatura + accumulo visibile e vivo
// sui bordi superiori di card, pulsanti e barre (con micro-scivolamenti/sbuffi).

const STORAGE_KEY = "gholiday_mode"; // "auto" | "on" | "off"

function isChristmasDay(date = new Date()) {
  return date.getMonth() === 11 && date.getDate() === 25;
}

export function getHolidayMode() {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === "on" || v === "off" ? v : "auto";
  } catch (_) {
    return "auto";
  }
}

export function setHolidayMode(mode) {
  const safe = mode === "on" || mode === "off" ? mode : "auto";
  try {
    localStorage.setItem(STORAGE_KEY, safe);
  } catch (_) {}
  applyHolidayMode();
  return safe;
}

export function isHolidayActive(date = new Date()) {
  const mode = getHolidayMode();
  if (mode === "on") return true;
  if (mode === "off") return false;
  return isChristmasDay(date);
}

let canvas = null;
let ctx = null;
let rafId = 0;
let flakes = [];
let puffs = [];
let reducedMotion = false;
let initialized = false;
let lastTime = 0;
let lastLedgerSync = 0;
let ledges = [];
let ledgeMap = new WeakMap();

const BIN_WIDTH = 4;
const MAX_SNOW_HEIGHT = 18;
const SELECTORS = [
  ".hero",
  ".hbtns .btn",
  ".tile",
  ".card .cv",
  ".mini",
  ".tabs"
].join(",");

function ensureStyle() {
  if (document.getElementById("holiday-fx-style")) return;
  const style = document.createElement("style");
  style.id = "holiday-fx-style";
  style.textContent = `
    #holiday-fx-canvas {
      position: fixed;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: 36;
      opacity: 0;
      transition: opacity 0.6s ease;
    }
    body.holiday-active #holiday-fx-canvas {
      opacity: 1;
    }
    body.holiday-active .home .hello::after {
      content: " 🎄";
      font-size: 0.72em;
      vertical-align: 0.08em;
    }
    body.holiday-active .tabs button[aria-pressed="true"] {
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.45),
        0 0 0 1px rgba(255, 214, 102, 0.35);
    }
  `;
  document.head.appendChild(style);
}

function resizeCanvas() {
  if (!canvas) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const count = Math.min(95, Math.max(52, Math.round((w * h) / 11500)));
  if (!flakes.length || Math.abs(flakes.length - count) > 14) {
    flakes = Array.from({ length: count }, (_, i) => {
      const layer = i % 3; // 0: sfondo sfocato, 1: medio, 2: primo piano
      return {
        layer,
        x: Math.random() * w,
        y: Math.random() * h,
        r: layer === 0 ? 1.5 + Math.random() * 2.2 : layer === 1 ? 2.4 + Math.random() * 3.1 : 3.8 + Math.random() * 4.2,
        vy: layer === 0 ? 22 + Math.random() * 24 : layer === 1 ? 42 + Math.random() * 36 : 68 + Math.random() * 48,
        vx: -10 + Math.random() * 20,
        phase: Math.random() * Math.PI * 2,
        alpha: layer === 0 ? 0.38 : layer === 1 ? 0.72 : 0.92
      };
    });
  }
  syncLedges(true);
}

function isVisible(el) {
  if (!el || el.hidden) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 32 || r.height < 18) return false;
  if (r.bottom < -24 || r.top > window.innerHeight + 24) return false;
  if (r.right < 0 || r.left > window.innerWidth) return false;
  const cs = getComputedStyle(el);
  return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
}

function seedNetflixCap(fill, bins, strength = 1) {
  for (let i = 0; i < bins; i++) {
    const t = i / Math.max(1, bins - 1);
    // Cuscinetto morbido più alto al centro e arrotondato ai lati come su Netflix
    const arch = Math.pow(Math.sin(t * Math.PI), 0.72);
    const wave = 0.78 + 0.22 * Math.sin(t * Math.PI * 5 + bins * 0.37);
    const cap = (12.5 * strength) * arch * wave;
    fill[i] = Math.max(fill[i], Math.min(MAX_SNOW_HEIGHT, cap));
  }
}

function syncLedges(reset = false) {
  if (document.body.classList.contains("npo")) {
    ledges = [];
    return;
  }

  const next = [];
  const nodes = document.querySelectorAll(SELECTORS);
  for (const el of nodes) {
    if (!isVisible(el)) continue;
    const r = el.getBoundingClientRect();
    const isPill = el.classList.contains("mini") || el.classList.contains("tabs");
    const pad = isPill ? Math.min(28, r.width * 0.14) : Math.min(10, r.width * 0.06);
    const x = r.left + pad;
    const w = Math.max(18, r.width - pad * 2);
    const y = r.top;
    const bins = Math.max(6, Math.ceil(w / BIN_WIDTH));

    let fill = !reset ? ledgeMap.get(el) : null;
    if (!fill || fill.length !== bins) {
      fill = new Float32Array(bins);
      const big = r.width > 220;
      seedNetflixCap(fill, bins, big ? 1.05 : 0.72);
      ledgeMap.set(el, fill);
    }
    next.push({ el, x, y, w, bins, fill, isPill });
  }
  ledges = next;
}

function depositSnow(ledge, x, amount) {
  const idx = Math.floor((x - ledge.x) / BIN_WIDTH);
  if (idx < 0 || idx >= ledge.bins) return;
  const add = (val, i) => {
    if (i < 0 || i >= ledge.bins) return;
    const t = i / Math.max(1, ledge.bins - 1);
    const edgeFactor = 0.38 + 0.62 * Math.sin(t * Math.PI);
    const cap = MAX_SNOW_HEIGHT * edgeFactor;
    ledge.fill[i] = Math.min(cap, ledge.fill[i] + val);
  };
  add(amount, idx);
  add(amount * 0.75, idx - 1);
  add(amount * 0.75, idx + 1);
  add(amount * 0.42, idx - 2);
  add(amount * 0.42, idx + 2);
}

function spawnPuff(x, y, vx) {
  if (puffs.length > 45) return;
  for (let i = 0; i < 2; i++) {
    puffs.push({
      x: x + (Math.random() - 0.5) * 8,
      y: y - 1,
      vx: vx + (Math.random() - 0.5) * 26,
      vy: 16 + Math.random() * 26,
      r: 1.5 + Math.random() * 2.2,
      life: 1
    });
  }
}

function drawLedgeSnow(ledge, t) {
  const { x, y, w, bins, fill, isPill } = ledge;
  let maxH = 0;
  for (let i = 0; i < bins; i++) {
    if (fill[i] > maxH) maxH = fill[i];
  }
  if (maxH < 0.8) return;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x - 2, y + 3);
  ctx.lineTo(x - 2, y - fill[0] * 0.45);

  for (let i = 0; i < bins; i++) {
    const px = x + (i / (bins - 1)) * w;
    const breathe = Math.sin(t * 1.4 + i * 0.45) * 0.35;
    const py = y - Math.max(0.5, fill[i] + breathe) + 1.5;
    if (i === 0) {
      ctx.lineTo(px, py);
    } else {
      const prevX = x + ((i - 1) / (bins - 1)) * w;
      const prevY = y - Math.max(0.5, fill[i - 1] + breathe) + 1.5;
      const cx = (prevX + px) * 0.5;
      const cy = (prevY + py) * 0.5;
      ctx.quadraticCurveTo(prevX, prevY, cx, cy);
    }
  }

  ctx.lineTo(x + w + 2, y - fill[bins - 1] * 0.45);
  ctx.lineTo(x + w + 2, y + 3);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, y - MAX_SNOW_HEIGHT - 2, 0, y + 4);
  grad.addColorStop(0, "rgba(255, 255, 255, 0.99)");
  grad.addColorStop(0.55, "rgba(244, 248, 255, 0.95)");
  grad.addColorStop(1, isPill ? "rgba(220, 234, 255, 0.72)" : "rgba(215, 230, 252, 0.85)");

  ctx.fillStyle = grad;
  ctx.shadowColor = "rgba(255, 255, 255, 0.55)";
  ctx.shadowBlur = 8;
  ctx.fill();

  // Sottile cresta illuminata in alto per dare spessore 3D
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
  ctx.stroke();
  ctx.restore();
}

function drawFrame(now) {
  rafId = 0;
  if (!ctx || !canvas || !document.body.classList.contains("holiday-active")) return;

  const dt = lastTime ? Math.min(0.05, (now - lastTime) * 0.001) : 0.016;
  lastTime = now;

  if (now - lastLedgerSync > 140) {
    lastLedgerSync = now;
    syncLedges(false);
  }

  const w = window.innerWidth;
  const h = window.innerHeight;
  ctx.clearRect(0, 0, w, h);

  const t = now * 0.001;

  // 1. Fiocchi di sfondo (leggermente sfocati come su Netflix)
  ctx.save();
  ctx.filter = "blur(1.4px)";
  for (const f of flakes) {
    if (f.layer !== 0) continue;
    if (!reducedMotion) {
      f.y += f.vy * dt;
      f.x += (f.vx + Math.sin(t * 0.8 + f.phase) * 10) * dt;
      if (f.y > h + 10) { f.y = -10; f.x = Math.random() * w; }
      if (f.x < -14) f.x = w + 14;
      if (f.x > w + 14) f.x = -14;
    }
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${f.alpha})`;
    ctx.fill();
  }
  ctx.restore();

  // 2. Cumuli di neve accumulata sui bordi superiori
  for (const ledge of ledges) {
    // Piccolo rilassamento / scivolamento ciclico per mantenere vivo l'accumulo
    if (!reducedMotion && Math.random() < 0.08) {
      const idx = Math.floor(Math.random() * ledge.bins);
      if (ledge.fill[idx] > MAX_SNOW_HEIGHT * 0.72) {
        ledge.fill[idx] *= 0.88;
        spawnPuff(ledge.x + (idx / Math.max(1, ledge.bins - 1)) * ledge.w, ledge.y, (Math.random() - 0.5) * 18);
      }
    }
    drawLedgeSnow(ledge, t);
  }

  // 3. Fiocchi medi e in primo piano + collisione con accumulo
  for (const f of flakes) {
    if (f.layer === 0) continue;
    const prevY = f.y;
    if (!reducedMotion) {
      f.y += f.vy * dt;
      f.x += (f.vx + Math.sin(t * 1.15 + f.phase) * (f.layer === 2 ? 22 : 13)) * dt;

      let landed = false;
      for (const ledge of ledges) {
        if (f.x >= ledge.x && f.x <= ledge.x + ledge.w) {
          const topY = ledge.y;
          if (prevY <= topY + 3 && f.y >= topY - 1) {
            depositSnow(ledge, f.x, f.layer === 2 ? 1.35 : 0.85);
            if (Math.random() < 0.22) spawnPuff(f.x, topY, f.vx * 0.35);
            landed = true;
            break;
          }
        }
      }

      if (landed || f.y > h + 12) {
        f.y = -12 - Math.random() * 24;
        f.x = Math.random() * w;
      }
      if (f.x < -16) f.x = w + 16;
      if (f.x > w + 16) f.x = -16;
    }

    ctx.save();
    if (f.layer === 2) {
      ctx.shadowColor = "rgba(255,255,255,0.45)";
      ctx.shadowBlur = 4;
    }
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${f.alpha})`;
    ctx.fill();
    ctx.restore();
  }

  // 4. Micro-sbuffi di neve che cadono dai bordi
  for (let i = puffs.length - 1; i >= 0; i--) {
    const p = puffs[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt * 1.4;
    if (p.life <= 0) {
      puffs.splice(i, 1);
      continue;
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${p.life * 0.7})`;
    ctx.fill();
  }

  if (!reducedMotion && !document.hidden) {
    rafId = requestAnimationFrame(drawFrame);
  }
}

function startLoop() {
  if (document.hidden || rafId) return;
  lastTime = 0;
  rafId = requestAnimationFrame(drawFrame);
}

function stopLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
}

function hookSettingsMenu() {
  const ms = document.getElementById("ms");
  const msl = document.getElementById("msl");
  const mst = document.getElementById("mst");
  if (!ms || !msl || !mst) return;

  const observer = new MutationObserver(() => {
    if (ms.hidden) return;
    if (!mst.textContent || !mst.textContent.includes("Impostazioni")) return;
    if (msl.querySelector("[data-holiday-btn]")) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "opt";
    btn.dataset.holidayBtn = "1";

    const labels = {
      auto: "Effetto Natale (25 dic): automatico",
      on: "Effetto Natale: sempre attivo",
      off: "Effetto Natale: disattivato"
    };
    const nextMap = { auto: "on", on: "off", off: "auto" };
    const toastMap = {
      auto: "Effetto Natale: automatico (25 dicembre)",
      on: "Effetto Natale: attivato",
      off: "Effetto Natale: disattivato"
    };

    const syncLabel = () => {
      btn.textContent = labels[getHolidayMode()];
    };
    syncLabel();

    btn.onclick = () => {
      const next = setHolidayMode(nextMap[getHolidayMode()]);
      syncLabel();
      const toast = document.getElementById("toast");
      const msg = document.getElementById("msg");
      if (msg) msg.textContent = toastMap[next];
      if (toast) {
        toast.textContent = toastMap[next];
        toast.hidden = false;
      }
    };

    msl.appendChild(btn);
  });

  observer.observe(ms, { attributes: true, attributeFilter: ["hidden"] });
}

export function applyHolidayMode() {
  const active = isHolidayActive();
  document.body.classList.toggle("holiday-active", active);
  if (active) {
    resizeCanvas();
    if (reducedMotion) drawFrame(performance.now());
    else startLoop();
  } else {
    stopLoop();
    ledges = [];
    puffs = [];
    if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
}

export function initHolidayFx() {
  if (initialized) {
    applyHolidayMode();
    return;
  }
  initialized = true;

  reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  ensureStyle();

  canvas = document.createElement("canvas");
  canvas.id = "holiday-fx-canvas";
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);
  ctx = canvas.getContext("2d");

  window.addEventListener("resize", resizeCanvas, { passive: true });
  window.addEventListener("scroll", () => syncLedges(false), { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopLoop();
    else if (isHolidayActive()) startLoop();
  });

  hookSettingsMenu();
  applyHolidayMode();
}
