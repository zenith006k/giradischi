// holiday-fx.js
// Effetto neve organico in stile Netflix per Giradischi:
// - Nessuna fascia rettangolare in alto
// - Cuscinetti morbidi e arrotondati seguendo il raggio dei pulsanti/card
// - Piccoli gocciolamenti/scivolamenti fluidi dai bordi (senza blocchi staccati)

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

// Solo elementi con bordi arrotondati ben definiti (niente fascia rettangolare in alto)
const SELECTORS = [".hbtns .btn", ".mini", ".tabs", ".tile"].join(",");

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

function parseRadiusPx(val, fallback = 14) {
  if (!val) return fallback;
  const first = parseFloat(val.split(" ")[0]);
  return Number.isFinite(first) ? Math.min(28, Math.max(4, first)) : fallback;
}

function isVisible(el) {
  if (!el || el.hidden) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 48 || r.height < 24) return false;
  if (r.top < 28 || r.bottom < 0 || r.top > window.innerHeight + 16) return false;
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

  const targetCount = Math.min(84, Math.max(44, Math.round((w * h) / 13500)));
  if (!flakes.length || Math.abs(flakes.length - targetCount) > 12) {
    flakes = Array.from({ length: targetCount }, (_, i) => {
      const depth = i % 3; // 0: soft bg, 1: mid, 2: foreground
      return {
        depth,
        x: Math.random() * w,
        y: Math.random() * h,
        r: depth === 0 ? 1.3 + Math.random() * 1.6 : depth === 1 ? 2.1 + Math.random() * 2.2 : 3.2 + Math.random() * 2.8,
        vy: depth === 0 ? 18 + Math.random() * 16 : depth === 1 ? 34 + Math.random() * 24 : 54 + Math.random() * 32,
        drift: (Math.random() - 0.5) * 14,
        phase: Math.random() * Math.PI * 2,
        alpha: depth === 0 ? 0.28 : depth === 1 ? 0.62 : 0.85
      };
    });
  }
  syncLedges(true);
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
    const radius = parseRadiusPx(cs.borderTopLeftRadius, el.classList.contains("mini") || el.classList.contains("tabs") ? 24 : 14);
    const count = Math.max(5, Math.min(26, Math.round(r.width / 16)));

    let st = !reset ? ledgeState.get(el) : null;
    if (!st || st.puffs.length !== count) {
      const puffs = Array.from({ length: count }, (_, i) => {
        const t = count === 1 ? 0.5 : i / (count - 1);
        const arch = Math.pow(Math.sin(t * Math.PI), 0.85);
        return {
          t,
          fill: (0.35 + Math.random() * 0.45) * arch,
          cooldown: 1.5 + Math.random() * 3.5
        };
      });
      st = { puffs, lastTop: r.top };
      ledgeState.set(el, st);
    } else {
      const deltaY = r.top - st.lastTop;
      if (Math.abs(deltaY) > 10) {
        // Piccola scossa naturale durante lo scroll
        for (let i = 0; i < st.puffs.length; i++) {
          const p = st.puffs[i];
          if (p.fill > 0.45 && Math.random() < 0.25) {
            const px = r.left + radius * 0.5 + p.t * Math.max(1, r.width - radius);
            spawnDrip(px, r.top + 1, p.fill * 0.5);
            p.fill *= 0.45;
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
  if (drips.length > 32) return;
  drips.push({
    x,
    y,
    vy: 14 + Math.random() * 14,
    len: 4 + amount * 9,
    alpha: 0.72
  });
}

function drawRoundedCap(ledge, t) {
  const { rect: r, radius, puffs } = ledge;
  const innerLeft = r.left + Math.min(radius, r.width * 0.25);
  const innerRight = r.right - Math.min(radius, r.width * 0.25);
  const span = Math.max(8, innerRight - innerLeft);

  ctx.save();
  // Maschera morbida lungo il bordo superiore arrotondato
  ctx.beginPath();
  ctx.roundRect(r.left - 2, r.top - 16, r.width + 4, 24, [radius + 2, radius + 2, 0, 0]);
  ctx.clip();

  // Cuscinetti organici (cerchi sovrapposti con sfumatura)
  for (let i = 0; i < puffs.length; i++) {
    const p = puffs[i];
    if (p.fill < 0.08) continue;
    const cx = innerLeft + p.t * span;
    const wobble = Math.sin(t * 1.3 + i * 0.9) * 0.8;
    const h = p.fill * 11;
    const cy = r.top + radius * 0.28 - h * 0.42 + wobble;
    const rx = Math.max(7, (span / puffs.length) * 1.15);
    const ry = Math.max(4, h * 0.68);

    const g = ctx.createRadialGradient(cx, cy - ry * 0.25, ry * 0.1, cx, cy, Math.max(rx, ry));
    g.addColorStop(0, "rgba(255, 255, 255, 0.96)");
    g.addColorStop(0.65, "rgba(242, 247, 255, 0.82)");
    g.addColorStop(1, "rgba(242, 247, 255, 0)");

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

  if (now - lastSync > 160) {
    lastSync = now;
    syncLedges(false);
  }

  const w = window.innerWidth;
  const h = window.innerHeight;
  const t = now * 0.001;
  ctx.clearRect(0, 0, w, h);

  // 1. Neve di sfondo sfocata
  ctx.save();
  ctx.filter = "blur(1.6px)";
  for (const f of flakes) {
    if (f.depth !== 0) continue;
    if (!reducedMotion) {
      f.y += f.vy * dt;
      f.x += (f.drift + Math.sin(t * 0.7 + f.phase) * 9) * dt;
      if (f.y > h + 10) { f.y = -10; f.x = Math.random() * w; }
      if (f.x < -12) f.x = w + 12;
      if (f.x > w + 12) f.x = -12;
    }
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${f.alpha})`;
    ctx.fill();
  }
  ctx.restore();

  // 2. Cuscinetti arrotondati sui pulsanti e barre
  for (const ledge of ledges) {
    if (!reducedMotion) {
      for (let i = 0; i < ledge.puffs.length; i++) {
        const p = ledge.puffs[i];
        if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - dt);
        // Lieve fusione/scivolamento quando il cuscinetto è pieno
        if (p.fill > 0.92 && p.cooldown <= 0) {
          const px = ledge.rect.left + ledge.radius * 0.5 + p.t * Math.max(1, ledge.rect.width - ledge.radius);
          spawnDrip(px, ledge.rect.top + 2, p.fill);
          p.fill = 0.32;
          p.cooldown = 3.2 + Math.random() * 3.0;
        }
      }
    }
    drawRoundedCap(ledge, t);
  }

  // 3. Gocciolamenti sottili che scendono dai bordi (stile Netflix)
  for (let i = drips.length - 1; i >= 0; i--) {
    const d = drips[i];
    if (!reducedMotion) {
      d.vy += 46 * dt;
      d.y += d.vy * dt;
      d.alpha -= dt * 0.55;
    }
    if (d.alpha <= 0 || d.y > h + 20) {
      drips.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${Math.max(0, d.alpha)})`;
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(d.x, d.y);
    ctx.lineTo(d.x, d.y + Math.min(14, d.len));
    ctx.stroke();
    ctx.restore();
  }

  // 4. Fiocchi medi e in primo piano + accumulo morbido
  for (const f of flakes) {
    if (f.depth === 0) continue;
    const prevY = f.y;
    if (!reducedMotion) {
      f.y += f.vy * dt;
      f.x += (f.drift + Math.sin(t * 1.05 + f.phase) * (f.depth === 2 ? 16 : 10)) * dt;

      for (const ledge of ledges) {
        const r = ledge.rect;
        if (f.x >= r.left && f.x <= r.right && prevY <= r.top + 2 && f.y >= r.top - 1) {
          const ratio = Math.max(0, Math.min(1, (f.x - r.left) / Math.max(1, r.width)));
          const idx = Math.min(ledge.puffs.length - 1, Math.floor(ratio * ledge.puffs.length));
          const p = ledge.puffs[idx];
          p.fill = Math.min(1.08, p.fill + (f.depth === 2 ? 0.055 : 0.032));
          if (idx > 0) ledge.puffs[idx - 1].fill = Math.min(1.0, ledge.puffs[idx - 1].fill + 0.015);
          if (idx < ledge.puffs.length - 1) ledge.puffs[idx + 1].fill = Math.min(1.0, ledge.puffs[idx + 1].fill + 0.015);
          f.y = -10 - Math.random() * 18;
          f.x = Math.random() * w;
          break;
        }
      }

      if (f.y > h + 12) {
        f.y = -12 - Math.random() * 20;
        f.x = Math.random() * w;
      }
      if (f.x < -14) f.x = w + 14;
      if (f.x > w + 14) f.x = -14;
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
