// Costanti delle regole di Confrontation 5 (Libro delle Regole coreretto)
export const TABLE = Object.freeze({ width: 60, height: 120 });

export const BASE_DIMS = Object.freeze({
  Fanteria:        { w: 2.5,  h: 2.5,  code: 'F' },
  Cavalleria:      { w: 2.5,  h: 5.0,  code: 'C' },
  Creatura:        { w: 3.75, h: 3.75, code: 'W' },
  'Creatura Grande': { w: 5.0, h: 5.0, code: 'G' },
});

export const SIZE_ORDER = Object.freeze(['Piccola', 'Media', 'Grande', 'Molto Grande']);

export const SIZE_TO_WOUNDS = Object.freeze({
  Piccola: 4, Media: 4, Grande: 5, 'Molto Grande': 6,
});

export const SIZE_TO_PUISSANCE = Object.freeze({
  Piccola: 1, Media: 1, Grande: 2, 'Molto Grande': 3,
});

export const SHOOTING_SIZE_MOD = Object.freeze({
  Piccola: 1, Media: 0, Grande: -1, 'Molto Grande': -2,
});

export const RANGE_DIFFICULTY = Object.freeze([4, 7, 10]); // corta, media, lunga
export const CHARGE_PENALTY_STATS = Object.freeze(['ini', 'att', 'dif', 'tir']);
export const WOUND_PENALTY_STATS = Object.freeze(['ini', 'att', 'for', 'dif', 'tir']);

export const WOUND_LOCATIONS = Object.freeze(['Gambe', 'Braccia', 'Addome', 'Torace', 'Testa']);

// Tabella delle Ferite (Appendici, pp. 98-100): riga = FOR + dado alto - RES (max 15+15)
// Valori: [Gambe, Braccia, Addome, Torace, Testa]; 'S' = Stordito, 0 = nessun effetto
export const WOUND_TABLE = Object.freeze([
  { min: -99, max: -2, cells: [0, 'S', 'S', 1, 1] },
  { min: -1,  max: 0,  cells: ['S', 'S', 1, 1, 2] },
  { min: 1,   max: 2,  cells: ['S', 1, 1, 2, 2] },
  { min: 3,   max: 4,  cells: ['S', 1, 1, 2, 3] },
  { min: 5,   max: 6,  cells: [1, 1, 2, 3, 3] },
  { min: 7,   max: 8,  cells: [1, 2, 2, 3, 4] },
  { min: 9,   max: 10, cells: [2, 2, 3, 4, 4] },
  { min: 11,  max: 12, cells: [2, 2, 3, 4, 5] },
  { min: 13,  max: 14, cells: [2, 3, 4, 5, 5] },
  { min: 15,  max: 16, cells: [3, 3, 4, 5, 6] },
  { min: 17,  max: 99, cells: [3, 4, 5, 6, 6] },
]);

export const LOCATION_INDEX = Object.freeze({ Gambe: 0, Braccia: 1, Addome: 2, Torace: 3, Testa: 4 });

export const PHASES = Object.freeze([
  'deploy', 'strategic', 'activation', 'combat', 'mystic', 'maintenance',
]);

export const PHASE_LABELS = Object.freeze({
  deploy: 'Schieramento',
  strategic: 'Fase Strategica',
  activation: 'Fase di Attivazione',
  combat: 'Fase di Combattimento',
  mystic: 'Fase Mistica',
  maintenance: 'Fase di Mantenimento',
  ended: 'Partita Terminata',
});

export const EXCLUSIVE_ACTIONS = Object.freeze(['correre', 'copertura', 'caricare', 'ingaggiare']);
export const CUMULATIVE_ACTIONS = Object.freeze(['marciare', 'tirare', 'mistico']);

export const ACTION_LABELS = Object.freeze({
  correre: 'Correre (MOV×2)',
  copertura: 'Muoversi in copertura (MOV)',
  caricare: 'Caricare (MOV×2)',
  ingaggiare: 'Ingaggiare (MOV×2)',
  marciare: 'Marciare (MOV)',
  tirare: 'Tirare',
  mistico: 'Azione mistica',
  disingaggiare: 'Disingaggiare',
});

export const MANA_RECOVERY = Object.freeze([
  // [soglia POT+D6, Iniziato, Adepto, Maestro, Virtuoso]
  [0,   0, 1, 1, 1],
  [1,   2, 3, 4, 5],
  [4,   3, 4, 5, 6],
  [7,   4, 5, 6, 7],
  [10,  5, 6, 7, 8],
  [13,  6, 7, 8, 9],
  [16,  7, 8, 9, 10],
  [19,  8, 9, 10, 11],
  [22,  9, 10, 11, 12],
]);

export const FAITH_RANK = Object.freeze({
  Devoto: { fixed: 2, group: 3 },
  Zelota: { fixed: 3, group: 2 },
  Decano: { fixed: 4, group: 1 },
  Avatar: { fixed: 5, group: 1 },
});

export function roundHalfUpToHalf(value) {
  return Math.ceil(value * 2 - 1e-9) / 2;
}

export function woundPenalty(wounds, possessed = false, robust = false) {
  if (robust && wounds === 1) return 0;
  const effective = possessed ? Math.max(0, wounds - 1) : wounds;
  if (effective >= 3) return -3;
  if (effective === 2) return -2;
  if (effective === 1) return -1;
  return 0;
}

export function effectiveStat(model, key) {
  let base;
  if (key === 'fede') base = model.fede ?? 0;
  else if (key === 'mov' && (model.altitude || 0) >= 1) base = model.profile.airMov ?? (model.profile.mov ?? 0) * 2;
  else base = model.profile[key] ?? 0;
  const mods = model.statMods?.[key] ?? 0;
  let value = base + mods;
  const possessed = Boolean(model.abilities?.possessed || model.possessed);
  const robust = Boolean(model.abilities?.robust);
  const effectiveWounds = model.critical ? 3 : model.wounds;
  if (WOUND_PENALTY_STATS.includes(key)) {
    const wp = woundPenalty(effectiveWounds, possessed, robust);
    if (wp !== 0) value = Math.max(value + wp, 0);
  }
  if (model.stordito && !robust && WOUND_PENALTY_STATS.includes(key)) {
    // Stordito non si cumula con le ferite: vale solo la peggiore (-1)
    if (woundPenalty(effectiveWounds, possessed, robust) === 0) value = Math.max(value - 1, 0);
  }
  if (model.chargePenalty && CHARGE_PENALTY_STATS.includes(key)) {
    value -= 1;
  }
  return value;
}

export function effectiveMoveDist(model, multiplier = 1) {
  const base = effectiveStat(model, 'mov');
  const pen = model.altitudeMovePenalty || 0;
  return Math.max(0, base - pen) * multiplier;
}

export function rollModifier(model, key) {
  let mod = model.rollMods?.[key] ?? 0;
  if (model.stordito && !model.abilities?.robust && WOUND_PENALTY_STATS.includes(key)) mod -= 1;
  if (model.chargePenalty && CHARGE_PENALTY_STATS.includes(key)) mod -= 1;
  if (model.diving && (key === 'ini' || key === 'att')) mod += 2;
  if (key === 'dif' && model.abilities?.reflexes) mod += 1;
  return mod;
}

export function consumeResolute(model) {
  if (model?.resoluteActive && !model.resoluteUsed && model.abilities?.resolute) {
    model.resoluteUsed = true;
    model.resoluteActive = false;
    return model.abilities.resolute;
  }
  return 0;
}
