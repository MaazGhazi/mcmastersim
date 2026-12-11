const KEY = 'mcmaster-sim.v1';

const DEFAULTS = {
  look: null,
  stamps: {}, // id → timestamp
  settings: {
    quality: 'auto', // low | medium | high | auto
    timeSpeed: 1, // game minutes per real second (0 = frozen)
    season: 0,
    sensitivity: 1,
    invertY: false,
    labels: true,
  },
  hours: 16.5,
  study: { mins: 0, sessions: 0, days: {}, len: 25 }, // focus sessions in Thode: minutes in all, sessions finished, minutes per day
  lab: { runs: 0, best: -1, day: '', today: -1 }, // titrations in MDCL: how many, best mark out of 12, best mark on that day
};

export function loadSave() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw) return structuredClone(DEFAULTS);
    return { ...structuredClone(DEFAULTS), ...raw, settings: { ...DEFAULTS.settings, ...(raw.settings || {}) } };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function writeSave(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage full or disabled: the game still works, it just won't remember
  }
}
