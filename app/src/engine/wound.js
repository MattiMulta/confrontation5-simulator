import { WOUND_TABLE, LOCATION_INDEX, WOUND_LOCATIONS, woundPenalty } from './rules.js';
import { d6, roll2d6 } from './dice.js';

// Forza/Resistenza considerate nel Tiro per Ferire: capped a 15 salvo valori >15 stampati
// sulla carta prima della composizione dell'armata. L'eccedenza serve solo a colmare i malus (es. ferite).
export function woundForce(attacker, { applyWoundPenalty = true } = {}) {
  const cardBase = attacker.profile.for ?? 0;
  const mods = attacker.statMods?.for ?? 0;
  const wp = applyWoundPenalty
    ? woundPenalty(
        attacker.critical ? 3 : attacker.wounds,
        Boolean(attacker.abilities?.possessed || attacker.possessed),
        Boolean(attacker.abilities?.robust),
      )
    : 0;
  const raw = cardBase + mods + wp;
  const cap = Math.max(15, cardBase);
  return Math.max(0, Math.min(raw, cap));
}

export function woundResistance(defender) {
  const cardBase = defender.profile.res ?? 0;
  const mods = defender.statMods?.res ?? 0;
  const cap = Math.max(15, cardBase);
  return Math.max(0, Math.min(cardBase + mods, cap));
}

export function woundRowIndex(rowValue) {
  return WOUND_TABLE.findIndex(r => rowValue >= r.min && rowValue <= r.max);
}

export function matchesFlagellum(attacker, defender) {
  const f = attacker?.abilities?.flagellum;
  if (!f || !defender?.profile) return false;
  const targetText = `${defender.profile.name} ${defender.profile.faction} ${defender.profile.size} ${defender.abilities?.raw || ''}`.toLowerCase();
  const terms = f.toLowerCase().split(/\s+(?:e|o)\s+|[,/]/).map(s => s.trim()).filter(Boolean);
  return terms.some(term => {
    if (term.includes('tirator')) return Boolean(defender.profile.ranged || defender.profile.tir != null);
    if (term.includes('tagli') && term.includes('grand')) return ['Grande', 'Molto Grande'].includes(defender.profile.size);
    return targetText.includes(term);
  });
}

function evalWoundPair(d1, d2, { force, res, flagelloMod, hardBone, fanaticBonus, armorSacra, attacker, defender, melee }) {
  const low = Math.min(d1, d2);
  const high = Math.max(d1, d2);
  const exceptional = d1 === d2;
  const location = low >= 5 ? 'Testa' : WOUND_LOCATIONS[low - 1];
  const rowValue = high + force - res + flagelloMod + fanaticBonus;
  let rowIdx = woundRowIndex(rowValue);
  if (hardBone > 0) rowIdx = Math.max(0, rowIdx - hardBone);
  const row = WOUND_TABLE[rowIdx];
  let wounds = row.cells[LOCATION_INDEX[location]];
  let stordito = wounds === 'S';
  if (stordito) wounds = 0;
  if (exceptional && d1 === 6) {
    wounds = Math.max(3, row.cells[LOCATION_INDEX.Testa] === 'S' ? 0 : row.cells[LOCATION_INDEX.Testa]);
    stordito = false;
  }
  wounds = Number(wounds) || 0;
  if (wounds >= 3 && attacker?.equipFlags?.spadaAscia) wounds += 1;
  if (exceptional && wounds > 0 && (attacker?.equipFlags?.sacredWeapon || attacker?.abilities?.sacredWeapon)) wounds += 1;
  const effArmorSacra = armorSacra || (defender?.equipFlags?.sacredArmor || defender?.abilities?.sacredArmor ? 1 : 0);
  wounds = Math.max(0, wounds - effArmorSacra);
  if (defender?.abilities?.ethereal && wounds > 0 && !(attacker?.equipFlags?.sacredWeapon || attacker?.abilities?.sacredWeapon)) {
    wounds = Math.max(0, wounds - 1);
  }
  if (stordito && melee && attacker?.abilities?.ferocious) { stordito = false; wounds = Math.max(1, wounds); }
  if (wounds > 0 && defender.abilities?.vulnerable) wounds += 1;
  return {
    dice: [d1, d2],
    exceptional,
    location,
    force,
    res,
    rowValue,
    wounds,
    stordito,
    killed: defender.wounds + wounds >= defender.profile.wounds,
  };
}

// Tiro per Ferire: 2d6 (o 3d6 tieni 2 con Assassino), dado basso = localizzazione, dado alto + FOR - RES = riga
export function woundRoll({
  attacker,
  defender,
  forceOverride = null,
  resOverride = null,
  armorSacra = 0,
  flagello = 0,
  ossoduro = 0,
  fanaticBonus = 0,
  divingBonus = 0,
  immortalToxic = false,
  assassin = false,
  melee = false,
  rng = Math.random,
  applyWoundPenalty = true,
}) {
  const force = forceOverride !== null ? forceOverride : woundForce(attacker, { applyWoundPenalty });
  const res = resOverride !== null ? resOverride : woundResistance(defender);
  const hardBoneBase = (ossoduro || (defender.abilities?.hardBone ? 1 : 0)) + (immortalToxic ? 1 : 0);
  const autoFlag = (flagello || (matchesFlagellum(attacker, defender) ? 1 : 0));
  const cancelBoth = hardBoneBase > 0 && autoFlag > 0;
  const hardBone = cancelBoth ? Math.max(0, hardBoneBase - 1) : hardBoneBase;
  const flagelloMod = cancelBoth ? Math.max(0, autoFlag - 1) : autoFlag;

  const opts = { force, res, flagelloMod, hardBone, fanaticBonus: fanaticBonus + divingBonus, armorSacra, attacker, defender, melee };
  if (assassin) {
    const dice3 = [d6(rng), d6(rng), d6(rng)];
    const pairs = [[dice3[0], dice3[1]], [dice3[0], dice3[2]], [dice3[1], dice3[2]]];
    const evals = pairs.map(([a, b]) => evalWoundPair(a, b, opts));
    evals.sort((a, b) => (b.wounds - a.wounds) || ((b.stordito ? 1 : 0) - (a.stordito ? 1 : 0)));
    return { ...evals[0], rolled3: dice3 };
  }
  const [d1, d2] = roll2d6(rng);
  return evalWoundPair(d1, d2, opts);
}

export function toxicWoundRoll(attacker, defender, rng = Math.random) {
  const x = attacker?.abilities?.toxic;
  if (x == null || !defender?.alive) return null;
  if (defender.abilities?.nonDead || defender.abilities?.construct) {
    return { immune: true, wounds: 0, stordito: false };
  }
  return woundRoll({
    attacker,
    defender,
    forceOverride: x,
    resOverride: 0,
    immortalToxic: Boolean(defender.abilities?.immortal),
    rng,
  });
}

export function applyWounds(model, woundResult, state = null) {
  let w = woundResult.wounds || 0;
  if (w > 0 && model.equipFlags?.alerionArmor && state?.rng) {
    const roll = d6(state.rng);
    const ignore = roll >= 4 ? 2 : 1;
    w = Math.max(0, w - ignore);
  }
  model.wounds += w;
  model.totalWoundsTaken = (model.totalWoundsTaken || 0) + w;
  if (woundResult.stordito && !model.abilities?.robust) model.stordito = true;
  if (model.wounds >= model.profile.wounds) {
    if (model.abilities?.fierce) {
      model.critical = true; // Accanito: resta fino a fine fase
    } else {
      model.alive = false;
      model.status = 'killed';
      if (model.abilities?.reinforcements && state?.reinforcements?.[model.side] && !state.reinforcements[model.side].includes(model.uid)) {
        state.reinforcements[model.side].push(model.uid);
      }
    }
  }
  return model;
}
