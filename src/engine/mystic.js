// Sistema Mistico C5: Magia (mana, lancio, contrasto/assorbimento) e Fede (F.T., invocazione, censura)
import { MYSTIC } from '../data/mystic.js';
import { MANA_RECOVERY, FAITH_RANK, effectiveStat, rollModifier } from './rules.js';
import { statTest } from './dice.js';
import { woundRoll, applyWounds } from './wound.js';
import { baseDistance, inContact, lineOfSight } from './geometry.js';
import { aliveModels, log, modelByUid } from './state.js';
import { isFree, short } from './actions.js';

const rngOf = s => s.rng || Math.random;

const SPELL_MAP = new Map();
const MIRACLE_MAP = new Map();
for (const s of MYSTIC.spells) if (!SPELL_MAP.has(s.name.toLowerCase())) SPELL_MAP.set(s.name.toLowerCase(), s);
for (const m of MYSTIC.miracles) if (!MIRACLE_MAP.has(m.name.toLowerCase())) MIRACLE_MAP.set(m.name.toLowerCase(), m);

export function findSpell(name) {
  if (!name) return null;
  if (typeof name === 'object') return name;
  const k = name.toLowerCase().trim();
  return SPELL_MAP.get(k) || MYSTIC.spells.find(s => s.name.toLowerCase().includes(k)) || null;
}

export function findMiracle(name) {
  if (!name) return null;
  if (typeof name === 'object') return name;
  const k = name.toLowerCase().trim();
  return MIRACLE_MAP.get(k) || MYSTIC.miracles.find(m => m.name.toLowerCase().includes(k)) || null;
}

export function mageRank(model) {
  const txt = `${model.abilities?.raw || ''} ${model.profile?.section || ''} ${model.profile?.name || ''}`;
  if (/Virtuos/i.test(txt)) return 'Virtuoso';
  if (/Maestr/i.test(txt)) return 'Maestro';
  if (/Adept/i.test(txt)) return 'Adepto';
  return 'Iniziato';
}

export function believerRank(model) {
  const txt = `${model.abilities?.raw || ''} ${model.profile?.name || ''}`;
  if (/Avatar/i.test(txt)) return 'Avatar';
  if (/Decan/i.test(txt)) return 'Decano';
  if (/Zelot/i.test(txt)) return 'Zelota';
  return 'Devoto';
}

export function faithAuraRadius(model) {
  const raw = model.abilities?.raw || '';
  const m = raw.match(/(?:Fede|Aura|Arin|Danu|Yllia|Ylia|Uren|Khor|Fera|Sciacallo|Luce|Tenebre|Destino|Vile-Tis|Elokani|Grifone|Arh-Tolth)[^;\d]*\/\s*(\d+(?:[.,]\d+)?)/i);
  if (m) return parseFloat(m[1].replace(',', '.'));
  return 10;
}

export function isIconoclast(model) {
  return /Iconoclast/i.test(model.abilities?.raw || '');
}

export function isPureMage(model) {
  return model.isMage && !model.abilities?.warriorMage;
}

export function isPureBeliever(model) {
  return model.isBeliever && !model.abilities?.monkWarrior;
}

// Recupero mana (regolamento pp. 50-51)
export function recoverMana(state) {
  const rng = rngOf(state);
  for (const m of aliveModels(state).filter(x => x.isMage)) {
    const rank = mageRank(m);
    const col = { Iniziato: 1, Adepto: 2, Maestro: 3, Virtuoso: 4 }[rank];
    const raw = m.abilities?.raw || '';
    const exempt = !isPureMage(m) || /Necromanzia|Ermetismo/i.test(raw);
    const inMelee = !isFree(m, state);
    const pen = (!exempt && inMelee) ? -1 : 0;
    const roll = statTest({
      stat: effectiveStat(m, 'pot'),
      modifier: pen + (m.rollMods?.pot ?? 0),
      rng,
      label: `Recupero Mana ${short(m)}`,
    });
    let gain = 0;
    for (const row of MANA_RECOVERY) if (roll.final >= row[0]) gain = row[col];
    if (!exempt && inMelee) gain = Math.max(0, gain - 1);
    const before = m.mana;
    m.mana = Math.min(m.maxMana, m.mana + gain);
    log(state, `${short(m)} (${rank}) recupera ${m.mana - before} gemme (POT=${roll.final} → ${m.mana}/${m.maxMana})`, roll);
  }
}

// Calcolo F.T. nella Fase Mistica (regolamento pp. 55-56)
export function distributeFaith(state) {
  for (const m of aliveModels(state).filter(x => x.isBeliever)) {
    const rank = believerRank(m);
    const spec = FAITH_RANK[rank];
    const radius = faithAuraRadius(m);
    const iconoclast = isIconoclast(m);
    const inMelee = !isFree(m, state);

    const eligibleFollower = (o) => {
      if (!o.alive || o.uid === m.uid) return false;
      if (o.profile.dis == null) return false;
      const ab = o.abilities?.raw || '';
      if (/Senza\s*Patria|Elemental|Famiglio|Evocat/i.test(ab)) return false;
      if (iconoclast) return o.side !== m.side;
      return o.side === m.side && o.profile.faction === m.profile.faction;
    };

    const followers = aliveModels(state).filter(o => eligibleFollower(o) && baseDistance(m, o) <= radius);
    let fixed = spec.fixed;
    if (isPureBeliever(m) && inMelee) fixed = Math.max(0, fixed - 1);
    const followerPts = Math.ceil(followers.length / spec.group); // "ogni gruppo anche incompleto"
    m.ft = fixed + followerPts;
    log(state, `${short(m)} (${rank}, aura ${radius} cm) genera ${m.ft} F.T. (${followers.length} seguaci)`);
  }
}

export function parseGemCost(card, override = null) {
  if (override != null) return Math.max(1, override);
  const g = (card.Gemme || '').trim();
  const nums = [...g.matchAll(/\b(\d+)\b/g)].map(m => Number(m[1]));
  if (nums.length) return nums.reduce((a, b) => a + b, 0);
  if (/speciale/i.test(g)) return 2;
  return 1; // X o variabile: minimo 1 per nota p.1
}

export function parseFervor(card, override = null) {
  if (override != null) return Math.max(0, override);
  const f = (card.Fervore || '').trim();
  const m = f.match(/^(\d+)/);
  if (m) return Number(m[1]);
  if (/speciale/i.test(f)) return 1;
  return 1;
}

export function parseRangeCm(card) {
  const r = (card.Portata || '').toLowerCase();
  if (/tutto il campo|campo di battaglia/.test(r)) return Infinity;
  if (/personale|nessuna|contatto/.test(r)) return 0;
  if (/aura di fede/.test(r)) return 'aura';
  const m = r.match(/(\d+(?:[.,]\d+)?)\s*cm/);
  if (m) return parseFloat(m[1].replace(',', '.'));
  return 15; // fallback ragionevole per 'speciale'
}

export function parseFrequency(card) {
  const f = (card.Frequenza || '').toLowerCase();
  if (/illimitat/.test(f)) return Infinity;
  if (/unic/.test(f)) return 1;
  const m = f.match(/(\d+)/);
  return m ? Number(m[1]) : 1;
}

export function resolveDifficulty(card, caster, target, freeChoice = null) {
  const d = (card['Difficoltà'] || '').trim();
  if (/^\d+$/.test(d)) return Number(d);
  if (/libera/i.test(d)) return freeChoice ?? 6;
  const t = target || caster;
  let m;
  if ((m = d.match(/POT\s*(?:del\s*mago)?\s*\+\s*(\d+)/i))) return effectiveStat(caster, 'pot') + Number(m[1]);
  if ((m = d.match(/Somma\s*degli\s*Aspetti\s*\+\s*(\d+)/i))) return (caster.fede ?? 0) + Number(m[1]);
  if ((m = d.match(/(RES|FOR|INI|ATT|DIF|DIS|COR|PAU)\s*del\s*bersaglio(?:\s*\+\s*(\d+))?/i))) {
    const k = m[1].toLowerCase();
    const val = k === 'cor' ? (t.profile.cor ?? t.profile.pau ?? 0) : k === 'pau' ? (t.profile.pau ?? 0) : effectiveStat(t, k);
    return val + (m[2] ? Number(m[2]) : 0);
  }
  if (/Forza\s*del\s*bersaglio/i.test(d)) return effectiveStat(t, 'for');
  if (/COR\/PAU\s*del\s*bersaglio/i.test(d)) return t.profile.cor ?? t.profile.pau ?? 5;
  return 7;
}

const COUNTER_RANGE = { Iniziato: 20, Adepto: 30, Maestro: 40, Virtuoso: 50 };

function findCounterMage(state, caster, spell, target, totalSpent) {
  const rangeCm = parseRangeCm(spell);
  const all = aliveModels(state);
  const candidates = aliveModels(state, 1 - caster.side).filter(m => {
    if (!m.isMage || m.routed || m.mana < 1) return false;
    if (rangeCm === Infinity) return true;
    const seesCaster = lineOfSight(m, caster, all, state.terrain).state !== 'none';
    const seesTarget = target && lineOfSight(m, target, all, state.terrain).state !== 'none';
    const lim = COUNTER_RANGE[mageRank(m)];
    const dC = baseDistance(m, caster);
    const dT = target ? baseDistance(m, target) : Infinity;
    return (seesCaster && dC <= lim) || (seesTarget && dT <= lim);
  });
  return candidates.sort((a, b) => effectiveStat(b, 'pot') - effectiveStat(a, 'pot'))[0] || null;
}

function findCensorBeliever(state, believer) {
  const all = aliveModels(state);
  return aliveModels(state, 1 - believer.side)
    .filter(m => m.isBeliever && !m.routed && (m.ft ?? 0) >= 1 && lineOfSight(m, believer, all, state.terrain).state !== 'none')
    .sort((a, b) => (b.ft ?? 0) - (a.ft ?? 0))[0] || null;
}

function addActiveEffect(target, effect) {
  target.activeEffects = target.activeEffects || [];
  target.activeEffects.push(effect);
  if (effect.statMods) {
    for (const [k, v] of Object.entries(effect.statMods)) {
      target.statMods[k] = (target.statMods[k] ?? 0) + v;
    }
  }
  if (effect.rollMods) {
    for (const [k, v] of Object.entries(effect.rollMods)) {
      target.rollMods[k] = (target.rollMods[k] ?? 0) + v;
    }
  }
}

export function clearMysticEffects(state) {
  for (const m of state.models) {
    m.noPursuit = false;
    m.activeEffects = [];
    m.statMods = {};
    m.rollMods = {};
  }
  state.turnSpellHits = new Set();
  state.turnMiracleHits = new Set();
}

// Applica effetti (curati + pattern comuni sulle descrizioni)
export function applyMysticEffect(state, caster, card, target, { isMiracle = false } = {}) {
  const name = card.name;
  const desc = card.description || '';
  const t = target || caster;
  const rng = rngOf(state);

  // Effetti specifici ad alto impatto
  if (/^Freccia di Mana$/i.test(name)) {
    const str = effectiveStat(caster, 'pot');
    const wr = woundRoll({ attacker: { profile: { for: str }, statMods: {} }, defender: t, rng });
    applyWounds(t, wr, state);
    log(state, `  ↳ ${name} colpisce ${short(t)} (FOR ${str}): ${wr.wounds} ferite${wr.stordito ? ' + Stordito' : ''}${t.alive ? '' : ' → UCCISO'}`, wr);
    return { kind: 'wound', wr };
  }
  if (/^Guarigione Minore$/i.test(name)) {
    const healed = t.wounds > 0 ? 1 : 0;
    t.wounds = Math.max(0, t.wounds - 1);
    log(state, `  ↳ ${name}: ${short(t)} recupera ${healed} ferita (${t.wounds}/${t.profile.wounds})`);
    return { kind: 'heal', healed };
  }
  if (/^Galvanizzazione Mistica$/i.test(name)) {
    addActiveEffect(t, { name, source: caster.uid, rollMods: { ini: 1, att: 1, dif: 1, tir: 1, pot: 1, divination: 1 } });
    log(state, `  ↳ ${name}: ${short(t)} ottiene +1 a INI/ATT/DIF/TIR/POT/Divination`);
    return { kind: 'buff' };
  }
  if (/^Catene Elementali$/i.test(name)) {
    t.noPursuit = true;
    addActiveEffect(t, { name, source: caster.uid });
    log(state, `  ↳ ${name}: ${short(t)} non può inseguire in questo turno`);
    return { kind: 'debuff' };
  }
  if (/^Aura d'Ardimento$/i.test(name)) {
    const rad = faithAuraRadius(caster);
    let rallied = 0, buffed = 0;
    for (const ally of aliveModels(state, caster.side)) {
      if (baseDistance(caster, ally) <= rad) {
        if (ally.routed && ally.profile.faction === caster.profile.faction) { ally.routed = false; rallied++; }
        addActiveEffect(ally, { name, source: caster.uid, rollMods: { cor: 1 } });
        buffed++;
      }
    }
    log(state, `  ↳ ${name}: ${rallied} radunati, ${buffed} alleati con +1 COR`);
    return { kind: 'aura', rallied, buffed };
  }
  if (/^Collassare$/i.test(name)) {
    const count = (t.activeEffects || []).length;
    const str = effectiveStat(t, 'res') >= 11 ? 9 : 6;
    let totalW = 0;
    for (let i = 0; i < count; i++) {
      if (!t.alive) break;
      const wr = woundRoll({ attacker: { profile: { for: str }, statMods: {} }, defender: t, rng });
      applyWounds(t, wr, state);
      totalW += wr.wounds;
    }
    log(state, `  ↳ ${name}: ${count} incantesimi su ${short(t)} → ${totalW} ferite${t.alive ? '' : ' → UCCISO'}`);
    return { kind: 'wound', totalW };
  }
  if (/^Abnegazione$/i.test(name)) {
    const transfer = Math.min(3, Math.max(0, effectiveStat(caster, 'for') - 1));
    if (transfer > 0) {
      addActiveEffect(caster, { name, source: caster.uid, statMods: { for: -transfer } });
      addActiveEffect(t, { name, source: caster.uid, statMods: { for: transfer } });
      log(state, `  ↳ ${name}: ${short(caster)} cede ${transfer} FOR a ${short(t)}`);
    }
    return { kind: 'buff', transfer };
  }

  // Fallback data-driven su pattern testuali comuni
  let m;
  if ((m = desc.match(/Tiro per Ferire (?:a |con )?(?:FOR|Forza)\s*(?:pari a |uguale a )?(\d+)/i))) {
    const str = Number(m[1]);
    const wr = woundRoll({ attacker: { profile: { for: str }, statMods: {} }, defender: t, rng });
    applyWounds(t, wr, state);
    log(state, `  ↳ ${name} colpisce ${short(t)} (FOR ${str}): ${wr.wounds} ferite${wr.stordito ? ' + Stordito' : ''}${t.alive ? '' : ' → UCCISO'}`, wr);
    return { kind: 'wound', wr };
  }
  if (/recupera\s+(?:una|1)\s+ferit/i.test(desc)) {
    const healed = t.wounds > 0 ? 1 : 0;
    t.wounds = Math.max(0, t.wounds - 1);
    log(state, `  ↳ ${name}: ${short(t)} recupera ${healed} ferita (${t.wounds}/${t.profile.wounds})`);
    return { kind: 'heal', healed };
  }
  if (/subisce\s+(?:1|una)\s+ferit/i.test(desc)) {
    applyWounds(t, { wounds: 1, stordito: false });
    log(state, `  ↳ ${name}: ${short(t)} subisce 1 ferita (${t.wounds}/${t.profile.wounds})`);
    return { kind: 'wound', wounds: 1 };
  }
  if (/è Stordito|diventa Stordito/i.test(desc)) {
    t.stordito = true;
    log(state, `  ↳ ${name}: ${short(t)} è Stordito`);
    return { kind: 'stordito' };
  }
  if ((m = desc.match(/([+-]\d+)\s+(?:al risultato finale|in|a)\s+(INI|ATT|FOR|DIF|RES|TIR|MOV|COR|DIS|POT)/i))) {
    const delta = Number(m[1]);
    const stat = m[2].toLowerCase();
    addActiveEffect(t, { name, source: caster.uid, statMods: { [stat]: delta } });
    log(state, `  ↳ ${name}: ${short(t)} ${delta >= 0 ? '+' : ''}${delta} ${m[2]}`);
    return { kind: 'buff' };
  }
  log(state, `  ↳ ${name} attivato su ${short(t)}`);
  return { kind: 'generic' };
}

export function castSpell(state, caster, spellOrName, targetOrUid = null, opts = {}) {
  const spell = findSpell(spellOrName);
  if (!spell) return { ok: false, reason: 'Sortilegio sconosciuto' };
  if (!caster?.alive || !caster.isMage) return { ok: false, reason: 'Il modello non è un mago attivo' };
  if (caster.routed) return { ok: false, reason: 'Un modello in rotta non può lanciare magie' };

  const target = targetOrUid ? (typeof targetOrUid === 'string' ? modelByUid(state, targetOrUid) : targetOrUid) : caster;
  if (!target || !target.alive) return { ok: false, reason: 'Bersaglio non valido' };

  const freq = parseFrequency(spell);
  const used = (caster.castThisTurn || []).filter(n => n === spell.name).length;
  if (used >= freq) return { ok: false, reason: `Frequenza massima raggiunta per ${spell.name}` };

  state.turnSpellHits = state.turnSpellHits || new Set();
  const hitKey = `${spell.name}:${target.uid}`;
  if (state.turnSpellHits.has(hitKey) && !/più volte per turno/i.test(spell.description || '')) {
    return { ok: false, reason: `${spell.name} già lanciato su ${short(target)} in questo turno` };
  }

  const altDiff = Math.abs((caster.altitude || 0) - (target.altitude || 0));
  if (altDiff > 1) return { ok: false, reason: 'Bersaglio ad altitudine non raggiungibile' };

  const rangeCm = parseRangeCm(spell);
  const all = aliveModels(state);
  if (rangeCm !== 0 && rangeCm !== Infinity && target.uid !== caster.uid) {
    if (!isFree(caster, state) && !inContact(caster, target)) {
      return { ok: false, reason: 'Mago ingaggiato: bersaglio non in contatto' };
    }
    if (lineOfSight(caster, target, all, state.terrain).state === 'none') {
      return { ok: false, reason: 'Nessuna linea di vista sul bersaglio' };
    }
  }

  // Step 2: difficoltà; Step 3-4: gemme + maestria
  const difficulty = resolveDifficulty(spell, caster, target, opts.freeDifficulty);
  const baseGems = parseGemCost(spell, opts.gemCost);
  const mastery = Math.max(0, opts.mastery ?? 0);
  const totalGems = baseGems + mastery;
  if (caster.mana < totalGems) return { ok: false, reason: `Mana insufficiente (${caster.mana}/${totalGems})` };
  caster.mana -= totalGems;
  caster.castThisTurn = caster.castThisTurn || [];
  caster.castThisTurn.push(spell.name);

  // Step 5: verifica distanza
  const dist = target.uid === caster.uid ? 0 : baseDistance(caster, target);
  if (rangeCm !== Infinity && rangeCm !== 'aura' && dist > rangeCm) {
    log(state, `${short(caster)} lancia ${spell.name} su ${short(target)}: fuori portata (${dist.toFixed(1)} > ${rangeCm} cm), gemme perse`);
    return { ok: true, success: false, outOfRange: true };
  }

  // Step 6-7: eventuale contromagia avversaria
  const counterMode = opts.counterMode ?? 'auto';
  let counterMage = null;
  let chosenCounter = 'none';
  if (counterMode !== 'none') {
    counterMage = opts.counterMage || findCounterMage(state, caster, spell, target, totalGems);
    if (counterMage) {
      if (counterMode === 'assorbimento' && counterMage.mana >= totalGems) chosenCounter = 'assorbimento';
      else if (counterMode === 'contrasto' && counterMage.mana >= 1) chosenCounter = 'contrasto';
      else if (counterMode === 'auto') {
        if (counterMage.mana >= totalGems + 1 && totalGems <= 2 && difficulty <= 8) chosenCounter = 'assorbimento';
        else if (counterMage.mana >= 2 && target.side !== caster.side) chosenCounter = 'contrasto';
      }
    }
  }

  if (chosenCounter === 'assorbimento') {
    counterMage.mana -= totalGems;
    log(state, `${short(counterMage)} ASSORBE ${spell.name} di ${short(caster)} spendendo ${totalGems} gemme!`);
    return { ok: true, success: false, countered: 'assorbimento', counterMage: counterMage.uid };
  }
  if (chosenCounter === 'contrasto') {
    counterMage.mana -= 1;
  }

  // Step 8: Test di Potere
  const meleePen = (!isFree(caster, state) && isPureMage(caster)) ? -1 : 0;
  const altPen = altDiff === 1 ? -2 : 0;
  const castRoll = statTest({
    stat: effectiveStat(caster, 'pot'),
    difficulty,
    dice: 1 + mastery,
    modifier: meleePen + altPen + rollModifier(caster, 'pot'),
    openOnFive: Boolean(caster.abilities?.focus),
    rng: rngOf(state),
    label: `Magia ${spell.name} vs ${difficulty}`,
  });
  state.lastRolls.push({ kind: 'magic', uid: caster.uid, roll: castRoll });
  if (!castRoll.success) {
    log(state, `${short(caster)} fallisce ${spell.name} (${castRoll.final} < ${difficulty})`, castRoll);
    return { ok: true, success: false, roll: castRoll };
  }

  // Step 9: Contrasto
  if (chosenCounter === 'contrasto') {
    const cPen = (!isFree(counterMage, state) && isPureMage(counterMage)) ? -1 : 0;
    const cRoll = statTest({
      stat: effectiveStat(counterMage, 'pot'),
      difficulty: castRoll.final,
      dice: 1,
      modifier: cPen + rollModifier(counterMage, 'pot'),
      rng: rngOf(state),
      label: `Contrasto ${short(counterMage)} vs ${castRoll.final}`,
    });
    state.lastRolls.push({ kind: 'counter', uid: counterMage.uid, roll: cRoll });
    if (cRoll.success) {
      log(state, `${short(counterMage)} CONTRASTA ${spell.name} di ${short(caster)} (${cRoll.final} ≥ ${castRoll.final})`, cRoll);
      return { ok: true, success: false, countered: 'contrasto', roll: castRoll, counterRoll: cRoll };
    }
    log(state, `${short(counterMage)} fallisce il contrasto (${cRoll.final} < ${castRoll.final})`, cRoll);
  }

  // Step 10: Applicazione effetti
  state.turnSpellHits.add(hitKey);
  log(state, `${short(caster)} lancia con successo ${spell.name} su ${short(target)} (${castRoll.final} ≥ ${difficulty})`, castRoll);
  const effect = applyMysticEffect(state, caster, spell, target, { isMiracle: false });
  return { ok: true, success: true, roll: castRoll, effect };
}

export function invokeMiracle(state, believer, miracleOrName, targetOrUid = null, opts = {}) {
  const miracle = findMiracle(miracleOrName);
  if (!miracle) return { ok: false, reason: 'Miracolo sconosciuto' };
  if (!believer?.alive || !believer.isBeliever) return { ok: false, reason: 'Il modello non è un fedele attivo' };
  if (believer.routed) return { ok: false, reason: 'Un modello in rotta non può invocare miracoli' };

  const target = targetOrUid ? (typeof targetOrUid === 'string' ? modelByUid(state, targetOrUid) : targetOrUid) : believer;
  if (!target || !target.alive) return { ok: false, reason: 'Bersaglio non valido' };

  believer.castThisTurn = believer.castThisTurn || [];
  if (believer.castThisTurn.includes(miracle.name)) {
    return { ok: false, reason: `${miracle.name} già invocato in questo turno` };
  }
  state.turnMiracleHits = state.turnMiracleHits || new Set();
  const hitKey = `${miracle.name}:${target.uid}`;
  if (state.turnMiracleHits.has(hitKey) && !/più volte per turno/i.test(miracle.description || '')) {
    return { ok: false, reason: `${miracle.name} già compiuto su ${short(target)} in questo turno` };
  }

  const altDiff = Math.abs((believer.altitude || 0) - (target.altitude || 0));
  if (altDiff > 1) return { ok: false, reason: 'Bersaglio ad altitudine non raggiungibile' };

  let rangeCm = parseRangeCm(miracle);
  if (rangeCm === 'aura') rangeCm = faithAuraRadius(believer);
  const all = aliveModels(state);
  if (rangeCm !== 0 && rangeCm !== Infinity && target.uid !== believer.uid) {
    if (!isFree(believer, state) && !inContact(believer, target)) {
      return { ok: false, reason: 'Fedele ingaggiato: bersaglio non in contatto' };
    }
    if (lineOfSight(believer, target, all, state.terrain).state === 'none') {
      return { ok: false, reason: 'Nessuna linea di vista sul bersaglio' };
    }
  }

  const difficulty = resolveDifficulty(miracle, believer, target, opts.freeDifficulty);
  const fervor = parseFervor(miracle, opts.fervor);
  const reinforce = Math.max(0, opts.reinforce ?? 0);
  const totalFt = fervor + reinforce;
  if ((believer.ft ?? 0) < totalFt) return { ok: false, reason: `F.T. insufficiente (${believer.ft ?? 0}/${totalFt})` };
  believer.ft -= totalFt;
  believer.castThisTurn.push(miracle.name);

  const dist = target.uid === believer.uid ? 0 : baseDistance(believer, target);
  if (rangeCm !== Infinity && dist > rangeCm) {
    log(state, `${short(believer)} invoca ${miracle.name} su ${short(target)}: fuori portata (${dist.toFixed(1)} > ${rangeCm} cm), F.T. persa`);
    return { ok: true, success: false, outOfRange: true };
  }

  // Censura avversaria
  let censorFt = opts.censorFt ?? 0;
  let censor = null;
  if ((opts.censorMode ?? 'auto') !== 'none') {
    censor = opts.censor || findCensorBeliever(state, believer);
    if (censor && censorFt === 0 && (opts.censorMode ?? 'auto') === 'auto'
        && (censor.ft ?? 0) >= 2 && target.side !== believer.side) {
      censorFt = 1;
    }
  }
  if (censor && censorFt > 0 && (censor.ft ?? 0) >= censorFt) {
    censor.ft -= censorFt;
    log(state, `${short(censor)} applica Censura (-${censorFt}) contro ${miracle.name}`);
  } else {
    censorFt = 0;
  }

  const roll = statTest({
    stat: effectiveStat(believer, 'fede'),
    difficulty,
    dice: 1 + reinforce,
    modifier: rollModifier(believer, 'divination') - censorFt - (altDiff === 1 ? 2 : 0),
    rng: rngOf(state),
    label: `Miracolo ${miracle.name} vs ${difficulty}`,
  });
  state.lastRolls.push({ kind: 'miracle', uid: believer.uid, roll });
  if (!roll.success) {
    log(state, `${short(believer)} fallisce l'invocazione di ${miracle.name} (${roll.final} < ${difficulty})`, roll);
    return { ok: true, success: false, roll };
  }

  state.turnMiracleHits.add(hitKey);
  log(state, `${short(believer)} compie ${miracle.name} su ${short(target)} (${roll.final} ≥ ${difficulty})`, roll);
  const effect = applyMysticEffect(state, believer, miracle, target, { isMiracle: true });
  return { ok: true, success: true, roll, effect };
}

// Assegna automaticamente magie/miracoli di base se non specificati nelle liste
export function assignDefaultMystic(state) {
  for (const m of state.models) {
    if (m.isMage && (!m.spells || m.spells.length === 0)) {
      const pot = m.profile.pot ?? 1;
      const list = [];
      if (pot >= 2) list.push('Freccia di Mana', 'Guarigione Minore');
      else list.push('Freccia di Mana');
      if (pot >= 3) list.push('Galvanizzazione Mistica');
      m.spells = list;
    }
    if (m.isBeliever && (!m.miracles || m.miracles.length === 0)) {
      m.miracles = ["Aura d'Ardimento", 'Abnegazione'];
    }
  }
}
