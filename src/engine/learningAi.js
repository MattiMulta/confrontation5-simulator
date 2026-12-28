// IA locale evolutiva per Confrontation 5: apprende partita dopo partita tramite policy parametrica + credit assignment
import { aliveModels, cardModels, cardRemaining, createGame } from './state.js';
import { effectiveStat, effectiveMoveDist } from './rules.js';
import { baseDistance, lineOfSight } from './geometry.js';
import {
  beginActivation, playDeclaration, passDeclaration, finishDeclaration, reserveTop,
  canPass, performExclusive, performMarch, performShoot, performDisengage, isFree,
  rollMutagen, spendMutagen, spendConcentration, activateResolute, changeAltitude,
  spendAuthority,
} from './actions.js';
import { beginMatch, endActivation, endCombat, endMystic } from './phases.js';
import { castSpell, invokeMiracle, isPureMage, resolveDifficulty, findSpell } from './mystic.js';
import { combatDiceCount } from './combat.js';
import { computeScenarioVP } from './scenarios.js';
import { botActModel, botCombatOptions, botStep } from './bot.js';

export const BRAIN_VERSION = 1;

export const DEFAULT_WEIGHTS = Object.freeze({
  // Pesi selezione bersaglio
  tFinishable: 0.4,
  tCost: 0.25,
  tDistance: -0.35,
  tUnactivated: 0.2,
  tGeneral: 0.4,
  tMystic: 0.3,
  tWounded: 0.3,
  tEngaged: 0.15,
  tLowRes: 0.25,
  // Pesi decisioni strategiche / azioni
  aReserve: 0.15,
  aIncludeReserve: 0.2,
  aPass: 0.3,
  aMagicMastery: 0.1,
  aHealAlly: 0.35,
  aBuffAlly: 0.25,
  aFlyTakeoff: 0.2,
  aObjective: 0.35,
  aToxic: 0.3,
  // Pesi combattimento
  cAttackBias: 0.15,
  cFurious: 0.2,
  cFlurry: 0.05,
  cMasterStrike: 0.3,
  cFeint: 0.15,
  cSustained: 0.25,
  cCounterMagic: 0.25,
});

export const WEIGHT_LABELS = Object.freeze({
  tFinishable: 'Chiusura uccisioni',
  tCost: 'Priorità unità costose',
  tDistance: 'Aggressività a corto raggio',
  tUnactivated: 'Colpire prima dell’attivazione',
  tGeneral: 'Caccia al Generale',
  tMystic: 'Neutralizza Maghi/Fedeli',
  tWounded: 'Focus fire su feriti',
  tEngaged: 'Accerchiamento in mischia',
  tLowRes: 'Sfrutta bassa RES',
  aReserve: 'Uso tattico della Riserva',
  aIncludeReserve: 'Attivazioni combinate',
  aPass: 'Passaggio strategico',
  aMagicMastery: 'Maestria / Rinforzo mistico',
  aHealAlly: 'Supporto e cure',
  aBuffAlly: 'Potenziamenti mistici',
  aFlyTakeoff: 'Manovre in Volo',
  aObjective: 'Controllo Obiettivi',
  aToxic: 'Uso mirato di Tossico',
  cAttackBias: 'Aggressività in mischia',
  cFurious: 'Furia Guerriera',
  cFlurry: 'Sequenza di Colpi',
  cMasterStrike: 'Colpo da Maestro',
  cFeint: 'Uso della Finta',
  cSustained: 'Difesa Sostenuta',
  cCounterMagic: 'Contromagia & Censura',
});

export function createBrain(saved = null) {
  const base = {
    version: BRAIN_VERSION,
    games: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    rating: 1000,
    lr: 0.09,
    exploration: 0.18,
    weights: { ...DEFAULT_WEIGHTS },
    momentum: Object.fromEntries(Object.keys(DEFAULT_WEIGHTS).map(k => [k, 0])),
    history: [], // ultimi 20 match: { won, vpDiff, rating }
    lastDelta: {},
  };
  if (saved && typeof saved === 'object') {
    return {
      ...base,
      ...saved,
      weights: { ...DEFAULT_WEIGHTS, ...(saved.weights || {}) },
      momentum: { ...base.momentum, ...(saved.momentum || {}) },
      history: Array.isArray(saved.history) ? saved.history.slice(-20) : [],
    };
  }
  return base;
}

const sigmoid = x => 1 / (1 + Math.exp(-Math.max(-10, Math.min(10, x))));
const clamp = (v, lo = -2.8, hi = 2.8) => Math.max(lo, Math.min(hi, v));

function sampleChoice(prob, rng, exploration = 0) {
  const p = prob * (1 - exploration) + 0.5 * exploration;
  return rng() < p;
}

export function createTrace(side) {
  return { side, events: [] };
}

function recordEvent(trace, features, rewardHint = 0) {
  if (!trace) return;
  trace.events.push({ features, rewardHint });
}

function scoreTargetFeatures(state, m, e) {
  const d = baseDistance(m, e);
  const woundsLeft = Math.max(1, e.profile.wounds - e.wounds);
  return {
    tFinishable: woundsLeft <= 2 ? (3 - woundsLeft) * 0.6 : 0,
    tCost: Math.min(2, (e.profile.cost || 15) / 40),
    tDistance: Math.min(2, d / 20),
    tUnactivated: e.hasActivated ? 0 : 1,
    tGeneral: state.generalUid?.[1 - m.side] === e.uid ? 1.2 : 0,
    tMystic: (e.isMage && e.mana > 0) || (e.isBeliever && (e.ft ?? 0) > 0) ? 1 : 0,
    tWounded: e.wounds > 0 ? 1 : 0,
    tEngaged: !isFree(e, state) ? 1 : 0,
    tLowRes: effectiveStat(e, 'res') <= effectiveStat(m, 'for') ? 1 : 0,
  };
}

function chooseLearningTarget(state, m, candidates, brain, trace) {
  if (!candidates.length) return null;
  const w = brain.weights;
  const rng = state.rng || Math.random;
  const scored = candidates.map(e => {
    const f = scoreTargetFeatures(state, m, e);
    let score = 0;
    for (const [k, val] of Object.entries(f)) score += (w[k] ?? 0) * val;
    if (brain.exploration > 0) score += (rng() - 0.5) * brain.exploration * 1.4;
    return { e, f, score };
  });
  scored.sort((a, b) => b.score - a.score);
  const chosen = scored[0];
  if (candidates.length > 1) {
    // Registra il vantaggio delle feature scelte rispetto alla media dei candidati
    const avg = {};
    for (const k of Object.keys(chosen.f)) {
      avg[k] = scored.reduce((s, x) => s + x.f[k], 0) / scored.length;
    }
    const diff = {};
    for (const k of Object.keys(chosen.f)) diff[k] = chosen.f[k] - avg[k];
    recordEvent(trace, diff, 0);
  }
  return chosen.e;
}

export function learningActModel(state, m, brain, trace) {
  if (!m.alive) return;
  const enemies = aliveModels(state, 1 - m.side);
  if (!enemies.length) return;
  const w = brain.weights;
  const rng = state.rng || Math.random;
  const primary = chooseLearningTarget(state, m, enemies, brain, trace);

  if (m.mutagenDie) {
    rollMutagen(state, m);
    while ((m.mutagenPool || 0) > 0 && spendMutagen(state, m, 'att').ok) { /* */ }
    while ((m.mutagenPool || 0) > 0 && spendMutagen(state, m, 'for').ok) { /* */ }
    while ((m.mutagenPool || 0) > 0 && spendMutagen(state, m, 'dif').ok) { /* */ }
  }
  if ((m.concentrationPool || 0) > 0) {
    const k = m.wounds > 0 ? 'dif' : 'att';
    while ((m.concentrationPool || 0) > 0 && spendConcentration(state, m, k).ok) { /* */ }
  }
  if (m.abilities?.resolute && !m.resoluteUsed) activateResolute(state, m);

  // Magia e Fede adattive
  let castAny = false;
  const useCounter = sampleChoice(sigmoid(w.cCounterMagic * 1.5), rng, brain.exploration);
  const cOpts = { counterMode: useCounter ? 'auto' : 'none', censorMode: useCounter ? 'auto' : 'none' };
  recordEvent(trace, { cCounterMagic: useCounter ? 0.4 : -0.4 });

  if (m.isMage && !m.routed && m.mana >= 1 && m.spells?.length) {
    const injuredAlly = aliveModels(state, m.side)
      .filter(a => a.wounds > 0 && baseDistance(m, a) <= 10)
      .sort((a, b) => (b.profile.cost || 0) - (a.profile.cost || 0))[0];
    if (injuredAlly && m.spells.includes('Guarigione Minore') && m.mana >= 2
        && sampleChoice(sigmoid(w.aHealAlly * 1.8), rng, brain.exploration)) {
      const r = castSpell(state, m, 'Guarigione Minore', injuredAlly, cOpts);
      if (r.ok) { castAny = true; recordEvent(trace, { aHealAlly: 0.7 }, r.success ? 0.12 : -0.05); }
    }
    if (!castAny && m.spells.includes('Galvanizzazione Mistica') && m.mana >= 2
        && sampleChoice(sigmoid(w.aBuffAlly * 1.6), rng, brain.exploration)) {
      const fighter = aliveModels(state, m.side).find(a => a.uid !== m.uid && baseDistance(m, a) <= 15);
      if (fighter) {
        const r = castSpell(state, m, 'Galvanizzazione Mistica', fighter, cOpts);
        if (r.ok) { castAny = true; recordEvent(trace, { aBuffAlly: 0.6 }, r.success ? 0.08 : -0.04); }
      }
    }
    if (!castAny && m.spells.includes('Freccia di Mana')) {
      const shootable = enemies.filter(e => baseDistance(m, e) <= 20 && lineOfSight(m, e, aliveModels(state), state.terrain).state !== 'none');
      const target = chooseLearningTarget(state, m, shootable, brain, trace);
      if (target) {
        const sp = findSpell('Freccia di Mana');
        const spDiff = sp ? resolveDifficulty(sp, m, target) : 7;
        const spendExtra = m.mana >= 3 && spDiff >= 8 && sampleChoice(sigmoid(w.aMagicMastery * 1.5), rng, brain.exploration);
        const mastery = spendExtra ? Math.min(2, m.mana - 1) : 0;
        const r = castSpell(state, m, 'Freccia di Mana', target, { ...cOpts, mastery });
        if (r.ok) {
          castAny = true;
          const hint = r.success && r.effect?.wr?.wounds ? r.effect.wr.wounds * 0.15 : -0.05;
          recordEvent(trace, { aMagicMastery: spendExtra ? 0.7 : -0.4 }, hint);
        }
      }
    }
  }

  if (m.isBeliever && !m.routed && (m.ft ?? 0) >= 1 && m.miracles?.length) {
    const routedAlly = aliveModels(state, m.side).find(a => a.routed && baseDistance(m, a) <= 15);
    if (routedAlly && m.miracles.includes("Aura d'Ardimento")) {
      const r = invokeMiracle(state, m, "Aura d'Ardimento", m, cOpts);
      if (r.ok && r.success) recordEvent(trace, { aHealAlly: 0.6 }, 0.15);
    }
  }

  if (!isFree(m, state)) {
    if (m.profile.ranged || isPureMage(m) || m.wounds >= m.profile.wounds - 1) {
      performDisengage(state, m, 'ini');
    }
    return;
  }

  if (m.profile.ranged && m.profile.tir != null) {
    const shootable = enemies.filter(e =>
      baseDistance(m, e) <= m.profile.ranged.range[2]
      && lineOfSight(m, e, aliveModels(state), state.terrain).state !== 'none');
    if (shootable.length) {
      const tgt = chooseLearningTarget(state, m, shootable, brain, trace);
      const useTox = Boolean(m.hasToxicToken) && !tgt.abilities?.nonDead && !tgt.abilities?.construct
        && sampleChoice(sigmoid(w.aToxic * 1.8), rng, brain.exploration);
      const r = performShoot(state, m, tgt.uid, { useToxic: useTox });
      if (r.ok) {
        const hint = r.hit ? (r.wound?.wounds || 0) * 0.15 + (!tgt.alive ? 0.3 : 0) : -0.03;
        if (useTox) recordEvent(trace, { aToxic: 0.6 }, hint);
        return;
      }
    }
  }

  if (m.abilities?.flight && (m.altitude || 0) === 0 && !m.changedAltitudeThisTurn
      && baseDistance(m, primary) > effectiveStat(m, 'mov') * 2
      && sampleChoice(sigmoid(w.aFlyTakeoff * 1.6), rng, brain.exploration)) {
    if (changeAltitude(state, m, 1).ok) recordEvent(trace, { aFlyTakeoff: 0.6 }, 0.04);
  }

  if (!(castAny && isPureMage(m))) {
    const mov = (m.altitude ? (m.profile.airMov ?? effectiveStat(m, 'mov') * 2) : effectiveStat(m, 'mov')) * 2;
    const reach = enemies.filter(e => baseDistance(m, e) <= mov && Math.abs((m.altitude || 0) - (e.altitude || 0)) <= 1);
    if (reach.length) {
      const t = chooseLearningTarget(state, m, reach, brain, trace);
      const canCharge = lineOfSight(m, t, aliveModels(state), state.terrain).state !== 'none';
      const r = performExclusive(state, m, canCharge ? 'caricare' : 'ingaggiare', { target: t.uid });
      if (r.ok) return;
    }
  }

  let dest = { x: primary.x, y: primary.y };
  if (state.objectives?.length && sampleChoice(sigmoid(w.aObjective * 1.8), rng, brain.exploration)) {
    const obj = state.objectives.slice().sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y))[0];
    if (obj && Math.hypot(obj.x - m.x, obj.y - m.y) <= effectiveMoveDist(m, 2) + 4) {
      dest = { x: obj.x, y: obj.y };
      recordEvent(trace, { aObjective: 0.7 }, 0.05);
    }
  }
  if (castAny && isPureMage(m)) { performMarch(state, m, dest); return; }
  const r = performExclusive(state, m, 'correre', { dest });
  if (!r.ok || r.traveled < 0.5) performMarch(state, m, dest);
}

function applyLearningAllocation(st, combat, brain, aiSide, trace, alloc) {
  const w = brain.weights;
  const rng = st.rng || Math.random;
  const models = [combat.single, ...combat.opponents]
    .map(u => st.models.find(x => x.uid === u))
    .filter(m => m && m.alive && m.side === aiSide);
  for (const m of models) {
    const baseDice = combatDiceCount(combat, m);
    const furious = Boolean(m.abilities?.furious && !m.routed && !m.disengageFailed
      && sampleChoice(sigmoid(w.cFurious * 1.6), rng, brain.exploration));
    const flurry = (m.abilities?.flurry && !m.routed && sampleChoice(sigmoid(w.cFlurry * 1.6), rng, brain.exploration)) ? 1 : 0;
    const dice = baseDice + (furious ? 1 : 0) + flurry;
    const reserveDie = Boolean(m.abilities?.swordsman && !furious);
    const atkFrac = sigmoid(w.cAttackBias * 1.8);
    let attack = m.disengageFailed ? 0 : furious ? dice : Math.round((dice - (reserveDie ? 1 : 0)) * atkFrac);
    if (m.routed) attack = Math.min(attack, Math.floor((dice - (reserveDie ? 1 : 0)) / 2));
    const defense = Math.max(0, dice - attack - (reserveDie ? 1 : 0));
    alloc[m.uid] = { attack, defense, furious, flurry, reserveDie };
    recordEvent(trace, {
      cAttackBias: atkFrac - 0.5,
      cFurious: furious ? 0.5 : -0.3,
      cFlurry: flurry ? 0.5 : -0.2,
    });
  }
  return alloc;
}

export function learningCombatOptions(state, brain, aiSide, trace) {
  const w = brain.weights;
  const rng = state.rng || Math.random;
  const std = botCombatOptions(state);

  return {
    chooseAllocation(st, combat) {
      const alloc = std.chooseAllocation(st, combat);
      return applyLearningAllocation(st, combat, brain, aiSide, trace, alloc);
    },

    useMasterStrike(attacker, target) {
      if (attacker.side !== aiSide) return std.useMasterStrike(attacker, target);
      const want = sampleChoice(sigmoid(w.cMasterStrike * 1.6 + (effectiveStat(target, 'res') - effectiveStat(attacker, 'for')) * 0.4), rng, brain.exploration);
      recordEvent(trace, { cMasterStrike: want ? 0.5 : -0.4 });
      return want;
    },

    useFeint(attacker, target) {
      if (attacker.side !== aiSide) return std.useFeint(attacker, target);
      const want = target.defenseDice >= 2 && sampleChoice(sigmoid(w.cFeint * 1.6), rng, brain.exploration);
      recordEvent(trace, { cFeint: want ? 0.5 : -0.3 });
      return want;
    },

    useToxic(attacker, target) {
      if (attacker.side !== aiSide) return std.useToxic(attacker, target);
      if (target.abilities?.nonDead || target.abilities?.construct) return false;
      const want = sampleChoice(sigmoid(w.aToxic * 1.6), rng, brain.exploration);
      recordEvent(trace, { aToxic: want ? 0.5 : -0.3 });
      return want;
    },

    chooseDefense(st, attacker, target) {
      if (target.side !== aiSide) return std.chooseDefense(st, attacker, target);
      if (target.defenseDice <= 0 && !target.swordsmanReserve) return { dice: 0, sustained: false };
      const sustOk = target.defenseDice >= target.attackDice && !target.sustainedDefense;
      const sustained = sustOk && sampleChoice(sigmoid(w.cSustained * 1.6), rng, brain.exploration);
      if (sustOk) recordEvent(trace, { cSustained: sustained ? 0.5 : -0.4 });
      const lethal = (target.profile.wounds - target.wounds) <= 2;
      return {
        dice: Math.min(target.defenseDice, lethal ? 2 : 1),
        sustained,
        useSwordsmanDef: Boolean(target.swordsmanReserve && lethal),
      };
    },
  };
}

// Opzioni di combattimento quando entrambi i lati sono guidati da un cervello che apprende
export function dualLearningCombatOptions(state, brains, traces = []) {
  const opts = [
    learningCombatOptions(state, brains[0], 0, traces?.[0] || null),
    learningCombatOptions(state, brains[1], 1, traces?.[1] || null),
  ];
  const std = botCombatOptions(state);

  return {
    chooseAllocation(st, combat) {
      const alloc = std.chooseAllocation(st, combat);
      applyLearningAllocation(st, combat, brains[0], 0, traces?.[0] || null, alloc);
      applyLearningAllocation(st, combat, brains[1], 1, traces?.[1] || null, alloc);
      return alloc;
    },
    useMasterStrike(attacker, target) {
      return opts[attacker.side].useMasterStrike(attacker, target);
    },
    useFeint(attacker, target) {
      return opts[attacker.side].useFeint(attacker, target);
    },
    useToxic(attacker, target) {
      return opts[attacker.side].useToxic(attacker, target);
    },
    chooseDefense(st, attacker, target) {
      return opts[target.side].chooseDefense(st, attacker, target);
    },
  };
}

// Accetta un singolo cervello (vs bot standard) oppure una coppia [brainA, brainB] (IA vs IA)
export function learningStep(state, brainOrBrains, aiSide, traceOrTraces, memory = {}) {
  if (!state || state.phase === 'ended') return false;
  const dual = Array.isArray(brainOrBrains);
  const brains = dual ? brainOrBrains : null;
  const traces = dual ? traceOrTraces : null;
  const brainFor = side => dual ? brains[side] : (side === aiSide ? brainOrBrains : null);
  const traceFor = side => dual ? (traces?.[side] || null) : (side === aiSide ? traceOrTraces : null);
  const cOptsFor = side => dual
    ? dualLearningCombatOptions(state, brains, traces)
    : learningCombatOptions(state, brainOrBrains, aiSide, traceOrTraces);

  if (state.phase === 'deploy') {
    beginMatch(state);
  } else if (state.phase === 'strategic') {
    beginActivation(state, state.tacticalWinner);
    memory.acted = new Set();
  } else if (state.phase === 'activation') {
    const side = state.activeSide;
    const brain = brainFor(side);
    const trace = traceFor(side);
    const rng = state.rng || Math.random;

    if (!state.declaration) {
      if (cardRemaining(state, side) === 0) {
        endActivation(state, cOptsFor(side));
      } else if (brain) {
        const w = brain.weights;
        if (canPass(state, side) && sampleChoice(sigmoid(w.aPass * 1.8), rng, brain.exploration)) {
          recordEvent(trace, { aPass: 0.6 }, 0.05);
          passDeclaration(state, side);
          return state.phase !== 'ended';
        }
        if (state.reserve[side].length === 0 && state.deck[side].length > 0
            && state.reserveUsed[side] < state.reserveLimit[side]
            && sampleChoice(sigmoid(w.aReserve * 1.6), rng, brain.exploration)) {
          reserveTop(state, side);
          recordEvent(trace, { aReserve: 0.6 });
        }
        const incRes = state.reserve[side].length > 0 && state.deck[side].length > 0
          && sampleChoice(sigmoid(w.aIncludeReserve * 1.5), rng, brain.exploration);
        if (incRes) recordEvent(trace, { aIncludeReserve: 0.5 });
        const r = state.deck[side].length
          ? playDeclaration(state, side, { includeReserve: incRes })
          : playDeclaration(state, side, { reserveOnly: true });
        if (!r.ok) endActivation(state, cOptsFor(side));
      } else {
        // Avversario sparring controllato da bot standard
        botStep(state, memory);
      }
    } else if (state.declaration.side === side && brain) {
      const models = state.declaration.cardIds.flatMap(id => cardModels(state, id));
      const todo = models.find(m => !(memory.acted?.has(m.uid)));
      if (todo) {
        learningActModel(state, todo, brain, trace);
        memory.acted?.add(todo.uid);
      } else {
        memory.acted?.clear();
        finishDeclaration(state);
        if (cardRemaining(state, 0) === 0 && cardRemaining(state, 1) === 0) {
          endActivation(state, cOptsFor(side));
        }
      }
    } else {
      botStep(state, memory);
    }
  } else if (state.phase === 'combat') {
    endCombat(state);
  } else if (state.phase === 'mystic') {
    endMystic(state);
  }
  return state.phase !== 'ended';
}

// Aggiorna i pesi del cervello al termine di una partita
export function learnFromMatch(brain, trace, state, aiSide = 1, opponentRating = 1100) {
  const won = state.winner === aiSide;
  const lost = state.winner === (1 - aiSide);
  const vp = computeScenarioVP(state);
  const vpDiff = vp[aiSide] - vp[1 - aiSide];
  const outcome = won ? 1 : lost ? -1 : 0;
  const shapedOutcome = 0.7 * outcome + 0.3 * Math.tanh(vpDiff / 75);

  brain.games++;
  if (won) brain.wins++;
  else if (lost) brain.losses++;
  else brain.draws++;

  // Aggiorna rating Elo
  const expected = 1 / (1 + Math.pow(10, (opponentRating - brain.rating) / 400));
  const actual = won ? 1 : lost ? 0 : 0.5;
  brain.rating = Math.round(brain.rating + 28 * (actual - expected));

  // Calcola gradiente accumulato sui pesi dalle scelte registrate
  const grads = {};
  const counts = {};
  for (const ev of (trace?.events || [])) {
    const credit = shapedOutcome + (ev.rewardHint || 0);
    for (const [k, val] of Object.entries(ev.features || {})) {
      if (!val) continue;
      grads[k] = (grads[k] || 0) + val * credit;
      counts[k] = (counts[k] || 0) + 1;
    }
  }

  const delta = {};
  const lr = brain.lr * Math.max(0.45, 1 - brain.games / 250);
  for (const k of Object.keys(brain.weights)) {
    const g = counts[k] ? grads[k] / Math.sqrt(counts[k]) : 0;
    const reg = -0.01 * brain.weights[k]; // leggero decay verso prior equilibrato
    const m = 0.6 * (brain.momentum[k] || 0) + lr * (g + reg);
    brain.momentum[k] = m;
    const prev = brain.weights[k];
    brain.weights[k] = clamp(prev + m);
    if (Math.abs(brain.weights[k] - prev) > 0.002) {
      delta[k] = Number((brain.weights[k] - prev).toFixed(4));
    }
  }

  // Riduce gradualmente l'esplorazione man mano che accumula esperienza
  brain.exploration = Math.max(0.04, 0.18 * Math.exp(-brain.games / 65));
  brain.lastDelta = delta;
  brain.history.push({ game: brain.games, won, vpDiff, rating: brain.rating });
  if (brain.history.length > 20) brain.history.shift();
  return { won, vpDiff, rating: brain.rating, delta };
}

// Addestramento rapido in batch contro avversario IA (ritorna riepilogo)
export function trainBrain(brain, {
  games = 10,
  presets,
  units,
  opponentDiff = 'normale',
  terrain = 'rovine',
  scenario = 'annientamento',
  seedBase = Date.now() % 100000,
} = {}) {
  const oppRating = { facile: 800, normale: 1050, difficile: 1250, impossibile: 1450 }[opponentDiff] || 1050;
  let wins = 0;
  for (let i = 0; i < games; i++) {
    const preset = presets[i % presets.length];
    const aiSide = i % 2; // alterna schieramento A / B
    const st = createGame({
      armies: preset.armies,
      units,
      terrain,
      scenario,
      aiDifficulty: [opponentDiff, opponentDiff],
      seed: seedBase + i * 97,
    });
    const trace = createTrace(aiSide);
    const memory = { acted: new Set() };
    let steps = 0;
    while (learningStep(st, brain, aiSide, trace, memory) && steps++ < 5000) { /* simula */ }
    const res = learnFromMatch(brain, trace, st, aiSide, oppRating);
    if (res.won) wins++;
  }
  return { games, wins, winRate: Math.round((wins / games) * 100), rating: brain.rating, totalGames: brain.games };
}
