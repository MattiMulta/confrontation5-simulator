// Bot multi-difficoltà (Facile, Normale, Difficile, Impossibile) per partite vs IA e automatiche
import { aliveModels, cardModels, cardRemaining, cardOf } from './state.js';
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
import { combatDiceCount, defaultAllocation } from './combat.js';

export const DIFFICULTIES = Object.freeze(['facile', 'normale', 'difficile', 'impossibile']);
export const DIFFICULTY_LABELS = Object.freeze({
  facile: 'Facile',
  normale: 'Normale',
  difficile: 'Difficile',
  impossibile: 'Impossibile',
});

export function difficultyOf(state, side) {
  return state.aiDifficulty?.[side] || state.difficulty || 'normale';
}

function chooseTarget(state, m, candidates, diff) {
  if (!candidates.length) return null;
  if (diff === 'facile') {
    return candidates.slice().sort((a, b) => baseDistance(m, a) - baseDistance(m, b))[0];
  }
  if (diff === 'normale') {
    return candidates.slice().sort((a, b) => {
      const wa = (a.profile.wounds - a.wounds) * 3 + (a.profile.cost || 0) / 15;
      const wb = (b.profile.wounds - b.wounds) * 3 + (b.profile.cost || 0) / 15;
      return (baseDistance(m, b) * 0.2 - wb) - (baseDistance(m, a) * 0.2 - wa);
    })[0];
  }
  // Difficile / Impossibile: scoring tattico completo
  const genUid = state.generalUid?.[1 - m.side];
  const score = (e) => {
    const d = baseDistance(m, e);
    const woundsLeft = Math.max(1, e.profile.wounds - e.wounds);
    let s = (e.profile.cost || 15) / 10 - d * 0.28 + (4 - Math.min(4, woundsLeft)) * 2.5;
    if (e.uid === genUid && (state.scenarioId === 'generale' || state.scenarioId === 'scontro')) s += 8;
    if (e.isMage && e.mana > 0) s += diff === 'impossibile' ? 5 : 2.5;
    if (e.isBeliever && (e.ft ?? 0) > 0) s += diff === 'impossibile' ? 4 : 2;
    if (!e.hasActivated) s += 2;
    if (e.routed) s += 1.5;
    if (e.res <= effectiveStat(m, 'for')) s += 1.5;
    // Focus fire in Impossibile su bersagli già feriti o già ingaggiati (penalità di carica)
    if (diff === 'impossibile' && e.wounds > 0) s += 4;
    if (diff === 'impossibile' && !isFree(e, state)) s += 2.5;
    return s;
  };
  return candidates.slice().sort((a, b) => score(b) - score(a))[0];
}

function nearestObjectiveMove(state, m) {
  if (!state.objectives?.length) return null;
  const openObjs = state.objectives.filter(obj => {
    let myP = 0, oppP = 0;
    for (const x of aliveModels(state)) {
      if (Math.hypot(x.x - obj.x, x.y - obj.y) <= obj.r) {
        if (x.side === m.side) myP += x.profile.puissance || 1;
        else oppP += x.profile.puissance || 1;
      }
    }
    return myP <= oppP;
  });
  const pool = openObjs.length ? openObjs : state.objectives;
  return pool.slice().sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y))[0];
}

function counterOptsFor(state, casterSide, diff) {
  const oppDiff = difficultyOf(state, 1 - casterSide);
  if (oppDiff === 'facile') return { counterMode: 'none', censorMode: 'none' };
  if (oppDiff === 'normale') return { counterMode: 'auto', censorMode: 'auto' };
  if (oppDiff === 'difficile') return { counterMode: 'auto', censorMode: 'auto' };
  return { counterMode: 'auto', censorMode: 'auto', censorFt: 2 };
}

export function botActModel(state, m, diffOverride = null) {
  if (!m.alive) return;
  const diff = diffOverride || difficultyOf(state, m.side);
  const enemies = aliveModels(state, 1 - m.side);
  if (!enemies.length) return;
  const primary = chooseTarget(state, m, enemies, diff);

  // Preparazione abilità (solo Normale+)
  if (diff !== 'facile') {
    if (m.mutagenDie) {
      rollMutagen(state, m);
      while ((m.mutagenPool || 0) > 0 && spendMutagen(state, m, 'att').ok) { /* boost ATT */ }
      while ((m.mutagenPool || 0) > 0 && spendMutagen(state, m, 'for').ok) { /* boost FOR */ }
      if (diff === 'difficile' || diff === 'impossibile') {
        while ((m.mutagenPool || 0) > 0 && spendMutagen(state, m, 'dif').ok) { /* boost DIF */ }
      }
    }
    if ((diff === 'difficile' || diff === 'impossibile') && (m.concentrationPool || 0) > 0) {
      const targetStat = m.wounds > 0 ? 'dif' : 'att';
      while ((m.concentrationPool || 0) > 0 && spendConcentration(state, m, targetStat).ok) { /* boost */ }
    }
    if (m.abilities?.resolute && !m.resoluteUsed) {
      if (diff === 'normale' || diff === 'difficile' || diff === 'impossibile') activateResolute(state, m);
    }
  }

  // Magia
  let castAny = false;
  if (m.isMage && !m.routed && m.mana >= 1 && m.spells?.length) {
    const cOpts = counterOptsFor(state, m.side, diff);
    const mastery = diff === 'impossibile' ? Math.min(2, Math.max(0, m.mana - 3))
      : diff === 'difficile' ? (m.mana >= 4 ? 1 : 0) : 0;

    if (diff !== 'facile') {
      const injuredAlly = aliveModels(state, m.side)
        .filter(a => a.wounds > 0 && baseDistance(m, a) <= 10)
        .sort((a, b) => (b.profile.cost || 0) - (a.profile.cost || 0))[0];
      if (injuredAlly && m.spells.includes('Guarigione Minore') && m.mana >= 2) {
        if (castSpell(state, m, 'Guarigione Minore', injuredAlly, { ...cOpts, mastery: diff === 'impossibile' ? Math.min(1, mastery) : 0 }).ok) castAny = true;
      }
      if (!castAny && (diff === 'difficile' || diff === 'impossibile') && m.spells.includes('Galvanizzazione Mistica') && m.mana >= 3) {
        const fighter = aliveModels(state, m.side)
          .filter(a => a.uid !== m.uid && baseDistance(m, a) <= 15 && !isFree(a, state))
          .sort((a, b) => (b.profile.cost || 0) - (a.profile.cost || 0))[0];
        if (fighter && castSpell(state, m, 'Galvanizzazione Mistica', fighter, { ...cOpts, mastery }).ok) castAny = true;
      }
    }
    if (!castAny && m.spells.includes('Freccia di Mana')) {
      const shootable = enemies.filter(e => baseDistance(m, e) <= 20 && lineOfSight(m, e, aliveModels(state), state.terrain).state !== 'none');
      const target = chooseTarget(state, m, shootable, diff);
      if (target) {
        const sp = findSpell('Freccia di Mana');
        const spDiff = sp ? resolveDifficulty(sp, m, target) : 7;
        const extra = (diff === 'impossibile' && spDiff >= 8 && m.mana >= 3) ? Math.min(2, m.mana - 1)
          : (diff === 'difficile' && spDiff >= 8 && m.mana >= 2) ? 1 : 0;
        if (castSpell(state, m, 'Freccia di Mana', target, { ...cOpts, mastery: extra }).ok) castAny = true;
      }
    }
  }

  // Miracoli
  if (diff !== 'facile' && m.isBeliever && !m.routed && (m.ft ?? 0) >= 1 && m.miracles?.length) {
    const cOpts = counterOptsFor(state, m.side, diff);
    const routedAlly = aliveModels(state, m.side).find(a => a.routed && baseDistance(m, a) <= 15);
    if (routedAlly && m.miracles.includes("Aura d'Ardimento")) {
      invokeMiracle(state, m, "Aura d'Ardimento", m, cOpts);
    } else if (diff === 'impossibile' && m.miracles.includes('Abnegazione') && (m.ft ?? 0) >= 2) {
      const charger = aliveModels(state, m.side).find(a => a.uid !== m.uid && !a.routed && baseDistance(m, a) <= 15 && !isFree(a, state));
      if (charger) invokeMiracle(state, m, 'Abnegazione', charger, { ...cOpts, reinforce: (m.ft ?? 0) >= 3 ? 1 : 0 });
    }
  }

  // Disingaggio se in mischia (Difficile/Impossibile: disingaggia solo se conviene o è tiratore/mago puro)
  if (!isFree(m, state)) {
    const shouldDisengage = diff === 'facile' || diff === 'normale'
      || Boolean(m.profile.ranged || isPureMage(m))
      || (m.wounds >= m.profile.wounds - 1);
    if (shouldDisengage) performDisengage(state, m, 'ini');
    return;
  }

  // Tiro
  if (m.profile.ranged && m.profile.tir != null) {
    const shootable = enemies.filter(e => {
      const d = baseDistance(m, e);
      return d <= m.profile.ranged.range[2]
        && lineOfSight(m, e, aliveModels(state), state.terrain).state !== 'none';
    });
    if (shootable.length) {
      const tgt = chooseTarget(state, m, shootable, diff);
      const useTox = diff !== 'facile' && Boolean(m.hasToxicToken) && (!tgt.abilities?.nonDead && !tgt.abilities?.construct);
      performShoot(state, m, tgt.uid, { useToxic: useTox });
      return;
    }
  }

  // Volo (Normale+)
  if (diff !== 'facile' && m.abilities?.flight && (m.altitude || 0) === 0 && !m.changedAltitudeThisTurn
      && baseDistance(m, primary) > effectiveStat(m, 'mov') * 2) {
    changeAltitude(state, m, 1);
  }

  // Carica / Ingaggio
  if (!(castAny && isPureMage(m))) {
    const mov = (m.altitude ? (m.profile.airMov ?? effectiveStat(m, 'mov') * 2) : effectiveStat(m, 'mov')) * 2;
    const reach = enemies.filter(e => baseDistance(m, e) <= mov && Math.abs((m.altitude || 0) - (e.altitude || 0)) <= 1);
    if (reach.length) {
      const t = chooseTarget(state, m, reach, diff);
      const canCharge = lineOfSight(m, t, aliveModels(state), state.terrain).state !== 'none';
      const r = performExclusive(state, m, canCharge ? 'caricare' : 'ingaggiare', { target: t.uid });
      if (r.ok) return;
    }
  }

  // Movimento verso obiettivi (Difficile / Impossibile) o verso nemico primario
  let dest = { x: primary.x, y: primary.y };
  if ((diff === 'difficile' || diff === 'impossibile') && state.scenarioId === 'obiettivi') {
    const obj = nearestObjectiveMove(state, m);
    if (obj && Math.hypot(obj.x - m.x, obj.y - m.y) <= effectiveMoveDist(m, 2) + 4 && baseDistance(m, primary) > 14) {
      dest = { x: obj.x, y: obj.y };
    }
  }
  if (castAny && isPureMage(m)) { performMarch(state, m, dest); return; }
  const r = performExclusive(state, m, 'correre', { dest });
  if (!r.ok || r.traveled < 0.5) performMarch(state, m, dest);
}

// Opzioni di combattimento in base alla difficoltà
export function botCombatOptions(state, sideOverride = null) {
  const diffFor = (side) => sideOverride || difficultyOf(state, side);

  return {
    chooseAllocation(st, combat) {
      const alloc = {};
      const models = [combat.single, ...combat.opponents]
        .map(u => st.models.find(x => x.uid === u))
        .filter(m => m && m.alive);

      for (const m of models) {
        const d = diffFor(m.side);
        const oppCount = combat.single === m.uid ? combat.opponents.length : 1;
        const baseDice = combatDiceCount(combat, m);
        if (d === 'facile') {
          const atk = m.disengageFailed ? 0 : Math.floor(baseDice / 2);
          alloc[m.uid] = { attack: atk, defense: baseDice - atk, furious: false, flurry: 0, reserveDie: false };
          continue;
        }
        if (d === 'normale') {
          Object.assign(alloc, { [m.uid]: defaultAllocation(st, combat)[m.uid] });
          continue;
        }
        // Difficile / Impossibile
        const opps = models.filter(o => o.side !== m.side);
        const mainOpp = opps[0];
        const att = effectiveStat(m, 'att'), dif = effectiveStat(m, 'dif');
        const oppAtt = mainOpp ? effectiveStat(mainOpp, 'att') : 4;
        const oppDif = mainOpp ? effectiveStat(mainOpp, 'dif') : 4;
        const oppWoundsLeft = mainOpp ? (mainOpp.profile.wounds - mainOpp.wounds) : 4;
        const myWoundsLeft = m.profile.wounds - m.wounds;
        const isOutnumbered = combat.single === m.uid && oppCount > 1;

        let dice = baseDice;
        let furious = false;
        let flurry = 0;
        let reserveDie = Boolean(m.abilities?.swordsman && d === 'impossibile');

        const canDominate = (att - oppDif >= 1) || oppWoundsLeft <= 2 || !isOutnumbered;
        if (m.abilities?.furious && !m.routed && !m.disengageFailed && (canDominate || d === 'impossibile' && myWoundsLeft >= 3)) {
          dice += 1;
          furious = true;
          reserveDie = false;
        }
        if (d === 'impossibile' && m.abilities?.flurry && att - oppDif >= 2 && dif - oppAtt >= 1) {
          flurry = 1;
          dice += 1;
        }

        let attack;
        if (m.disengageFailed) {
          attack = 0;
        } else if (furious) {
          attack = dice;
        } else if (isOutnumbered || oppAtt - dif >= 2 || myWoundsLeft === 1) {
          attack = Math.max(0, Math.floor(dice / 2) - (reserveDie ? 1 : 0));
        } else if (d === 'impossibile' && (oppWoundsLeft <= 1 || att - oppDif >= 2)) {
          attack = dice - (reserveDie ? 1 : 0);
        } else {
          attack = Math.max(1, Math.ceil(dice * 0.65) - (reserveDie ? 1 : 0));
        }
        if (m.routed) attack = Math.min(attack, Math.floor((dice - (reserveDie ? 1 : 0)) / 2));
        const defense = Math.max(0, dice - attack - (reserveDie ? 1 : 0));
        alloc[m.uid] = { attack, defense, furious, flurry, reserveDie };
      }
      return alloc;
    },

    useMasterStrike(attacker, target) {
      const d = diffFor(attacker.side);
      if (d === 'facile') return false;
      if (d === 'impossibile') return (target.profile.wounds - target.wounds) >= 2 || effectiveStat(target, 'res') >= effectiveStat(attacker, 'for');
      return effectiveStat(target, 'res') >= effectiveStat(attacker, 'for');
    },

    useFeint(attacker, target) {
      const d = diffFor(attacker.side);
      if (d !== 'impossibile') return false;
      return target.defenseDice >= 2 && effectiveStat(target, 'res') > effectiveStat(attacker, 'for');
    },

    useToxic(attacker, target) {
      const d = diffFor(attacker.side);
      if (d === 'facile') return false;
      if (target.abilities?.nonDead || target.abilities?.construct) return false;
      if (d === 'impossibile') return (target.profile.wounds - target.wounds) >= 2;
      return true;
    },

    chooseDefense(st, attacker, target) {
      const d = diffFor(target.side);
      if (target.defenseDice <= 0 && !target.swordsmanReserve) return { dice: 0, sustained: false };
      if (d === 'facile') return { dice: Math.min(target.defenseDice, 1), sustained: false };
      if (d === 'normale') return { dice: Math.min(target.defenseDice, 2), sustained: false };

      const sustainedOk = target.defenseDice >= target.attackDice && !target.sustainedDefense;
      const lethalThreat = (target.profile.wounds - target.wounds) <= 2 || effectiveStat(attacker, 'for') >= effectiveStat(target, 'res');
      if (d === 'impossibile' && target.swordsmanReserve && lethalThreat) {
        return { dice: Math.min(target.defenseDice, 1), sustained: false, useSwordsmanDef: true };
      }
      const useSustained = sustainedOk && (d === 'impossibile' ? lethalThreat : target.defenseDice >= 2);
      const dice = Math.min(target.defenseDice, lethalThreat ? 2 : 1);
      return { dice, sustained: useSustained };
    },
  };
}

function shouldBotPass(state, side, diff) {
  if (!canPass(state, side)) return false;
  if (diff === 'facile') return false;
  if (diff === 'normale') return true;
  // Difficile / Impossibile: usa Autorità per bloccare passo avversario se utile, altrimenti passa
  if ((state.authority?.[side] || 0) > 0 && cardRemaining(state, 1 - side) > 1 && diff === 'impossibile') {
    spendAuthority(state, side, 'blockPass');
  }
  return true;
}

function shouldBotReserve(state, side, diff) {
  if (state.reserve[side].length > 0 || state.deck[side].length === 0) return false;
  if (state.reserveUsed[side] >= state.reserveLimit[side]) return false;
  if (diff === 'facile') return false;
  if (diff === 'normale') return state.rng() < 0.25;
  const topId = state.deck[side][0];
  const models = cardModels(state, topId);
  const hasThreatInRange = models.some(m => aliveModels(state, 1 - side).some(e => baseDistance(m, e) <= effectiveStat(m, 'mov') * 2));
  if (diff === 'difficile') return !hasThreatInRange && state.rng() < 0.65;
  // Impossibile: mette in riserva se nessun nemico è già a portata per reagire dopo
  return !hasThreatInRange;
}

// Un singolo passo logico: restituisce true se la partita è ancora in corso
export function botStep(state, memory = {}) {
  if (!state || state.phase === 'ended') return false;
  if (state.phase === 'deploy') {
    beginMatch(state);
  } else if (state.phase === 'strategic') {
    beginActivation(state, state.tacticalWinner);
    memory.acted = new Set();
  } else if (state.phase === 'activation') {
    const side = state.activeSide;
    const diff = difficultyOf(state, side);
    if (!state.declaration) {
      if (cardRemaining(state, side) === 0) {
        endActivation(state, botCombatOptions(state));
      } else if (shouldBotPass(state, side, diff)) {
        passDeclaration(state, side);
      } else {
        if (shouldBotReserve(state, side, diff)) reserveTop(state, side);
        const includeReserve = (diff === 'difficile' || diff === 'impossibile')
          && state.reserve[side].length > 0 && state.deck[side].length > 0 && state.deck[side].length <= 2;
        const r = state.deck[side].length
          ? playDeclaration(state, side, { includeReserve })
          : playDeclaration(state, side, { reserveOnly: true });
        if (!r.ok) endActivation(state, botCombatOptions(state));
      }
    } else {
      const models = state.declaration.cardIds.flatMap(id => cardModels(state, id));
      const todo = models.find(m => !(memory.acted?.has(m.uid)));
      if (todo) {
        botActModel(state, todo, diff);
        memory.acted?.add(todo.uid);
      } else {
        memory.acted?.clear();
        finishDeclaration(state);
        if (cardRemaining(state, 0) === 0 && cardRemaining(state, 1) === 0) {
          endActivation(state, botCombatOptions(state));
        }
      }
    }
  } else if (state.phase === 'combat') {
    endCombat(state);
  } else if (state.phase === 'mystic') {
    endMystic(state);
  }
  return state.phase !== 'ended';
}

export function runAutoMatch(state, { maxSteps = 6000 } = {}) {
  const memory = { acted: new Set() };
  let steps = 0;
  while (botStep(state, memory) && steps++ < maxSteps) { /* simula */ }
  return state;
}
