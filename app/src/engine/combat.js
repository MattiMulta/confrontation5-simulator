import { effectiveStat, rollModifier, roundHalfUpToHalf, consumeResolute } from './rules.js';
import { statTest, opposedTest } from './dice.js';
import { woundRoll, toxicWoundRoll, applyWounds } from './wound.js';
import { baseDistance, inContact, moveToward, findContactPosition, setFacing, positionFree, nudgeFree } from './geometry.js';
import { log, aliveModels, modelByUid } from './state.js';
import { short, isFree, enemiesInContact, courageTest } from './actions.js';

const rngOf = s => s.rng || Math.random;

export function adjacentEnemies(state) {
  const alive = aliveModels(state);
  const pairs = [];
  for (let i = 0; i < alive.length; i++) {
    for (let j = i + 1; j < alive.length; j++) {
      if (alive[i].side !== alive[j].side && inContact(alive[i], alive[j])) {
        pairs.push([alive[i].uid, alive[j].uid]);
      }
    }
  }
  return pairs;
}

export function meleeClusters(state) {
  const pairs = adjacentEnemies(state);
  const adj = new Map();
  for (const [a, b] of pairs) {
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a).add(b); adj.get(b).add(a);
  }
  const seen = new Set();
  const clusters = [];
  for (const uid of adj.keys()) {
    if (seen.has(uid)) continue;
    const stack = [uid], comp = [];
    seen.add(uid);
    while (stack.length) {
      const u = stack.pop(); comp.push(u);
      for (const v of adj.get(u) || []) {
        if (!seen.has(v)) { seen.add(v); stack.push(v); }
      }
    }
    clusters.push(comp.map(u => modelByUid(state, u)));
  }
  return clusters;
}

// Separazione delle mischie in combattimenti 1 contro 1 o 1 contro più
export function splitMelees(state) {
  const clusters = meleeClusters(state);
  const combats = [];
  for (const cluster of clusters) {
    const bySide = [cluster.filter(m => m.side === 0), cluster.filter(m => m.side === 1)];
    const smaller = bySide[0].length <= bySide[1].length ? 0 : 1;
    for (const single of bySide[smaller]) {
      const opponents = bySide[1 - smaller].filter(e => inContact(single, e));
      if (opponents.length) combats.push({ single: single.uid, opponents: opponents.map(e => e.uid) });
    }
    const covered = new Set(combats.flatMap(c => [c.single, ...c.opponents]));
    for (const m of cluster) {
      if (covered.has(m.uid)) continue;
      const opps = bySide[1 - m.side].filter(e => inContact(m, e) && !covered.has(e.uid));
      if (opps.length) combats.push({ single: m.uid, opponents: opps.map(e => e.uid) });
    }
  }
  return combats;
}

export function combatParticipants(state, combat) {
  return [combat.single, ...combat.opponents].map(uid => modelByUid(state, uid)).filter(Boolean);
}

function modelsOfCombat(state, combat) {
  return [combat.single, ...combat.opponents].map(uid => modelByUid(state, uid)).filter(m => m && m.alive);
}

export function combatDiceCount(combat, m) {
  const oppCount = combat.single === m.uid ? combat.opponents.length : 1;
  const steedDie = (m.abilities?.steed && !m.chargedThisTurn) ? 1 : 0;
  return 1 + oppCount + (m.abilities?.bornKiller ? 1 : 0) + (m.beastChargeBonus || 0) + steedDie;
}

export function defaultAllocation(state, combat) {
  const alloc = {};
  const all = modelsOfCombat(state, combat);
  for (const m of all) {
    const oppCount = combat.single === m.uid ? combat.opponents.length : 1;
    let dice = combatDiceCount(combat, m);
    const isOutnumbered = combat.single === m.uid && oppCount > 1;
    const aggressive = !isOutnumbered && (!m.routed) && (m.profile.for ?? 0) >= (m.profile.res ?? 0);
    let attack = aggressive ? dice : Math.ceil(dice / 2);
    let furious = false;
    if (m.abilities?.furious && !m.routed && !m.disengageFailed && aggressive) {
      dice += 1;
      attack = dice;
      furious = true;
    }
    if (m.routed) attack = Math.min(attack, dice - attack);
    if (m.disengageFailed) attack = 0;
    alloc[m.uid] = { attack, defense: dice - attack, furious, flurry: 0, reserveDie: false };
  }
  return alloc;
}

function initiativeTest(state, combat) {
  const rng = rngOf(state);
  const sides = [
    [combat.single, ...combat.opponents].map(u => modelByUid(state, u)).filter(m => m && m.alive && m.side === 0),
    [combat.single, ...combat.opponents].map(u => modelByUid(state, u)).filter(m => m && m.alive && m.side === 1),
  ];
  const scores = sides.map(models => {
    if (!models.length) return { stat: 0, modifier: -99, models, model: null };
    let best = null;
    for (const m of models) {
      const score = effectiveStat(m, 'ini') + rollModifier(m, 'ini') + (models.length - 1);
      if (!best || score > best.score) best = { stat: effectiveStat(m, 'ini'), modifier: rollModifier(m, 'ini') + (models.length - 1), score, model: m };
    }
    if (best?.model) best.modifier += consumeResolute(best.model);
    return best;
  });
  const res = opposedTest({
    left: { stat: scores[0].stat, modifier: scores[0].modifier, dice: 1, noFailOne: Boolean(scores[0].model?.abilities?.liveliness), rng },
    right: { stat: scores[1].stat, modifier: scores[1].modifier, dice: 1, noFailOne: Boolean(scores[1].model?.abilities?.liveliness), rng },
    rng,
  });
  const winner = res.winner === 'left' ? 0 : 1;
  log(state, `Iniziativa: ${state.armies[0].name} ${res.left.final} vs ${state.armies[1].name} ${res.right.final} → ${state.armies[winner].name}`);
  state.lastRolls.push({ kind: 'ini', roll: res });
  return winner;
}

function attackTargetsInPass(state, combat, attacker, attackersSide, defendersSide) {
  if (combat.single === attacker.uid) {
    return defendersSide.filter(m => m.alive);
  }
  if (attackersSide.length > defendersSide.length) return defendersSide.filter(m => m.alive).slice(0, 1);
  const targets = defendersSide.filter(m => m.alive);
  return targets.length > attacker.attackDice ? targets.slice(0, attacker.attackDice) : targets;
}

function setupAllocation(state, combat, allocation) {
  const initial = modelsOfCombat(state, combat);
  for (const m of initial) {
    const a = allocation[m.uid] || { attack: 1, defense: 0 };
    m.attackDice = m.disengageFailed ? 0 : Math.max(0, a.attack);
    m.defenseDice = Math.max(0, a.defense);
    m.swordsmanReserve = Boolean(a.reserveDie) && Boolean(m.abilities?.swordsman);
    m.flurryPenalty = Math.max(0, a.flurry ?? 0);
    m.furiousActive = Boolean(a.furious);
    m.sustainedDefense = false;
    m.beastChargeBonus = 0;
    if (m.routed && m.attackDice > m.defenseDice) m.attackDice = m.defenseDice;
    m.allOutAttack = m.attackDice > 0 && m.defenseDice === 0 && !m.swordsmanReserve;
  }
  return initial;
}

function attackOnce(state, attacker, target, combat, opts = {}) {
  const rng = rngOf(state);
  const useSwordsmanAtk = Boolean(opts.useSwordsmanAtk && attacker.swordsmanReserve);
  if (useSwordsmanAtk) attacker.swordsmanReserve = false;

  const msX = attacker.abilities?.masterStrike;
  const availAtk = attacker.attackDice + (useSwordsmanAtk ? 1 : 0);
  const msWant = typeof opts.useMasterStrike === 'function' ? opts.useMasterStrike(attacker, target) : opts.useMasterStrike;
  const useMaster = msX != null && availAtk >= 2
    && (msWant !== undefined ? msWant : effectiveStat(target, 'res') >= effectiveStat(attacker, 'for'));
  if (useMaster) attacker.attackDice = Math.max(0, attacker.attackDice - 1);
  const forceOverride = useMaster
    ? Math.min(15 + msX, effectiveStat(attacker, 'for') + msX + (attacker.profile.att ?? 0))
    : null;

  // Annuncio della difesa PRIMA del test d'Attacco
  let defenseChoice = opts.defenseChoice || (opts.chooseDefense ? opts.chooseDefense(state, attacker, target, combat) : null);
  if (!defenseChoice) {
    const dice = Math.min(target.defenseDice, 2);
    defenseChoice = { dice, sustained: false, useSwordsmanDef: false };
  }
  const toxWant = typeof opts.useToxic === 'function' ? opts.useToxic(attacker, target) : opts.useToxic;
  const useToxic = Boolean(toxWant && attacker.hasToxicToken);
  if (useToxic) attacker.hasToxicToken = false;
  const attBonus = ((attacker.allOutAttack && (attacker.abilities?.audacity || attacker.abilities?.just)) ? 1 : 0)
    - (attacker.flurryPenalty || 0) + consumeResolute(attacker);
  const atkRoll = statTest({
    stat: effectiveStat(attacker, 'att'),
    difficulty: 0,
    modifier: rollModifier(attacker, 'att') + attBonus,
    openOnFive: Boolean(attacker.abilities?.crude),
    noFailOne: Boolean(attacker.abilities?.fineBlade),
    noPositiveOpen: Boolean(attacker.abilities?.cursed),
    rng,
    label: `ATT ${short(attacker)} → ${short(target)}${useMaster ? ' [Colpo da Maestro]' : ''}${useSwordsmanAtk ? ' [Spadaccino]' : ''}${useToxic ? ' [Tossico]' : ''}`,
  });
  const attackSucceeded = atkRoll.final > 0;
  if (!attackSucceeded) {
    log(state, `${short(attacker)} attacca ${short(target)}: fallisce (${atkRoll.final})`, atkRoll);
    state.lastRolls.push({ kind: 'att', uid: attacker.uid, roll: atkRoll });
    const canConvert = target.abilities?.counterAttack || target.abilities?.ambidextrous;
    if (atkRoll.autoFail && canConvert && target.defenseDice > 0 && !(useSwordsmanAtk && target.abilities?.counterAttack)) {
      target.defenseDice--;
      target.attackDice++;
      log(state, `  ↳ ${short(target)} converte 1 dado difesa in attacco`);
    }
    return { hit: false, usedSwordsmanAtk: useSwordsmanAtk };
  }

  const useSwordsmanDef = Boolean(defenseChoice.useSwordsmanDef && target.swordsmanReserve);
  if (useSwordsmanDef) target.swordsmanReserve = false;

  const hitOpts = { ...opts, useToxic };
  const dice = Math.min(target.defenseDice, defenseChoice.dice ?? 0) + (useSwordsmanDef ? 1 : 0);
  if (dice <= 0) {
    target.defenseDice = 0;
    return { ...applyHit(state, attacker, target, atkRoll, forceOverride, hitOpts), usedSwordsmanAtk: useSwordsmanAtk };
  }
  const sustained = useSwordsmanDef || (Boolean(defenseChoice.sustained) && target.defenseDice >= target.attackDice && !target.sustainedDefense);
  if (sustained && !useSwordsmanDef) target.sustainedDefense = true;
  const diff = atkRoll.final + (sustained && !useSwordsmanDef ? 2 : 0);
  const defRoll = statTest({
    stat: effectiveStat(target, 'dif'),
    difficulty: diff,
    dice,
    modifier: rollModifier(target, 'dif') - (target.flurryPenalty || 0) + consumeResolute(target),
    openOnFive: Boolean(target.abilities?.dodge),
    noFailOne: Boolean(target.abilities?.parry),
    noPositiveOpen: Boolean(target.abilities?.cursed),
    rng,
    label: `DIF ${short(target)} vs ${diff}${useSwordsmanDef ? ' (Spadaccino)' : sustained ? ' (sostenuta)' : ''}`,
  });
  state.lastRolls.push({ kind: 'def', uid: target.uid, roll: defRoll });
  if (defRoll.success) {
    if (!sustained) target.defenseDice -= (dice - (useSwordsmanDef ? 1 : 0));
    const counterBlock = useSwordsmanAtk || (attacker.abilities?.swordsman && attacker.furiousActive);
    const margin = defRoll.final - atkRoll.final;
    const counterThresh = (target.profile.isCharacter || target.abilities?.warriorMage || target.abilities?.monkWarrior) ? 1 : 2;
    if (target.abilities?.counterAttack && !counterBlock && margin >= counterThresh) {
      target.attackDice++;
      log(state, `${short(target)} para e CONTRATTACCA ${short(attacker)} (${defRoll.final} ≥ ${diff}, +1 attacco)`, defRoll);
    } else if (target.abilities?.ambidextrous && !counterBlock) {
      target.attackDice++;
      log(state, `${short(target)} para (Ambidestro +1 attacco, ${defRoll.final} ≥ ${diff})`, defRoll);
    } else {
      log(state, `${short(target)} para ${short(attacker)} (${defRoll.final} ≥ ${diff})${sustained ? ' [difesa sostenuta]' : ''}`, defRoll);
    }
    return { hit: false, parried: true, usedSwordsmanAtk: useSwordsmanAtk };
  }
  target.defenseDice -= Math.max(0, dice - (useSwordsmanDef ? 1 : 0));
  log(state, `${short(target)} non para (${defRoll.final} < ${diff})`, defRoll);
  return { ...applyHit(state, attacker, target, atkRoll, forceOverride, hitOpts), usedSwordsmanAtk: useSwordsmanAtk };
}

function applyHit(state, attacker, target, atkRoll, forceOverride = null, opts = {}) {
  // Finta: rinuncia al tiro per ferire per togliere 1 dado in attacco o difesa all'avversario
  const feintWant = typeof opts.useFeint === 'function' ? opts.useFeint(attacker, target) : opts.useFeint;
  if (attacker.abilities?.feint && feintWant && (target.defenseDice > 0 || target.attackDice > 0)) {
    if (opts.feintTarget === 'attack' && target.attackDice > 0) target.attackDice--;
    else if (target.defenseDice > 0) target.defenseDice--;
    else target.attackDice--;
    log(state, `${short(attacker)} effettua una FINTA su ${short(target)}: -1 dado di combattimento`);
    return { hit: true, feint: true };
  }
  const useAssassin = Boolean(attacker.abilities?.assassin && attacker.chargedThisTurn);
  const chargeStrBonus = (attacker.chargedThisTurn && attacker.abilities?.inChargeStr) ? attacker.abilities.inChargeStr : 0;
  if (attacker.chargedThisTurn) attacker.chargedThisTurn = false;
  const fanaticBonus = (attacker.abilities?.fanatic && attacker.allOutAttack) ? 1 : 0;
  const divingBonus = attacker.diving ? 2 : 0;
  const wr = woundRoll({
    attacker,
    defender: target,
    forceOverride: forceOverride !== null ? forceOverride + chargeStrBonus : (chargeStrBonus ? effectiveStat(attacker, 'for') + chargeStrBonus : null),
    fanaticBonus,
    divingBonus,
    assassin: useAssassin,
    melee: true,
    rng: rngOf(state),
  });
  applyWounds(target, wr, state);
  log(state, `${short(attacker)} ferisce ${short(target)}: ${wr.wounds} ferite${wr.stordito ? ' + Stordito' : ''} [${wr.dice.join(',')} ${wr.location}, riga ${wr.rowValue}]${target.critical ? ' → CRITICO (Accanito)' : !target.alive ? ' → UCCISO' : ''}`, wr);
  if (opts.useToxic && wr.wounds >= 1 && target.alive) {
    const twr = toxicWoundRoll(attacker, target, rngOf(state));
    if (twr && !twr.immune) {
      applyWounds(target, twr, state);
      log(state, `  ↳ Tossico/${attacker.abilities.toxic} su ${short(target)}: ${twr.wounds} ferite${twr.stordito ? ' +S' : ''}${!target.alive ? ' → UCCISO' : ''}`, twr);
    }
  }
  state.lastRolls.push({ kind: 'wound', uid: target.uid, wr });
  return { hit: true, wound: wr };
}

export function canPursue(model) {
  if (!model || !model.alive || model.critical || model.routed || model.noPursuit) return false;
  const limit = 1 + (model.abilities?.relentless || 0);
  return (model.pursuitsDone || 0) < limit;
}

export function executePursuit(state, model, opts = {}) {
  if (!canPursue(model)) return null;
  const enemies = aliveModels(state, 1 - model.side);
  const best = enemies.sort((a, b) => baseDistance(model, a) - baseDistance(model, b))[0];
  if (!best) return null;
  if (opts.choosePursuit && !opts.choosePursuit(state, model, best)) return null;
  const dist = roundHalfUpToHalf(effectiveStat(model, 'mov') / 2);
  if (baseDistance(model, best) <= dist + 2.5) {
    const others = aliveModels(state).filter(m => m.uid !== model.uid);
    const contact = findContactPosition(model, best, dist, others, {
      terrain: state.terrain,
    });
    if (contact && inContact({ ...model, x: contact.x, y: contact.y }, best, 0.4)) {
      model.x = contact.x; model.y = contact.y;
      setFacing(model, Math.atan2(best.y - model.y, best.x - model.x));
      if (!positionFree(model.x, model.y, model, others, 0.05, state.terrain)) {
        const free = nudgeFree(model, others, state.terrain, null, 1.5);
        if (free) { model.x = free.x; model.y = free.y; }
      }
      model.pursuitsDone = (model.pursuitsDone || 0) + 1;
      model.hasPursued = true;
      if (model.abilities?.brutal && !best.abilities?.irremovable) {
        best.chargePenalty = true;
        log(state, `${short(best)} subisce penalità di carica (Brutale)`);
      }
      log(state, `${short(model)} insegue e ingaggia ${short(best)} (${contact.distance.toFixed(1)} cm)`);
      const newCombat = { single: model.uid, opponents: [best.uid] };
      if (!opts.deferNewCombat) resolveCombat(state, newCombat, opts);
      return { combat: newCombat, engaged: true };
    }
  }
  const res = moveToward(model, { x: best.x, y: best.y }, dist, aliveModels(state).filter(m => m.uid !== model.uid), {
    terrain: state.terrain,
  });
  if (res.traveled > 0) {
    model.x = res.x; model.y = res.y;
    model.pursuitsDone = (model.pursuitsDone || 0) + 1;
    model.hasPursued = true;
    log(state, `${short(model)} insegue (${res.traveled.toFixed(1)}/${dist} cm)`);
    return { engaged: false, traveled: res.traveled };
  }
  return null;
}

export function resolveCombat(state, combat, opts = {}) {
  const initial = modelsOfCombat(state, combat);
  if (initial.length < 2) return null;
  const allocation = opts.allocation || (opts.chooseAllocation ? opts.chooseAllocation(state, combat) : defaultAllocation(state, combat));
  setupAllocation(state, combat, allocation);
  const initiativeWinner = initiativeTest(state, combat);
  log(state, `Combattimento: ${initial.map(short).join(' vs ')}`);
  if (!opts.allocation) {
    log(state, `Dadi: ${initial.map(m => `${short(m)} ${m.attackDice}A/${m.defenseDice}D`).join(', ')}`);
  }

  let pass = 0;
  while (pass++ < 40) {
    const alive = modelsOfCombat(state, combat);
    const side0 = alive.filter(m => m.side === 0);
    const side1 = alive.filter(m => m.side === 1);
    if (!side0.length || !side1.length) break;
    const sides = [side0, side1];
    const order = [initiativeWinner, 1 - initiativeWinner];
    let anyAttack = false;
    for (const side of order) {
      const attackers = sides[side].filter(m => m.attackDice > 0 || m.swordsmanReserve);
      const defenders = sides[1 - side];
      for (const attacker of attackers) {
        if (!attacker.alive || (attacker.attackDice <= 0 && !attacker.swordsmanReserve) || !defenders.some(d => d.alive)) continue;
        const targets = attackTargetsInPass(state, combat, attacker, attackers, defenders);
        const alreadyHit = new Set();
        for (const target of targets) {
          if (!target.alive || (attacker.attackDice <= 0 && !attacker.swordsmanReserve)) continue;
          if (alreadyHit.has(target.uid) && targets.length > 1) continue;
          const res = attackOnce(state, attacker, target, combat, opts);
          if (!res.usedSwordsmanAtk) attacker.attackDice = Math.max(0, attacker.attackDice - 1);
          alreadyHit.add(target.uid);
          anyAttack = true;
          if (combat.single === attacker.uid && defenders.filter(d => d.alive).length <= 1) break;
        }
      }
    }
    if (!anyAttack) break;
  }

  const survivors = modelsOfCombat(state, combat);
  const pursuits = [];
  for (const m of survivors) {
    if (!canPursue(m)) continue;
    const opps = combat.single === m.uid ? combat.opponents : [combat.single];
    const opponentsAlive = opps.map(u => modelByUid(state, u)).some(o => o && o.alive);
    if (opponentsAlive) continue;
    const pursuit = executePursuit(state, m, opts);
    if (pursuit) pursuits.push(pursuit);
  }
  for (const m of initial) { m.flurryPenalty = 0; m.diving = false; }
  return { combat, initiativeWinner, survivors, pursuits };
}

// ---- API passo-per-passo per UI interattiva ----
export function startInteractiveCombat(state, combat, allocation) {
  const initial = setupAllocation(state, combat, allocation);
  const initiativeWinner = initiativeTest(state, combat);
  log(state, `Combattimento: ${initial.map(short).join(' vs ')}`);
  log(state, `Dadi: ${initial.map(m => `${short(m)} ${m.attackDice}A/${m.defenseDice}D${m.swordsmanReserve ? '+1Ris' : ''}`).join(', ')}`);
  const session = {
    combat,
    initiativeWinner,
    pass: 1,
    sideIndex: 0,
    attackerCursor: 0,
    targetCursor: 0,
    stage: 'attack', // 'attack' | 'pursuit' | 'done'
    pursuitQueue: [],
  };
  advanceToNextAttack(state, session);
  return session;
}

export function advanceToNextAttack(state, session) {
  if (session.stage !== 'attack') return null;
  while (session.pass <= 40) {
    const alive = modelsOfCombat(state, session.combat);
    const sides = [alive.filter(m => m.side === 0), alive.filter(m => m.side === 1)];
    if (!sides[0].length || !sides[1].length) break;
    const order = [session.initiativeWinner, 1 - session.initiativeWinner];
    let progressed = false;
    while (session.sideIndex < 2) {
      const side = order[session.sideIndex];
      const attackers = sides[side].filter(m => m.attackDice > 0 || m.swordsmanReserve);
      const defenders = sides[1 - side].filter(d => d.alive);
      while (session.attackerCursor < attackers.length && defenders.length) {
        const attacker = attackers[session.attackerCursor];
        const targets = attackTargetsInPass(state, session.combat, attacker, attackers, defenders);
        if (session.targetCursor < targets.length && (attacker.attackDice > 0 || attacker.swordsmanReserve)) {
          return { attacker, target: targets[session.targetCursor] };
        }
        session.attackerCursor++;
        session.targetCursor = 0;
      }
      session.sideIndex++;
      session.attackerCursor = 0;
      session.targetCursor = 0;
      progressed = true;
    }
    const anyLeft = alive.some(m => m.attackDice > 0 || m.swordsmanReserve);
    if (!anyLeft || (!progressed && session.pass > 1)) break;
    session.pass++;
    session.sideIndex = 0;
    session.attackerCursor = 0;
    session.targetCursor = 0;
  }
  // Passa alla fase di inseguimento
  const survivors = modelsOfCombat(state, session.combat);
  session.pursuitQueue = survivors.filter(m => {
    if (!canPursue(m)) return false;
    const opps = session.combat.single === m.uid ? session.combat.opponents : [session.combat.single];
    return !opps.map(u => modelByUid(state, u)).some(o => o && o.alive);
  }).map(m => m.uid);
  session.stage = session.pursuitQueue.length ? 'pursuit' : 'done';
  if (session.stage === 'done') survivors.forEach(m => { m.flurryPenalty = 0; m.diving = false; });
  return null;
}

export function stepInteractiveAttack(state, session, choice = {}) {
  const next = advanceToNextAttack(state, session);
  if (!next) return { done: true, session };
  const { attacker, target } = next;
  const res = attackOnce(state, attacker, target, session.combat, {
    useMasterStrike: choice.useMasterStrike,
    useFeint: choice.useFeint,
    useSwordsmanAtk: choice.useSwordsmanAtk,
    useToxic: choice.useToxic,
    defenseChoice: {
      dice: choice.defenseDice ?? Math.min(target.defenseDice, 2),
      sustained: Boolean(choice.sustainedDefense),
      useSwordsmanDef: Boolean(choice.useSwordsmanDef),
    },
  });
  if (!res.usedSwordsmanAtk) attacker.attackDice = Math.max(0, attacker.attackDice - 1);
  session.targetCursor++;
  const upcoming = advanceToNextAttack(state, session);
  return { result: res, upcoming, stage: session.stage, session };
}

export function stepInteractivePursuit(state, session, doPursue) {
  if (session.stage !== 'pursuit' || !session.pursuitQueue.length) {
    session.stage = 'done';
    return null;
  }
  const uid = session.pursuitQueue.shift();
  const m = modelByUid(state, uid);
  let pursuit = null;
  if (doPursue && m) {
    pursuit = executePursuit(state, m, { deferNewCombat: true });
  }
  if (!session.pursuitQueue.length) {
    session.stage = 'done';
    modelsOfCombat(state, session.combat).forEach(x => { x.flurryPenalty = 0; x.diving = false; });
  }
  return pursuit;
}

export function resolveCombatPhase(state, opts = {}) {
  state.phase = 'combat';
  state.models.forEach(m => { m.hasPursued = false; m.pursuitsDone = 0; m.sustainedDefense = false; m.flurryPenalty = 0; });
  const combats = splitMelees(state);
  log(state, `Mischie divise in ${combats.length} combattimenti`);
  const results = [];
  const pending = [...combats];
  let guard = 0;
  while (pending.length && guard++ < 100) {
    const idx = pending.findIndex(c => modelsOfCombat(state, c).length >= 2);
    if (idx < 0) break;
    const combat = pending.splice(idx, 1)[0];
    results.push(resolveCombat(state, combat, opts));
  }
  return results;
}
