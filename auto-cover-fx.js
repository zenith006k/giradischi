// auto-cover-fx.js (v3)
// Modulo universale (HTML/JS puro + wrapper opzionale per React/Next.js)
// Include: battito di ciglia (1 volto), respiro/sway fluido (foto di gruppo o nessun volto),
// increspatura acqua automatica e cache locale.

const CACHE_PREFIX = "auto_cover_fx_v3:";
const memoryCache = new Map();
let landmarkerPromise = null;

const LEFT_EYE = [33, 133, 159, 145];
const RIGHT_EYE = [362, 263, 386, 374];

function ensureSvgFilter() {
  if (document.getElementById("auto-cover-fx-defs")) return;
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.id = "auto-cover-fx-defs";
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.position = "absolute";
  svg.style.pointerEvents = "none";

  svg.innerHTML = `
    <filter id="auto-cover-water-filter" x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency="0.015 0.06" numOctaves="2" result="noise">
        <animate attributeName="baseFrequency"
                 dur="8.5s"
                 values="0.015 0.06; 0.023 0.085; 0.015 0.06"
                 repeatCount="indefinite" />
      </feTurbulence>
      <feDisplacementMap in="SourceGraphic" in2="noise" scale="5"
                         xChannelSelector="R" yChannelSelector="G" />
    </filter>
  `;
  document.body.appendChild(svg);
}

function ensureStyles() {
  if (document.getElementById("auto-cover-fx-styles")) return;
  const style = document.createElement("style");
  style.id = "auto-cover-fx-styles";
  style.textContent = `
    .acf-host {
      position: relative;
      overflow: hidden;
    }
    .acf-host.acf-motion > img:first-of-type {
      transform-origin: 50% 78%; /* Ancora il movimento in basso (stile respiro) */
      will-change: transform;
      animation: acf-breathing-sway 9s ease-in-out infinite alternate;
    }
    @keyframes acf-breathing-sway {
      0% {
        transform: scale(1.015) translate3d(0%, 0.4%, 0) rotate(-0.35deg);
      }
      50% {
        transform: scale(1.048) translate3d(-0.6%, -0.8%, 0) rotate(0.25deg);
      }
      100% {
        transform: scale(1.032) translate3d(0.7%, -0.3%, 0) rotate(-0.2deg);
      }
    }
    .acf-water {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      pointer-events: none;
      filter: url(#auto-cover-water-filter);
      z-index: 2;
    }
    .acf-shimmer {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      pointer-events: none;
      mix-blend-mode: soft-light;
      background: linear-gradient(
        110deg,
        transparent 0%,
        rgba(255, 245, 220, 0.22) 45%,
        rgba(255, 255, 255, 0.35) 50%,
        transparent 58%
      );
      background-size: 240% 100%;
      animation: acf-shimmer-move 7.5s ease-in-out infinite;
      z-index: 3;
    }
    .acf-eyelid {
      position: absolute;
      border-radius: 50%;
      transform-origin: 50% 15%;
      transform: scaleY(0);
      filter: blur(1.1px);
      opacity: 0.96;
      pointer-events: none;
      z-index: 4;
    }
    @keyframes acf-shimmer-move {
      0% { background-position: 180% 0; }
      50% { background-position: -60% 0; }
      100% { background-position: 180% 0; }
    }
  `;
  document.head.appendChild(style);
}

async function loadFaceLandmarker() {
  if (landmarkerPromise) return landmarkerPromise;
  landmarkerPromise = (async () => {
    try {
      const visionModule = await import(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/+esm"
      );
      const { FaceLandmarker, FilesetResolver } = visionModule;
      const vision = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
      );
      return await FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
          delegate: "GPU",
        },
        runningMode: "IMAGE",
        numFaces: 4,
      });
    } catch {
      return null;
    }
  })();
  return landmarkerPromise;
}

function sampleColor(ctx, x, y, w, h) {
  const px = ctx.getImageData(
    Math.max(0, Math.min(w - 1, Math.round(x))),
    Math.max(0, Math.min(h - 1, Math.round(y))),
    1,
    1
  ).data;
  return `rgb(${px[0]}, ${px[1]}, ${px[2]})`;
}

function getEyeBox(landmarks, indices, ctx, w, h) {
  const pts = indices.map((i) => landmarks[i]);
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  const color = sampleColor(
    ctx,
    ((minX + maxX) / 2) * w,
    (minY - 0.012) * h,
    w,
    h
  );
  const outer = pts[0];
  const inner = pts[1];
  const angle = Math.atan2(inner.y - outer.y, inner.x - outer.x) * (180 / Math.PI);

  return {
    left: minX * 100,
    top: (minY - 0.008) * 100,
    width: Math.max((maxX - minX) * 100 * 1.18, 4),
    height: Math.max((maxY - minY) * 100 * 1.4, 3.2),
    angle,
    color,
  };
}

function detectWaterLine(ctx, w, h) {
  const startY = Math.floor(h * 0.46);
  const endY = Math.floor(h * 0.85);
  let bestY = null;
  let bestScore = 0;

  for (let y = startY; y < endY; y += 2) {
    const row = ctx.getImageData(0, y, w, 1).data;
    const prev = ctx.getImageData(0, y - 2, w, 1).data;
    let diff = 0;
    for (let x = 0; x < w * 4; x += 16) {
      diff +=
        Math.abs(row[x] - prev[x]) +
        Math.abs(row[x + 1] - prev[x + 1]) +
        Math.abs(row[x + 2] - prev[x + 2]);
    }
    if (diff > bestScore) {
      bestScore = diff;
      bestY = y;
    }
  }

  const normalized = bestScore / Math.max(1, w / 4);
  return normalized > 58 && bestY !== null ? (bestY / h) * 100 : null;
}

function readCache(src) {
  if (memoryCache.has(src)) return memoryCache.get(src);
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + src);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    memoryCache.set(src, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(src, data) {
  memoryCache.set(src, data);
  try {
    localStorage.setItem(CACHE_PREFIX + src, JSON.stringify(data));
  } catch {
    // Ignora quota piena o storage bloccato
  }
}

async function analyzeImage(img) {
  const src = img.currentSrc || img.src;
  const cached = readCache(src);
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  const w = (canvas.width = img.naturalWidth || 512);
  const h = (canvas.height = img.naturalHeight || 512);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  let eyes = [];
  let waterLinePercent = null;
  let faceCount = 0;
  let mode = "motion";

  try {
    ctx.drawImage(img, 0, 0, w, h);
    waterLinePercent = detectWaterLine(ctx, w, h);

    const landmarker = await loadFaceLandmarker();
    if (landmarker) {
      const result = landmarker.detect(img);
      faceCount = result?.faceLandmarks?.length || 0;

      if (faceCount === 1) {
        const lm = result.faceLandmarks[0];
        eyes = [
          getEyeBox(lm, LEFT_EYE, ctx, w, h),
          getEyeBox(lm, RIGHT_EYE, ctx, w, h),
        ];
        mode = "blink";
      } else {
        // 0 volti o foto di gruppo (2+ volti): movimento respiro/sway fluido
        mode = "motion";
      }
    }
  } catch {
    // Se l'immagine ha blocchi CORS, applica comunque il fallback motion leggero
    mode = "motion";
  }

  const data = { eyes, waterLinePercent, faceCount, mode };
  writeCache(src, data);
  return data;
}

function scheduleBlink(elements, isCancelled) {
  const runSingleBlink = (el, baseTransform, onDone) => {
    const closeAnim = el.animate(
      [
        { transform: `${baseTransform} scaleY(0)` },
        { transform: `${baseTransform} scaleY(1)` },
      ],
      { duration: 65, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "forwards" }
    );

    closeAnim.onfinish = () => {
      if (isCancelled()) return;
      const openAnim = el.animate(
        [
          { transform: `${baseTransform} scaleY(1)` },
          { transform: `${baseTransform} scaleY(0)` },
        ],
        { duration: 130, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" }
      );
      openAnim.onfinish = () => onDone?.();
    };
  };

  let timerId = null;
  const tick = () => {
    if (isCancelled()) return;
    const isDoubleBlink = Math.random() < 0.22;

    elements.forEach(({ el, baseTransform }) => {
      runSingleBlink(el, baseTransform, () => {
        if (isDoubleBlink && !isCancelled()) {
          setTimeout(() => {
            if (!isCancelled()) runSingleBlink(el, baseTransform);
          }, 120);
        }
      });
    });

    const nextDelay = 3400 + Math.random() * 3800;
    timerId = setTimeout(tick, nextDelay);
  };

  timerId = setTimeout(tick, 1400 + Math.random() * 1600);
  return () => clearTimeout(timerId);
}

/**
 * Attacca l'effetto automatico a un elemento <img> (o al suo contenitore).
 * Ritorna una funzione di cleanup.
 */
export async function attachAutoCoverFx(img, options = {}) {
  if (!img) return () => {};
  ensureStyles();
  ensureSvgFilter();

  const container = options.container || img.parentElement;
  if (!container) return () => {};

  if (!img.crossOrigin) {
    img.crossOrigin = "anonymous";
  }

  const waitReady = () =>
    img.complete && img.naturalWidth > 0
      ? Promise.resolve()
      : new Promise((resolve) => {
          img.addEventListener("load", resolve, { once: true });
          img.addEventListener("error", resolve, { once: true });
        });

  await waitReady();
  if (!img.naturalWidth) return () => {};

  container.classList.add("acf-host");

  let cancelled = false;
  const overlays = [];

  const { eyes, waterLinePercent, mode } = await analyzeImage(img);
  if (cancelled) return () => {};

  // Modalità foto di gruppo o fallback senza volto singolo
  const enableMotion =
    options.enableMotion !== false && (mode === "motion" || eyes.length === 0);
  if (enableMotion) {
    container.classList.add("acf-motion");
  }

  // Layer acqua (solo se rilevata o forzata)
  const effectiveWater =
    typeof options.forceWaterLinePercent === "number"
      ? options.forceWaterLinePercent
      : waterLinePercent;

  if (options.enableWater !== false && effectiveWater !== null) {
    const waterImg = document.createElement("img");
    waterImg.src = img.currentSrc || img.src;
    waterImg.alt = "";
    waterImg.className = "acf-water";
    waterImg.style.clipPath = `inset(${effectiveWater.toFixed(1)}% 0 0 0)`;
    container.appendChild(waterImg);
    overlays.push(waterImg);

    const shimmer = document.createElement("div");
    shimmer.className = "acf-shimmer";
    shimmer.style.top = `${effectiveWater.toFixed(1)}%`;
    container.appendChild(shimmer);
    overlays.push(shimmer);
  }

  // Layer palpebre sugli occhi rilevati (solo con 1 volto)
  const blinkTargets = [];
  if (
    options.enableBlink !== false &&
    mode === "blink" &&
    Array.isArray(eyes) &&
    eyes.length > 0
  ) {
    for (const eye of eyes) {
      const lid = document.createElement("div");
      lid.className = "acf-eyelid";
      lid.style.left = `${eye.left.toFixed(2)}%`;
      lid.style.top = `${eye.top.toFixed(2)}%`;
      lid.style.width = `${eye.width.toFixed(2)}%`;
      lid.style.height = `${eye.height.toFixed(2)}%`;
      lid.style.background = eye.color;
      container.appendChild(lid);
      overlays.push(lid);

      blinkTargets.push({
        el: lid,
        baseTransform: `rotate(${eye.angle.toFixed(1)}deg)`,
      });
    }
  }

  const stopBlink = blinkTargets.length
    ? scheduleBlink(blinkTargets, () => cancelled)
    : () => {};

  return () => {
    cancelled = true;
    stopBlink();
    container.classList.remove("acf-motion");
    overlays.forEach((node) => node.remove());
  };
}

/**
 * Osserva automaticamente tutte le immagini con [data-auto-cover-fx]
 * (comodo per HTML/JS puro senza dover gestire i singoli riferimenti).
 */
export function initAutoCoverFx(selector = "[data-auto-cover-fx]", options = {}) {
  const cleanups = new Map();

  const bind = (img) => {
    if (cleanups.has(img)) cleanups.get(img)();
    let active = true;
    let detach = () => {};
    attachAutoCoverFx(img, options).then((fn) => {
      if (!active) {
        fn();
      } else {
        detach = fn;
      }
    });
    cleanups.set(img, () => {
      active = false;
      detach();
    });
  };

  document.querySelectorAll(selector).forEach(bind);

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (!(node instanceof Element)) continue;
        if (node.matches?.(selector)) bind(node);
        node.querySelectorAll?.(selector).forEach(bind);
      }
      for (const node of m.removedNodes) {
        if (!(node instanceof Element)) continue;
        if (cleanups.has(node)) {
          cleanups.get(node)();
          cleanups.delete(node);
        }
      }
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });

  return () => {
    observer.disconnect();
    cleanups.forEach((fn) => fn());
    cleanups.clear();
  };
}
