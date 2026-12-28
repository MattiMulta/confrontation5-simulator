import { createModel, mulberry32, log, aliveModels } from './state.js';
import { effectiveStat, effectiveMoveDist } from './rules.js';
import { baseDistance, inContact, moveToward, setFacing } from './geometry.js';
import { d6 } from './dice.js';
import { performShoot, performExclusive } from './actions.js';
import { resolveCombat, combatDiceCount } from './combat.js';

export class DuelPolicy {
  constructor(saved = null) {
    this.q = new Map(saved?.q || []);
    this.eps = saved?.eps ?? 0.25;
    this.history = [];
  }

  stateKey(m, opp, charged) {
    const hpM = Math.max(0, (m.profile.wounds || 4) - m.wounds);
    const hpO = Math.max(0, (opp.profile.wounds || 4) - opp.wounds);
    return `${hpM}|${hpO}|${charged ? 1 : 0}`;
  }

  chooseAllocation(m, opp, dice, charged, rng = Math.random) {
    const key = this.stateKey(m, opp, charged);
    let row = this.q.get(key);
    const actions = [];
    for (let a = 0; a <= dice; a++) actions.push({ attack: a, defense: dice - a, furious: false });
    if (m.abilities?.furious && !m.routed) actions.push({ attack: dice + 1, defense: 0, furious: true });

    if (!row) {
      row = {};
      for (const act of actions) {
        const ak = `${act.attack}:${act.furious ? 1 : 0}`;
        row[ak] = [1, 0];
      }
      this.q.set(key, row);
    }

    let picked;
    if (rng() < this.eps) {
      picked = actions[Math.floor(rng() * actions.length)];
    } else {
      let bestVal = -Infinity;
      picked = actions[0];
      for (const act of actions) {
        const ak = `${act.attack}:${act.furious ? 1 : 0}`;
        const val = row[ak]?.[1] ?? 0;
        if (val > bestVal) { bestVal = val; picked = act; }
      }
    }
    const ak = `${picked.attack}:${picked.furious ? 1 : 0}`;
    this.history.push({ key, ak });
    return { ...picked, flurry: 0, reserveDie: false };
  }

  learn(reward) {
    for (const h of this.history) {
      const row = this.q.get(h.key);
      if (!row || !row[h.ak]) continue;
      row[h.ak][0] += 1;
      const alpha = Math.max(0.03, 1 / row[h.ak][0]);
      row[h.ak][1] += alpha * (reward - row[h.ak][1]);
    }
    this.history = [];
  }

  clone() {
    return new DuelPolicy({ q: [...this.q.entries()].map(([k, v]) => [k, { ...v }]), eps: this.eps });
  }
}

export function createDuelState({
  profileA,
  profileB,
  artifactsA = [],
  artifactsB = [],
  distance = 0,
  firstCharge = 'none',
  seed = null,
}) {
  const rng = seed !== null ? mulberry32(seed) : Math.random;
  const halfGap = distance > 0 ? distance / 2 : ((profileA.base === 'Creatura Grande' ? 2.5 : 1.25) + (profileB.base === 'Creatura Grande' ? 2.5 : 1.25) + 0.05);
  const mA = createModel(profileA, 0, 'duelA', 0, { x: 0, y: 60 - halfGap }, { artifacts: artifactsA });
  const mB = createModel(profileB, 1, 'duelB', 0, { x: 0, y: 60 + halfGap }, { artifacts: artifactsB });
  setFacing(mA, Math.PI / 2);
  setFacing(mB, -Math.PI / 2);

  if (distance === 0 && firstCharge === 'A') {
    mA.chargedThisTurn = true;
    if (mA.abilities?.beastCharge) mA.beastChargeBonus = 1;
    if (!mB.abilities?.irremovable) mB.chargePenalty = true;
  } else if (distance === 0 && firstCharge === 'B') {
    mB.chargedThisTurn = true;
    if (mB.abilities?.beastCharge) mB.beastChargeBonus = 1;
    if (!mA.abilities?.irremovable) mA.chargePenalty = true;
  }

  return {
    turn: 0,
    phase: 'duel',
    armies: [
      { name: profileA.name, side: 0, faction: profileA.faction },
      { name: profileB.name, side: 1, faction: profileB.faction },
    ],
    terrain: [],
    models: [mA, mB],
    cards: [
      [{ id: 'duelA', side: 0, label: profileA.name, uids: [mA.uid] }],
      [{ id: 'duelB', side: 1, label: profileB.name, uids: [mB.uid] }],
    ],
    deck: [['duelA'], ['duelB']],
    reserve: [[], []],
    reinforcements: [[], []],
    lastRolls: [],
    log: [],
    rng,
    winner: null,
  };
}

export function stepDuel(duel, policyA = null, policyB = null) {
  if (duel.winner !== null) return duel;
  const rng = duel.rng || Math.random;
  const [mA, mB] = duel.models;
  if (!mA.alive || !mB.alive || duel.turn >= 16) {
    duel.winner = !mA.alive && !mB.alive ? -1 : !mB.alive ? 0 : !mA.alive ? 1 : -1;
    return duel;
  }

  duel.turn += 1;
  mA.stordito = false; mB.stordito = false;
  if (duel.turn > 1) { mA.chargePenalty = false; mB.chargePenalty = false; }

  // Se non a contatto, avvicinarsi/tirare/caricare
  for (const [actor, target] of [[mA, mB], [mB, mA]]) {
    if (!actor.alive || !target.alive) break;
    if (inContact(actor, target, 0.35)) continue;
    const dist = baseDistance(actor, target);
    const chargeMax = effectiveMoveDist(actor, 2);
    if (actor.profile.ranged && dist <= (actor.profile.ranged.range[2] || 40) && dist > chargeMax * 0.6) {
      performShoot(duel, actor, target.uid);
    } else if (dist <= chargeMax) {
      performExclusive(duel, actor, 'caricare', { target: target.uid });
    } else {
      const res = moveToward(actor, { x: target.x, y: target.y }, effectiveMoveDist(actor, 2), [target], { avoidEnemyContact: true, enemies: [target] });
      actor.x = res.x; actor.y = res.y;
    }
  }

  if (mA.alive && mB.alive && inContact(mA, mB, 0.4)) {
    const combat = { single: mA.uid, opponents: [mB.uid] };
    const diceA = combatDiceCount(combat, mA);
    const diceB = combatDiceCount(combat, mB);
    const alloc = {
      [mA.uid]: policyA ? policyA.chooseAllocation(mA, mB, diceA, mA.chargedThisTurn, rng) : { attack: Math.ceil(diceA / 2), defense: Math.floor(diceA / 2), furious: false, flurry: 0, reserveDie: false },
      [mB.uid]: policyB ? policyB.chooseAllocation(mB, mA, diceB, mB.chargedThisTurn, rng) : { attack: Math.ceil(diceB / 2), defense: Math.floor(diceB / 2), furious: false, flurry: 0, reserveDie: false },
    };
    resolveCombat(duel, combat, { allocation: alloc });
  }

  // Fine turno: Accanito / Rigenerazione / Effimero
  for (const m of [mA, mB]) {
    if (m.critical) { m.alive = false; m.critical = false; }
    if (!m.alive) continue;
    if (m.abilities?.regeneration != null && m.wounds > 0 && d6(rng) >= m.abilities.regeneration) {
      m.wounds = Math.max(0, m.wounds - 1);
      log(duel, `${m.profile.name} rigenera 1 ferita`);
    }
  }

  if (!mA.alive || !mB.alive || duel.turn >= 16) {
    duel.winner = mA.alive && !mB.alive ? 0 : mB.alive && !mA.alive ? 1 : -1;
    log(duel, duel.winner === -1 ? 'Duello terminato in pareggio' : `Vince ${duel.armies[duel.winner].name}!`);
  }
  return duel;
}

export function runDuelMatch(opts, policyA = null, policyB = null) {
  const duel = createDuelState(opts);
  while (duel.winner === null && duel.turn < 16) {
    stepDuel(duel, policyA, policyB);
  }
  return duel;
}

export function trainAndVerifyDuels({
  profileA,
  profileB,
  artifactsA = [],
  artifactsB = [],
  distance = 0,
  firstCharge = 'none',
  trainCount = 2000,
  verifyCount = 1000,
  policyA = new DuelPolicy(),
  policyB = new DuelPolicy(),
  seed = 1,
}) {
  const rng = mulberry32(seed);
  for (let i = 0; i < trainCount; i++) {
    policyA.eps = 0.35 * (1 - i / Math.max(1, trainCount)) + 0.05;
    policyB.eps = policyA.eps;
    const d = runDuelMatch({
      profileA, profileB, artifactsA, artifactsB, distance, firstCharge,
      seed: Math.floor(rng() * 1e9),
    }, policyA, policyB);
    const r = d.winner === 0 ? 1 : d.winner === 1 ? -1 : 0;
    policyA.learn(r);
    policyB.learn(-r);
  }

  policyA.eps = 0;
  policyB.eps = 0;
  let winsA = 0, winsB = 0, draws = 0, totalTurns = 0, woundsA = 0, woundsB = 0;
  for (let i = 0; i < verifyCount; i++) {
    const d = runDuelMatch({
      profileA, profileB, artifactsA, artifactsB, distance, firstCharge,
      seed: Math.floor(rng() * 1e9),
    }, policyA, policyB);
    if (d.winner === 0) winsA++;
    else if (d.winner === 1) winsB++;
    else draws++;
    totalTurns += d.turn;
    woundsA += d.models[0].wounds;
    woundsB += d.models[1].wounds;
  }
  return {
    winsA,
    winsB,
    draws,
    verifyCount,
    winRateA: verifyCount ? (winsA / verifyCount) * 100 : 0,
    winRateB: verifyCount ? (winsB / verifyCount) * 100 : 0,
    drawRate: verifyCount ? (draws / verifyCount) * 100 : 0,
    avgTurns: verifyCount ? totalTurns / verifyCount : 0,
    avgWoundsA: verifyCount ? woundsA / verifyCount : 0,
    avgWoundsB: verifyCount ? woundsB / verifyCount : 0,
    policyA,
    policyB,
  };
}
