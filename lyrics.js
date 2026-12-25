// Modulo testi per Il Giradischi.
// Esporta una mappa { [trackKey]: lines } oppure { [trackKey]: { synced: boolean, lines: [{ time, text }] } }.
export const LYRICS = {};

export function getLyrics(trackKey) {
  if (!trackKey) return null;
  return LYRICS[trackKey] ?? null;
}

export function getActiveLineIndex(lines, currentTime) {
  if (!Array.isArray(lines) || lines.length === 0) return -1;
  let active = -1;
  for (let i = 0; i < lines.length; i++) {
    const item = lines[i];
    const time = typeof item === "object" && item !== null ? item.time : 0;
    if (typeof time === "number" && currentTime >= time) {
      active = i;
    } else if (typeof time === "number" && currentTime < time) {
      break;
    }
  }
  return active;
}
