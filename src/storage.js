// Progress kept in localStorage. Storage can be unavailable inside some
// iframes (or in private browsing), so every access is guarded and the game
// still plays without it.

const KEY = "path-rider.save.v1";

const fresh = () => ({ levels: {}, endlessBest: 0, rushBest: 0, daily: {}, muted: false, seenHelp: false, drawings: [] });

export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...fresh(), ...JSON.parse(raw) };
  } catch (e) {
    /* storage unavailable */
  }
  return fresh();
}

export function writeSave(save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch (e) {
    /* storage unavailable */
  }
}
