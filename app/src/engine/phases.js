import { aliveModels, log, setPhase, cardRemaining, cleanupCritical, modelByUid } from './state.js';
import { d6 } from './dice.js';
import { computeTacticalTest, rallyRouted, short } from './actions.js';
import { resolveCombatPhase } from './combat.js';
import { recoverMana, distributeFaith, clearMysticEffects, assignDefaultMystic, maintainMysticEffects } from './mystic.js';
import { scoreObjectives, computeScenarioVP } from './scenarios.js';
import { inContact, insideTable, baseDistance } from './geometry.js';
import { applyWounds } from './wound.js';

export { recoverMana, distributeFaith };

export function allocateTurnResources(state) {
  state.authority = state.authority || [0, 0];
  state.authorityUsedThisTurn = [[], []];
  state.blockPassSide = null;
  for (let side = 0; side < 2; side++) {
    const alive = aliveModels(state, side);
    // Autorità: +1 per modello con Autorità, max 1 + Personaggi Guerrieri Puri
    const authModels = alive.filter(m => m.abilities?.authority).length;
    const pureWarriorChars = alive.filter(m => m.profile.isCharacter && !m.isMage && !m.isBeliever).length;
    const maxAuth = 1 + pureWarriorChars;
    if (authModels > 0) {
      state.authority[side] = Math.min(maxAuth, (state.authority[side] || 0) + authModels);
    }
    // Tossico/X: 1 segnalino ogni 100 PA (anche incompleti)
    const toxModels = alive.filter(m => m.abilities?.toxic != null);
    toxModels.forEach(m => { m.hasToxicToken = false; });
    const toxPA = toxModels.reduce((s, m) => s + (m.profile.cost || 0), 0);
    const toxTokens = Math.ceil(toxPA / 100);
    for (let i = 0; i < Math.min(toxTokens, toxModels.length); i++) toxModels[i].hasToxicToken = true;

    // Mutageno/X: 1 dado ogni 100 PA (anche incompleti)
    const mutModels = alive.filter(m => m.abilities?.mutagen != null);
    mutModels.forEach(m => { m.mutagenDie = false; m.mutagenPool = 0; m.mutagenSpent = {}; });
    const mutPA = mutModels.reduce((s, m) => s + (m.profile.cost || 0), 0);
    const mutDice = Math.ceil(mutPA / 100);
    for (let i = 0; i < Math.min(mutDice, mutModels.length); i++) mutModels[i].mutagenDie = true;

    // Concentrazione/X & Risolutezza/X
    for (const m of alive) {
      m.concentrationPool = m.abilities?.concentration || 0;
      m.resoluteUsed = false;
      m.resoluteActive = false;
    }
  }
}

export function processReinforcements(state) {
  const rng = state.rng || Math.random;
  for (let side = 0; side < 2; side++) {
    const queue = state.reinforcements?.[side];
    if (!queue?.length) continue;
    const allies = aliveModels(state, side);
    if (!allies.length) continue;
    // Scegli il combattente con costo PA più basso
    const candidates = queue.map(uid => modelByUid(state, uid)).filter(Boolean)
      .sort((a, b) => (a.profile.cost || 0) - (b.profile.cost || 0));
    const target = candidates[0];
    if (!target) continue;
    const r = d6(rng);
    if (r <= 2) {
      state.reinforcements[side] = queue.filter(u => u !== target.uid);
      log(state, `Rinforzi: ${short(target)} (${r}) rimosso definitivamente dai rinforzi`);
    } else if (r <= 4) {
      log(state, `Rinforzi: ${short(target)} (${r}) resta in attesa`);
    } else {
      const anchor = allies[0];
      const enemies = aliveModels(state, 1 - side);
      const offsets = [[0, -4], [0, 4], [-4, 0], [4, 0], [-6, -6], [6, 6], [-8, 0], [8, 0]];
      let pos = null;
      for (const [dx, dy] of offsets) {
        const px = anchor.x + dx, py = anchor.y + dy;
        const probe = { ...target, x: px, y: py, altitude: 0 };
        if (insideTable(px, py, probe) && !enemies.some(e => inContact(probe, e, 0.4))) {
          pos = { x: px, y: py };
          break;
        }
      }
      if (pos) {
        state.reinforcements[side] = queue.filter(u => u !== target.uid);
        target.alive = true;
        target.critical = false;
        target.status = 'active';
        target.wounds = 0;
        target.stordito = false;
        target.routed = false;
        target.altitude = 0;
        target.mana = 0;
        target.ft = 0;
        target.activeEffects = [];
        target.statMods = {};
        target.rollMods = {};
        target.x = pos.x; target.y = pos.y;
        log(state, `Rinforzi: ${short(target)} (${r}) rientra in campo vicino a ${short(anchor)}!`);
      }
    }
  }
}

export function beginMatch(state) {
  assignDefaultMystic(state);
  allocateTurnResources(state);
  setPhase(state, 'strategic');
  const tactical = computeTacticalTest(state);
  const w = tactical.winner;
  state.reserveLimit = [w === 0 ? 2 : 1, w === 1 ? 2 : 1];
  state.activeSide = w;
  rallyRouted(state);
  return tactical;
}

export function checkVictory(state) {
  const alive0 = aliveModels(state, 0).length;
  const alive1 = aliveModels(state, 1).length;
  if (alive0 === 0 || alive1 === 0) {
    state.winner = alive0 > 0 ? 0 : alive1 > 0 ? 1 : -1;
    state.phase = 'ended';
    log(state, state.winner === -1 ? 'Patta: entrambe le armate annientate'
      : `Vittoria di ${state.armies[state.winner].name}!`);
    return state.winner;
  }
  return null;
}

export function startTurn(state) {
  state.turn++;
  const winner = state.tacticalWinner ?? 0;
  state.reserveLimit = [winner === 0 ? 2 : 1, winner === 1 ? 2 : 1];
  state.reserveUsed = [0, 0];
  state.passed = [false, false];
  state.deck = [state.cards[0].map(c => c.id), state.cards[1].map(c => c.id)];
  state.reserve = [[], []];
  state.models.forEach(m => {
    m.hasActivated = false;
    m.hasPursued = false;
    m.wasAssaultedThisTurn = false;
    m.canMarchAfterDisengage = false;
    m.disengageFailed = false;
    m.stordito = false;
    m.chargePenalty = false;
    m.cover = false;
    m.castThisTurn = [];
    m.beastChargeBonus = 0;
    m.chargedThisTurn = false;
    m.pursuitsDone = 0;
    m.allOutAttack = false;
    m.flurryPenalty = 0;
    m.changedAltitudeThisTurn = false;
    m.altitudeMovePenalty = 0;
    m.landedThisTurn = false;
    m.diving = false;
  });
  clearMysticEffects(state);
  allocateTurnResources(state);
  log(state, `=== TURNO ${state.turn} ===`);
  setPhase(state, 'strategic');
  const tactical = computeTacticalTest(state);
  rallyRouted(state);
  return tactical;
}

export function endStrategic(state, { newTurn = false } = {}) {
  if (newTurn && state.turn > 1) startTurn(state);
  setPhase(state, 'activation');
  state.activeSide = state.tacticalWinner ?? 0;
  state.declaration = null;
  return state;
}

export function endActivation(state, combatOpts = {}) {
  cleanupCritical(state);
  setPhase(state, 'combat');
  state.declaration = null;
  const results = resolveCombatPhase(state, combatOpts);
  cleanupCritical(state);
  checkVictory(state);
  return results;
}

export function enterCombatPhase(state) {
  cleanupCritical(state);
  setPhase(state, 'combat');
  state.declaration = null;
  state.models.forEach(m => { m.hasPursued = false; m.pursuitsDone = 0; m.sustainedDefense = false; m.flurryPenalty = 0; });
}

export function endCombat(state) {
  cleanupCritical(state);
  if (state.phase === 'ended') return state;
  recoverMana(state);
  distributeFaith(state);
  setPhase(state, 'mystic');
  return state;
}

export function endMystic(state) {
  cleanupCritical(state);
  setPhase(state, 'maintenance');
  const rng = state.rng || Math.random;
  // Mantenimento incantesimi/zone/muri durevoli
  maintainMysticEffects(state);

  // Effimero/X, Rigenerazione/X, Cura/X, Meccanico/X
  for (const m of aliveModels(state)) {
    const eph = m.ephemeralTemp ?? m.abilities?.ephemeral;
    if (eph != null && !m.critical) {
      for (let k = 0; k < 2 && m.alive; k++) {
        const de = d6(rng);
        if (de >= eph) {
          applyWounds(m, { wounds: 1, stordito: false }, state);
          log(state, `${short(m)} (Effimero/${eph}) [${de}]: perde 1 ferita${m.alive ? '' : ' → UCCISO'}`);
        } else break;
      }
    }
    if (!m.alive || m.critical) continue;

    const reg = m.abilities?.regeneration;
    if (reg != null && m.wounds > 0) {
      const r1 = d6(rng);
      let healed = 0;
      if (r1 >= reg) {
        m.wounds = Math.max(0, m.wounds - 1);
        healed++;
        if (m.wounds > 0 && d6(rng) >= reg) {
          m.wounds = Math.max(0, m.wounds - 1);
          healed++;
        }
      }
      if (healed > 0) log(state, `${short(m)} (Rigenerazione/${reg}) recupera ${healed} ferite (${m.wounds}/${m.profile.wounds})`);
    }
    const cure = m.abilities?.cure;
    if (cure != null && m.wounds > 0 && !m.routed && d6(rng) >= cure) {
      m.wounds = Math.max(0, m.wounds - 1);
      log(state, `${short(m)} (Cura/${cure}) si cura 1 ferita (${m.wounds}/${m.profile.wounds})`);
    }
    if (m.artifactCurative > 0 && m.wounds >= 2) {
      m.artifactCurative--;
      m.wounds = Math.max(0, m.wounds - 1);
      log(state, `${short(m)} usa Pozione Curativa e recupera 1 ferita`);
    }
    const mech = m.abilities?.mechanic;
    if (mech != null && !m.routed) {
      const allyMech = aliveModels(state, m.side).find(a => a.uid !== m.uid && a.abilities?.construct && a.wounds > 0 && baseDistance(m, a) <= 1.5);
      if (allyMech) {
        const d = d6(rng);
        if (d === 1) {
          applyWounds(allyMech, { wounds: 1, stordito: false }, state);
          log(state, `${short(m)} (Meccanico/${mech}) [1]: danneggia ${short(allyMech)}`);
        } else if (d >= mech) {
          allyMech.wounds = Math.max(0, allyMech.wounds - 1);
          log(state, `${short(m)} (Meccanico/${mech}) [${d}]: ripara ${short(allyMech)}`);
        }
      }
    }
  }
  processReinforcements(state);
  const objGain = scoreObjectives(state);
  if (objGain[0] > 0 || objGain[1] > 0) {
    log(state, `Obiettivi Turno ${state.turn}: ${state.armies[0].name} +${objGain[0]} PV | ${state.armies[1].name} +${objGain[1]} PV`);
  }
  // Si azzerano le condizioni temporanee e si verifica la vittoria
  state.models.forEach(m => {
    m.sustainedDefense = false;
    m.defenseToken = false;
    m.attackDice = 0;
    m.defenseDice = 0;
  });
  checkVictory(state);
  if (state.phase !== 'ended' && state.maxTurns != null && state.turn >= state.maxTurns) {
    const vp = computeScenarioVP(state);
    state.winner = vp[0] > vp[1] ? 0 : vp[1] > vp[0] ? 1 : -1;
    state.phase = 'ended';
    log(state, `Fine scenario (${state.turn} turni): ${state.armies[0].name} ${vp[0]} PV vs ${state.armies[1].name} ${vp[1]} PV → ${state.winner === -1 ? 'Patta' : 'Vince ' + state.armies[state.winner].name}!`);
    return state;
  }
  if (state.phase !== 'ended') {
    log(state, 'Fase di Mantenimento completata: passa al turno successivo');
    startTurn(state);
  }
  return state;
}
