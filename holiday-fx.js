// holiday-fx.js
// Effetti stagionali automatici per la Home di Giradischi:
// - Natale (neve che cade lenta)
// - Capodanno (coriandoli/scintille)
// - San Valentino (cuoricini morbidi)
// - Pasqua (petali pastello / fiori di primavera)
// - Halloween (pipistrelli/zucche/foglie scure)
// Si attivano e disattivano automaticamente in base alla data di sistema.
// Supporta anche test manuale via URL (?holiday=christmas | halloween | easter | newyear | valentine | off)

function isDateInRange(month, day, startM, startD, endM, endD) {
  const current = month * 100 + day;
  const start = startM * 100 + startD;
  const end = endM * 100 + endD;
  if (start <= end) {
    return current >= start && current <= end;
  }
  // Intervallo che attraversa fine anno (es. 27 dic - 2 gen)
  return current >= start || current <= end;
}

// Calcolo automatico della data di Pasqua (algoritmo gregoriano di Meeus/Jones/Butcher)
function getEasterDate(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

function getActiveHoliday(date = new Date()) {
  const params = new URLSearchParams(window.location.search);
  const forced = (params.get("holiday") || "").toLowerCase();
  if (forced === "off") return null;
  if (["christmas", "newyear", "valentine", "easter", "halloween"].includes(forced)) {
    return forced;
  }

  const year = date.getFullYear();
  const month = date.getMonth() + 1; // 1-12
  const day = date.getDate();

  // Natale: 1 Dicembre -> 26 Dicembre
  if (isDateInRange(month, day, 12, 1, 12, 26)) return "christmas";

  // Capodanno: 27 Dicembre -> 2 Gennaio
  if (isDateInRange(month, day, 12, 27, 1, 2)) return "newyear";

  // San Valentino: 10 Febbraio -> 15 Febbraio
  if (isDateInRange(month, day, 2, 10, 2, 15)) return "valentine";

  // Halloween: 24 Ottobre -> 2 Novembre
  if (isDateInRange(month, day, 10, 24, 11, 2)) return "halloween";

  // Pasqua: da 4 giorni prima a 2 giorni dopo la domenica di Pasqua
  const easter = getEasterDate(year);
  const easterStart = new Date(easter);
  easterStart.setDate(easter.getDate() - 4);
  const easterEnd = new Date(easter);
  easterEnd.setDate(easter.getDate() + 2);
  const today = new Date(year, month - 1, day);
  if (today >= easterStart && today <= easterEnd) return "easter";

  return null;
}

const HOLIDAY_CONFIG = {
  christmas: {
    count: 42,
    type: "circle",
    colors: ["rgba(255,255,255,0.92)", "rgba(235,244,255,0.8)", "rgba(255,255,255,0.65)"],
    minSize: 2,
    maxSize: 5.5,
    minSpeed: 0.7,
    maxSpeed: 1.9,
    drift: 0.65,
    glow: "rgba(255,255,255,0.5)",
  },
  newyear: {
    count: 34,
    type: "spark",
    colors: ["#FDE68A", "#F59E0B", "#FFFFFF", "#FBCFE8", "#BAE6FD"],
    minSize: 2.5,
    maxSize: 6,
    minSpeed: 0.8,
    maxSpeed: 2.1,
    drift: 0.9,
    glow: "rgba(253,230,138,0.6)",
  },
  valentine: {
    count: 20,
    type: "emoji",
    symbols: ["❤", "💕", "💗"],
    minSize: 10,
    maxSize: 18,
    minSpeed: 0.45,
    maxSpeed: 1.1,
    drift: 0.75,
  },
  easter: {
    count: 24,
    type: "emoji",
    symbols: ["🌸", "🌼", "🌷"],
    minSize: 10,
    maxSize: 17,
    minSpeed: 0.45,
    maxSpeed: 1.15,
    drift: 0.85,
  },
  halloween: {
    count: 18,
    type: "emoji",
    symbols: ["🦇", "🍂", "🎃"],
    minSize: 11,
    maxSize: 19,
    minSpeed: 0.5,
    maxSpeed: 1.3,
    drift: 1.1,
  },
};

function createParticle(w, h, cfg, randomY = false) {
  const size = cfg.minSize + Math.random() * (cfg.maxSize - cfg.minSize);
  return {
    x: Math.random() * w,
    y: randomY ? Math.random() * h : -20 - Math.random() * 40,
    size,
    speedY: cfg.minSpeed + Math.random() * (cfg.maxSpeed - cfg.minSpeed),
    swayPhase: Math.random() * Math.PI * 2,
    swaySpeed: 0.01 + Math.random() * 0.02,
    swayAmp: (0.4 + Math.random() * 0.9) * cfg.drift,
    opacity: 0.45 + Math.random() * 0.5,
    color: cfg.colors ? cfg.colors[Math.floor(Math.random() * cfg.colors.length)] : "#fff",
    symbol: cfg.symbols ? cfg.symbols[Math.floor(Math.random() * cfg.symbols.length)] : "",
    rotation: Math.random() * Math.PI * 2,
    rotSpeed: (Math.random() - 0.5) * 0.03,
  };
}

export function initHolidayFx() {
  // Evita duplicati
  if (document.getElementById("holiday-fx-canvas")) return () => {};

  const holiday = getActiveHoliday(new Date());
  if (!holiday) return () => {};

  const cfg = HOLIDAY_CONFIG[holiday];
  if (!cfg) return () => {};

  const canvas = document.createElement("canvas");
  canvas.id = "holiday-fx-canvas";
  canvas.setAttribute("aria-hidden", "true");
  Object.assign(canvas.style, {
    position: "fixed",
    inset: "0",
    width: "100%",
    height: "100%",
    pointerEvents: "none",
    zIndex: "9999",
  });
  document.body.appendChild(canvas);

  const ctx = canvas.getContext("2d");
  let w = 0;
  let h = 0;
  let dpr = 1;
  let particles = [];
  let rafId = 0;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  resize();
  particles = Array.from({ length: cfg.count }, () => createParticle(w, h, cfg, true));

  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

  function draw() {
    ctx.clearRect(0, 0, w, h);

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.swayPhase += p.swaySpeed;
      p.y += p.speedY;
      p.x += Math.sin(p.swayPhase) * p.swayAmp;
      p.rotation += p.rotSpeed;

      if (p.y > h + 28 || p.x < -30 || p.x > w + 30) {
        particles[i] = createParticle(w, h, cfg, false);
        continue;
      }

      ctx.save();
      ctx.globalAlpha = p.opacity;

      if (cfg.type === "circle") {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        if (cfg.glow) {
          ctx.shadowBlur = p.size * 2.2;
          ctx.shadowColor = cfg.glow;
        }
        ctx.fill();
      } else if (cfg.type === "spark") {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
      } else if (cfg.type === "emoji") {
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.sin(p.swayPhase) * 0.25);
        ctx.font = `${p.size}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(p.symbol, 0, 0);
      }

      ctx.restore();
    }

    if (!reducedMotion) {
      rafId = requestAnimationFrame(draw);
    }
  }

  draw();
  window.addEventListener("resize", resize);

  // Controllo periodico: se si supera la mezzanotte della fine festa, si rimuove da solo
  const dateCheckInterval = setInterval(() => {
    if (getActiveHoliday(new Date()) !== holiday) {
      cleanup();
    }
  }, 60 * 60 * 1000);

  function cleanup() {
    cancelAnimationFrame(rafId);
    clearInterval(dateCheckInterval);
    window.removeEventListener("resize", resize);
    canvas.remove();
  }

  return cleanup;
}
