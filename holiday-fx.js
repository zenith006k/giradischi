// holiday-fx.js
// Effetto neve stile Netflix per Giradischi:
// - Accumulo rapido sopra i bordi superiori (non dentro i riquadri)
// - Sfocatura e profondità leggere
// - Reazione al movimento del telefono (DeviceOrientationEvent) con caduta della neve accumulata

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
let falls = [];
let ledges = [];
let ledgeState = new WeakMap();
let reducedMotion = false;
let initialized = false;
let lastTime = 0;
let lastSync = 0;

// Inclinazione / movimento telefono (in rad/s o frazione normalizzata)
let tiltX = 0; // -1..1
let tiltY = 0; // -1..1
let shakeImpulse = 0;
let lastAccel = null;
let motionListenerAttached = false;

// Solo elementi principali con bordi superiori ben definiti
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

function parseRadiusPx(val, fallback = 18) {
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

  const targetCount = Math.min(130, Math.max(76, Math.round((w * h) / 8200)));
  if (!flakes.length || Math.abs(flakes.length - targetCount) > 16) {
    flakes = Array.from({ length: targetCount }, (_, i) => {
      const depth = i % 3;
      return {
        depth,
        x: Math.random() * w,
        y: Math.random() * h,
        r: depth === 0 ? 0.7 + Math.random() * 0.75 : depth === 1 ? 1.2 + Math.random() * 1.0 : 1.9 + Math.random() * 1.25,
        vy: depth === 0 ? 22 + Math.random() * 14 : depth === 1 ? 38 + Math.random() * 22 : 58 + Math.random() * 30,
        drift: (Math.random() - 0.5) * 12,
        phase: Math.random() * Math.PI * 2,
        alpha: depth === 0 ? 0.34 : depth === 1 ? 0.64 : 0.86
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
    const count = Math.max(6, Math.min(28, Math.round(r.width / 16)));

    let st = !reset ? ledgeState.get(el) : null;
    if (!st || st.puffs.length !== count) {
      // Velo iniziale visibile ma non "tutto pieno" (riempimento rapido dai fiocchi)
      const puffs = Array.from({ length: count }, (_, i) => {
        const t = count === 1 ? 0.5 : i / (count - 1);
        const arch = Math.pow(Math.sin(t * Math.PI), 0.85);
        return {
          t,
          fill: reducedMotion ? 0.45 * arch : (0.14 + Math.random() * 0.14) * arch,
          cooldown: 2.5 + Math.random() * 3.0
        };
      });
      st = { puffs, lastTop: r.top };
      ledgeState.set(el, st);
    } else {
      const deltaY = r.top - st.lastTop;
      if (Math.abs(deltaY) > 18) {
        for (let i = 0; i < st.puffs.length; i++) {
          const p = st.puffs[i];
          if (p.fill > 0.35 && Math.random() < 0.22) {
            const px = r.left + radius * 0.5 + p.t * Math.max(1, r.width - radius);
            spawnFall(px, r.top - 2, p.fill, (Math.random() - 0.5) * 30);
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

function spawnFall(x, y, fill, vxBias = 0) {
  if (falls.length > 48) return;
  falls.push({
    x,
    y,
    vx: vxBias + tiltX * 42 + (Math.random() - 0.5) * 18,
    vy: 26 + Math.random() * 24,
    r: 1.8 + fill * 2.4,
    alpha: 0.82
  });
}

function triggerMotionShake(strength) {
  shakeImpulse = Math.min(1.5, shakeImpulse + strength);
  for (const ledge of ledges) {
    const r = ledge.rect;
    const span = Math.max(1, r.width - ledge.radius);
    for (let i = 0; i < ledge.puffs.length; i++) {
      const p = ledge.puffs[i];
      if (p.fill > 0.25 && Math.random() < Math.min(0.85, strength * 0.55)) {
        const px = r.left + ledge.radius * 0.5 + p.t * span;
        const bias = tiltX * 65 + (Math.random() - 0.5) * 45;
        spawnFall(px, r.top - 2, p.fill, bias);
        p.fill = Math.max(0.05, p.fill * (0.25 + Math.random() * 0.35));
      }
    }
  }
}

function attachMotionSensors() {
  if (motionListenerAttached) return;
  motionListenerAttached = true;

  const onOrientation = (e) => {
    if (typeof e.gamma === "number") {
      tiltX = Math.max(-1, Math.min(1, e.gamma / 28));
    }
    if (typeof e.beta === "number") {
      tiltY = Math.max(-1, Math.min(1, (e.beta - 45) / 35));
    }
    if (Math.abs(tiltX) > 0.55) {
      triggerMotionShake((Math.abs(tiltX) - 0.55) * 0.35);
    }
  };

  const onMotion = (e) => {
    const acc = e.accelerationIncludingGravity || e.acceleration;
    if (!acc) return;
    const x = acc.x || 0;
    const y = acc.y || 0;
    const z = acc.z || 0;
    if (lastAccel) {
      const delta = Math.hypot(x - lastAccel.x, y - lastAccel.y, z - lastAccel.z);
      if (delta > 6.5) {
        triggerMotionShake(Math.min(1.2, (delta - 6.5) / 10));
      }
    }
    lastAccel = { x, y, z };
    tiltX = Math.max(-1, Math.min(1, -x / 6.5));
  };

  window.addEventListener("deviceorientation", onOrientation, { passive: true });
  window.addEventListener("devicemotion", onMotion, { passive: true });

  // Su iOS Safari, DeviceMotionEvent/DeviceOrientationEvent possono richiedere permesso al primo tocco
  const requestIosPermission = () => {
    try {
      if (typeof DeviceMotionEvent !== "undefined" && typeof DeviceMotionEvent.requestPermission === "function") {
        DeviceMotionEvent.requestPermission().catch(() => {});
      }
      if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
        DeviceOrientationEvent.requestPermission().catch(() => {});
      }
    } catch (_) {}
    window.removeEventListener("touchend", requestIosPermission);
  };
  window.addEventListener("touchend", requestIosPermission, { passive: true });
}

function drawRoundedCap(ledge, t) {
  const { rect: r, radius, puffs } = ledge;
  const innerLeft = r.left + Math.min(radius, r.width * 0.22);
  const innerRight = r.right - Math.min(radius, r.width * 0.22);
  const span = Math.max(8, innerRight - innerLeft);

  ctx.save();
  // Ritaglia SOLO SOPRA il bordo superiore del riquadro (mai dentro)
  ctx.beginPath();
  ctx.rect(r.left - 8, r.top - 22, r.width + 16, 23);
  ctx.clip();

  for (let i = 0; i < puffs.length; i++) {
    const p = puffs[i];
    if (p.fill < 0.04) continue;
    const cx = innerLeft + p.t * span + tiltX * 2.2;
    const wobble = Math.sin(t * 1.2 + i * 0.85) * 0.35;
    const h = p.fill * 9.5;
    const cy = r.top - h * 0.32 + wobble;
    const rx = Math.max(6.5, (span / puffs.length) * 1.18);
    const ry = Math.max(2.6, h * 0.62);

    const g = ctx.createRadialGradient(cx, cy - ry * 0.25, ry * 0.1, cx, cy, Math.max(rx, ry));
    g.addColorStop(0, "rgba(255, 255, 255, 0.96)");
    g.addColorStop(0.68, "rgba(244, 248, 255, 0.82)");
    g.addColorStop(1, "rgba(244, 248, 255, 0)");

    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, tiltX * 0.08, 0, Math.PI * 2);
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

  if (shakeImpulse > 0) {
    shakeImpulse = Math.max(0, shakeImpulse - dt * 1.8);
  }

  const w = window.innerWidth;
  const h = window.innerHeight;
  const t = now * 0.001;
  ctx.clearRect(0, 0, w, h);

  // 1. Neve fine di sfondo (leggermente sfocata)
  ctx.save();
  ctx.filter = "blur(0.75px)";
  for (const f of flakes) {
    if (f.depth !== 0) continue;
    if (!reducedMotion) {
      const wind = tiltX * 48 + shakeImpulse * 26;
      f.y += (f.vy + Math.abs(tiltY) * 14) * dt;
      f.x += (f.drift + wind + Math.sin(t * 0.8 + f.phase) * 9) * dt;
      if (f.y > h + 8) { f.y = -8; f.x = Math.random() * w; }
      if (f.x < -14) f.x = w + 14;
      if (f.x > w + 14) f.x = -14;
    }
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${f.alpha})`;
    ctx.fill();
  }
  ctx.restore();

  // 2. Cuscinetti sopra i bordi (accumulo rapido + caduta quando pieni)
  for (const ledge of ledges) {
    if (!reducedMotion) {
      for (let i = 0; i < ledge.puffs.length; i++) {
        const p = ledge.puffs[i];
        if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - dt);
        if (p.fill > 0.92 && p.cooldown <= 0) {
          const px = ledge.rect.left + ledge.radius * 0.5 + p.t * Math.max(1, ledge.rect.width - ledge.radius);
          spawnFall(px, ledge.rect.top - 2, p.fill, tiltX * 38);
          p.fill = 0.25;
          p.cooldown = 2.4 + Math.random() * 2.5;
        }
      }
    }
    drawRoundedCap(ledge, t);
  }

  // 3. Neve che si stacca e cade quando muovi il telefono o il bordo è pieno
  for (let i = falls.length - 1; i >= 0; i--) {
    const d = falls[i];
    if (!reducedMotion) {
      d.vy += 125 * dt;
      d.vx += tiltX * 45 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.alpha -= dt * 0.42;
    }
    if (d.alpha <= 0 || d.y > h + 24) {
      falls.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${Math.max(0, d.alpha)})`;
    ctx.fill();
    ctx.restore();
  }

  // 4. Fiocchi medi e in primo piano + accumulo veloce
  for (const f of flakes) {
    if (f.depth === 0) continue;
    const prevY = f.y;
    if (!reducedMotion) {
      const wind = tiltX * (f.depth === 2 ? 78 : 54) + shakeImpulse * 35;
      f.y += (f.vy + Math.abs(tiltY) * 18) * dt;
      f.x += (f.drift + wind + Math.sin(t * 1.05 + f.phase) * (f.depth === 2 ? 12 : 8)) * dt;

      for (const ledge of ledges) {
        const r = ledge.rect;
        if (f.x >= r.left && f.x <= r.right && prevY <= r.top + 1 && f.y >= r.top - 1) {
          const ratio = Math.max(0, Math.min(1, (f.x - r.left) / Math.max(1, r.width)));
          const idx = Math.min(ledge.puffs.length - 1, Math.floor(ratio * ledge.puffs.length));
          const p = ledge.puffs[idx];
          const gain = f.depth === 2 ? 0.085 : 0.05;
          p.fill = Math.min(1.06, p.fill + gain);
          if (idx > 0) ledge.puffs[idx - 1].fill = Math.min(1.0, ledge.puffs[idx - 1].fill + gain * 0.45);
          if (idx < ledge.puffs.length - 1) ledge.puffs[idx + 1].fill = Math.min(1.0, ledge.puffs[idx + 1].fill + gain * 0.45);
          f.y = -8 - Math.random() * 14;
          f.x = Math.random() * w;
          break;
        }
      }

      if (f.y > h + 10) {
        f.y = -10 - Math.random() * 16;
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
    falls = [];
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

  attachMotionSensors();

  window.addEventListener("resize", resizeCanvas, { passive: true });
  window.addEventListener("scroll", () => syncLedges(false), { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopLoop();
    else if (isHolidayActive()) startLoop();
  });

  hookSettingsMenu();
  applyHolidayMode();
}
