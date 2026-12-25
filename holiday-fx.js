// holiday-fx.js
// Effetto neve in stile Netflix per Giradischi:
// - Parte pulito (accumulo graduale dai fiocchi che cadono, senza "tutto pieno" all'avvio)
// - Fiocchi fini e stratificati (niente palloni giganti)
// - Cuscinetti morbidi solo sui bordi superiori visibili, con scivolamenti/gocciolamenti leggeri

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
let drips = [];
let ledges = [];
let ledgeState = new WeakMap();
let reducedMotion = false;
let initialized = false;
let lastTime = 0;
let lastSync = 0;

// Solo elementi ben definiti (niente .tile per evitare accumuli sparsi ovunque)
const SELECTORS = [".hbtns .btn", ".mini", ".tabs"].join(",");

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
  `;
  document.head.appendChild(style);
}

function parseRadiusPx(val, fallback = 16) {
  if (!val) return fallback;
  const first = parseFloat(val.split(" ")[0]);
  return Number.isFinite(first) ? Math.min(28, Math.max(6, first)) : fallback;
}

function isVisible(el) {
  if (!el || el.hidden) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 56 || r.height < 26) return false;
  if (r.top < 36 || r.bottom < 0 || r.top > window.innerHeight + 12) return false;
  const cs = getComputedStyle(el);
  return cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity || "1") > 0.05;
}

function resizeCanvas() {
  if (!canvas) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const targetCount = Math.min(96, Math.max(54, Math.round((w * h) / 11000)));
  if (!flakes.length || Math.abs(flakes.length - targetCount) > 12) {
    flakes = Array.from({ length: targetCount }, (_, i) => {
      const depth = i % 3; // 0: micro bg, 1: fine mid, 2: soft fg
      return {
        depth,
        x: Math.random() * w,
        y: Math.random() * h,
        r: depth === 0 ? 0.8 + Math.random() * 0.9 : depth === 1 ? 1.3 + Math.random() * 1.2 : 2.0 + Math.random() * 1.4,
        vy: depth === 0 ? 16 + Math.random() * 14 : depth === 1 ? 28 + Math.random() * 20 : 44 + Math.random() * 26,
        drift: (Math.random() - 0.5) * 12,
        phase: Math.random() * Math.PI * 2,
        alpha: depth === 0 ? 0.35 : depth === 1 ? 0.65 : 0.85
      };
    });
  }
  syncLedges(false);
}

function syncLedges(reset = false) {
  if (document.body.classList.contains("npo")) {
    ledges = [];
    return;
  }
  const next = [];
  const els = document.querySelectorAll(SELECTORS);
  for (const el of els) {
    if (!isVisible(el)) continue;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const radius = parseRadiusPx(cs.borderTopLeftRadius, 22);
    const count = Math.max(6, Math.min(24, Math.round(r.width / 18)));

    let st = !reset ? ledgeState.get(el) : null;
    if (!st || st.puffs.length !== count) {
      // Parte quasi vuoto: la neve si accumula gradualmente dai fiocchi che cadono
      const puffs = Array.from({ length: count }, (_, i) => {
        const t = count === 1 ? 0.5 : i / (count - 1);
        return {
          t,
          fill: reducedMotion ? 0.35 * Math.sin(t * Math.PI) : 0.04 + Math.random() * 0.08,
          cooldown: 2.5 + Math.random() * 4.0
        };
      });
      st = { puffs, lastTop: r.top };
      ledgeState.set(el, st);
    } else {
      const deltaY = r.top - st.lastTop;
      if (Math.abs(deltaY) > 16) {
        for (let i = 0; i < st.puffs.length; i++) {
          const p = st.puffs[i];
          if (p.fill > 0.45 && Math.random() < 0.18) {
            const px = r.left + radius * 0.5 + p.t * Math.max(1, r.width - radius);
            spawnDrip(px, r.top + 1, p.fill * 0.4);
            p.fill *= 0.55;
          }
        }
      }
      st.lastTop = r.top;
    }

    next.push({ el, rect: r, radius, puffs: st.puffs });
  }
  ledges = next;
}

function spawnDrip(x, y, amount) {
  if (drips.length > 24) return;
  drips.push({
    x,
    y,
    vy: 12 + Math.random() * 12,
    len: 3 + amount * 7,
    alpha: 0.65
  });
}

function drawRoundedCap(ledge, t) {
  const { rect: r, radius, puffs } = ledge;
  const innerLeft = r.left + Math.min(radius, r.width * 0.25);
  const innerRight = r.right - Math.min(radius, r.width * 0.25);
  const span = Math.max(8, innerRight - innerLeft);

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(r.left - 1, r.top - 12, r.width + 2, 18, [radius + 1, radius + 1, 0, 0]);
  ctx.clip();

  for (let i = 0; i < puffs.length; i++) {
    const p = puffs[i];
    if (p.fill < 0.06) continue;
    const cx = innerLeft + p.t * span;
    const wobble = Math.sin(t * 1.2 + i * 0.85) * 0.45;
    const h = p.fill * 7.5;
    const cy = r.top + radius * 0.22 - h * 0.35 + wobble;
    const rx = Math.max(5.5, (span / puffs.length) * 1.05);
    const ry = Math.max(2.6, h * 0.58);

    const g = ctx.createRadialGradient(cx, cy - ry * 0.2, ry * 0.1, cx, cy, Math.max(rx, ry));
    g.addColorStop(0, "rgba(255, 255, 255, 0.92)");
    g.addColorStop(0.65, "rgba(240, 246, 255, 0.72)");
    g.addColorStop(1, "rgba(240, 246, 255, 0)");

    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawFrame(now) {
  rafId = 0;
  if (!ctx || !canvas || !document.body.classList.contains("holiday-active")) return;

  const dt = lastTime ? Math.min(0.032, (now - lastTime) * 0.001) : 0.016;
  lastTime = now;

  if (now - lastSync > 180) {
    lastSync = now;
    syncLedges(false);
  }

  const w = window.innerWidth;
  const h = window.innerHeight;
  const t = now * 0.001;
  ctx.clearRect(0, 0, w, h);

  // 1. Neve fine di sfondo
  ctx.save();
  ctx.filter = "blur(0.8px)";
  for (const f of flakes) {
    if (f.depth !== 0) continue;
    if (!reducedMotion) {
      f.y += f.vy * dt;
      f.x += (f.drift + Math.sin(t * 0.75 + f.phase) * 8) * dt;
      if (f.y > h + 8) { f.y = -8; f.x = Math.random() * w; }
      if (f.x < -10) f.x = w + 10;
      if (f.x > w + 10) f.x = -10;
    }
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${f.alpha})`;
    ctx.fill();
  }
  ctx.restore();

  // 2. Cuscinetti arrotondati (accumulo graduale + gocciolamento quando pieni)
  for (const ledge of ledges) {
    if (!reducedMotion) {
      for (let i = 0; i < ledge.puffs.length; i++) {
        const p = ledge.puffs[i];
        if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - dt);
        if (p.fill > 0.92 && p.cooldown <= 0) {
          const px = ledge.rect.left + ledge.radius * 0.5 + p.t * Math.max(1, ledge.rect.width - ledge.radius);
          spawnDrip(px, ledge.rect.top + 2, p.fill);
          p.fill = 0.22;
          p.cooldown = 4.0 + Math.random() * 4.0;
        }
      }
    }
    drawRoundedCap(ledge, t);
  }

  // 3. Gocciolamenti sottili
  for (let i = drips.length - 1; i >= 0; i--) {
    const d = drips[i];
    if (!reducedMotion) {
      d.vy += 38 * dt;
      d.y += d.vy * dt;
      d.alpha -= dt * 0.55;
    }
    if (d.alpha <= 0 || d.y > h + 20) {
      drips.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${Math.max(0, d.alpha)})`;
    ctx.lineWidth = 1.6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(d.x, d.y);
    ctx.lineTo(d.x, d.y + Math.min(11, d.len));
    ctx.stroke();
    ctx.restore();
  }

  // 4. Fiocchi medi e in primo piano (fini, stile Netflix)
  for (const f of flakes) {
    if (f.depth === 0) continue;
    const prevY = f.y;
    if (!reducedMotion) {
      f.y += f.vy * dt;
      f.x += (f.drift + Math.sin(t * 1.0 + f.phase) * (f.depth === 2 ? 12 : 8)) * dt;

      for (const ledge of ledges) {
        const r = ledge.rect;
        if (f.x >= r.left && f.x <= r.right && prevY <= r.top + 2 && f.y >= r.top - 1) {
          const ratio = Math.max(0, Math.min(1, (f.x - r.left) / Math.max(1, r.width)));
          const idx = Math.min(ledge.puffs.length - 1, Math.floor(ratio * ledge.puffs.length));
          const p = ledge.puffs[idx];
          p.fill = Math.min(1.05, p.fill + (f.depth === 2 ? 0.032 : 0.018));
          if (idx > 0) ledge.puffs[idx - 1].fill = Math.min(1.0, ledge.puffs[idx - 1].fill + 0.008);
          if (idx < ledge.puffs.length - 1) ledge.puffs[idx + 1].fill = Math.min(1.0, ledge.puffs[idx + 1].fill + 0.008);
          f.y = -8 - Math.random() * 14;
          f.x = Math.random() * w;
          break;
        }
      }

      if (f.y > h + 10) {
        f.y = -10 - Math.random() * 16;
        f.x = Math.random() * w;
      }
      if (f.x < -12) f.x = w + 12;
      if (f.x > w + 12) f.x = -12;
    }

    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${f.alpha})`;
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
    drips = [];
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
