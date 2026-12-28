// Sistema Mistico C5: Magia (gemme elementali, lancio, contrasto/assorbimento), Fede e catalogo completo effetti
import { MYSTIC } from '../data/mystic.js';
import { MYSTIC_MANUAL } from '../data/mysticEffects.js';
import { MANA_RECOVERY, FAITH_RANK, effectiveStat, rollModifier } from './rules.js';
import { statTest, d6 } from './dice.js';
import { woundRoll, applyWounds } from './wound.js';
import { baseDistance, inContact, lineOfSight } from './geometry.js';
import { aliveModels, log, modelByUid, createModel, parseAbilities } from './state.js';
import { isFree, short } from './actions.js';

const rngOf = s => s.rng || Math.random;

const norm = s => String(s || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[’']/g, "'")
  .replace(/\s+/g, ' ')
  .trim();

export const GEM_ELEMENTS = ['luce', 'tenebre', 'aria', 'fuoco', 'terra', 'acqua'];
export const GEM_OPPOSITES = Object.freeze({
  aria: 'terra',
  terra: 'aria',
  acqua: 'fuoco',
  fuoco: 'acqua',
  luce: 'tenebre',
  tenebre: 'luce',
});

const SPELL_MAP = new Map();
const MIRACLE_MAP = new Map();
for (const s of MYSTIC.spells) if (!SPELL_MAP.has(s.name.toLowerCase())) SPELL_MAP.set(s.name.toLowerCase(), s);
for (const m of MYSTIC.miracles) if (!MIRACLE_MAP.has(m.name.toLowerCase())) MIRACLE_MAP.set(m.name.toLowerCase(), m);

const MANUAL_MAP = new Map();
for (const [k, v] of Object.entries(MYSTIC_MANUAL)) MANUAL_MAP.set(norm(k), v);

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

export function findManualDef(name) {
  return MANUAL_MAP.get(norm(name)) || null;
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
  const base = m ? parseFloat(m[1].replace(',', '.')) : 10;
  const ve = model.virtueEffects || {};
  const bonus = (ve.auraBonus || 0) + (ve.penitenceAuraPerWound ? ve.penitenceAuraPerWound * (model.totalWoundsTaken ?? model.wounds ?? 0) : 0);
  return base + bonus;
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

function gemElementOf(str) {
  const s = norm(str);
  if (/tenebr/.test(s)) return 'tenebre';
  if (/luce/.test(s)) return 'luce';
  if (/fuoco/.test(s)) return 'fuoco';
  if (/acqua/.test(s)) return 'acqua';
  if (/aria/.test(s)) return 'aria';
  if (/terra/.test(s)) return 'terra';
  return null;
}

export function parseGemSpec(gemStr = '') {
  const s = norm(gemStr);
  const out = { fixed: {}, x: null, alt: null, neutral: false, free: true };
  if (!s || /special|scelt/.test(s)) return out;
  for (const part of s.split(/,|;| e (?=\d|x\b)/)) {
    if (/ o /.test(part)) {
      const els = part.split(/ o /).map(gemElementOf).filter(Boolean);
      if (els.length > 1) { out.alt = els; out.free = false; continue; }
    }
    const el = gemElementOf(part);
    const n = /(\d+)/.exec(part);
    const hasX = /(^|[^a-z])x([^a-z]|$)/.test(part);
    if (!el) { if (/neutr/.test(part)) out.neutral = true; continue; }
    out.free = false;
    if (hasX) out.x = el;
    if (n) out.fixed[el] = (out.fixed[el] || 0) + Number(n[1]);
    else if (!hasX) out.fixed[el] = (out.fixed[el] || 0) + 1;
  }
  return out;
}

export function formatManaElements(model) {
  if (!model?.manaEl) return '';
  const parts = [];
  for (const k of [...GEM_ELEMENTS, 'neutra']) {
    if ((model.manaEl[k] || 0) > 0) parts.push(`${model.manaEl[k]} ${k}`);
  }
  return parts.length ? ` [${parts.join(', ')}]` : '';
}

export function planGemPayment(caster, spell, totalCost) {
  if (!caster.manaEl) return caster.mana >= totalCost ? {} : null;
  const spec = parseGemSpec(spell?.Gemme || '');
  const dom = caster.dominatedElements?.length ? caster.dominatedElements : ['neutra'];
  const isUntyped = dom.length === 1 && dom[0] === 'neutra';
  const avail = { ...caster.manaEl };
  const spent = {};
  let remaining = totalCost;

  const take = (el, n) => {
    const k = Math.min(n, avail[el] || 0);
    if (k <= 0) return 0;
    avail[el] -= k;
    spent[el] = (spent[el] || 0) + k;
    remaining -= k;
    return k;
  };

  if (!isUntyped) {
    for (const el of Object.keys(spec.fixed)) {
      const req = spec.fixed[el];
      if ((avail[el] || 0) < req) return null;
      take(el, req);
    }
    if (spec.alt) {
      const best = spec.alt.slice().sort((a, b) => (avail[b] || 0) - (avail[a] || 0))[0];
      if (!best || (avail[best] || 0) < 1) return null;
      take(best, 1);
    }
    if (spec.x && remaining > 0) {
      const k = take(spec.x, remaining);
      if (k === 0 && Object.keys(spec.fixed).length === 0) return null;
    }
  }

  // Rimanente (maestria o neutre): preleva dagli elementi più abbondanti
  if (remaining > 0) {
    const order = Object.keys(avail).sort((a, b) => (avail[b] || 0) - (avail[a] || 0));
    for (const el of order) {
      if (remaining <= 0) break;
      take(el, remaining);
    }
  }
  return remaining <= 0 ? spent : null;
}

export function planAbsorptionPayment(counterMage, spell, spentByCaster) {
  if (!counterMage?.manaEl) return counterMage.mana >= 1 ? {} : null;
  const total = Object.values(spentByCaster || {}).reduce((s, v) => s + v, 0);
  if (counterMage.mana < total) return null;

  const isInstinctive = /istintiv/i.test(spell?.section || '');
  const cmInst = counterMage.dominatedElements?.length === 1 && counterMage.dominatedElements[0] === 'neutra';
  if (isInstinctive && !cmInst && !counterMage.canCounterInstinctive) return null;

  const avail = { ...counterMage.manaEl };
  const out = {};
  const take = (el, n) => {
    const k = Math.min(n, avail[el] || 0);
    if (k <= 0) return 0;
    avail[el] -= k;
    out[el] = (out[el] || 0) + k;
    return k;
  };

  if (cmInst || counterMage.canAbsorbAny) {
    let rem = total;
    for (const el of Object.keys(avail).sort((a, b) => (avail[b] || 0) - (avail[a] || 0))) {
      if (rem <= 0) break;
      rem -= take(el, rem);
    }
    return rem <= 0 ? out : null;
  }

  for (const [el, count] of Object.entries(spentByCaster || {})) {
    let rem = count;
    if (el === 'neutra') {
      for (const k of Object.keys(avail).sort((a, b) => (avail[b] || 0) - (avail[a] || 0))) {
        if (rem <= 0) break;
        rem -= take(k, rem);
      }
    } else {
      const opp = GEM_OPPOSITES[el];
      if (opp) rem -= take(opp, rem);
      if (rem > 0 && el !== 'tenebre') rem -= take('tenebre', rem);
      if (rem > 0 && el === 'tenebre') {
        for (const k of GEM_ELEMENTS) {
          if (rem <= 0) break;
          if (k !== 'tenebre') rem -= take(k, rem);
        }
      }
    }
    if (rem > 0) return null;
  }
  return out;
}

function applyGemDelta(model, spent, sign = -1) {
  if (!model.manaEl) {
    const tot = Object.values(spent || {}).reduce((s, v) => s + v, 0);
    model.mana = Math.max(0, model.mana + sign * tot);
    return;
  }
  for (const [el, n] of Object.entries(spent || {})) {
    model.manaEl[el] = Math.max(0, (model.manaEl[el] || 0) + sign * n);
  }
}

// Recupero mana (regolamento pp. 50-51 + distribuzione elementale)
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
    const actualGain = Math.min(m.maxMana - before, gain);

    if (actualGain > 0 && m.manaEl && m.dominatedElements?.length && m.dominatedElements[0] !== 'neutra') {
      // Distribuisci secondo i bisogni dei sortilegi del mago
      const weights = {};
      for (const el of m.dominatedElements) weights[el] = 1;
      for (const spName of m.spells || []) {
        const sp = findSpell(spName);
        if (!sp) continue;
        const spec = parseGemSpec(sp.Gemme || '');
        for (const [el, c] of Object.entries(spec.fixed)) {
          if (weights[el] != null) weights[el] += c * 2;
        }
        if (spec.x && weights[spec.x] != null) weights[spec.x] += 2;
      }
      const domSorted = m.dominatedElements.slice().sort((a, b) => (weights[b] || 0) - (weights[a] || 0));
      for (let i = 0; i < actualGain; i++) {
        // Scegli l'elemento con rapporto attuale/peso più basso
        const pick = domSorted.slice().sort((a, b) => ((m.manaEl[a] || 0) / (weights[a] || 1)) - ((m.manaEl[b] || 0) / (weights[b] || 1)))[0];
        m.manaEl[pick] = (m.manaEl[pick] || 0) + 1;
      }
    } else {
      m.mana = Math.min(m.maxMana, m.mana + gain);
    }

    log(state, `${short(m)} (${rank}) recupera ${m.mana - before} gemme (POT=${roll.final} → ${m.mana}/${m.maxMana}${formatManaElements(m)})`, roll);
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
      if (/Elemental|Famiglio|Evocat/i.test(ab)) return false;
      if (/Senza\s*Patria/i.test(ab) && !(m.virtueEffects?.missionAllBelievers && !iconoclast)) return false;
      if (iconoclast) return o.side !== m.side;
      if (m.virtueEffects?.missionAllBelievers && o.side === m.side) return true;
      return o.side === m.side && o.profile.faction === m.profile.faction;
    };

    const followers = aliveModels(state).filter(o => eligibleFollower(o) && baseDistance(m, o) <= radius);
    let fixed = spec.fixed;
    if (isPureBeliever(m) && inMelee && !m.virtueEffects?.ignoreMeleeFaithPenalty) fixed = Math.max(0, fixed - 1);
    const followerPts = Math.ceil(followers.length / spec.group);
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
  return 1;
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
  return 15;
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

function findCounterMage(state, caster, spell, target) {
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
    m.ephemeralTemp = null;
    m.canCounterInstinctive = false;
    m.canAbsorbAny = false;
    m.ignoreDifficultTerrain = false;
    m.activeEffects = [];
    m.statMods = { ...(m.baseStatMods || {}) };
    m.rollMods = { ...(m.baseRollMods || {}) };
  }
  state.turnSpellHits = new Set();
  state.turnMiracleHits = new Set();
}

export function maintainMysticEffects(state) {
  const rng = rngOf(state);
  // Zone mistiche (Nube incandescente, ecc.)
  if (state.mysticZones?.length) {
    for (let i = state.mysticZones.length - 1; i >= 0; i--) {
      const z = state.mysticZones[i];
      if (z.kind === 'nube') {
        for (const m of aliveModels(state)) {
          if (Math.hypot(m.x - z.x, m.y - z.y) <= (z.r || 5)) {
            applyWounds(m, { wounds: 1, stordito: false }, state);
            log(state, `Nube Incandescente: ${short(m)} subisce 1 ferita${m.alive ? '' : ' → UCCISO'}`);
          }
        }
        const caster = modelByUid(state, z.casterUid);
        if (caster?.alive && !caster.routed && caster.mana >= 2) {
          caster.mana -= 1;
          log(state, `${short(caster)} mantiene ${z.name} (1 gemma)`);
        } else {
          state.mysticZones.splice(i, 1);
        }
      } else if (z.turnsLeft != null) {
        z.turnsLeft--;
        if (z.turnsLeft <= 0) state.mysticZones.splice(i, 1);
      }
    }
  }
  // Muri magici temporanei
  if (state.terrain?.length) {
    for (let i = state.terrain.length - 1; i >= 0; i--) {
      const t = state.terrain[i];
      if (!t.magicWall) continue;
      const caster = modelByUid(state, t.casterUid);
      if (caster?.alive && !caster.routed && caster.mana >= 2) {
        caster.mana -= 1;
        log(state, `${short(caster)} mantiene ${t.label} (1 gemma)`);
      } else {
        state.terrain.splice(i, 1);
        log(state, `${t.label} svanisce`);
      }
    }
  }
  // Riapplica effetti persistenti
  for (const m of aliveModels(state)) {
    if (!m.durableEffects?.length) continue;
    for (const d of m.durableEffects) {
      addActiveEffect(m, { name: d.name, source: d.source, statMods: d.statMods, rollMods: d.rollMods });
    }
  }
  void rng;
}

function resolveFormulaNumber(expr, caster, target) {
  if (typeof expr === 'number') return expr;
  const s = String(expr || '');
  if (s === 'POT') return effectiveStat(caster, 'pot');
  if (s === 'POT3') return Math.min(3, effectiveStat(caster, 'pot'));
  if (s === 'FT') return Math.min(10, caster.ft ?? 0);
  if (s === 'ASP') return Math.max(1, ...(caster.aspects || [1]));
  if (s === 'RESB') return effectiveStat(target, 'res');
  if (s === 'PUN') return Math.max(1, (caster.profile.cor ?? caster.profile.pau ?? 5) + (caster.aspects?.[2] || 0) - (target.profile.cor ?? target.profile.pau ?? 5));
  if (/^\d+$/.test(s)) return Number(s);
  return 2;
}

function applyManualDef(state, caster, card, target, def) {
  const rng = rngOf(state);
  const t = target || caster;
  const eff = def.eff || {};

  // Risolvi varianti (prendi la prima valida)
  if (def.varianti?.length && !eff._resolvedVariant) {
    return applyManualDef(state, caster, card, target, { ...def, eff: { ...eff, ...def.varianti[0], _resolvedVariant: true } });
  }

  let targets = [t];
  if (def.tutti && def.portata) {
    const r = def.portata === 'aura' ? faithAuraRadius(caster) : Number(def.portata) || 10;
    const sameSide = def.bers === 'amico' ? caster.side : 1 - caster.side;
    targets = aliveModels(state, sameSide).filter(m => baseDistance(caster, m) <= r);
    if (!targets.length) targets = [t];
  }

  // Dissoluzione
  if (eff.diss) {
    for (const y of targets) {
      const removed = (y.activeEffects || []).length;
      y.activeEffects = [];
      y.statMods = { ...(y.baseStatMods || {}) };
      y.rollMods = { ...(y.baseRollMods || {}) };
      y.durableEffects = [];
      if (removed) log(state, `  ↳ ${card.name}: dissolti ${removed} effetti su ${short(y)}`);
    }
    return { kind: 'dispel' };
  }

  // Muro magico
  if (eff.muro) {
    const wallKind = eff.muro; // 'terra' | 'fuoco' | 'forza'
    const midX = (caster.x + t.x) / 2;
    const midY = (caster.y + t.y) / 2;
    state.terrain = state.terrain || [];
    state.terrain.push({
      id: `mwall_${Date.now()}_${state.terrain.length}`,
      label: wallKind === 'fuoco' ? 'Muro di Fuoco' : wallKind === 'forza' ? 'Muro Invincibile' : 'Muro di Terra',
      kind: 'wall',
      shape: 'rect',
      x: midX,
      y: midY,
      w: 10,
      h: 1.5,
      height: wallKind === 'fuoco' ? 'low' : 'high',
      blocksMove: wallKind !== 'fuoco',
      magicWall: wallKind,
      casterUid: caster.uid,
    });
    log(state, `  ↳ ${card.name}: eretto ${wallKind} tra ${short(caster)} e ${short(t)}`);
    return { kind: 'wall', wallKind };
  }

  // Terreno difficile magico
  if (eff.terr) {
    state.terrain = state.terrain || [];
    state.terrain.push({
      id: `mterr_${Date.now()}_${state.terrain.length}`,
      label: eff.terr.nome || card.name,
      kind: 'forest',
      shape: 'rect',
      x: t.x,
      y: t.y,
      w: (eff.terr.r || 5) * 2,
      h: (eff.terr.r || 5) * 2,
      height: 'low',
      blocksMove: false,
      difficult: true,
    });
    log(state, `  ↳ ${card.name}: crea terreno difficile intorno a ${short(t)}`);
    return { kind: 'terrain' };
  }

  // Zone magiche (Nube, Bomba, Mina)
  if (eff.zonaMag) {
    state.mysticZones = state.mysticZones || [];
    state.mysticZones.push({ kind: eff.zonaMag, name: card.name, x: t.x, y: t.y, r: 5, casterUid: caster.uid, turnsLeft: 2 });
    log(state, `  ↳ ${card.name}: zona magica creata presso ${short(t)}`);
    return { kind: 'zone' };
  }

  // Ferite / Tiro per ferire
  if (eff.forza != null) {
    const str = resolveFormulaNumber(eff.forza, caster, t);
    let totalW = 0;
    for (const y of targets) {
      const wr = woundRoll({ attacker: { profile: { for: str }, statMods: {} }, defender: y, rng });
      applyWounds(y, wr, state);
      totalW += wr.wounds;
      log(state, `  ↳ ${card.name} colpisce ${short(y)} (FOR ${str}): ${wr.wounds} ferite${wr.stordito ? ' + Stordito' : ''}${y.alive ? '' : ' → UCCISO'}`, wr);
    }
    return { kind: 'wound', totalW };
  }

  if (eff.autoFer || eff.feriteDirette) {
    const n = Number(eff.autoFer || eff.feriteDirette) || 1;
    for (const y of targets) {
      applyWounds(y, { wounds: n, stordito: false }, state);
      log(state, `  ↳ ${card.name}: ${short(y)} subisce ${n} ferite${y.alive ? '' : ' → UCCISO'}`);
    }
    return { kind: 'wound', totalW: n * targets.length };
  }

  if (eff.stordisce) {
    const rad = typeof eff.stordisce === 'number' ? eff.stordisce : 5;
    for (const e of aliveModels(state, 1 - caster.side)) {
      if (baseDistance(caster, e) <= rad) e.stordito = true;
    }
    log(state, `  ↳ ${card.name}: nemici entro ${rad} cm storditi`);
    return { kind: 'stordito' };
  }

  // Guarigione
  if (eff.cura || eff.cura1 || eff.curaSe) {
    const targetList = eff.curaSe ? [caster] : targets;
    const amt = Number(eff.cura || eff.curaSe || 1);
    for (const y of targetList) {
      const before = y.wounds;
      y.wounds = Math.max(0, y.wounds - amt);
      log(state, `  ↳ ${card.name}: ${short(y)} recupera ${before - y.wounds} ferita/e (${y.wounds}/${y.profile.wounds})`);
    }
    return { kind: 'heal' };
  }

  // Bonus / Malus alle statistiche
  const statMods = {};
  if (eff.bonus) {
    for (const [k, v] of Object.entries(eff.bonus)) {
      if (k === 'mov') statMods.mov = resolveFormulaNumber(v, caster, t);
      else statMods[k] = resolveFormulaNumber(v, caster, t);
    }
  }
  if (eff.malus) {
    for (const [k, v] of Object.entries(eff.malus)) {
      statMods[k] = -(Number(v) || 1);
    }
  }
  if (eff.meta) {
    const k = eff.meta;
    statMods[k] = -Math.floor(effectiveStat(t, k) / 2);
  }
  if (eff.azzera) {
    statMods[eff.azzera] = -effectiveStat(t, eff.azzera);
  }
  if (eff.rabbia) {
    const gain = Math.min(5, effectiveStat(t, 'dif'));
    statMods.for = (statMods.for || 0) + gain;
    statMods.dif = -effectiveStat(t, 'dif');
  }

  if (Object.keys(statMods).length) {
    for (const y of targets) {
      const rec = { name: card.name, source: caster.uid, statMods };
      addActiveEffect(y, rec);
      if (def.partita) {
        y.durableEffects = y.durableEffects || [];
        y.durableEffects.push(rec);
      }
      log(state, `  ↳ ${card.name}: ${short(y)} ${Object.entries(statMods).map(([k, v]) => `${v >= 0 ? '+' : ''}${v} ${k.toUpperCase()}`).join(', ')}`);
    }
  }

  // Abilità concesse
  if (eff.ab) {
    for (const y of targets) {
      const abList = [];
      for (const [ak, av] of Object.entries(eff.ab)) {
        if (av === true) abList.push(ak);
        else if (typeof av === 'number') abList.push(`${ak}/${av}`);
      }
      const parsed = parseAbilities(abList.join('; '));
      Object.assign(y.abilities, parsed);
      addActiveEffect(y, { name: card.name, source: caster.uid });
      log(state, `  ↳ ${card.name}: ${short(y)} ottiene ${abList.join(', ')}`);
    }
  }

  if (eff.armaSacra) {
    for (const y of targets) {
      y.equipFlags = y.equipFlags || {};
      y.equipFlags.sacredWeapon = true;
      addActiveEffect(y, { name: card.name, source: caster.uid });
    }
    log(state, `  ↳ ${card.name}: armi da corpo a corpo Sacre`);
  }
  if (eff.immPaura) {
    for (const y of targets) { y.abilities.immuneFear = true; addActiveEffect(y, { name: card.name, source: caster.uid }); }
  }
  if (eff.ft) {
    caster.ft = (caster.ft || 0) + Number(eff.ft);
    log(state, `  ↳ ${card.name}: +${eff.ft} F.T. (${caster.ft})`);
  }
  if (eff.autoritaPiu) {
    state.authority[caster.side] = (state.authority[caster.side] || 0) + Number(eff.autoritaPiu);
    log(state, `  ↳ ${card.name}: +${eff.autoritaPiu} Autorità`);
  }
  if (eff.evoca) {
    // Evoca un combattente alleato base vicino all'evocatore
    const allyBase = aliveModels(state, caster.side)[0];
    if (allyBase) {
      const uid = `${caster.side}-summon-${Date.now()}-${Math.floor(rng() * 999)}`;
      const summoned = createModel({ ...allyBase.profile, id: `${allyBase.profile.id}_evoc`, name: `${eff.evoca} (Evocato)`, isCharacter: false }, caster.side, caster.cardId, 99, {
        x: Math.max(-27, Math.min(27, caster.x + 3)),
        y: Math.max(3, Math.min(117, caster.y + (caster.side === 0 ? 3 : -3))),
      });
      summoned.uid = uid;
      state.models.push(summoned);
      log(state, `  ↳ ${card.name}: evocato ${summoned.profile.name}`);
    }
  }
  if (eff.descr && !Object.keys(statMods).length && !eff.ab && !eff.armaSacra && !eff.immPaura && !eff.ft && !eff.autoritaPiu && !eff.evoca) {
    log(state, `  ↳ ${card.name} (${eff.descr}) attivo su ${short(t)}`);
  }
  return { kind: 'manual' };
}

// Applica effetti (curati ad hoc + MANUALI 502 voci + pattern testuali comuni)
export function applyMysticEffect(state, caster, card, target, { isMiracle = false } = {}) {
  const name = card.name;
  const desc = card.description || '';
  const t = target || caster;
  const rng = rngOf(state);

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
  if (/^Boia dei Sogni$/i.test(name)) {
    caster.canCounterInstinctive = true;
    caster.canAbsorbAny = true;
    addActiveEffect(caster, { name, source: caster.uid });
    log(state, `  ↳ ${name}: ${short(caster)} può assorbire con qualunque gemma`);
    return { kind: 'buff' };
  }

  // Tabella curata da Simulatore.rar (502 voci)
  const manual = findManualDef(name);
  if (manual) return applyManualDef(state, caster, card, target, manual);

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
    applyWounds(t, { wounds: 1, stordito: false }, state);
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

  // Step 2: difficoltà; Step 3-4: gemme (con controllo elemento) + maestria
  const difficulty = resolveDifficulty(spell, caster, target, opts.freeDifficulty);
  const baseGems = parseGemCost(spell, opts.gemCost);
  const mastery = Math.max(0, opts.mastery ?? 0);
  const totalGems = baseGems + mastery;
  if (caster.mana < totalGems) return { ok: false, reason: `Mana insufficiente (${caster.mana}/${totalGems})` };
  const payment = planGemPayment(caster, spell, totalGems);
  if (!payment) return { ok: false, reason: `Gemme dell'elemento richiesto non disponibili (${spell.Gemme || 'Neutra'})` };

  applyGemDelta(caster, payment, -1);
  caster.castThisTurn = caster.castThisTurn || [];
  caster.castThisTurn.push(spell.name);

  // Step 5: verifica distanza
  const dist = target.uid === caster.uid ? 0 : baseDistance(caster, target);
  if (rangeCm !== Infinity && rangeCm !== 'aura' && dist > rangeCm) {
    log(state, `${short(caster)} lancia ${spell.name} su ${short(target)}: fuori portata (${dist.toFixed(1)} > ${rangeCm} cm), gemme perse`);
    return { ok: true, success: false, outOfRange: true };
  }

  // Step 6-7: eventuale contromagia avversaria (con regola Assorbimento elementale)
  const counterMode = opts.counterMode ?? 'auto';
  let counterMage = null;
  let chosenCounter = 'none';
  let absorbPayment = null;
  if (counterMode !== 'none') {
    counterMage = opts.counterMage || findCounterMage(state, caster, spell, target);
    if (counterMage) {
      if (counterMode === 'assorbimento') {
        absorbPayment = planAbsorptionPayment(counterMage, spell, payment);
        if (absorbPayment) chosenCounter = 'assorbimento';
      } else if (counterMode === 'contrasto' && counterMage.mana >= 1) {
        chosenCounter = 'contrasto';
      } else if (counterMode === 'auto') {
        absorbPayment = (counterMage.mana >= totalGems + 1 && totalGems <= 2 && difficulty <= 8)
          ? planAbsorptionPayment(counterMage, spell, payment) : null;
        if (absorbPayment) chosenCounter = 'assorbimento';
        else if (counterMage.mana >= 2 && target.side !== caster.side) chosenCounter = 'contrasto';
      }
    }
  }

  if (chosenCounter === 'assorbimento' && absorbPayment) {
    applyGemDelta(counterMage, absorbPayment, -1);
    log(state, `${short(counterMage)} ASSORBE ${spell.name} di ${short(caster)} spendendo ${totalGems} gemme opposte!`);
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
    openOnFive: Boolean(caster.abilities?.focus || caster.abilities?.thaumaturge),
    noPositiveOpen: Boolean(caster.abilities?.cursed),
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
  const castCount = believer.castThisTurn.filter(n => n === miracle.name).length;
  const maxCasts = believer.virtueEffects?.perseverance && (believer.perseveranceMiracle || believer.miracles?.[0]) === miracle.name ? 2 : 1;
  if (castCount >= maxCasts) {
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
  const rawFervor = parseFervor(miracle, opts.fervor);
  const fervorDisc = (believer.virtueEffects?.fervorDiscount && !/speciale|x/i.test(String(miracle.Fervore || '')))
    ? believer.virtueEffects.fervorDiscount
    : 0;
  const fervor = rawFervor > 0 ? Math.max(1, rawFervor - fervorDisc) : 0;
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

  // Censura avversaria (Virtù Volontà: costa 2 F.T. per -1)
  const censorCostPerPoint = believer.virtueEffects?.willCensureCost || 1;
  let censorFt = opts.censorFt ?? 0;
  let censor = null;
  if ((opts.censorMode ?? 'auto') !== 'none') {
    censor = opts.censor || findCensorBeliever(state, believer);
    if (censor && censorFt === 0 && (opts.censorMode ?? 'auto') === 'auto'
        && (censor.ft ?? 0) >= censorCostPerPoint + 1 && target.side !== believer.side) {
      censorFt = 1;
    }
  }
  const censorSpent = censorFt * censorCostPerPoint;
  if (censor && censorFt > 0 && (censor.ft ?? 0) >= censorSpent) {
    censor.ft -= censorSpent;
    log(state, `${short(censor)} applica Censura (-${censorFt}, ${censorSpent} F.T.) contro ${miracle.name}`);
  } else {
    censorFt = 0;
  }

  const roll = statTest({
    stat: effectiveStat(believer, 'fede'),
    difficulty,
    dice: 1 + reinforce,
    modifier: rollModifier(believer, 'divination') - censorFt - (altDiff === 1 ? 2 : 0),
    openOnFive: Boolean(believer.abilities?.exalted),
    noPositiveOpen: Boolean(believer.abilities?.cursed),
    rng: rngOf(state),
    label: `Miracolo ${miracle.name} vs ${difficulty}`,
  });
  state.lastRolls.push({ kind: 'miracle', uid: believer.uid, roll });
  if (!roll.success) {
    log(state, `${short(believer)} fallisce l'invocazione di ${miracle.name} (${roll.final} < ${difficulty})`, roll);
    return { ok: true, success: false, roll };
  }

  // Virtù Venalità delle Tenebre: con 5+ su 1d6 recupera i F.T. spesi per l'invocazione
  if (believer.virtueEffects?.shadowVenality && fervor > 0) {
    const vDie = Math.floor(rngOf(state)() * 6) + 1;
    if (vDie >= 5) {
      believer.ft += fervor;
      log(state, `  ↳ Venalità delle Tenebre (${vDie}): ${short(believer)} recupera ${fervor} F.T.`);
    }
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
