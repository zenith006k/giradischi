// lyrics.js
// Modulo testi sincronizzati (stile Spotify / Apple Music) per Giradischi.
// Funzionalità:
// - Parser .lrc (timestamp [mm:ss.xx] e [mm:ss.xxx]) + fallback a testo statico
// - Evidenziazione riga attiva con auto-scroll fluido al centro
// - Tap sulla riga per fare seek al timestamp (se sincronizzato)
// - Salvataggio locale in localStorage per ogni brano (incolla testo o .lrc)
// - Caricamento opzionale da file locale lyrics/<trackId>.lrc

const STORAGE_PREFIX = "glyrics_";

function parseTimeTag(minStr, secStr, fracStr = "0") {
  const m = parseInt(minStr, 10) || 0;
  const s = parseInt(secStr, 10) || 0;
  const frac = fracStr ? parseInt(fracStr.padEnd(3, "0").slice(0, 3), 10) / 1000 : 0;
  return m * 60 + s + frac;
}

export function parseLrc(raw = "") {
  const lines = String(raw || "").replace(/\r\n?/g, "\n").split("\n");
  const timed = [];
  const plain = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Salta metadati LRC standard ([ar:...], [ti:...], [al:...], [by:...], [offset:...])
    if (/^\[(ar|ti|al|by|offset|re|ve):/i.test(trimmed)) continue;

    const tagRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
    const matches = [...trimmed.matchAll(tagRegex)];

    if (matches.length > 0) {
      const text = trimmed.replace(tagRegex, "").trim();
      for (const match of matches) {
        timed.push({
          time: parseTimeTag(match[1], match[2], match[3]),
          text: text || "♪"
        });
      }
    } else {
      plain.push({ time: null, text: trimmed });
    }
  }

  if (timed.length > 0) {
    timed.sort((a, b) => a.time - b.time);
    return { synced: true, lines: timed };
  }
  return { synced: false, lines: plain };
}

export function getSavedLyrics(trackId) {
  if (!trackId) return "";
  try {
    return localStorage.getItem(STORAGE_PREFIX + trackId) || "";
  } catch (_) {
    return "";
  }
}

export function saveLyrics(trackId, rawText) {
  if (!trackId) return false;
  try {
    const clean = String(rawText || "").trim();
    if (!clean) localStorage.removeItem(STORAGE_PREFIX + trackId);
    else localStorage.setItem(STORAGE_PREFIX + trackId, clean);
    return true;
  } catch (_) {
    return false;
  }
}

export async function loadLyricsForTrack(trackId, lrcUrl = "") {
  const saved = getSavedLyrics(trackId);
  if (saved) return saved;

  const targetUrl = lrcUrl || (trackId ? `./lyrics/${encodeURIComponent(trackId)}.lrc` : "");
  if (!targetUrl) return "";

  try {
    const res = await fetch(targetUrl, { cache: "no-cache" });
    if (!res.ok) return "";
    return await res.text();
  } catch (_) {
    return "";
  }
}

let styleInjected = false;
let panelEl = null;
let titleEl = null;
let listEl = null;
let editorEl = null;
let textareaEl = null;
let statusEl = null;
let toggleEditBtn = null;

let currentTrack = { id: "", title: "", artist: "" };
let currentAudio = null;
let parsedData = { synced: false, lines: [] };
let activeIndex = -1;
let userScrollingUntil = 0;
let timeUpdateHandler = null;

function ensureStyle() {
  if (styleInjected || document.getElementById("lyrics-panel-style")) return;
  styleInjected = true;
  const style = document.createElement("style");
  style.id = "lyrics-panel-style";
  style.textContent = `
    #lyrics-overlay {
      position: fixed;
      inset: 0;
      z-index: 60;
      display: flex;
      flex-direction: column;
      background: rgba(12, 12, 16, 0.88);
      backdrop-filter: blur(28px) saturate(140%);
      -webkit-backdrop-filter: blur(28px) saturate(140%);
      color: #fff;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.28s ease;
    }
    #lyrics-overlay.open {
      opacity: 1;
      pointer-events: auto;
    }
    .lyr-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: max(18px, env(safe-area-inset-top)) 18px 12px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    }
    .lyr-meta {
      min-width: 0;
      flex: 1;
    }
    .lyr-title {
      font-size: 16px;
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .lyr-status {
      font-size: 12px;
      color: rgba(255, 255, 255, 0.58);
      margin-top: 2px;
    }
    .lyr-actions {
      display: flex;
      gap: 8px;
    }
    .lyr-btn {
      appearance: none;
      border: 0;
      border-radius: 999px;
      padding: 8px 13px;
      font-size: 13px;
      font-weight: 600;
      color: #fff;
      background: rgba(255, 255, 255, 0.14);
      cursor: pointer;
    }
    .lyr-btn:active {
      transform: scale(0.96);
    }
    .lyr-scroll {
      flex: 1;
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
      padding: 40vh 24px 44vh;
      mask-image: linear-gradient(to bottom, transparent 0%, #000 16%, #000 84%, transparent 100%);
      -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 16%, #000 84%, transparent 100%);
    }
    .lyr-line {
      font-size: clamp(22px, 6.2vw, 31px);
      font-weight: 700;
      line-height: 1.32;
      letter-spacing: -0.02em;
      margin: 0 0 22px;
      color: rgba(255, 255, 255, 0.34);
      transform-origin: left center;
      transform: scale(0.97);
      transition: color 0.25s ease, transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.25s ease;
      cursor: pointer;
      user-select: none;
    }
    .lyr-line.past {
      color: rgba(255, 255, 255, 0.42);
    }
    .lyr-line.active {
      color: #ffffff;
      transform: scale(1.02);
    }
    .lyr-line.plain {
      color: rgba(255, 255, 255, 0.88);
      transform: none;
      font-size: clamp(19px, 5vw, 24px);
      font-weight: 600;
      margin-bottom: 16px;
      cursor: default;
    }
    .lyr-empty {
      text-align: center;
      color: rgba(255, 255, 255, 0.65);
      font-size: 15px;
      line-height: 1.5;
      margin-top: -12vh;
    }
    .lyr-editor {
      display: none;
      flex: 1;
      flex-direction: column;
      padding: 16px 18px max(22px, env(safe-area-inset-bottom));
      gap: 12px;
    }
    .lyr-editor.open {
      display: flex;
    }
    .lyr-editor textarea {
      flex: 1;
      width: 100%;
      resize: none;
      border-radius: 14px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.06);
      color: #fff;
      font-size: 14px;
      line-height: 1.5;
      padding: 14px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      outline: none;
    }
    .lyr-editor-hint {
      font-size: 12px;
      color: rgba(255, 255, 255, 0.56);
    }
  `;
  document.head.appendChild(style);
}

function ensureDom() {
  if (panelEl) return;
  ensureStyle();

  panelEl = document.createElement("div");
  panelEl.id = "lyrics-overlay";
  panelEl.setAttribute("role", "dialog");
  panelEl.setAttribute("aria-modal", "true");
  panelEl.innerHTML = `
    <div class="lyr-head">
      <div class="lyr-meta">
        <div class="lyr-title" id="lyr-title">Testo</div>
        <div class="lyr-status" id="lyr-status">Nessun testo caricato</div>
      </div>
      <div class="lyr-actions">
        <button type="button" class="lyr-btn" id="lyr-edit-btn">Modifica</button>
        <button type="button" class="lyr-btn" id="lyr-close-btn">Chiudi</button>
      </div>
    </div>
    <div class="lyr-scroll" id="lyr-scroll"></div>
    <div class="lyr-editor" id="lyr-editor">
      <div class="lyr-editor-hint">
        Incolla un testo normale oppure formato sincronizzato <code>.lrc</code> (es. <code>[00:12.50] Prima riga</code>).
      </div>
      <textarea id="lyr-textarea" placeholder="[00:10.00] Inizio del brano..."></textarea>
      <div class="lyr-actions" style="justify-content: flex-end;">
        <button type="button" class="lyr-btn" id="lyr-cancel-btn">Annulla</button>
        <button type="button" class="lyr-btn" id="lyr-save-btn" style="background:#fff;color:#111;">Salva testo</button>
      </div>
    </div>
  `;
  document.body.appendChild(panelEl);

  titleEl = panelEl.querySelector("#lyr-title");
  statusEl = panelEl.querySelector("#lyr-status");
  listEl = panelEl.querySelector("#lyr-scroll");
  editorEl = panelEl.querySelector("#lyr-editor");
  textareaEl = panelEl.querySelector("#lyr-textarea");
  toggleEditBtn = panelEl.querySelector("#lyr-edit-btn");

  panelEl.querySelector("#lyr-close-btn").onclick = closeLyrics;
  toggleEditBtn.onclick = () => {
    const isEditing = editorEl.classList.toggle("open");
    listEl.style.display = isEditing ? "none" : "block";
    if (isEditing) {
      textareaEl.value = getSavedLyrics(currentTrack.id) || "";
      textareaEl.focus();
    }
  };
  panelEl.querySelector("#lyr-cancel-btn").onclick = () => {
    editorEl.classList.remove("open");
    listEl.style.display = "block";
  };
  panelEl.querySelector("#lyr-save-btn").onclick = () => {
    saveLyrics(currentTrack.id, textareaEl.value);
    renderRawLyrics(textareaEl.value);
    editorEl.classList.remove("open");
    listEl.style.display = "block";
  };

  listEl.addEventListener("scroll", () => {
    userScrollingUntil = Date.now() + 2800;
  }, { passive: true });
}

function renderRawLyrics(rawText) {
  parsedData = parseLrc(rawText);
  activeIndex = -1;
  listEl.innerHTML = "";

  if (!parsedData.lines.length) {
    statusEl.textContent = "Nessun testo disponibile";
    listEl.innerHTML = `
      <div class="lyr-empty">
        Nessun testo salvato per questo brano.<br>
        Tocca <strong>Modifica</strong> per incollare il testo o un file <code>.lrc</code>.
      </div>
    `;
    return;
  }

  statusEl.textContent = parsedData.synced
    ? "Testo sincronizzato • tocca una riga per saltare"
    : "Testo statico";

  const frag = document.createDocumentFragment();
  parsedData.lines.forEach((line, idx) => {
    const p = document.createElement("p");
    p.className = parsedData.synced ? "lyr-line" : "lyr-line plain";
    p.dataset.index = String(idx);
    p.textContent = line.text;

    if (parsedData.synced && typeof line.time === "number") {
      p.onclick = () => {
        if (currentAudio && Number.isFinite(line.time)) {
          currentAudio.currentTime = line.time;
          updateActiveLine(line.time, true);
        }
      };
    }
    frag.appendChild(p);
  });
  listEl.appendChild(frag);

  if (parsedData.synced && currentAudio) {
    updateActiveLine(currentAudio.currentTime || 0, true);
  }
}

function updateActiveLine(currentTime, forceScroll = false) {
  if (!parsedData.synced || !parsedData.lines.length || !listEl) return;

  let nextIdx = -1;
  for (let i = 0; i < parsedData.lines.length; i++) {
    if (currentTime >= parsedData.lines[i].time) nextIdx = i;
    else break;
  }

  if (nextIdx === activeIndex && !forceScroll) return;
  activeIndex = nextIdx;

  const nodes = listEl.querySelectorAll(".lyr-line");
  nodes.forEach((node, i) => {
    node.classList.toggle("active", i === activeIndex);
    node.classList.toggle("past", activeIndex >= 0 && i < activeIndex);
  });

  if (activeIndex >= 0 && (forceScroll || Date.now() > userScrollingUntil)) {
    const target = nodes[activeIndex];
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }
}

function detachAudio() {
  if (currentAudio && timeUpdateHandler) {
    currentAudio.removeEventListener("timeupdate", timeUpdateHandler);
  }
  currentAudio = null;
  timeUpdateHandler = null;
}

export async function openLyrics({ trackId, title = "Brano", artist = "", audioEl = null, lrcUrl = "" } = {}) {
  ensureDom();
  detachAudio();

  currentTrack = { id: String(trackId || title), title, artist };
  titleEl.textContent = artist ? `${title} — ${artist}` : title;
  editorEl.classList.remove("open");
  listEl.style.display = "block";
  statusEl.textContent = "Caricamento testo...";
  panelEl.classList.add("open");

  if (audioEl) {
    currentAudio = audioEl;
    timeUpdateHandler = () => updateActiveLine(audioEl.currentTime || 0);
    audioEl.addEventListener("timeupdate", timeUpdateHandler, { passive: true });
  }

  const raw = await loadLyricsForTrack(currentTrack.id, lrcUrl);
  renderRawLyrics(raw);
}

export function closeLyrics() {
  if (panelEl) panelEl.classList.remove("open");
  detachAudio();
}

export function initLyrics() {
  ensureDom();
}
