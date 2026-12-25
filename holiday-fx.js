// holiday-fx.js
// Effetto neve stile Netflix per Giradischi:
// - Cuscinetti morbidi e continui sopra i bordi superiori (senza cerchi/bolle staccate)
// - Accumulo rapido e reazione al movimento/inclinazione del telefono (caduta a scia)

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

let tiltX = 0;
let tiltY = 0;
let shakeImpulse = 0;
let lastAccel = null;
let motionListenerAttached = false;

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

  const targetCount = Math.min(136, Math.max(82, Math.round((w * h) / 7800)));
  if (!flakes.length || Math.abs(flakes.length - targetCount) > 16) {
    flakes = Array.from({ length: targetCount }, (_, i) => {
      const depth = i % 3;
      return {
        depth,
        x: Math.random() * w,
        y: Math.random() * h,
        r: depth === 0 ? 0.65 + Math.random() * 0.7 : depth === 1 ? 1.15 + Math.random() * 0.95 : 1.8 + Math.random() * 1.15,
        vy: depth === 0 ? 22 + Math.random() * 14 : depth === 1 ? 39 + Math.random() * 22 : 59 + Math.random() * 29,
        drift: (Math.random() - 0.5) * 11,
        phase: Math.random() * Math.PI * 2,
        alpha: depth === 0 ? 0.34 : depth === 1 ? 0.66 : 0.88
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
    const count = Math.max(8, Math.min(32, Math.round(r.width / 14)));

    let st = !reset ? ledgeState.get(el) : null;
    if (!st || st.puffs.length !== count) {
      const puffs = Array.from({ length: count }, (_, i) => {
        const t = count === 1 ? 0.5 : i / (count - 1);
        const arch = Math.pow(Math.sin(t * Math.PI), 0.72);
        return {
          t,
          fill: reducedMotion ? 0.52 * arch : (0.24 + Math.random() * 0.16) * arch,
          cooldown: 2.0 + Math.random() * 2.5
        };
      });
      st = { puffs, lastTop: r.top };
      ledgeState.set(el, st);
    } else {
      const deltaY = r.top - st.lastTop;
      if (Math.abs(deltaY) > 20) {
        for (let i = 0; i < st.puffs.length; i++) {
          const p = st.puffs[i];
          if (p.fill > 0.4 && Math.random() < 0.18) {
            const px = r.left + radius * 0.5 + p.t * Math.max(1, r.width - radius);
            spawnFall(px, r.top - 1, p.fill, (Math.random() - 0.5) * 26);
            p.fill *= 0.62;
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
  if (falls.length > 56) return;
  falls.push({
    x,
    y,
    vx: vxBias + tiltX * 36 + (Math.random() - 0.5) * 14,
    vy: 28 + Math.random() * 22,
    len: 5 + fill * 8,
    alpha: 0.78
  });
}

function triggerMotionShake(strength) {
  shakeImpulse = Math.min(1.6, shakeImpulse + strength);
  for (const ledge of ledges) {
    const r = ledge.rect;
    const span = Math.max(1, r.width - ledge.radius);
    for (let i = 0; i < ledge.puffs.length; i++) {
      const p = ledge.puffs[i];
      if (p.fill > 0.25 && Math.random() < Math.min(0.85, strength * 0.6)) {
        const px = r.left + ledge.radius * 0.5 + p.t * span;
        const bias = tiltX * 55 + (Math.random() - 0.5) * 35;
        spawnFall(px, r.top - 1, p.fill, bias);
        p.fill = Math.max(0.08, p.fill * (0.28 + Math.random() * 0.3));
      }
    }
  }
}

function attachMotionSensors() {
  if (motionListenerAttached) return;
  motionListenerAttached = true;

  const onOrientation = (e) => {
    if (typeof e.gamma === "number") {
      tiltX = Math.max(-1, Math.min(1, e.gamma / 26));
    }
    if (typeof e.beta === "number") {
      tiltY = Math.max(-1, Math.min(1, (e.beta - 45) / 35));
    }
    if (Math.abs(tiltX) > 0.5) {
      triggerMotionShake((Math.abs(tiltX) - 0.5) * 0.38);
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
      if (delta > 6.0) {
        triggerMotionShake(Math.min(1.25, (delta - 6.0) / 9));
      }
    }
    lastAccel = { x, y, z };
    tiltX = Math.max(-1, Math.min(1, -x / 6.2));
  };

  window.addEventListener("deviceorientation", onOrientation, { passive: true });
  window.addEventListener("devicemotion", onMotion, { passive: true });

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

function drawSmoothCap(ledge, t) {
  const { rect: r, radius, puffs } = ledge;
  const padX = Math.min(radius * 0.65, r.width * 0.16);
  const left = r.left + padX;
  const right = r.right - padX;
  const span = Math.max(10, right - left);

  // Calcola i punti del profilo superiore continuo (cuscinetto morbido, niente bolle separate)
  const pts = [];
  for (let i = 0; i < puffs.length; i++) {
    const p = puffs[i];
    const x = left + p.t * span;
    const wave = Math.sin(t * 1.15 + i * 0.65) * 0.35;
    const h = Math.max(0.8, p.fill * 11.5 + wave);
    pts.push({ x, y: r.top - h * 0.55 });
  }

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(left - 2, r.top + 0.5);
  ctx.lineTo(pts[0].x, pts[0].y);

  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const mx = (prev.x + curr.x) * 0.5;
    const my = (prev.y + curr.y) * 0.5;
    ctx.quadraticCurveTo(prev.x, prev.y, mx, my);
  }

  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.lineTo(right + 2, r.top + 0.5);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, r.top - 12, 0, r.top + 1);
  grad.addColorStop(0, "rgba(255, 255, 255, 0.96)");
  grad.addColorStop(0.7, "rgba(244, 248, 255, 0.88)");
  grad.addColorStop(1, "rgba(232, 241, 255, 0.72)");

  ctx.fillStyle = grad;
  ctx.shadowColor = "rgba(255, 255, 255, 0.35)";
  ctx.shadowBlur = 4;
  ctx.fill();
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

  // 2. Cuscinetti continui sopra i bordi
  for (const ledge of ledges) {
    if (!reducedMotion) {
      for (let i = 0; i < ledge.puffs.length; i++) {
        const p = ledge.puffs[i];
        if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - dt);
        if (p.fill > 0.94 && p.cooldown <= 0) {
          const px = ledge.rect.left + ledge.radius * 0.5 + p.t * Math.max(1, ledge.rect.width - ledge.radius);
          spawnFall(px, ledge.rect.top - 1, p.fill, tiltX * 34);
          p.fill = 0.28;
          p.cooldown = 2.6 + Math.random() * 2.5;
        }
      }
    }
    drawSmoothCap(ledge, t);
  }

  // 3. Scie sottili di neve che cadono quando il bordo è pieno o muovi il telefono
  for (let i = falls.length - 1; i >= 0; i--) {
    const d = falls[i];
    if (!reducedMotion) {
      d.vy += 120 * dt;
      d.vx += tiltX * 42 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.alpha -= dt * 0.55;
    }
    if (d.alpha <= 0 || d.y > h + 24) {
      falls.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${Math.max(0, d.alpha)})`;
    ctx.lineWidth = 1.6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(d.x, d.y);
    ctx.lineTo(d.x - d.vx * 0.04, d.y + Math.min(12, d.len));
    ctx.stroke();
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
          const gain = f.depth === 2 ? 0.08 : 0.048;
          p.fill = Math.min(1.05, p.fill + gain);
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
