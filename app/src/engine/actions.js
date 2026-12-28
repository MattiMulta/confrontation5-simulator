import { RANGE_DIFFICULTY, SHOOTING_SIZE_MOD, roundHalfUpToHalf, effectiveStat, effectiveMoveDist, rollModifier, consumeResolute } from './rules.js';
import { statTest, d6 } from './dice.js';
import { woundRoll, toxicWoundRoll, applyWounds } from './wound.js';
import { baseDistance, inContact, lineOfSight, moveToward, findContactPosition, setFacing, positionFree, nudgeFree } from './geometry.js';
import { effectiveCommand } from './command.js';
import { log, aliveModels, cardRemaining, cardModels, cardOf, modelByUid } from './state.js';

const rngOf = s => s.rng || Math.random;

export function effectiveCor(state, model) {
  const cmd = effectiveCommand(state, model);
  return {
    stat: (cmd.cor ?? model.profile.cor ?? model.profile.pau ?? 0) + (model.statMods?.cor ?? 0),
    bonus: cmd.corBonus + (model.rollMods?.cor ?? 0),
  };
}

export function effectiveDis(state, model) {
  const cmd = effectiveCommand(state, model);
  return {
    stat: (cmd.dis ?? model.profile.dis ?? 0) + (model.statMods?.dis ?? 0),
    bonus: cmd.disBonus + (model.rollMods?.dis ?? 0),
  };
}

export function isFree(model, state) {
  return !aliveModels(state, 1 - model.side).some(e => inContact(model, e));
}

export function enemiesInContact(state, model) {
  return aliveModels(state, 1 - model.side).filter(e => inContact(model, e));
}

export function chargeTargets(state, model) {
  return aliveModels(state, 1 - model.side).filter(e => {
    if (!isFree(model, state)) return false;
    const altDiff = (model.altitude || 0) - (e.altitude || 0);
    const isDive = altDiff === 1 && model.abilities?.flight && !model.changedAltitudeThisTurn;
    if (altDiff !== 0 && !isDive) return false;
    const airSpeed = model.profile.airMov ?? (model.profile.mov ?? 0) * 2;
    const mov = isDive ? Math.max(0, airSpeed - 5) * 2 : effectiveMoveDist(model, 2);
    const los = lineOfSight(model, e, aliveModels(state), state.terrain);
    if (los.state === 'none') return false;
    return baseDistance(model, e) <= mov;
  });
}

export function engageTargets(state, model, disengaged = false) {
  const mov = effectiveMoveDist(model, disengaged ? 1 : 2);
  return aliveModels(state, 1 - model.side).filter(e => (e.altitude || 0) === (model.altitude || 0) && baseDistance(model, e) <= mov);
}

export function changeAltitude(state, model, targetAlt) {
  if (!model?.alive || !model.abilities?.flight) return { ok: false, reason: 'Il modello non ha Volo' };
  if (!isFree(model, state)) return { ok: false, reason: 'In mischia: non può cambiare altitudine' };
  if (model.changedAltitudeThisTurn) return { ok: false, reason: 'Altitudine già cambiata in questo turno' };
  const cur = model.altitude || 0;
  if (targetAlt < 0 || targetAlt > 2 || Math.abs(targetAlt - cur) !== 1) {
    return { ok: false, reason: 'Cambio altitudine consentito solo di ±1 livello (0..2)' };
  }
  model.altitude = targetAlt;
  model.changedAltitudeThisTurn = true;
  model.altitudeMovePenalty = 5;
  model.cover = false;
  if (cur === 1 && targetAlt === 0) model.landedThisTurn = true; // dopo atterraggio non si può più spostare
  log(state, `${short(model)} passa al livello di altitudine ${targetAlt} (MOV -5 cm)`);
  return { ok: true, altitude: targetAlt };
}

export function activateResolute(state, model) {
  if (!model?.alive || !model.abilities?.resolute) return { ok: false, reason: 'Non ha Risolutezza' };
  if (model.resoluteUsed) return { ok: false, reason: 'Risolutezza già usata in questo turno' };
  model.resoluteActive = true;
  log(state, `${short(model)} prepara Risolutezza/${model.abilities.resolute}`);
  return { ok: true };
}

export function spendConcentration(state, model, statKey) {
  const allowed = ['mov', 'ini', 'att', 'for', 'dif', 'res'];
  if (!allowed.includes(statKey)) return { ok: false, reason: 'Caratteristica non valida' };
  if ((model.concentrationPool || 0) <= 0) return { ok: false, reason: 'Nessun punto Concentrazione residuo' };
  model.concentrationPool--;
  model.statMods[statKey] = (model.statMods[statKey] ?? 0) + 1;
  log(state, `${short(model)} (Concentrazione) +1 ${statKey.toUpperCase()} (restano ${model.concentrationPool})`);
  return { ok: true };
}

export function rollMutagen(state, model) {
  if (!model?.alive || model.abilities?.mutagen == null || !model.mutagenDie) {
    return { ok: false, reason: 'Nessun dado Mutageno disponibile' };
  }
  model.mutagenDie = false;
  const r = d6(rngOf(state));
  if (r === 1) {
    model.mutagenPool = 0;
    log(state, `${short(model)} tira Mutageno: 1 (fallimento automatico)`);
    return { ok: true, pool: 0, roll: r };
  }
  model.mutagenPool = Math.max(0, r + model.abilities.mutagen);
  model.mutagenSpent = {};
  log(state, `${short(model)} tira Mutageno/${model.abilities.mutagen}: ${r} → ${model.mutagenPool} punti bonus`);
  return { ok: true, pool: model.mutagenPool, roll: r };
}

export function spendMutagen(state, model, statKey) {
  const allowed = ['mov', 'ini', 'att', 'for', 'dif', 'res'];
  if (!allowed.includes(statKey)) return { ok: false, reason: 'Caratteristica non valida' };
  if ((model.mutagenPool || 0) <= 0) return { ok: false, reason: 'Nessun punto Mutageno residuo' };
  const cap = 2 + Math.max(0, model.abilities?.mutagen || 0);
  model.mutagenSpent = model.mutagenSpent || {};
  if ((model.mutagenSpent[statKey] || 0) >= cap) return { ok: false, reason: `Limite Mutageno (+${cap}) raggiunto per ${statKey.toUpperCase()}` };
  model.mutagenPool--;
  model.mutagenSpent[statKey] = (model.mutagenSpent[statKey] || 0) + 1;
  model.statMods[statKey] = (model.statMods[statKey] ?? 0) + 1;
  log(state, `${short(model)} (Mutageno) +1 ${statKey.toUpperCase()} (restano ${model.mutagenPool})`);
  return { ok: true };
}

export function spendAuthority(state, side, effect) {
  if ((state.authority?.[side] || 0) <= 0) return { ok: false, reason: 'Nessun segnalino Autorità' };
  if (state.authorityUsedThisTurn?.[side]?.includes(effect)) {
    return { ok: false, reason: `Effetto Autorità "${effect}" già usato in questo turno` };
  }
  if (effect === 'pass') {
    if (state.activeSide !== side || state.declaration) return { ok: false, reason: 'Puoi passare solo prima della tua dichiarazione' };
    state.authority[side]--;
    state.authorityUsedThisTurn[side].push(effect);
    state.passed[side] = true;
    state.activeSide = 1 - side;
    log(state, `${state.armies[side].name} usa Autorità per passare il turno`);
    return { ok: true };
  }
  if (effect === 'blockPass') {
    if (cardRemaining(state, 1 - side) <= 1) return { ok: false, reason: 'L’avversario ha solo 1 carta rimanente' };
    state.authority[side]--;
    state.authorityUsedThisTurn[side].push(effect);
    state.blockPassSide = 1 - side;
    log(state, `${state.armies[side].name} usa Autorità: l’avversario non può passare`);
    return { ok: true };
  }
  if (effect === 'stripEnemy') {
    if ((state.authority[1 - side] || 0) <= 0) return { ok: false, reason: 'L’avversario non ha segnalini Autorità' };
    state.authority[side]--;
    state.authority[1 - side]--;
    state.authorityUsedThisTurn[side].push(effect);
    log(state, `${state.armies[side].name} rimuove 1 segnalino Autorità avversario`);
    return { ok: true };
  }
  return { ok: false, reason: 'Effetto sconosciuto' };
}

// ---- Dichiarazioni e riserva ----
export function beginActivation(state, firstSide = null) {
  state.phase = 'activation';
  const winner = state.tacticalWinner ?? 0;
  state.activeSide = firstSide !== null ? firstSide : winner;
  state.reserveLimit = [winner === 0 ? 2 : 1, winner === 1 ? 2 : 1];
  state.reserveUsed = [0, 0];
  state.passed = [false, false];
  state.declaration = null;
  state.models.forEach(m => { m.hasActivated = false; m.castThisTurn = []; });
  log(state, `Inizio attivazione: ${state.armies[state.activeSide].name} di mano (riserva max ${state.reserveLimit[state.activeSide]})`);
}

export function canPass(state, side) {
  if (state.blockPassSide === side) return false;
  return cardRemaining(state, side) < cardRemaining(state, 1 - side);
}

export function reserveTop(state, side) {
  if (state.activeSide !== side || state.deck[side].length === 0) return { ok: false, reason: 'Nessuna carta in sequenza' };
  if (state.reserveUsed[side] >= state.reserveLimit[side]) return { ok: false, reason: 'Limite di riserva raggiunto' };
  const cardId = state.deck[side].shift();
  state.reserve[side].push(cardId);
  state.reserveUsed[side]++;
  log(state, `${state.armies[side].name} mette in riserva ${cardOf(state, cardId).label}`);
  return { ok: true, cardId };
}

export function playDeclaration(state, side, { includeReserve = false, reserveOnly = false } = {}) {
  if (state.activeSide !== side) return { ok: false, reason: 'Non sei di mano' };
  const cardIds = [];
  if (!reserveOnly) {
    if (state.deck[side].length === 0) return { ok: false, reason: 'Sequenza esaurita' };
    cardIds.push(state.deck[side].shift());
  }
  if (includeReserve && state.reserve[side].length > 0) {
    cardIds.push(...state.reserve[side].splice(0));
  }
  if (!cardIds.length) return { ok: false, reason: 'Nessuna carta selezionata' };
  state.declaration = { side, cardIds, exclusiveDone: false };
  state.models.forEach(m => { if (cardIds.includes(m.cardId)) m.hasActivated = true; });
  log(state, `${state.armies[side].name} attiva: ${cardIds.map(id => cardOf(state, id).label).join(' + ')}`);
  return { ok: true, cardIds };
}

export function passDeclaration(state, side) {
  if (state.activeSide !== side || !canPass(state, side)) return { ok: false, reason: 'Passaggio non consentito' };
  state.passed[side] = true;
  state.activeSide = 1 - side;
  log(state, `${state.armies[side].name} passa`);
  return { ok: true };
}

export function finishDeclaration(state) {
  if (!state.declaration) return;
  state.declaration = null;
  // Se l'avversario non ha più carte, il giocatore di mano continua
  const next = 1 - state.activeSide;
  if (cardRemaining(state, next) > 0) state.activeSide = next;
}

// ---- Test di Coraggio e Paura ----
export function courageTest(state, model, pau, { role = 'assailant', attacker = null, charging = false } = {}) {
  const rng = rngOf(state);
  if (model.abilities.immuneFear || model.abilities.fearless) {
    return { success: true, immune: true, model: model.uid, pau };
  }
  if (model.fearImmunity >= pau) {
    return { success: true, alreadyImmune: true, model: model.uid, pau };
  }
  const warCryPau = charging ? model.abilities?.warCry : null;
  if (warCryPau != null && pau <= warCryPau) {
    model.fearImmunity = Math.max(model.fearImmunity, pau);
    log(state, `${short(model)} (Grido di Guerra/${warCryPau}) ignora PAU ${pau}`);
    return { success: true, warCry: true, model: model.uid, pau };
  }
  const cor = effectiveCor(state, model);
  const corStat = warCryPau != null ? Math.max(cor.stat, warCryPau) : cor.stat;
  const corMod = warCryPau != null && warCryPau > cor.stat ? 0 : cor.bonus;
  if (model.abilities.bornKiller && pau <= corStat + corMod) {
    model.fearImmunity = Math.max(model.fearImmunity, pau);
    return { success: true, bornKiller: true, model: model.uid, pau };
  }
  const roll = statTest({
    stat: corStat,
    difficulty: pau,
    modifier: corMod + consumeResolute(model),
    openOnFive: Boolean(model.abilities.audacity),
    noFailOne: Boolean(model.abilities.audacity),
    rng,
    label: `COR vs PAU ${pau}`,
  });
  let fled = false, eliminated = false;
  if (roll.success) {
    model.fearImmunity = Math.max(model.fearImmunity, pau);
    log(state, `${short(model)} supera COR (${roll.final} ≥ ${pau}); immune a PAU ≤ ${pau}`, roll);
  } else {
    model.routed = true;
    log(state, `${short(model)} fallisce COR (${roll.final} < ${pau}): ROTTA`, roll);
    let shouldFlee = role === 'defender' && !model.hasActivated && isFree(model, state);
    if (shouldFlee && model.abilities?.fanatic) {
      const dis = effectiveDis(state, model);
      const fanRoll = statTest({ stat: dis.stat, difficulty: pau, modifier: dis.bonus, rng, label: `Fanatismo DIS vs ${pau}` });
      if (fanRoll.success) {
        shouldFlee = false;
        log(state, `${short(model)} (Fanatismo) supera DIS (${fanRoll.final} ≥ ${pau}): non fugge`, fanRoll);
      }
    }
    if (shouldFlee) {
      const away = attacker ? Math.atan2(model.y - attacker.y, model.x - attacker.x)
        : (model.side === 0 ? -Math.PI / 2 : Math.PI / 2);
      const dist = effectiveStat(model, 'mov') * 2;
      const dest = { x: model.x + Math.cos(away) * dist, y: model.y + Math.sin(away) * dist };
      const res = moveToward(model, dest, dist, aliveModels(state), { avoidEnemyContact: false, terrain: state.terrain });
      model.x = res.x; model.y = res.y;
      if (model.x < -30 || model.x > 30 || model.y < 0 || model.y > 120) {
        model.alive = false; model.status = 'fled'; eliminated = true;
        log(state, `${short(model)} fugge fuori dal campo ed è eliminato`);
      } else {
        fled = true;
        log(state, `${short(model)} fugge di ${res.traveled.toFixed(1)} cm`);
      }
    }
  }
  state.lastRolls.push({ kind: 'cor', uid: model.uid, roll });
  return { success: roll.success, roll, routed: !roll.success, fled, eliminated, model: model.uid, pau };
}

export function short(m) {
  return `${m.profile.name}${m.index > 0 ? `#${m.index + 1}` : ''}`;
}

export function checkTrapsOnMove(state, model) {
  if (!state?.traps?.length || !model?.alive || (model.altitude || 0) >= 1) return;
  for (let i = state.traps.length - 1; i >= 0; i--) {
    const tr = state.traps[i];
    if (tr.ownerSide === model.side) continue;
    if (Math.hypot(model.x - tr.x, model.y - tr.y) <= (tr.r || 2.5)) {
      state.traps.splice(i, 1);
      const wr = woundRoll({ attacker: { profile: { for: tr.force || 5 }, statMods: {} }, defender: model, rng: state.rng || Math.random });
      applyWounds(model, wr, state);
      log(state, `Trappola di ${tr.ownerName || 'Artificiere'} scatta su ${short(model)} (FOR ${tr.force || 5}): ${wr.wounds} ferite${model.alive ? '' : ' → UCCISO'}`, wr);
    }
  }
}

// ---- Movimenti e azioni ----
export function moveModel(state, model, dest, maxDist, { avoidEnemyContact = true } = {}) {
  const enemies = aliveModels(state, 1 - model.side);
  const others = aliveModels(state).filter(m => m.uid !== model.uid);
  const res = moveToward(model, dest, maxDist, others, { avoidEnemyContact, enemies, terrain: state.terrain });
  model.x = res.x; model.y = res.y;
  if (res.traveled > 0) {
    const prev = { facing: model.facing, w: model.w, h: model.h };
    setFacing(model, Math.atan2(dest.y - model.y, dest.x - model.x));
    if (!positionFree(model.x, model.y, model, others, 0.05, state.terrain)) {
      const free = nudgeFree(model, others, state.terrain, null, 1.8);
      if (free) { model.x = free.x; model.y = free.y; }
      else { model.facing = prev.facing; model.w = prev.w; model.h = prev.h; }
    }
    checkTrapsOnMove(state, model);
  }
  return res;
}

export function performExclusive(state, model, action, opts = {}) {
  const rng = rngOf(state);
  if (state.declaration && state.declaration.cumulativeStarted) {
    return { ok: false, reason: 'Le azioni esclusive vanno risolte prima di quelle cumulative' };
  }
  const mov = effectiveStat(model, 'mov');
  if (action === 'correre' || action === 'copertura') {
    if (!isFree(model, state)) return { ok: false, reason: 'Deve essere libero da avversari' };
    if (model.landedThisTurn) return { ok: false, reason: 'Dopo l’atterraggio non è permesso spostarsi' };
    const maxDist = effectiveMoveDist(model, action === 'correre' ? 2 : 1);
    const dest = opts.dest || { x: model.x, y: model.y + (model.side === 0 ? maxDist : -maxDist) };
    const res = moveModel(state, model, dest, maxDist, { avoidEnemyContact: true });
    if (action === 'copertura' && (model.altitude || 0) === 0) model.cover = true;
    model.altitudeMovePenalty = 0;
    log(state, `${short(model)}: ${action === 'correre' ? 'Corre' : 'Si muove in copertura'} (${res.traveled.toFixed(1)}/${maxDist} cm)`);
    return { ok: true, ...res };
  }
  if (action === 'caricare' || action === 'ingaggiare') {
    const target = opts.target && modelByUid(state, opts.target);
    if (!target || target.side === model.side || !target.alive) return { ok: false, reason: 'Bersaglio non valido' };
    if (model.landedThisTurn) return { ok: false, reason: 'Dopo l’atterraggio non è permesso spostarsi' };
    const altDiff = (model.altitude || 0) - (target.altitude || 0);
    const isDive = action === 'caricare' && altDiff === 1 && model.abilities?.flight && !model.changedAltitudeThisTurn;
    if (altDiff !== 0 && !isDive) return { ok: false, reason: 'Altitudine diversa dal bersaglio' };
    const maxDist = isDive
      ? Math.max(0, (model.profile.airMov ?? (model.profile.mov ?? 0) * 2) - 5) * 2
      : effectiveMoveDist(model, 2);
    if (baseDistance(model, target) > maxDist) return { ok: false, reason: 'Bersaglio fuori dal potenziale di spostamento' };
    if (!isFree(model, state)) return { ok: false, reason: 'Deve essere libero da avversari' };
    if (action === 'caricare' && lineOfSight(model, target, aliveModels(state), state.terrain).state === 'none') {
      return { ok: false, reason: 'Linea di vista assente: usa Ingaggiare' };
    }
    if (isDive) {
      model.altitude = target.altitude || 0;
      model.changedAltitudeThisTurn = true;
      model.diving = true;
      log(state, `${short(model)} carica in PICCHIATA su ${short(target)}!`);
    }
    // Test di Coraggio (assaltante e difensore) prima dello spostamento
    target.wasAssaultedThisTurn = true;
    let courageEvents = [];
    const attackerPau = (action === 'caricare' && model.abilities?.warCry != null)
      ? Math.max(effectiveCommand(state, model).pau, model.abilities.warCry)
      : effectiveCommand(state, model).pau;
    const defenderPau = effectiveCommand(state, target).pau;
    if (model.profile.cor != null || (model.profile.pau ?? 0) < defenderPau) {
      courageEvents.push(courageTest(state, model, defenderPau, { role: 'assailant', attacker: target, charging: action === 'caricare' }));
    }
    if (target.routed && isFree(target, state)) {
      courageEvents.push(courageTest(state, target, 8, { role: 'defender', attacker: model }));
    } else if ((target.profile.cor != null || (target.profile.pau ?? 0) < attackerPau)) {
      courageEvents.push(courageTest(state, target, attackerPau, { role: 'defender', attacker: model }));
    }
    const assailantBlocked = courageEvents.some(e => e.model === model.uid && !e.success);
    const targetFled = courageEvents.some(e => e.model === target.uid && e.fled);
    if (isDive && targetFled) {
      const others = aliveModels(state).filter(m => m.uid !== model.uid);
      const divePos = nudgeFree({ ...model, x: target.x, y: target.y }, others, state.terrain, null, 6);
      if (divePos) { model.x = divePos.x; model.y = divePos.y; }
      return { ok: true, courageEvents, targetFled, diveStopped: true };
    }
    const contact = findContactPosition(model, target, maxDist, aliveModels(state), {
      preferNearestSide: action === 'caricare',
      terrain: state.terrain,
    });
    if (!contact) return { ok: false, reason: 'Nessuno spazio di contatto disponibile', courageEvents };
    if (!assailantBlocked) {
      model.x = contact.x; model.y = contact.y;
      model.altitudeMovePenalty = 0;
      setFacing(model, Math.atan2(target.y - model.y, target.x - model.x));
      const others = aliveModels(state).filter(m => m.uid !== model.uid);
      if (!positionFree(model.x, model.y, model, others, 0.05, state.terrain)) {
        const free = nudgeFree(model, others, state.terrain, null, 1.5);
        if (free) { model.x = free.x; model.y = free.y; }
      }
      if (action === 'caricare') model.chargedThisTurn = true;
      checkTrapsOnMove(state, model);
    }
    let chargePenaltyApplied = false;
    if (!assailantBlocked && !targetFled && inContact(model, target, 0.4) && !target.abilities?.irremovable) {
      if (action === 'caricare' && model.abilities?.beastCharge) {
        model.beastChargeBonus = Math.min(2, (model.beastChargeBonus || 0) + 1);
      }
      if (action === 'caricare' && model.abilities?.impact && !model.abilities?.construct && target.alive) {
        const impW = woundRoll({ attacker: model, defender: target, rng });
        applyWounds(target, impW, state);
        log(state, `Impatto: ${short(model)} travolge ${short(target)} (${impW.wounds} ferite${target.alive ? '' : ' → UCCISO'})`, impW);
      }
      const sameDecl = state.declaration
        ? state.declaration.cardIds.flatMap(id => cardModels(state, id))
        : [model];
      const charging = sameDecl.filter(m => inContact(m, target, 0.4));
      const totalPuissance = charging.reduce((sum, m) => sum + (m.profile.puissance || 1) + (action === 'caricare' && m.abilities?.crude ? 1 : 0), 0);
      const defPuissance = (target.profile.puissance || 1) + (target.abilities?.hardBone ? 1 : 0);
      const applyBrutal = Boolean(model.abilities?.brutal);
      if (applyBrutal || (action === 'caricare' && totalPuissance >= defPuissance)) {
        target.chargePenalty = true;
        chargePenaltyApplied = true;
        log(state, `${short(target)} subisce le penalità di carica (-1 INI/ATT/DIF/TIR)`);
      }
    }
    model.wasAssaultedThisTurn = false;
    log(state, `${short(model)}: ${action === 'caricare' ? 'Carica' : 'Ingaggia'} ${short(target)} (${contact.distance.toFixed(1)} cm)`);
    return { ok: true, contact, courageEvents, chargePenaltyApplied, assailantBlocked, targetFled };
  }
  return { ok: false, reason: 'Azione sconosciuta' };
}

export function performMarch(state, model, dest) {
  if (!isFree(model, state)) return { ok: false, reason: 'In mischia: tenta prima il disingaggio' };
  if (model.landedThisTurn) return { ok: false, reason: 'Dopo l’atterraggio non è permesso spostarsi' };
  if (state.declaration) state.declaration.cumulativeStarted = true;
  const maxDist = effectiveMoveDist(model, 1);
  const res = moveModel(state, model, dest, maxDist, { avoidEnemyContact: true });
  model.cover = false;
  model.altitudeMovePenalty = 0;
  log(state, `${short(model)} marcia (${res.traveled.toFixed(1)}/${maxDist} cm)`);
  return { ok: true, ...res };
}

export function shootingDifficulty(state, shooter, target) {
  const weapon = shooter.profile.ranged;
  const d = baseDistance(shooter, target);
  const [r1, r2, r3] = weapon.range;
  const band = d <= r1 ? 0 : d <= r2 ? 1 : d <= r3 ? 2 : -1;
  if (band < 0) return { ok: false, reason: 'Fuori gittata', distance: d };
  let diff = RANGE_DIFFICULTY[band];
  diff += SHOOTING_SIZE_MOD[target.profile.size] ?? 0;
  diff += Math.abs((shooter.altitude || 0) - (target.altitude || 0)) * 2;
  const los = lineOfSight(shooter, target, aliveModels(state), state.terrain);
  if (los.state === 'none') return { ok: false, reason: 'Nessuna linea di vista', distance: d };
  if (los.partialCover) diff += 1;
  if (target.cover) diff += 2; // Bersaglio/+2 da "Muoversi in copertura"
  return { ok: true, difficulty: diff, band: ['corta', 'media', 'lunga'][band], distance: d, los };
}

export function performShoot(state, shooter, targetUid, opts = {}) {
  const target = modelByUid(state, targetUid);
  if (!shooter.profile.ranged || shooter.profile.tir == null) return { ok: false, reason: 'Non ha arma da tiro' };
  if (!isFree(shooter, state)) return { ok: false, reason: 'Non può tirare mentre è in mischia' };
  if (shooter.routed) return { ok: false, reason: 'In rotta: non può tirare' };
  if (!target || target.side === shooter.side || !target.alive) return { ok: false, reason: 'Bersaglio non valido' };
  const diff = shootingDifficulty(state, shooter, target);
  if (!diff.ok) return diff;
  if (state.declaration) state.declaration.cumulativeStarted = true;
  const useToxic = Boolean(opts.useToxic && shooter.hasToxicToken);
  if (useToxic) shooter.hasToxicToken = false;
  const rng = rngOf(state);
  const roll = statTest({
    stat: effectiveStat(shooter, 'tir'),
    difficulty: diff.difficulty,
    modifier: rollModifier(shooter, 'tir'),
    openOnFive: Boolean(shooter.abilities?.precision),
    rng,
    label: `TIR vs ${diff.difficulty} (${diff.band})${useToxic ? ' [Tossico]' : ''}`,
  });
  state.lastRolls.push({ kind: 'tir', uid: shooter.uid, roll });
  if (!roll.success) {
    log(state, `${short(shooter)} tira su ${short(target)}: fallito (${roll.final} < ${diff.difficulty})`, roll);
    return { ok: true, hit: false, roll, diff };
  }
  let victim = target;
  const friendsInMelee = aliveModels(state, shooter.side).filter(f => f.uid !== shooter.uid && inContact(f, target));
  const scatter = friendsInMelee.length > 0 ? d6(rng) : 6;
  if (scatter <= 3) {
    friendsInMelee.sort((a, b) => baseDistance(shooter, a) - baseDistance(shooter, b));
    victim = friendsInMelee[0];
    log(state, `Tiro in mischia: ripartizione ${scatter} → colpisce ${short(victim)}`);
  }
  const wr = woundRoll({
    attacker: shooter,
    defender: victim,
    forceOverride: shooter.profile.ranged.str,
    rng,
  });
  applyWounds(victim, wr, state);
  log(state, `${short(shooter)} colpisce ${short(victim)}: ${wr.wounds} ferite${wr.stordito ? ' + Stordito' : ''} [${wr.dice.join(',')} ${wr.location} riga ${wr.rowValue}]${victim.critical ? ' → CRITICO' : !victim.alive ? ' → UCCISO' : ''}`, wr);
  if (useToxic && wr.wounds >= 1 && victim.alive) {
    const twr = toxicWoundRoll(shooter, victim, rng);
    if (twr && !twr.immune) {
      applyWounds(victim, twr, state);
      log(state, `  ↳ Tossico/${shooter.abilities.toxic} su ${short(victim)}: ${twr.wounds} ferite${twr.stordito ? ' +S' : ''}${!victim.alive ? ' → UCCISO' : ''}`, twr);
    }
  }
  state.lastRolls.push({ kind: 'wound', uid: victim.uid, wr });
  return { ok: true, hit: true, roll, diff, wound: wr, victim: victim.uid };
}

export function performDisengage(state, model, method = 'ini') {
  const enemies = enemiesInContact(state, model);
  if (!enemies.length) return { ok: false, reason: 'Non è in contatto con avversari' };
  if (model.wasAssaultedThisTurn) return { ok: false, reason: 'Caricato/ingaggiato in questo turno: disingaggio illegale' };
  const hasFreeSide = [
    { x: model.x - model.w / 2 - 0.6, y: model.y },
    { x: model.x + model.w / 2 + 0.6, y: model.y },
    { x: model.x, y: model.y - model.h / 2 - 0.6 },
    { x: model.x, y: model.y + model.h / 2 + 0.6 },
  ].some(pt => !enemies.some(e => Math.abs(pt.x - e.x) <= e.w / 2 + 0.2 && Math.abs(pt.y - e.y) <= e.h / 2 + 0.2));
  if (!hasFreeSide) return { ok: false, reason: 'Nessun lato completamente libero' };
  const diff = 4 + 2 * enemies.length + (model.routed ? 2 : 0);
  const rng = rngOf(state);
  let roll;
  if (method === 'for') {
    const mySize = ['Piccola', 'Media', 'Grande', 'Molto Grande'].indexOf(model.profile.size);
    if (!enemies.every(e => mySize > ['Piccola', 'Media', 'Grande', 'Molto Grande'].indexOf(e.profile.size))) {
      return { ok: false, reason: 'Disingaggio in forza richiede taglia superiore a tutti gli avversari' };
    }
    const maxRes = Math.max(...enemies.map(e => effectiveStat(e, 'res')));
    roll = statTest({ stat: Math.max(0, effectiveStat(model, 'for') - maxRes), difficulty: diff, rng, label: `FOR disingaggio vs ${diff}` });
  } else {
    roll = statTest({ stat: effectiveStat(model, 'ini'), difficulty: diff, modifier: rollModifier(model, 'ini'), rng, label: `INI disingaggio vs ${diff}` });
  }
  state.lastRolls.push({ kind: 'disengage', uid: model.uid, roll });
  if (roll.success) {
    log(state, `${short(model)} si disingaggia con successo (${roll.final} ≥ ${diff})`, roll);
    model.canMarchAfterDisengage = true;
  } else {
    model.disengageFailed = true;
    model.defenseToken = true;
    log(state, `${short(model)} fallisce il disingaggio: tutti i dadi in difesa`, roll);
  }
  return { ok: true, success: roll.success, roll };
}

export function rallyRouted(state) {
  const rng = rngOf(state);
  for (const m of aliveModels(state).filter(x => x.routed)) {
    if (enemiesInContact(state, m).some(e => e.profile.pau != null)) continue;
    const cor = effectiveCor(state, m);
    const dis = effectiveDis(state, m);
    const useDis = dis.stat + dis.bonus > cor.stat + cor.bonus;
    const roll = statTest({
      stat: useDis ? dis.stat : cor.stat,
      difficulty: 8,
      modifier: useDis ? dis.bonus : cor.bonus,
      rng,
      label: `Raduno ${useDis ? 'DIS' : 'COR'} vs 8`,
    });
    if (roll.success) {
      m.routed = false;
      log(state, `${short(m)} si raduna (${roll.final} ≥ 8)`, roll);
    } else {
      log(state, `${short(m)} resta in rotta (${roll.final} < 8)`, roll);
    }
    state.lastRolls.push({ kind: 'rally', uid: m.uid, roll });
  }
}

export function computeTacticalTest(state) {
  const rng = rngOf(state);
  const results = [];
  for (let side = 0; side < 2; side++) {
    const candidates = aliveModels(state, side).filter(m => m.profile.isCharacter);
    let general = candidates[0] || aliveModels(state, side).sort((a, b) => (b.profile.dis ?? 0) - (a.profile.dis ?? 0))[0];
    const dis = general ? effectiveDis(state, general) : { stat: 0, bonus: -2 };
    const sideAlive = aliveModels(state, side);
    const allParia = sideAlive.length > 0 && sideAlive.every(m => m.abilities?.paria);
    const isPariaDisadv = Boolean(general?.abilities?.paria) && !allParia;
    const dice = isPariaDisadv ? 2 : (general && general.profile.isCharacter && !general.profile.pot ? 2 : 1);
    const roll = statTest({
      stat: dis.stat,
      difficulty: 0,
      dice,
      keepWorst: isPariaDisadv,
      openOnFive: Boolean(general?.abilities?.strategist),
      noFailOne: Boolean(general?.abilities?.rigor),
      modifier: dis.bonus,
      rng,
      label: `Tattica ${state.armies[side].name}`,
    });
    results.push({ side, general, dis, rolls: [roll], final: roll.final });
  }
  const winner = results[0].final > results[1].final ? 0 : results[0].final < results[1].final ? 1 : (rng() < 0.5 ? 0 : 1);
  state.tacticalWinner = winner;
  log(state, `Tiro di Tattica: ${results.map(r => `${state.armies[r.side].name} ${r.final}`).join(' vs ')} → vince ${state.armies[winner].name}`);
  return { winner, results };
}

export function placeTrap(state, model, pos = null) {
  if (!model?.alive || !model.abilities?.artificer) return { ok: false, reason: 'Richiede abilità Artificiere' };
  if (model.trapPlacedThisTurn) return { ok: false, reason: 'Trappola già piazzata in questo turno' };
  const p = pos || { x: model.x, y: model.y + (model.side === 0 ? 4 : -4) };
  if (Math.hypot(p.x - model.x, p.y - model.y) > 8) return { ok: false, reason: 'Troppo lontano (max 8 cm)' };
  state.traps = state.traps || [];
  state.traps.push({ x: p.x, y: p.y, r: 2.5, force: 5, ownerSide: model.side, ownerName: short(model) });
  model.trapPlacedThisTurn = true;
  log(state, `${short(model)} (Artificiere) piazza una trappola`);
  return { ok: true };
}

export function placeBarricade(state, model, pos = null) {
  if (!model?.alive || !model.abilities?.sapper) return { ok: false, reason: 'Richiede abilità Geniere' };
  if (model.barricadePlacedThisTurn) return { ok: false, reason: 'Barricata già piazzata in questo turno' };
  const p = pos || { x: model.x, y: model.y + (model.side === 0 ? 3.5 : -3.5) };
  if (Math.hypot(p.x - model.x, p.y - model.y) > 6) return { ok: false, reason: 'Troppo lontano (max 6 cm)' };
  state.terrain = state.terrain || [];
  state.terrain.push({
    id: `bar_${Date.now()}_${state.terrain.length}`,
    label: 'Barricata (Geniere)',
    kind: 'wall',
    shape: 'rect',
    x: p.x,
    y: p.y,
    w: 6,
    h: 1.5,
    height: 'low',
    blocksMove: false,
  });
  model.barricadePlacedThisTurn = true;
  log(state, `${short(model)} (Geniere) costruisce una barricata`);
  return { ok: true };
}

export function useArtifactPotion(state, model, index = 0) {
  if (!model?.alive || !model.artifactPotions?.length) return { ok: false, reason: 'Nessuna pozione disponibile' };
  const pot = model.artifactPotions.splice(index, 1)[0];
  if (!pot) return { ok: false, reason: 'Pozione non valida' };
  model.statMods = model.statMods || {};
  model.statMods[pot.stat] = (model.statMods[pot.stat] || 0) + pot.bonus;
  model.activeEffects = model.activeEffects || [];
  model.activeEffects.push({ name: pot.name, source: model.uid, statMods: { [pot.stat]: pot.bonus } });
  log(state, `${short(model)} beve ${pot.name}: +${pot.bonus} ${pot.stat.toUpperCase()} per il turno`);
  return { ok: true, pot };
}
