// holiday-fx.js
// Effetto neve con accumulo sulle card, pulsanti e barre in stile Netflix.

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
let reducedMotion = false;
let initialized = false;
let lastTime = 0;
let lastLedgerSync = 0;
let ledges = []; // [{ x, y, w, el, fill: Float32Array }]
let ledgeMap = new WeakMap();

const BIN_WIDTH = 4; // risoluzione orizzontale della neve accumulata (px)
const MAX_SNOW_HEIGHT = 11; // altezza massima del manto (px)
const SELECTORS = [
  ".hero",
  ".tile",
  ".card .cv",
  ".mini",
  ".tabs",
  ".hbtns .btn",
  ".queue",
  ".stick"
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
      z-index: 38;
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

  const count = Math.min(72, Math.max(36, Math.round((w * h) / 16000)));
  if (!flakes.length || Math.abs(flakes.length - count) > 10) {
    flakes = Array.from({ length: count }, (_, i) => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 1.2 + Math.random() * 2.5,
      vy: 28 + Math.random() * 38,
      vx: -8 + Math.random() * 16,
      phase: Math.random() * Math.PI * 2,
      warm: i % 11 === 0
    }));
  }
  syncLedges(true);
}

function isVisible(el) {
  if (!el || el.hidden) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 28 || r.height < 18) return false;
  if (r.bottom < -20 || r.top > window.innerHeight + 20) return false;
  if (r.right < 0 || r.left > window.innerWidth) return false;
  const cs = getComputedStyle(el);
  return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
}

function syncLedges(reset = false) {
  const npo = document.body.classList.contains("npo");
  if (npo) {
    ledges = [];
    return;
  }

  const next = [];
  const nodes = document.querySelectorAll(SELECTORS);
  for (const el of nodes) {
    if (!isVisible(el)) continue;
    const r = el.getBoundingClientRect();
    const pad = Math.min(12, r.width * 0.08);
    const x = r.left + pad;
    const w = Math.max(12, r.width - pad * 2);
    const y = r.top;
    const bins = Math.max(4, Math.ceil(w / BIN_WIDTH));

    let fill = !reset ? ledgeMap.get(el) : null;
    if (!fill || fill.length !== bins) {
      fill = new Float32Array(bins);
      // Leggero velo iniziale stile Netflix per non partire a zero
      if (reducedMotion) {
        for (let i = 0; i < bins; i++) {
          const edge = Math.sin((i / (bins - 1)) * Math.PI);
          fill[i] = (2.2 + Math.random() * 2.5) * (0.4 + 0.6 * edge);
        }
      }
      ledgeMap.set(el, fill);
    }
    next.push({ el, x, y, w, bins, fill });
  }
  ledges = next;
}

function depositSnow(ledge, x, amount) {
  const idx = Math.floor((x - ledge.x) / BIN_WIDTH);
  if (idx < 0 || idx >= ledge.bins) return;
  const add = (val, i) => {
    if (i < 0 || i >= ledge.bins) return;
    const edgeFactor = 0.45 + 0.55 * Math.sin((i / Math.max(1, ledge.bins - 1)) * Math.PI);
    const cap = MAX_SNOW_HEIGHT * edgeFactor;
    ledge.fill[i] = Math.min(cap, ledge.fill[i] + val);
  };
  add(amount, idx);
  add(amount * 0.62, idx - 1);
  add(amount * 0.62, idx + 1);
  add(amount * 0.28, idx - 2);
  add(amount * 0.28, idx + 2);
}

function drawLedgeSnow(ledge) {
  const { x, y, w, bins, fill } = ledge;
  let hasSnow = false;
  for (let i = 0; i < bins; i++) {
    if (fill[i] > 0.25) {
      hasSnow = true;
      break;
    }
  }
  if (!hasSnow) return;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x, y + 1.5);
  for (let i = 0; i < bins; i++) {
    const px = x + (i / (bins - 1)) * w;
    const py = y - fill[i] + 1;
    if (i === 0) ctx.lineTo(px, py);
    else {
      const prevX = x + ((i - 1) / (bins - 1)) * w;
      const prevY = y - fill[i - 1] + 1;
      const cx = (prevX + px) * 0.5;
      ctx.quadraticCurveTo(prevX, prevY, cx, (prevY + py) * 0.5);
    }
  }
  ctx.lineTo(x + w, y + 1.5);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, y - MAX_SNOW_HEIGHT, 0, y + 2);
  grad.addColorStop(0, "rgba(255, 255, 255, 0.96)");
  grad.addColorStop(0.65, "rgba(235, 244, 255, 0.9)");
  grad.addColorStop(1, "rgba(205, 224, 250, 0.72)");
  ctx.fillStyle = grad;
  ctx.shadowColor = "rgba(180, 210, 255, 0.35)";
  ctx.shadowBlur = 4;
  ctx.fill();
  ctx.restore();
}

function drawFrame(now) {
  rafId = 0;
  if (!ctx || !canvas || !document.body.classList.contains("holiday-active")) return;

  const dt = lastTime ? Math.min(0.05, (now - lastTime) * 0.001) : 0.016;
  lastTime = now;

  if (now - lastLedgerSync > 120) {
    lastLedgerSync = now;
    syncLedges(false);
  }

  const w = window.innerWidth;
  const h = window.innerHeight;
  ctx.clearRect(0, 0, w, h);

  // 1. Disegna i cumuli di neve sopra le card e i pulsanti
  for (const ledge of ledges) {
    drawLedgeSnow(ledge);
  }

  // 2. Aggiorna e disegna i fiocchi che cadono e si depositano
  const t = now * 0.001;
  for (const f of flakes) {
    const prevY = f.y;
    if (!reducedMotion) {
      f.y += f.vy * dt;
      f.x += (f.vx + Math.sin(t * 1.1 + f.phase) * 14) * dt;

      // Controllo collisione con il bordo superiore di una card/pulsante
      let landed = false;
      for (const ledge of ledges) {
        if (f.x >= ledge.x && f.x <= ledge.x + ledge.w) {
          const topY = ledge.y - 1;
          if (prevY <= topY + 2 && f.y >= topY) {
            depositSnow(ledge, f.x, 0.9 + f.r * 0.45);
            landed = true;
            break;
          }
        }
      }

      if (landed || f.y > h + 8) {
        f.y = -8 - Math.random() * 16;
        f.x = Math.random() * w;
      }
      if (f.x < -12) f.x = w + 12;
      if (f.x > w + 12) f.x = -12;
    }

    const alpha = 0.48 + 0.35 * Math.sin(t * 2.4 + f.phase);
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fillStyle = f.warm
      ? `rgba(255, 224, 130, ${Math.min(0.9, alpha)})`
      : `rgba(255, 255, 255, ${Math.min(0.92, alpha + 0.1)})`;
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
