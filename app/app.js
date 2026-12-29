import { UNITS } from './src/data/units.js';
import { MYSTIC } from './src/data/mystic.js';
import { PRESETS } from './src/data/presets.js';
import { TABLE as T, PHASE_LABELS, ACTION_LABELS, effectiveStat, effectiveMoveDist } from './src/engine/rules.js';
import { TERRAIN_PRESETS } from './src/engine/terrain.js';
import { SCENARIOS, computeScenarioVP } from './src/engine/scenarios.js';
import {
  createGame, log, cardRemaining, modelByUid, aliveModels, cleanupCritical,
  serializeState, deserializeState,
} from './src/engine/state.js';
import { beginMatch, enterCombatPhase, endCombat, endMystic, checkVictory } from './src/engine/phases.js';
import {
  beginActivation, playDeclaration, passDeclaration, finishDeclaration, reserveTop, canPass,
  performExclusive, performMarch, performShoot, performDisengage, isFree, chargeTargets,
  engageTargets, effectiveCor, effectiveDis, changeAltitude, activateResolute,
  spendConcentration, rollMutagen, spendMutagen, spendAuthority,
  placeTrap, placeBarricade, useArtifactPotion,
} from './src/engine/actions.js';
import { baseDistance, lineOfSight, moveByDrag } from './src/engine/geometry.js';
import {
  splitMelees, resolveCombat, resolveCombatPhase, combatDiceCount, defaultAllocation,
  startInteractiveCombat, advanceToNextAttack, stepInteractiveAttack, stepInteractivePursuit,
} from './src/engine/combat.js';
import {
  castSpell, invokeMiracle, findSpell, findMiracle, parseRangeCm, parseGemCost,
  parseFervor, resolveDifficulty, faithAuraRadius, mageRank, formatManaElements,
} from './src/engine/mystic.js';
import { validateArmy, spellBudget, parseOfficinaProfiles, importExternalArmyJson } from './src/engine/armyBuilder.js';
import { artifactsForUnit } from './src/engine/artifacts.js';
import { affiliationsForFaction } from './src/engine/affiliations.js';
import { virtuesForUnit } from './src/engine/virtues.js';
import { specialsForUnit, specialCost } from './src/engine/specials.js';
import { GENERATOR_QUESTIONS, generateArmyFromAnswers } from './src/engine/armyGenerator.js';
import { botStep, botCombatOptions, DIFFICULTY_LABELS } from './src/engine/bot.js';
import {
  createBrain, createTrace, learningStep, learningCombatOptions,
  learnFromMatch, trainBrain, WEIGHT_LABELS,
} from './src/engine/learningAi.js';
import { initArenaUi } from './src/ui/arenaUi.js';
import { initDuelUi } from './src/ui/duelUi.js';
import { createReplayController } from './src/ui/replay.js';

const BRAIN_KEY = 'c5_learning_brain_v1';
function loadBrain() {
  try {
    const raw = localStorage.getItem(BRAIN_KEY);
    return createBrain(raw ? JSON.parse(raw) : null);
  } catch { return createBrain(); }
}
function saveBrain(b) {
  try { localStorage.setItem(BRAIN_KEY, JSON.stringify(b)); } catch { /* quota */ }
}
let learningBrain = loadBrain();

const SCALE = 8; // px per cm
const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const board3dEl = document.getElementById('board3d');
const OFFICINA_KEY = 'c5_officina_profiles_v1';
function loadOfficinaProfiles() {
  try {
    const raw = localStorage.getItem(OFFICINA_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}
function saveOfficinaProfiles(list) {
  try { localStorage.setItem(OFFICINA_KEY, JSON.stringify(list)); } catch { /* quota */ }
}

let customOfficinaUnits = loadOfficinaProfiles();
let RUNTIME_UNITS = [...UNITS, ...customOfficinaUnits];
let UNITS_BY_ID = new Map(RUNTIME_UNITS.map(u => [u.id, u]));
let FACTIONS = [...new Set(RUNTIME_UNITS.map(u => u.faction))].sort();
function rebuildCatalog() {
  RUNTIME_UNITS = [...UNITS, ...customOfficinaUnits];
  UNITS_BY_ID = new Map(RUNTIME_UNITS.map(u => [u.id, u]));
  FACTIONS = [...new Set(RUNTIME_UNITS.map(u => u.faction))].sort();
}

let state = null;
let scene3d = null;
const ui = {
  viewMode: '3d', // '3d' | '2d'
  mode: 'vs-ai',  // 'vs-ai' | 'vs-learning' | 'local'
  difficulty: 'normale',
  aiTimer: null,
  learningTrace: createTrace(1),
  selectedUid: null,
  targetMode: null,
  dragUid: null,
  auto: false,
  autoTimer: null,
  restoringReplay: false,
  botMemory: { acted: new Set() },
  customArmies: null,
  // Combattimento interattivo
  selectedMeleeIdx: 0,
  combatAlloc: {},
  combatSession: null,
  // Reazione mistica
  pendingMystic: null,
  // Costruttore d'armate
  builder: null,
};

const el = id => document.getElementById(id);
function worldToCanvas(x, y) { return [(x + T.width / 2) * SCALE, y * SCALE]; }
function canvasToWorld(px, py) { return [px / SCALE - T.width / 2, py / SCALE]; }
const clone = o => JSON.parse(JSON.stringify(o));

const replay = createReplayController({
  el,
  onRestore: restored => {
    stopAuto();
    stopAiTurn();
    state = restored;
    ui.selectedUid = null;
    ui.combatSession = null;
    ui.pendingMystic = null;
    ui.restoringReplay = true;
    draw(); renderUI();
    ui.restoringReplay = false;
  },
});

function newGame(presetId = null, seed = null) {
  const preset = PRESETS.find(p => p.id === presetId) || PRESETS[0];
  const armies = ui.customArmies ? clone(ui.customArmies) : clone(preset.armies);
  const terrain = el('terrainSelect').value || 'rovine';
  const scenario = el('scenarioSelect').value || 'annientamento';
  const diff = el('difficultySelect').value || 'normale';
  ui.difficulty = diff;
  const s = el('seedInput').value.trim();
  stopAiTurn();
  state = createGame({
    armies,
    units: RUNTIME_UNITS,
    terrain,
    scenario,
    difficulty: diff,
    aiDifficulty: [diff, diff],
    seed: seed !== null ? seed : (s ? Number(s) : null),
  });
  ui.selectedUid = null;
  ui.targetMode = null;
  ui.dragUid = null;
  ui.combatSession = null;
  ui.combatAlloc = {};
  ui.pendingMystic = null;
  ui.botMemory = { acted: new Set() };
  ui.learningTrace = createTrace(1);
  if (scene3d) scene3d.resetModels();
  log(state, `Nuova partita: ${ui.customArmies ? 'Armate personalizzate' : preset.name} (terreno: ${terrain})`);
  log(state, 'Trascina le basi per schierare, poi premi «Calcola Tattica».');
  replay.reset(state);
  draw(); renderUI();
}

// ---------- Rendering ----------
function draw() {
  if (!state) return;
  if (ui.viewMode === '3d' && scene3d) {
    scene3d.sync(state, ui);
    return;
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const bg2d = { vuoto: '#496e3b', rovine: '#636946', passo: '#646b73', bosco: '#3e633b' }[state.terrainId] || '#496e3b';
  ctx.fillStyle = bg2d;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Zone di schieramento
  ctx.fillStyle = 'rgba(92,157,237,0.08)';
  ctx.fillRect(0, 0, canvas.width, 30 * SCALE);
  ctx.fillStyle = 'rgba(224,107,92,0.08)';
  ctx.fillRect(0, 90 * SCALE, canvas.width, 30 * SCALE);

  // Griglia
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 1;
  for (let x = -30; x <= 30; x += 10) {
    const [px] = worldToCanvas(x, 0);
    ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, canvas.height); ctx.stroke();
  }
  for (let y = 0; y <= 120; y += 10) {
    const [, py] = worldToCanvas(0, y);
    ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(canvas.width, py); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(232,194,102,0.35)';
  ctx.setLineDash([6, 6]);
  const [, midY] = worldToCanvas(0, 60);
  ctx.beginPath(); ctx.moveTo(0, midY); ctx.lineTo(canvas.width, midY); ctx.stroke();
  ctx.setLineDash([]);

  // Elementi scenici / Terreno
  for (const t of state.terrain || []) {
    const [cx, cy] = worldToCanvas(t.x, t.y);
    const w = t.w * SCALE, h = t.h * SCALE;
    if (t.height === 'high') {
      ctx.fillStyle = '#3c424f';
      ctx.strokeStyle = '#757f94';
      ctx.lineWidth = 2;
      ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
      ctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
    } else {
      ctx.fillStyle = t.kind === 'forest' ? 'rgba(42,92,50,0.68)' : 'rgba(95,88,74,0.68)';
      ctx.strokeStyle = t.kind === 'forest' ? '#6db577' : '#a89f8d';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
      ctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
      ctx.setLineDash([]);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = '9px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${t.label}${t.height === 'high' ? ' [Blocco]' : ' [Cop.]'}`, cx, cy + 3);
  }

  // Obiettivi di scenario, trappole e zone mistiche
  for (const obj of state.objectives || []) {
    const [ox, oy] = worldToCanvas(obj.x, obj.y);
    const deadObj = obj.exploded || obj.burned;
    ctx.strokeStyle = deadObj ? 'rgba(229,111,96,0.65)' : 'rgba(232,194,102,0.8)';
    ctx.fillStyle = deadObj ? 'rgba(229,111,96,0.12)' : 'rgba(232,194,102,0.14)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(ox, oy, obj.r * SCALE, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = deadObj ? '#e56f60' : '#e8c266';
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(deadObj ? '✕' : (obj.tokens ? `${obj.tokens[0]}–${obj.tokens[1]}` : '★'), ox, oy + 3);
  }
  for (const tr of state.traps || []) {
    const [tx, ty] = worldToCanvas(tr.x, tr.y);
    ctx.strokeStyle = '#ff9800';
    ctx.beginPath(); ctx.arc(tx, ty, (tr.r || 2.5) * SCALE, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ff9800'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('⚠', tx, ty + 3);
  }
  for (const z of state.mysticZones || []) {
    const [zx, zy] = worldToCanvas(z.x, z.y);
    ctx.fillStyle = 'rgba(180,90,220,0.22)';
    ctx.strokeStyle = '#c580f0';
    ctx.beginPath(); ctx.arc(zx, zy, (z.r || 5) * SCALE, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('SCHIERAMENTO A', 8, 16);
  ctx.fillText('SCHIERAMENTO B', 8, canvas.height - 8);

  // Modelli
  for (const m of state.models) {
    if (!m.alive || m.status === 'fled') continue;
    const alt = m.altitude || 0;
    const [cx, cy] = worldToCanvas(m.x, m.y);
    const w = m.w * SCALE, h = m.h * SCALE;
    if (alt > 0) {
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(cx - w / 2 + alt * 3, cy - h / 2 + alt * 3, w, h);
    }
    const dy = -alt * 3;
    ctx.fillStyle = m.critical ? '#7a457a' : (m.side === 0 ? 'rgba(92,157,237,0.84)' : 'rgba(224,107,92,0.84)');
    ctx.strokeStyle = ui.selectedUid === m.uid ? '#ffe082' : (alt > 0 ? '#a8e6ff' : '#101217');
    ctx.lineWidth = ui.selectedUid === m.uid ? 3 : 1.5;
    ctx.fillRect(cx - w / 2, cy - h / 2 + dy, w, h);
    ctx.strokeRect(cx - w / 2, cy - h / 2 + dy, w, h);
    if (alt > 0) {
      ctx.fillStyle = '#a8e6ff';
      ctx.font = 'bold 8px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`Q${alt}`, cx + w / 2 - 2, cy + h / 2 + dy - 2);
    }

    if (m.routed) {
      ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx - w / 2, cy - h / 2 + dy); ctx.lineTo(cx + w / 2, cy + h / 2 + dy); ctx.stroke();
    }
    if (m.stordito) {
      ctx.fillStyle = '#ff9800';
      ctx.beginPath(); ctx.arc(cx + w / 2 - 4, cy - h / 2 + dy + 4, 3, 0, Math.PI * 2); ctx.fill();
    }
    if (m.cover) {
      ctx.strokeStyle = '#8bc34a'; ctx.lineWidth = 2;
      ctx.strokeRect(cx - w / 2 - 2, cy - h / 2 + dy - 2, w + 4, h + 4);
    }
    if (m.wounds > 0) {
      ctx.fillStyle = '#1a1a1a';
      ctx.fillRect(cx - w / 2, cy + h / 2 + dy - 7, w, 7);
      ctx.fillStyle = '#ff6b6b';
      ctx.font = 'bold 8px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(m.critical ? 'CRIT' : `${m.wounds}/${m.profile.wounds}`, cx, cy + h / 2 + dy - 1);
    }
    if (w >= 16) {
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 8px sans-serif';
      ctx.textAlign = 'center';
      const tag = m.profile.name.split(' ').slice(0, 2).join(' ').slice(0, 10);
      ctx.fillText(tag, cx, cy - h / 2 + dy + 9);
    }
  }

  // Cerchio portata azione/magia
  if (ui.targetMode && ui.selectedUid) {
    const m = modelByUid(state, ui.selectedUid);
    if (m) {
      let rangeCm = effectiveMoveDist(m, 2);
      if (ui.targetMode === 'target-tirare' || ui.targetMode === 'target-tirare-tox') rangeCm = m.profile.ranged?.range[2] || 60;
      else if (ui.targetMode === 'dest-copertura' || ui.targetMode === 'dest-marciare') rangeCm = effectiveMoveDist(m, 1);
      else if (ui.targetMode.startsWith('spell:')) {
        const sp = findSpell(ui.targetMode.slice(6));
        const rc = sp ? parseRangeCm(sp) : 15;
        rangeCm = rc === Infinity ? 120 : (rc === 'aura' ? faithAuraRadius(m) : rc);
      } else if (ui.targetMode.startsWith('miracle:')) {
        const mi = findMiracle(ui.targetMode.slice(8));
        const rc = mi ? parseRangeCm(mi) : 15;
        rangeCm = rc === Infinity ? 120 : (rc === 'aura' ? faithAuraRadius(m) : rc);
      }
      ctx.strokeStyle = '#ffe082'; ctx.lineWidth = 2; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.arc(...worldToCanvas(m.x, m.y), rangeCm * SCALE, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

// ---------- UI principale ----------
function addBtn(parent, text, fn, cls = '', disabled = false) {
  const b = document.createElement('button');
  b.textContent = text; b.className = cls; b.disabled = disabled;
  b.onclick = fn; parent.appendChild(b);
  return b;
}

function finalizeLearningIfEnded() {
  if (!state || state.phase !== 'ended' || ui.mode !== 'vs-learning' || state._learningSaved) return;
  state._learningSaved = true;
  const oppRating = ui.auto ? ({ facile: 800, normale: 1050, difficile: 1250, impossibile: 1450 }[ui.difficulty] || 1050) : 1200;
  const res = learnFromMatch(learningBrain, ui.learningTrace, state, 1, oppRating);
  saveBrain(learningBrain);
  const topCh = Object.entries(res.delta).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3)
    .map(([k, d]) => `${WEIGHT_LABELS[k] || k} ${d > 0 ? '+' : ''}${d.toFixed(2)}`).join(', ');
  log(state, `🧠 IA Evolutiva ha appreso dalla partita #${learningBrain.games} (${res.won ? 'Vittoria' : 'Sconfitta'}, Rating ${learningBrain.rating}${topCh ? ' · ' + topCh : ''})`);
}

function renderUI() {
  if (!state) return;
  finalizeLearningIfEnded();
  const vp = computeScenarioVP(state);
  const turnCap = state.maxTurns ? `/${state.maxTurns}` : '';
  const phaseLabel = PHASE_LABELS[state.phase] || state.phase;
  const side = state.activeSide ?? state.tacticalWinner ?? 0;
  const sideName = state.armies?.[side]?.name || (side === 0 ? 'Armata A' : 'Armata B');
  const isAiControlled = (ui.mode === 'vs-ai' || ui.mode === 'vs-learning') && side === 1;
  const isHumanVsAi = (ui.mode === 'vs-ai' || ui.mode === 'vs-learning');
  const turnOwner = state.phase === 'deploy' ? 'Schieramento'
    : state.phase === 'strategic' ? `Iniziativa: ${sideName}`
    : state.phase === 'ended' ? 'Partita terminata'
    : (isAiControlled ? `Turno IA: ${sideName}` : `Tocca a te: ${sideName}`);

  el('turnInfo').textContent = `Turno ${state.turn}${turnCap} — ${phaseLabel} · ${turnOwner}`;
  el('turnInfo').dataset.owner = isAiControlled ? 'ai' : (state.phase === 'ended' ? 'ended' : 'player');
  const yourSide = isHumanVsAi ? 'Tu = Armata A (blu) · IA = Armata B (rossa)' : 'Armata A (blu) · Armata B (rossa)';
  el('deckInfo').textContent = `${yourSide} · PV ${vp[0]}–${vp[1]} · Carte A ${cardRemaining(state, 0)} | B ${cardRemaining(state, 1)} · Aut ${state.authority?.[0] || 0}/${state.authority?.[1] || 0}`;
  el('hint').textContent = ui.targetMode
    ? (ui.targetMode.startsWith('spell:') || ui.targetMode.startsWith('miracle:')
      ? `Modalità ${ui.targetMode.split(':')[1]}: clicca un bersaglio (Esc per annullare)`
      : `Modalità ${ACTION_LABELS[ui.targetMode.replace('target-', '')] || ui.targetMode}: clicca destinazione/bersaglio (Esc per annullare)`)
    : (state.phase === 'deploy' ? 'Schieramento: trascina le tue miniature nella tua zona, poi premi «Calcola Tattica».'
       : state.phase === 'strategic' ? 'Fase strategica: premi «Inizia Attivazione» per iniziare il turno.'
       : state.phase === 'activation'
         ? (isAiControlled
           ? `Sta giocando l'IA (${sideName}). Premi il pulsante turno IA se serve.`
           : (!state.declaration
             ? `Tocca a te (${sideName}): premi «Gioca carta» per attivare le miniature, poi selezionale e muovile.`
             : 'Tocca a te: 1) seleziona una miniatura attiva 2) scegli un\'azione (Correre/Marciare/Carica/Tiro/Magia) 3) clicca sul campo o sul bersaglio.'))
         : '');

  const phaseCtl = el('phaseControls');
  phaseCtl.innerHTML = '';

  if (state.phase === 'deploy') {
    addBtn(phaseCtl, 'Calcola Tattica', () => { beginMatch(state); draw(); renderUI(); }, 'primary');
  } else if (state.phase === 'strategic') {
    addBtn(phaseCtl, 'Inizia Attivazione', () => {
      beginActivation(state, state.tacticalWinner);
      draw(); renderUI();
    }, 'primary');
  } else if (state.phase === 'activation') {
    const side = state.activeSide;
    const isAiTurn = (ui.mode === 'vs-ai' || ui.mode === 'vs-learning') && side === 1;
    if (isAiTurn) {
      const lbl = ui.mode === 'vs-learning'
        ? `🧠 Turno IA Evolutiva (Rating ${learningBrain.rating})...`
        : `🤖 Turno IA (${DIFFICULTY_LABELS[ui.difficulty]})...`;
      addBtn(phaseCtl, lbl, () => runSingleAiStep(), 'secondary');
      scheduleAiTurn();
    } else if (!state.declaration) {
      addBtn(phaseCtl, `Gioca carta (${state.armies[side].name})`, () => {
        const r = playDeclaration(state, side);
        if (!r.ok) el('hint').textContent = r.reason;
        draw(); renderUI();
      }, 'primary', state.deck[side].length === 0);
      if (state.reserve[side].length && state.deck[side].length) {
        addBtn(phaseCtl, 'Carta + Riserva', () => {
          const r = playDeclaration(state, side, { includeReserve: true });
          if (!r.ok) el('hint').textContent = r.reason;
          draw(); renderUI();
        });
      }
      addBtn(phaseCtl, 'Metti in riserva', () => {
        const r = reserveTop(state, side);
        if (!r.ok) el('hint').textContent = r.reason;
        draw(); renderUI();
      }, '', state.deck[side].length === 0 || state.reserveUsed[side] >= state.reserveLimit[side]);
      if (state.reserve[side].length) {
        addBtn(phaseCtl, 'Gioca riserva', () => {
          const r = playDeclaration(state, side, { reserveOnly: true });
          if (!r.ok) el('hint').textContent = r.reason;
          draw(); renderUI();
        });
      }
      addBtn(phaseCtl, 'Passa', () => {
        const r = passDeclaration(state, side);
        if (!r.ok) el('hint').textContent = r.reason;
        draw(); renderUI();
      }, '', !canPass(state, side));
      if ((state.authority?.[side] || 0) > 0) {
        addBtn(phaseCtl, `Autorità: Passa (${state.authority[side]})`, () => {
          const r = spendAuthority(state, side, 'pass');
          if (!r.ok) el('hint').textContent = r.reason;
          draw(); renderUI();
        }, 'secondary');
        addBtn(phaseCtl, 'Autorità: Blocca passo', () => {
          const r = spendAuthority(state, side, 'blockPass');
          if (!r.ok) el('hint').textContent = r.reason;
          draw(); renderUI();
        }, 'secondary');
      }
      addBtn(phaseCtl, 'Vai a Combattimento', () => {
        enterCombatPhase(state);
        ui.combatSession = null; ui.combatAlloc = {}; ui.selectedMeleeIdx = 0;
        draw(); renderUI();
      }, 'danger');
    } else {
      addBtn(phaseCtl, 'Termina dichiarazione', () => {
        finishDeclaration(state); ui.pendingMystic = null; draw(); renderUI();
      }, 'primary');
      addBtn(phaseCtl, 'Vai a Combattimento', () => {
        enterCombatPhase(state);
        ui.combatSession = null; ui.combatAlloc = {}; ui.selectedMeleeIdx = 0;
        draw(); renderUI();
      }, 'danger');
    }
  } else if (state.phase === 'combat') {
    const combats = splitMelees(state);
    if (combats.length && !ui.combatSession) {
      addBtn(phaseCtl, 'Risolvi tutte (auto)', () => {
        const cOpts = ui.mode === 'vs-learning' ? learningCombatOptions(state, learningBrain, 1, ui.learningTrace)
          : ui.mode === 'vs-ai' ? botCombatOptions(state) : {};
        resolveCombatPhase(state, cOpts);
        cleanupCritical(state); checkVictory(state);
        draw(); renderUI();
      }, 'secondary');
    }
    addBtn(phaseCtl, 'Fase Mistica', () => {
      ui.combatSession = null;
      endCombat(state); draw(); renderUI();
    }, combats.length ? '' : 'primary');
  } else if (state.phase === 'mystic') {
    addBtn(phaseCtl, 'Mantenimento / Nuovo turno', () => { endMystic(state); draw(); renderUI(); }, 'primary');
  } else if (state.phase === 'ended') {
    addBtn(phaseCtl, 'Nuova partita', () => newGame(), 'primary');
  }

  // Azioni sul modello selezionato
  const actCtl = el('actionControls');
  actCtl.innerHTML = '';
  const sel = ui.selectedUid && modelByUid(state, ui.selectedUid);
  const canAct = state.phase === 'activation' && state.declaration && sel && sel.alive
    && state.declaration.side === sel.side && state.declaration.cardIds.includes(sel.cardId);
  if (canAct) {
    const toggle = (mode, label, cls = '') => addBtn(actCtl, label, () => {
      ui.targetMode = ui.targetMode === mode ? null : mode;
      ui.pendingMystic = null;
      draw(); renderUI();
    }, cls + (ui.targetMode === mode ? ' active' : ''));
    if (isFree(sel, state)) {
      toggle('dest-correre', 'Correre');
      toggle('dest-copertura', 'Copertura');
      toggle('dest-marciare', 'Marciare');
      if (chargeTargets(state, sel).length) toggle('target-caricare', 'Caricare', 'primary');
      if (engageTargets(state, sel).length) toggle('target-ingaggiare', 'Ingaggiare');
    } else {
      addBtn(actCtl, 'Disingaggio (INI)', () => { performDisengage(state, sel, 'ini'); draw(); renderUI(); });
      addBtn(actCtl, 'Disingaggio (FOR)', () => { performDisengage(state, sel, 'for'); draw(); renderUI(); });
    }
    if (sel.profile.ranged && isFree(sel, state)) {
      toggle('target-tirare', 'Tirare');
      if (sel.hasToxicToken) toggle('target-tirare-tox', `Tirare (Tossico/${sel.abilities.toxic})`, 'secondary');
    }
    if (sel.abilities?.flight && isFree(sel, state) && !sel.changedAltitudeThisTurn) {
      if ((sel.altitude || 0) < 2) {
        addBtn(actCtl, `↑ Quota ${(sel.altitude || 0) + 1}`, () => {
          const r = changeAltitude(state, sel, (sel.altitude || 0) + 1);
          if (!r.ok) el('hint').textContent = r.reason;
          draw(); renderUI();
        });
      }
      if ((sel.altitude || 0) > 0) {
        addBtn(actCtl, `↓ Quota ${(sel.altitude || 0) - 1}`, () => {
          const r = changeAltitude(state, sel, (sel.altitude || 0) - 1);
          if (!r.ok) el('hint').textContent = r.reason;
          draw(); renderUI();
        });
      }
    }
    if (sel.abilities?.resolute && !sel.resoluteUsed && !sel.resoluteActive) {
      addBtn(actCtl, `Risolutezza/${sel.abilities.resolute}`, () => { activateResolute(state, sel); renderUI(); }, 'secondary');
    }
    if (sel.mutagenDie) {
      addBtn(actCtl, `Tira Mutageno/${sel.abilities.mutagen}`, () => { rollMutagen(state, sel); renderUI(); }, 'secondary');
    }
    if ((sel.mutagenPool || 0) > 0) {
      for (const sk of ['att', 'for', 'dif', 'ini']) {
        addBtn(actCtl, `Mut +1 ${sk.toUpperCase()} (${sel.mutagenPool})`, () => { spendMutagen(state, sel, sk); renderUI(); });
      }
    }
    if ((sel.concentrationPool || 0) > 0) {
      for (const sk of ['att', 'for', 'dif', 'ini']) {
        addBtn(actCtl, `Conc +1 ${sk.toUpperCase()} (${sel.concentrationPool})`, () => { spendConcentration(state, sel, sk); renderUI(); });
      }
    }
    if (sel.abilities?.artificer && !sel.trapPlacedThisTurn && isFree(sel, state)) {
      addBtn(actCtl, '⚠ Piazza Trappola', () => {
        const r = placeTrap(state, sel);
        if (!r.ok) el('hint').textContent = r.reason;
        draw(); renderUI();
      }, 'secondary');
    }
    if (sel.abilities?.sapper && !sel.barricadePlacedThisTurn && isFree(sel, state)) {
      addBtn(actCtl, '🧱 Piazza Barricata', () => {
        const r = placeBarricade(state, sel);
        if (!r.ok) el('hint').textContent = r.reason;
        draw(); renderUI();
      }, 'secondary');
    }
    if (sel.artifactPotions?.length) {
      sel.artifactPotions.forEach((pot, pIdx) => {
        addBtn(actCtl, `🧪 ${pot.name}`, () => {
          useArtifactPotion(state, sel, pIdx);
          renderUI();
        }, 'secondary');
      });
    }
    if (sel.isMage && !sel.routed && sel.spells?.length) {
      for (const sName of sel.spells) toggle(`spell:${sName}`, `✦ ${sName}`, 'secondary');
    }
    if (sel.isBeliever && !sel.routed && sel.miracles?.length) {
      for (const mName of sel.miracles) toggle(`miracle:${mName}`, `✧ ${mName}`, 'secondary');
    }
  }

  renderMysticReaction();
  renderCombatPanel();
  renderLearningCard();
  renderSelected();
  renderArmies();
  renderLog();
  if (!ui.restoringReplay) replay.record(state);
}

// ---------- Pannello reazioni Magia / Fede ----------
function renderMysticReaction() {
  const box = el('mysticBox');
  const pm = ui.pendingMystic;
  if (!pm || state.phase !== 'activation') { box.classList.add('hidden'); return; }
  const caster = modelByUid(state, pm.casterUid);
  const target = modelByUid(state, pm.targetUid);
  if (!caster || !target) { box.classList.add('hidden'); return; }

  box.classList.remove('hidden');
  const isSpell = pm.kind === 'spell';
  const card = isSpell ? findSpell(pm.name) : findMiracle(pm.name);
  const diff = resolveDifficulty(card, caster, target);
  const baseCost = isSpell ? parseGemCost(card) : parseFervor(card);
  const resPool = isSpell ? caster.mana : (caster.ft ?? 0);
  const maxExtra = Math.max(0, Math.min(3, resPool - baseCost));

  const all = aliveModels(state);
  const oppMages = isSpell ? aliveModels(state, 1 - caster.side).filter(m => {
    if (!m.isMage || m.routed || m.mana < 1) return false;
    const lim = { Iniziato: 20, Adepto: 30, Maestro: 40, Virtuoso: 50 }[mageRank(m)];
    return parseRangeCm(card) === Infinity
      || (lineOfSight(m, caster, all, state.terrain).state !== 'none' && baseDistance(m, caster) <= lim)
      || (lineOfSight(m, target, all, state.terrain).state !== 'none' && baseDistance(m, target) <= lim);
  }) : [];
  const oppBelievers = !isSpell ? aliveModels(state, 1 - caster.side).filter(m =>
    m.isBeliever && !m.routed && (m.ft ?? 0) >= 1 && lineOfSight(m, caster, all, state.terrain).state !== 'none'
  ) : [];

  box.innerHTML = `
    <strong>${isSpell ? '✦ Lancio Magia' : '✧ Invocazione Miracolo'}: ${card.name}</strong>
    <div class="combat-row"><span class="who">${caster.profile.name} → ${target.profile.name} (Diff ${diff}, Costo ${baseCost})</span></div>
    <div class="combat-row">
      <label>${isSpell ? 'Gemme Maestria (+d6)' : 'Rinforzo F.T. (+d6)'}
        <select id="mysticExtra">${[...Array(maxExtra + 1)].map((_, i) => `<option value="${i}">+${i}</option>`).join('')}</select>
      </label>
    </div>
    ${isSpell && oppMages.length && !(ui.mode !== 'local' && caster.side === 0) ? `
    <div class="combat-row">
      <label>Contromagia (${oppMages[0].profile.name}, Mana ${oppMages[0].mana})
        <select id="mysticCounter">
          <option value="none">Nessuna</option>
          <option value="contrasto">Contrasto (1 gemma)</option>
          <option value="assorbimento">Assorbimento (pari gemme)</option>
        </select>
      </label>
    </div>` : (isSpell && oppMages.length ? `<div class="combat-row"><small>Contromagia IA (${oppMages[0].profile.name}) automatica</small></div>` : '')}
    ${!isSpell && oppBelievers.length && !(ui.mode !== 'local' && caster.side === 0) ? `
    <div class="combat-row">
      <label>Censura (${oppBelievers[0].profile.name}, F.T. ${oppBelievers[0].ft})
        <select id="mysticCensor">${[...Array(Math.min(4, oppBelievers[0].ft) + 1)].map((_, i) => `<option value="${i}">-${i} F.T.</option>`).join('')}</select>
      </label>
    </div>` : (!isSpell && oppBelievers.length ? `<div class="combat-row"><small>Censura IA (${oppBelievers[0].profile.name}) automatica</small></div>` : '')}
    <div class="btn-row" id="mysticBtns"></div>
  `;
  const btns = el('mysticBtns');
  addBtn(btns, isSpell ? 'Lancia' : 'Invoca', () => {
    const extra = Number(el('mysticExtra')?.value || 0);
    const aiOpp = ui.mode !== 'local' && caster.side === 0;
    const aiCounter = ui.mode === 'vs-learning' ? (learningBrain.weights.cCounterMagic > 0 ? 'auto' : 'none') : (ui.difficulty === 'facile' ? 'none' : 'auto');
    let r;
    if (isSpell) {
      const counterMode = aiOpp ? aiCounter : (el('mysticCounter')?.value || 'none');
      r = castSpell(state, caster, card.name, target, {
        mastery: extra,
        counterMode,
        counterMage: oppMages[0] || null,
      });
    } else {
      const censorFt = aiOpp
        ? (ui.difficulty === 'facile' ? 0 : ui.difficulty === 'impossibile' ? 2 : 1)
        : Number(el('mysticCensor')?.value || 0);
      r = invokeMiracle(state, caster, card.name, target, {
        reinforce: extra,
        censorMode: aiOpp ? aiCounter : (censorFt > 0 ? 'manual' : 'none'),
        censor: oppBelievers[0] || null,
        censorFt,
      });
    }
    if (r && !r.ok) el('hint').textContent = r.reason;
    ui.pendingMystic = null;
    draw(); renderUI();
  }, 'primary');
  addBtn(btns, 'Annulla', () => { ui.pendingMystic = null; renderUI(); });
}

// ---------- Pannello interattivo di Combattimento ----------
function renderCombatPanel() {
  const cb = el('combatControls');
  if (state.phase !== 'combat') { cb.classList.add('hidden'); return; }
  const combats = splitMelees(state);
  if (!combats.length && !ui.combatSession) { cb.classList.add('hidden'); return; }
  cb.classList.remove('hidden');
  cb.innerHTML = '';

  // Sessione di combattimento attiva (passo-per-passo o inseguimento)
  const sess = ui.combatSession;
  if (sess) {
    if (sess.stage === 'attack') {
      const next = advanceToNextAttack(state, sess);
      if (next) {
        const { attacker, target } = next;
        const availAtk = attacker.attackDice + (attacker.swordsmanReserve ? 1 : 0);
        const canMaster = attacker.abilities?.masterStrike != null && availAtk >= 2;
        const canFeint = Boolean(attacker.abilities?.feint && (target.defenseDice > 0 || target.attackDice > 0));
        const canSwAtk = Boolean(attacker.swordsmanReserve);
        const canSwDef = Boolean(target.swordsmanReserve);
        const canToxic = Boolean(attacker.hasToxicToken);
        const canSustained = target.defenseDice >= target.attackDice && !target.sustainedDefense;

        cb.innerHTML = `
          <strong>Mischia — Passo ${sess.pass}</strong>
          <div class="combat-row"><span class="who"><b>${attacker.profile.name}</b> (${attacker.attackDice}A${canSwAtk ? '+1R' : ''}) → <b>${target.profile.name}</b> (${target.defenseDice}D${canSwDef ? '+1R' : ''})</span></div>
          <div class="combat-sub">
            <div class="combat-row">
              ${canMaster ? `<label><input type="checkbox" id="cbMaster" /> Colpo da Maestro/${attacker.abilities.masterStrike}</label>` : ''}
              ${canFeint ? `<label><input type="checkbox" id="cbFeint" /> Finta</label>` : ''}
              ${canSwAtk ? `<label><input type="checkbox" id="cbSwAtk" /> Dado Spadaccino (Att)</label>` : ''}
              ${canToxic ? `<label><input type="checkbox" id="cbToxic" /> Tossico/${attacker.abilities.toxic}</label>` : ''}
            </div>
            <div class="combat-row">
              <label>Dadi difesa:
                <select id="cbDefDice">${[...Array(target.defenseDice + 1)].map((_, i) => `<option value="${i}" ${i === Math.min(2, target.defenseDice) ? 'selected' : ''}>${i}</option>`).join('')}</select>
              </label>
              ${canSustained ? `<label><input type="checkbox" id="cbSust" /> Difesa Sostenuta (+2)</label>` : ''}
              ${canSwDef ? `<label><input type="checkbox" id="cbSwDef" /> Dado Spadaccino (Dif)</label>` : ''}
            </div>
          </div>
          <div class="btn-row" id="cbStepBtns" style="margin-top:6px"></div>
        `;
        const btns = el('cbStepBtns');
        addBtn(btns, 'Esegui attacco', () => {
          stepInteractiveAttack(state, sess, {
            useMasterStrike: Boolean(el('cbMaster')?.checked),
            useFeint: Boolean(el('cbFeint')?.checked),
            useSwordsmanAtk: Boolean(el('cbSwAtk')?.checked),
            useToxic: Boolean(el('cbToxic')?.checked),
            defenseDice: Number(el('cbDefDice')?.value ?? 0),
            sustainedDefense: Boolean(el('cbSust')?.checked),
            useSwordsmanDef: Boolean(el('cbSwDef')?.checked),
          });
          if (sess.stage === 'done') { ui.combatSession = null; cleanupCritical(state); checkVictory(state); }
          draw(); renderUI();
        }, 'primary');
        addBtn(btns, 'Completa mischia (auto)', () => {
          let guard = 0;
          while (sess.stage === 'attack' && guard++ < 60) stepInteractiveAttack(state, sess, {});
          while (sess.stage === 'pursuit' && guard++ < 80) stepInteractivePursuit(state, sess, true);
          ui.combatSession = null; cleanupCritical(state); checkVictory(state);
          draw(); renderUI();
        });
        return;
      }
    }
    if (sess.stage === 'pursuit' && sess.pursuitQueue.length) {
      const pm = modelByUid(state, sess.pursuitQueue[0]);
      cb.innerHTML = `<strong>Inseguimento</strong><div class="combat-row"><span class="who">Inseguire con <b>${pm?.profile.name}</b>?</span></div><div class="btn-row" id="cbPurBtns"></div>`;
      const btns = el('cbPurBtns');
      addBtn(btns, 'Insegui (½ MOV)', () => {
        stepInteractivePursuit(state, sess, true);
        if (sess.stage === 'done') { ui.combatSession = null; cleanupCritical(state); checkVictory(state); }
        draw(); renderUI();
      }, 'primary');
      addBtn(btns, 'Resta fermo', () => {
        stepInteractivePursuit(state, sess, false);
        if (sess.stage === 'done') { ui.combatSession = null; cleanupCritical(state); checkVictory(state); }
        draw(); renderUI();
      });
      return;
    }
    ui.combatSession = null;
  }

  // Selezione mischia e ripartizione manuale dei dadi
  if (ui.selectedMeleeIdx >= combats.length) ui.selectedMeleeIdx = 0;
  const combat = combats[ui.selectedMeleeIdx];
  const models = [combat.single, ...combat.opponents].map(u => modelByUid(state, u)).filter(m => m && m.alive);
  if (!ui.combatAlloc[ui.selectedMeleeIdx]) {
    ui.combatAlloc[ui.selectedMeleeIdx] = ui.mode === 'vs-learning'
      ? learningCombatOptions(state, learningBrain, 1, ui.learningTrace).chooseAllocation(state, combat)
      : ui.mode === 'vs-ai'
      ? botCombatOptions(state).chooseAllocation(state, combat)
      : defaultAllocation(state, combat);
  }
  const alloc = ui.combatAlloc[ui.selectedMeleeIdx];

  const header = document.createElement('div');
  header.innerHTML = `<strong>Mischie attive (${combats.length})</strong>`;
  cb.appendChild(header);

  if (combats.length > 1) {
    const selRow = document.createElement('div');
    selRow.className = 'btn-row';
    combats.forEach((c, idx) => {
      const lbl = [c.single, ...c.opponents].map(u => modelByUid(state, u)?.profile.name.split(' ')[0]).join(' vs ');
      addBtn(selRow, `${idx + 1}. ${lbl}`, () => { ui.selectedMeleeIdx = idx; renderCombatPanel(); }, idx === ui.selectedMeleeIdx ? 'active' : '');
    });
    cb.appendChild(selRow);
  }

  for (const m of models) {
    const a = alloc[m.uid] || { attack: 1, defense: 1, furious: false, flurry: 0, reserveDie: false };
    alloc[m.uid] = a;
    const baseDice = combatDiceCount(combat, m);
    const totalDice = baseDice + (a.furious ? 1 : 0) + (a.flurry || 0);
    if (a.attack + a.defense !== totalDice) a.attack = Math.min(totalDice, a.attack);
    a.defense = totalDice - a.attack - (a.reserveDie ? 1 : 0);
    if (a.defense < 0) { a.defense = 0; a.attack = Math.max(0, totalDice - (a.reserveDie ? 1 : 0)); }

    const row = document.createElement('div');
    row.className = 'combat-sub';
    row.innerHTML = `
      <div class="combat-row">
        <span class="who"><b>${m.profile.name}</b> (${m.side === 0 ? 'A' : 'B'}) · <b>${a.attack}A / ${a.defense}D</b>${a.reserveDie ? ' +1Ris' : ''}</span>
        <input type="range" min="0" max="${totalDice - (a.reserveDie ? 1 : 0)}" value="${a.attack}" data-uid="${m.uid}" />
      </div>
      <div class="combat-row">
        ${m.abilities?.furious && !m.routed && !m.disengageFailed ? `<label><input type="checkbox" data-fur="${m.uid}" ${a.furious ? 'checked' : ''} /> Furia (+1 dado, tutto Att)</label>` : ''}
        ${m.abilities?.swordsman ? `<label><input type="checkbox" data-sw="${m.uid}" ${a.reserveDie ? 'checked' : ''} /> Riserva Spadaccino</label>` : ''}
        ${m.abilities?.flurry ? `<label>Sequenza: <select data-fl="${m.uid}">${[...Array(m.abilities.flurry + 1)].map((_, k) => `<option value="${k}" ${a.flurry === k ? 'selected' : ''}>+${k} (-${k} A/D)</option>`).join('')}</select></label>` : ''}
      </div>
    `;
    const slider = row.querySelector('input[type=range]');
    slider.oninput = () => {
      a.attack = Number(slider.value);
      a.defense = totalDice - a.attack - (a.reserveDie ? 1 : 0);
      renderCombatPanel();
    };
    const furCb = row.querySelector('[data-fur]');
    if (furCb) furCb.onchange = () => {
      a.furious = furCb.checked;
      if (a.furious) { a.attack = baseDice + 1 + (a.flurry || 0) - (a.reserveDie ? 1 : 0); a.defense = 0; }
      renderCombatPanel();
    };
    const swCb = row.querySelector('[data-sw]');
    if (swCb) swCb.onchange = () => { a.reserveDie = swCb.checked; renderCombatPanel(); };
    const flSel = row.querySelector('[data-fl]');
    if (flSel) flSel.onchange = () => { a.flurry = Number(flSel.value); renderCombatPanel(); };
    cb.appendChild(row);
  }

  const actions = document.createElement('div');
  actions.className = 'btn-row';
  actions.style.marginTop = '8px';
  addBtn(actions, 'Inizia mischia (passo-passo)', () => {
    ui.combatSession = startInteractiveCombat(state, combat, alloc);
    delete ui.combatAlloc[ui.selectedMeleeIdx];
    if (ui.combatSession.stage === 'done') { ui.combatSession = null; cleanupCritical(state); checkVictory(state); }
    draw(); renderUI();
  }, 'primary');
  addBtn(actions, 'Risolvi questa (auto)', () => {
    const cOpts = ui.mode === 'vs-learning'
      ? { ...learningCombatOptions(state, learningBrain, 1, ui.learningTrace), allocation: alloc }
      : ui.mode === 'vs-ai' ? { ...botCombatOptions(state), allocation: alloc } : { allocation: alloc };
    resolveCombat(state, combat, cOpts);
    delete ui.combatAlloc[ui.selectedMeleeIdx];
    cleanupCritical(state); checkVictory(state);
    draw(); renderUI();
  });
  cb.appendChild(actions);
}

// ---------- Pannello IA Evolutiva ----------
function renderLearningCard() {
  const card = el('learningCard');
  if (ui.mode !== 'vs-learning') { card.classList.add('hidden'); return; }
  card.classList.remove('hidden');
  const box = el('learningInfo');
  const b = learningBrain;
  const wr = b.games ? Math.round((b.wins / b.games) * 100) : 0;
  const topW = Object.entries(b.weights)
    .sort((a, c) => Math.abs(c[1]) - Math.abs(a[1]))
    .slice(0, 6);

  box.innerHTML = `
    <div style="margin-bottom:6px;">
      Partite: <b>${b.games}</b> (${b.wins}V / ${b.losses}S / ${b.draws}P · <b>${wr}%</b>) · Rating: <b>${b.rating}</b> · Esplorazione: ${Math.round(b.exploration * 100)}%
    </div>
    <table>
      ${topW.map(([k, v]) => {
        const d = b.lastDelta?.[k];
        const dStr = d ? ` <small style="color:${d > 0 ? '#8bc34a' : '#ff7a7a'}">(${d > 0 ? '+' : ''}${d})</small>` : '';
        return `<tr><td>${WEIGHT_LABELS[k] || k}</td><td><b>${v.toFixed(2)}</b>${dStr}</td></tr>`;
      }).join('')}
    </table>
    <div class="btn-row" id="learnBtns" style="margin-top:8px;"></div>
  `;
  const btns = el('learnBtns');
  const runBatch = (oppDiff, n) => {
    const res = trainBrain(learningBrain, {
      games: n,
      presets: PRESETS,
      units: UNITS,
      opponentDiff: oppDiff,
      terrain: el('terrainSelect').value || 'rovine',
      scenario: el('scenarioSelect').value || 'annientamento',
    });
    saveBrain(learningBrain);
    el('hint').textContent = `Addestramento +${n} vs ${DIFFICULTY_LABELS[oppDiff]}: ${res.wins}/${n} vittorie (${res.winRate}%), Rating ${res.rating}.`;
    renderLearningCard();
  };
  addBtn(btns, 'Allena +10 (vs Normale)', () => runBatch('normale', 10), 'primary');
  addBtn(btns, 'Allena +10 (vs Difficile)', () => runBatch('difficile', 10), 'secondary');
  addBtn(btns, '⬇ Esporta', () => {
    const blob = new Blob([JSON.stringify(learningBrain, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'ia-evolutiva-c5.json'; a.click();
  });
  addBtn(btns, '⬆ Importa', () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json';
    inp.onchange = () => {
      const f = inp.files?.[0]; if (!f) return;
      f.text().then(txt => { learningBrain = createBrain(JSON.parse(txt)); saveBrain(learningBrain); renderLearningCard(); });
    };
    inp.click();
  });
  addBtn(btns, '↺ Azzera', () => {
    learningBrain = createBrain();
    saveBrain(learningBrain);
    renderLearningCard();
  }, 'danger');
}

// ---------- Selezione / Armate / Log ----------
function renderSelected() {
  const m = ui.selectedUid && modelByUid(state, ui.selectedUid);
  const box = el('selectedInfo');
  if (!m || !m.alive) { box.textContent = 'Clicca un modello sul campo.'; return; }
  const p = m.profile;
  const stat = k => effectiveStat(m, k);
  const flags = [];
  if (m.critical) flags.push('<span class="tag warn">CRITICO (Accanito)</span>');
  if ((m.altitude || 0) > 0) flags.push(`<span class="tag ok">Quota ${m.altitude}</span>`);
  if (m.routed) flags.push('<span class="tag warn">ROTTA</span>');
  if (m.stordito) flags.push('<span class="tag warn">STORDITO</span>');
  if (m.chargePenalty) flags.push('<span class="tag warn">CARICATO</span>');
  if (m.cover) flags.push('<span class="tag ok">COPERTURA</span>');
  if (m.hasToxicToken) flags.push(`<span class="tag ok">Tossico/${m.abilities.toxic}</span>`);
  if (m.resoluteActive) flags.push(`<span class="tag ok">Risolutezza +${m.abilities.resolute}</span>`);
  if (m.mutagenPool > 0) flags.push(`<span class="tag ok">Mutageno ${m.mutagenPool}</span>`);
  if (m.concentrationPool > 0) flags.push(`<span class="tag ok">Conc ${m.concentrationPool}</span>`);
  if (m.isMage) flags.push(`<span class="tag">Mana ${m.mana}/${m.maxMana}${formatManaElements(m)}</span>`);
  if (m.isBeliever) flags.push(`<span class="tag">F.T. ${m.ft ?? 0} (Fede ${m.fede ?? 0})</span>`);
  if (m.affiliation) flags.push(`<span class="tag gold">${m.affiliation}</span>`);
  if (m.artifacts?.length) flags.push(...m.artifacts.map(a => `<span class="tag gold">⚱ ${a}</span>`));
  if (m.virtues?.length) flags.push(...m.virtues.map(v => `<span class="tag ok">☩ ${v}</span>`));
  if (m.specials?.length) flags.push(...m.specials.map(sp => `<span class="tag gold">★ ${sp}</span>`));
  if (m.activeEffects?.length) flags.push(...m.activeEffects.map(e => `<span class="tag ok">${e.name}</span>`));
  const cor = effectiveCor(state, m), dis = effectiveDis(state, m);
  const cpLabel = p.pau != null ? `PAU ${p.pau}` : `${cor.stat}${cor.bonus ? `+${cor.bonus}` : ''}`;
  const cpKey = p.pau != null ? 'PAU' : 'COR';
  const disVal = `${dis.stat}${dis.bonus ? `+${dis.bonus}` : ''}`;
  box.innerHTML = `
    <div class="ref-card">
      <div class="ref-head">
        <div class="profile-name">${p.name}</div>
        <div class="ref-meta">${p.cost} PA · ${p.size} · ${p.base}</div>
      </div>
      ${flags.length ? `<div class="ref-tags">${flags.join('')}</div>` : ''}
      <div class="stat-strip">
        <div class="stat-cell"><div class="stat-lbl">MOV</div><div class="stat-val">${stat('mov')}</div></div>
        <div class="stat-cell"><div class="stat-lbl">INI</div><div class="stat-val">${stat('ini')}</div></div>
        <div class="stat-cell"><div class="stat-lbl">ATT</div><div class="stat-val">${stat('att')}</div></div>
        <div class="stat-cell"><div class="stat-lbl">FOR</div><div class="stat-val">${stat('for')}</div></div>
        <div class="stat-cell"><div class="stat-lbl">DIF</div><div class="stat-val">${stat('dif')}</div></div>
        <div class="stat-cell"><div class="stat-lbl">RES</div><div class="stat-val">${stat('res')}</div></div>
        <div class="stat-cell"><div class="stat-lbl">TIR</div><div class="stat-val">${p.tir ?? '—'}</div></div>
        <div class="stat-cell"><div class="stat-lbl">${cpKey}</div><div class="stat-val">${p.pau != null ? p.pau : cpLabel}</div></div>
        <div class="stat-cell"><div class="stat-lbl">DIS</div><div class="stat-val">${disVal}</div></div>
      </div>
      <div class="ref-details">
        <div><b>Ferite:</b> ${m.wounds}/${m.profile.wounds} · <b>Possanza:</b> ${p.puissance}${p.airMov ? ` · <b>Volo:</b> ${p.airMov} cm` : ''}</div>
        ${p.ranged ? `<div><b>Tiro:</b> ${p.ranged.name} (For ${p.ranged.str} · ${p.ranged.range.join('-')} cm)</div>` : ''}
        ${p.pot != null ? `<div><b>POT:</b> ${p.pot} (${m.mana}/${m.maxMana} gemme)${m.spells?.length ? ` · <i>${m.spells.join(', ')}</i>` : ''}</div>` : ''}
        ${p.asp ? `<div><b>Aspetti:</b> ${p.asp.replace(/\\/g, '/')} (F.T. ${m.ft ?? 0})${m.miracles?.length ? ` · <i>${m.miracles.join(', ')}</i>` : ''}</div>` : ''}
        <div><b>Abilità:</b> ${p.abilities || '—'}</div>
      </div>
    </div>`;
}

function renderArmies() {
  const isHumanVsAi = (ui.mode === 'vs-ai' || ui.mode === 'vs-learning');
  el('armiesInfo').innerHTML = state.armies.map((a, side) => {
    const owner = isHumanVsAi ? (side === 0 ? ' (TU)' : ' (IA)') : ` (Armata ${side === 0 ? 'A' : 'B'})`;
    const active = state.phase === 'activation' && state.activeSide === side ? ' active-side' : '';
    return `
    <div class="army-box s${side}${active}">
      <h3>${a.name}${owner} (${a.faction})</h3>
      ${state.cards[side].map(c => {
        const cur = state.declaration && state.declaration.cardIds.includes(c.id) && state.declaration.side === side;
        const inDeck = state.deck[side].includes(c.id);
        const cls = cur ? 'current' : (!inDeck ? 'used' : '');
        return `<div class="card-entry ${cls}"><span>${c.label}</span><span>${inDeck ? '●' : '✓'}</span></div>`;
      }).join('')}
    </div>`;
  }).join('');
}

function renderLog() {
  const box = el('log');
  const lines = state.log.slice(-60).map(e => {
    let s = `<div class="log-line"><span class="meta">[T${e.turn}]</span> ${e.text}</div>`;
    if (e.detail) {
      const d = e.detail;
      if (d.final !== undefined) {
        s += `<div class="log-line roll">${d.label || ''}: dadi ${JSON.stringify(d.dice)} → ${d.final}${d.difficulty != null ? ` vs ${d.difficulty}` : ''} ${d.success ? '✓' : ''}</div>`;
      } else if (d.dice) {
        s += `<div class="log-line roll">2d6 ${d.dice.join(',')} · ${d.location} · FOR${d.force}-RES${d.res}=${d.rowValue} → ${d.wounds} ferite${d.stordito ? ' +S' : ''}</div>`;
      }
    }
    return s;
  });
  box.innerHTML = lines.join('');
  box.scrollTop = box.scrollHeight;
}

// ---------- Input canvas ----------
function findModelAt(px, py) {
  const [x, y] = canvasToWorld(px, py);
  let best = null, bestD = 1e9;
  for (const m of state.models) {
    if (!m.alive) continue;
    if (Math.abs(x - m.x) <= m.w / 2 + 0.3 && Math.abs(y - m.y) <= m.h / 2 + 0.3) {
      const d = Math.hypot(x - m.x, y - m.y);
      if (d < bestD) { best = m; bestD = d; }
    }
  }
  return best;
}

function handleBoardClick({ m, x, y }) {
  if (ui.targetMode && ui.selectedUid) {
    const sel = modelByUid(state, ui.selectedUid);
    const mode = ui.targetMode;
    let r;
    if ((mode === 'target-tirare' || mode === 'target-tirare-tox') && m && m.side !== sel.side) {
      r = performShoot(state, sel, m.uid, { useToxic: mode === 'target-tirare-tox' });
    } else if (mode === 'target-caricare' && m && m.side !== sel.side) {
      r = performExclusive(state, sel, 'caricare', { target: m.uid });
    } else if (mode === 'target-ingaggiare' && m && m.side !== sel.side) {
      r = performExclusive(state, sel, 'ingaggiare', { target: m.uid });
    } else if (mode.startsWith('spell:') && m) {
      ui.pendingMystic = { kind: 'spell', casterUid: sel.uid, targetUid: m.uid, name: mode.slice(6) };
    } else if (mode.startsWith('miracle:') && m) {
      ui.pendingMystic = { kind: 'miracle', casterUid: sel.uid, targetUid: m.uid, name: mode.slice(8) };
    } else if (mode.startsWith('dest-')) {
      const action = mode.replace('dest-', '');
      r = action === 'marciare' ? performMarch(state, sel, { x, y })
        : performExclusive(state, sel, action, { dest: { x, y } });
    }
    if (r && !r.ok) el('hint').textContent = r.reason;
    ui.targetMode = null;
    draw(); renderUI();
    return;
  }
  ui.selectedUid = m ? m.uid : null;
  draw(); renderUI();
}

function handleDeployDrag(uid, x, y) {
  const m = modelByUid(state, uid);
  if (!m) return;
  const minY = m.abilities?.scouting ? (m.side === 0 ? 2 : 32) : (m.side === 0 ? 2 : 90);
  const maxY = m.abilities?.scouting ? (m.side === 0 ? 88 : 118) : (m.side === 0 ? 30 : 118);
  const others = aliveModels(state).filter(o => o.uid !== m.uid);
  const next = moveByDrag(m, x, y, others, state.terrain, { minY, maxY });
  m.x = next.x;
  m.y = next.y;
  draw();
}

canvas.addEventListener('pointerdown', ev => {
  if (!state) return;
  const rect = canvas.getBoundingClientRect();
  const px = (ev.clientX - rect.left) * canvas.width / rect.width;
  const py = (ev.clientY - rect.top) * canvas.height / rect.height;
  const [x, y] = canvasToWorld(px, py);
  const m = findModelAt(px, py);

  if (ui.targetMode && ui.selectedUid) {
    handleBoardClick({ m, x, y });
    return;
  }
  if (m && state.phase === 'deploy') {
    ui.selectedUid = m.uid;
    ui.dragUid = m.uid;
    canvas.setPointerCapture(ev.pointerId);
    draw(); renderUI();
    return;
  }
  handleBoardClick({ m, x, y });
});

canvas.addEventListener('pointermove', ev => {
  if (state && ui.dragUid && state.phase === 'deploy') {
    const rect = canvas.getBoundingClientRect();
    const px = (ev.clientX - rect.left) * canvas.width / rect.width;
    const py = (ev.clientY - rect.top) * canvas.height / rect.height;
    const [x, y] = canvasToWorld(px, py);
    handleDeployDrag(ui.dragUid, x, y);
  }
});

canvas.addEventListener('pointerup', () => { ui.dragUid = null; });
canvas.addEventListener('pointercancel', () => { ui.dragUid = null; });
window.addEventListener('pointerup', () => { ui.dragUid = null; });
window.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && (ui.targetMode || ui.pendingMystic)) {
    ui.targetMode = null; ui.pendingMystic = null; draw(); renderUI();
  }
});

// ---------- Costruttore d'Armate ----------
function openBuilder() {
  const preset = PRESETS.find(p => p.id === el('presetSelect').value) || PRESETS[0];
  const baseArmies = ui.customArmies ? clone(ui.customArmies) : clone(preset.armies);
  ui.builder = {
    formatPA: Number(el('formatSelect').value) || 200,
    armies: baseArmies,
    filters: baseArmies.map(a => ({ faction: a.faction || FACTIONS[0], q: '' })),
  };
  el('builderModal').classList.remove('hidden');
  renderBuilder();
}

function renderBuilder() {
  const b = ui.builder;
  if (!b) return;
  const body = el('builderBody');
  body.innerHTML = '';
  b.armies.forEach((army, side) => {
    const f = b.filters[side];
    const col = document.createElement('div');
    col.className = 'builder-side';
    const val = validateArmy(army, UNITS_BY_ID, b.formatPA);
    const matches = RUNTIME_UNITS.filter(u =>
      (f.faction === 'Tutte' || u.faction === f.faction)
      && (!f.q || u.name.toLowerCase().includes(f.q.toLowerCase()))
    ).slice(0, 60);
    const affList = affiliationsForFaction(army.faction);

    col.innerHTML = `
      <div class="builder-controls">
        <strong>Armata ${side === 0 ? 'A' : 'B'}</strong>
        <input data-aname="${side}" value="${army.name}" style="flex:1" />
        <select data-fac="${side}">
          <option value="Tutte">Tutte</option>
          ${FACTIONS.map(fc => `<option value="${fc}" ${f.faction === fc ? 'selected' : ''}>${fc}</option>`).join('')}
        </select>
        <select data-aff="${side}" title="Affiliazione">
          <option value="">Nessuna affiliazione</option>
          ${affList.map(af => `<option value="${af.name}" ${army.affiliation === af.name ? 'selected' : ''}>${af.name}</option>`).join('')}
        </select>
        <input data-q="${side}" value="${f.q}" placeholder="Cerca unità..." style="width:120px" />
      </div>
      <div class="builder-catalog" data-cat="${side}"></div>
      <div class="roster-list" data-ros="${side}"></div>
      <div class="${val.ok ? 'val-ok' : 'val-err'}">
        Totale: <b>${val.totalCost} / ${b.formatPA} PA</b> · Personaggi: ${val.charCost} PA (${val.charCount})${army.affiliation ? ` · <i>${army.affiliation}</i>` : ''}
        ${val.errors.map(e => `<div class="val-err">• ${e}</div>`).join('')}
        ${val.warnings.map(w => `<div class="val-warn">• ${w}</div>`).join('')}
      </div>
    `;
    col.querySelector('[data-aname]').oninput = ev => { army.name = ev.target.value; };
    col.querySelector('[data-fac]').onchange = ev => {
      f.faction = ev.target.value;
      if (ev.target.value !== 'Tutte') { army.faction = ev.target.value; army.affiliation = null; }
      renderBuilder();
    };
    col.querySelector('[data-aff]').onchange = ev => {
      army.affiliation = ev.target.value || null;
      renderBuilder();
    };
    col.querySelector('[data-q]').oninput = ev => { f.q = ev.target.value; renderBuilder(); };

    const cat = col.querySelector('[data-cat]');
    for (const u of matches) {
      const r = document.createElement('div');
      r.className = 'cat-row';
      r.innerHTML = `<span class="nm">${u.name} <small style="color:#9aa3b2">(${u.cost} PA${u.isCharacter ? ' · Pers.' : ''}${u.pot != null ? ` · POT ${u.pot}` : ''}${u.asp ? ' · Fede' : ''})</small></span>`;
      addBtn(r, '+', () => {
        const existing = army.entries.find(e => e.profileId === u.id && !u.isCharacter);
        if (existing) existing.count++;
        else army.entries.push({ profileId: u.id, count: 1 });
        renderBuilder();
      });
      cat.appendChild(r);
    }

    const ros = col.querySelector('[data-ros]');
    army.entries.forEach((entry, idx) => {
      const u = UNITS_BY_ID.get(entry.profileId);
      if (!u) return;
      const r = document.createElement('div');
      r.className = 'roster-row';
      r.innerHTML = `<span class="nm">${u.name} ×${entry.count} (${u.cost * entry.count} PA)</span>`;
      if (u.pot != null) {
        const sSel = document.createElement('select');
        const budget = spellBudget(u);
        sSel.innerHTML = `<option value="">+ Magia (max POT ${budget})</option>` +
          MYSTIC.spells.filter(sp => Number(sp.Potere) <= u.pot).slice(0, 60)
            .map(sp => `<option value="${sp.name}">${sp.name} (P${sp.Potere})</option>`).join('');
        sSel.onchange = () => {
          if (!sSel.value) return;
          entry.spells = entry.spells || [];
          if (!entry.spells.includes(sSel.value)) entry.spells.push(sSel.value);
          renderBuilder();
        };
        r.appendChild(sSel);
      }
      if (u.asp) {
        const mSel = document.createElement('select');
        mSel.innerHTML = '<option value="">+ Miracolo</option>' +
          MYSTIC.miracles.slice(0, 60).map(mi => `<option value="${mi.name}">${mi.name} (F${mi.Fervore})</option>`).join('');
        mSel.onchange = () => {
          if (!mSel.value) return;
          entry.miracles = entry.miracles || [];
          if (!entry.miracles.includes(mSel.value)) entry.miracles.push(mSel.value);
          renderBuilder();
        };
        r.appendChild(mSel);
        const vList = virtuesForUnit(u, army.faction || u.faction);
        if (vList.length) {
          const vSel = document.createElement('select');
          vSel.innerHTML = '<option value="">+ Virtù</option>' +
            vList.map(v => `<option value="${v.name}">${v.name} (${v.cost} PA)</option>`).join('');
          vSel.onchange = () => {
            if (!vSel.value) return;
            entry.virtues = entry.virtues || [];
            if (!entry.virtues.includes(vSel.value)) entry.virtues.push(vSel.value);
            renderBuilder();
          };
          r.appendChild(vSel);
        }
      }
      // Capacità Speciali (v3.5)
      const spList = specialsForUnit(u, army.faction || u.faction, army.affiliation);
      if (spList.length) {
        const spSel = document.createElement('select');
        spSel.innerHTML = '<option value="">+ Speciale</option>' +
          spList.map(sp => `<option value="${sp.name}">${sp.name} (${specialCost(sp.name, u)} PA)</option>`).join('');
        spSel.onchange = () => {
          if (!spSel.value) return;
          entry.specials = entry.specials || [];
          if (!entry.specials.includes(spSel.value)) entry.specials.push(spSel.value);
          renderBuilder();
        };
        r.appendChild(spSel);
      }
      // Artefatti (per Personaggi o chi possiede Artefatto/X)
      if (u.isCharacter || /Artefatto/i.test(u.abilities || '')) {
        const aSel = document.createElement('select');
        const avArt = artifactsForUnit(u, army.faction || u.faction);
        const listArt = [...avArt.faction, ...avArt.common.slice(0, 35)];
        aSel.innerHTML = '<option value="">+ Artefatto</option>' +
          listArt.map(a => `<option value="${a.n}">${a.n} (${a.c} PA)</option>`).join('');
        aSel.onchange = () => {
          if (!aSel.value) return;
          entry.artifacts = entry.artifacts || [];
          if (!entry.artifacts.includes(aSel.value)) entry.artifacts.push(aSel.value);
          renderBuilder();
        };
        r.appendChild(aSel);
      }
      addBtn(r, '-', () => { if (entry.count > 1) entry.count--; else army.entries.splice(idx, 1); renderBuilder(); });
      addBtn(r, '+', () => { entry.count++; renderBuilder(); });
      addBtn(r, '×', () => { army.entries.splice(idx, 1); renderBuilder(); }, 'danger');
      ros.appendChild(r);
      if (entry.spells?.length || entry.miracles?.length || entry.artifacts?.length || entry.virtues?.length || entry.specials?.length) {
        const sub = document.createElement('div');
        sub.style.cssText = 'font-size:11px;color:#b8c7e0;padding-left:8px;';
        sub.textContent = [
          ...(entry.spells || []).map(s => `✦${s}`),
          ...(entry.miracles || []).map(m => `✧${m}`),
          ...(entry.virtues || []).map(v => `☩${v}`),
          ...(entry.specials || []).map(sp => `★${sp}`),
          ...(entry.artifacts || []).map(a => `⚱${a}`),
        ].join(' · ');
        ros.appendChild(sub);
      }
    });
    body.appendChild(col);
  });
}

// ---------- Bot & Inizializzazione ----------
function stopAiTurn() {
  if (ui.aiTimer) { clearTimeout(ui.aiTimer); ui.aiTimer = null; }
}

function runSingleAiStep() {
  stopAiTurn();
  if (!state || ui.auto) return;
  if (state.phase === 'activation' && state.activeSide === 1) {
    if (ui.mode === 'vs-learning') {
      learningStep(state, learningBrain, 1, ui.learningTrace, ui.botMemory);
    } else {
      botStep(state, ui.botMemory);
    }
    draw(); renderUI();
  }
}

function scheduleAiTurn() {
  if (ui.auto || ui.aiTimer) return;
  ui.aiTimer = setTimeout(() => {
    ui.aiTimer = null;
    runSingleAiStep();
  }, 420);
}

function botTick() {
  const alive = ui.mode === 'vs-learning'
    ? learningStep(state, learningBrain, 1, ui.learningTrace, ui.botMemory)
    : botStep(state, ui.botMemory);
  draw(); renderUI();
  if (!alive) stopAuto();
}

function stopAuto() {
  ui.auto = false;
  stopAiTurn();
  if (ui.autoTimer) { clearInterval(ui.autoTimer); ui.autoTimer = null; }
  el('autoBtn').textContent = '▶ Partita automatica';
}

el('presetSelect').innerHTML = PRESETS.map(p => `<option value="${p.id}">${p.name}</option>`).join('');
el('terrainSelect').innerHTML = TERRAIN_PRESETS.map(t => `<option value="${t.id}" ${t.id === 'rovine' ? 'selected' : ''}>${t.name}</option>`).join('');
el('scenarioSelect').innerHTML = SCENARIOS.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
el('modeSelect').onchange = () => {
  ui.mode = el('modeSelect').value;
  el('difficultySelect').parentElement.style.opacity = ui.mode === 'local' ? '0.45' : '1';
  stopAiTurn();
  renderUI();
};
el('difficultySelect').onchange = () => {
  ui.difficulty = el('difficultySelect').value;
  if (state) {
    state.difficulty = ui.difficulty;
    state.aiDifficulty = [ui.difficulty, ui.difficulty];
    log(state, `Difficoltà IA impostata su: ${DIFFICULTY_LABELS[ui.difficulty]}`);
    renderLog();
  }
};
el('presetSelect').onchange = () => { stopAuto(); ui.customArmies = null; newGame(el('presetSelect').value); };
el('terrainSelect').onchange = () => { stopAuto(); newGame(el('presetSelect').value); };
el('scenarioSelect').onchange = () => { stopAuto(); newGame(el('presetSelect').value); };
el('newGameBtn').onclick = () => { stopAuto(); newGame(el('presetSelect').value); };
el('saveGameBtn').onclick = () => {
  localStorage.setItem('c5_saved_game', serializeState(state));
  el('hint').textContent = 'Partita salvata nel browser.';
};
el('loadGameBtn').onclick = () => {
  const raw = localStorage.getItem('c5_saved_game');
  if (!raw) { el('hint').textContent = 'Nessuna partita salvata.'; return; }
  stopAuto();
  const s = el('seedInput').value.trim();
  state = deserializeState(raw, s ? Number(s) : null);
  ui.selectedUid = null; ui.combatSession = null; ui.pendingMystic = null;
  replay.reset(state);
  draw(); renderUI();
  el('hint').textContent = 'Partita ripristinata.';
};
el('builderBtn').onclick = () => { stopAuto(); openBuilder(); };
el('generatorBtn').onclick = () => { stopAuto(); openGenerator(); };
el('startGeneratorBtn').onclick = () => { openGenerator(); };
el('genCloseBtn').onclick = () => el('generatorModal').classList.add('hidden');

// ---------- Generatore Guidato di Armate ----------
let genAnswers = {
  formatPA: '200',
  faction: 'auto',
  combatStyle: 'balanced',
  mystic: 'both',
  structure: 'balanced',
  priority: 'lethal',
  opponent: 'generate_b',
};
let genPreviewArmies = null;

function openGenerator() {
  const qBox = el('genQuestions');
  qBox.innerHTML = '';
  const playableFactions = FACTIONS.filter(f => f !== 'Elementali');
  for (const q of GENERATOR_QUESTIONS) {
    const div = document.createElement('div');
    div.className = 'gen-q';
    const opts = q.id === 'faction'
      ? [...q.options, ...playableFactions.map(f => ({ value: f, label: f }))]
      : q.options;
    div.innerHTML = `
      <label>${q.label}</label>
      <select data-qid="${q.id}">
        ${opts.map(o => `<option value="${o.value}" ${genAnswers[q.id] === o.value ? 'selected' : ''}>${o.label}</option>`).join('')}
      </select>
    `;
    div.querySelector('select').onchange = ev => { genAnswers[q.id] = ev.target.value; };
    qBox.appendChild(div);
  }
  el('generatorModal').classList.remove('hidden');
  runGeneratorPreview();
}

function runGeneratorPreview() {
  const resA = generateArmyFromAnswers(genAnswers, { units: UNITS, mysticData: MYSTIC });
  const preset = PRESETS.find(p => p.id === el('presetSelect').value) || PRESETS[0];
  let armyB = clone(preset.armies[1]);
  let summaryB = null;
  if (genAnswers.opponent === 'generate_b') {
    const altStyles = ['melee', 'ranged', 'mobility', 'balanced'].filter(s => s !== genAnswers.combatStyle);
    const bAns = {
      ...genAnswers,
      faction: 'auto',
      combatStyle: altStyles[Math.floor(Math.random() * altStyles.length)],
    };
    const resB = generateArmyFromAnswers(bAns, { units: UNITS, mysticData: MYSTIC });
    if (resB.army.faction === resA.army.faction) {
      const altFactions = FACTIONS.filter(f => f !== 'Elementali' && f !== resA.army.faction);
      const resB2 = generateArmyFromAnswers({ ...bAns, faction: altFactions[Math.floor(Math.random() * altFactions.length)] }, { units: UNITS, mysticData: MYSTIC });
      armyB = resB2.army; summaryB = resB2.summary;
    } else {
      armyB = resB.army; summaryB = resB.summary;
    }
  }
  genPreviewArmies = [resA.army, armyB];
  el('genEditBtn').disabled = false;
  el('genPlayBtn').disabled = false;

  el('genResult').innerHTML = `
    <div class="gen-army-box">
      <h4>Armata A: ${resA.army.name}</h4>
      <div>${resA.summary.reasons.join(' · ')}</div>
      <ul>${resA.summary.rows.map(r => `<li>${r}</li>`).join('')}</ul>
    </div>
    ${summaryB ? `
    <div class="gen-army-box">
      <h4>Armata B (Avversario): ${armyB.name}</h4>
      <div>${summaryB.reasons.join(' · ')}</div>
      <ul>${summaryB.rows.map(r => `<li>${r}</li>`).join('')}</ul>
    </div>` : `<div class="gen-army-box"><small>Armata B mantenuta dal preset corrente (${armyB.name}).</small></div>`}
  `;
}

el('genRunBtn').onclick = () => runGeneratorPreview();
el('genEditBtn').onclick = () => {
  if (!genPreviewArmies) return;
  ui.customArmies = clone(genPreviewArmies);
  el('formatSelect').value = genAnswers.formatPA;
  el('generatorModal').classList.add('hidden');
  openBuilder();
};
el('genPlayBtn').onclick = () => {
  if (!genPreviewArmies) return;
  ui.customArmies = clone(genPreviewArmies);
  el('generatorModal').classList.add('hidden');
  if (!el('startScreen').classList.contains('hidden')) {
    enterGame({ keepCustom: true });
  } else {
    newGame();
  }
};
el('builderCloseBtn').onclick = () => el('builderModal').classList.add('hidden');
el('formatSelect').onchange = () => { if (ui.builder) { ui.builder.formatPA = Number(el('formatSelect').value); renderBuilder(); } };
el('builderSaveBtn').onclick = () => {
  if (!ui.builder) return;
  localStorage.setItem('c5_saved_rosters', JSON.stringify({ formatPA: ui.builder.formatPA, armies: ui.builder.armies }));
  el('hint').textContent = 'Liste armate salvate nel browser.';
};
el('builderLoadBtn').onclick = () => {
  const raw = localStorage.getItem('c5_saved_rosters');
  if (!raw || !ui.builder) return;
  const data = JSON.parse(raw);
  ui.builder.formatPA = data.formatPA || 200;
  ui.builder.armies = data.armies;
  el('formatSelect').value = String(ui.builder.formatPA);
  renderBuilder();
};
el('builderExportBtn').onclick = () => {
  if (!ui.builder) return;
  const blob = new Blob([JSON.stringify({ formatPA: ui.builder.formatPA, armies: ui.builder.armies }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'armate-c5.json'; a.click();
};
el('builderImportBtn').onclick = () => {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json';
  inp.onchange = () => {
    const f = inp.files?.[0]; if (!f) return;
    f.text().then(txt => {
      const raw = JSON.parse(txt);
      const data = importExternalArmyJson(raw, RUNTIME_UNITS);
      if (data?.armies && ui.builder) {
        ui.builder.formatPA = data.formatPA || 200;
        if (data.armies.length === 1) ui.builder.armies[0] = data.armies[0];
        else ui.builder.armies = data.armies;
        ui.builder.filters = ui.builder.armies.map(a => ({ faction: a.faction || FACTIONS[0], q: '' }));
        el('formatSelect').value = String(ui.builder.formatPA);
        renderBuilder();
      }
    });
  };
  inp.click();
};
el('builderOfficinaBtn').onclick = () => {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json'; inp.multiple = true;
  inp.onchange = async () => {
    let added = 0;
    for (const f of [...inp.files]) {
      try {
        const parsed = parseOfficinaProfiles(JSON.parse(await f.text()));
        for (const p of parsed) {
          customOfficinaUnits = customOfficinaUnits.filter(x => x.id !== p.id);
          customOfficinaUnits.push(p);
          added++;
        }
      } catch { /* ignore */ }
    }
    if (added > 0) {
      saveOfficinaProfiles(customOfficinaUnits);
      rebuildCatalog();
      renderBuilder();
      el('hint').textContent = `Importati ${added} profili dall'Officina (segnati con ⚗).`;
    }
  };
  inp.click();
};
el('builderApplyBtn').onclick = () => {
  if (!ui.builder) return;
  ui.customArmies = clone(ui.builder.armies);
  el('builderModal').classList.add('hidden');
  if (!el('startScreen').classList.contains('hidden')) {
    enterGame({ keepCustom: true });
  } else {
    newGame();
  }
};
el('autoBtn').onclick = () => {
  if (ui.auto) { stopAuto(); return; }
  if (state.phase === 'ended') newGame(el('presetSelect').value);
  ui.combatSession = null; ui.pendingMystic = null;
  ui.auto = true;
  el('autoBtn').textContent = '⏸ Ferma';
  ui.autoTimer = setInterval(botTick, 350);
};

async function init3D() {
  if (scene3d) return true;
  try {
    const { Scene3D } = await import('./src/render3d/scene3d.js');
    scene3d = new Scene3D(board3dEl, {
      isTargetMode: () => Boolean(ui.targetMode),
      onSelect: uid => { ui.selectedUid = uid; draw(); renderUI(); },
      onDragDeploy: (uid, x, y) => handleDeployDrag(uid, x, y),
      onClick: ({ uid, x, y }) => {
        const m = uid ? modelByUid(state, uid) : null;
        handleBoardClick({ m, x, y });
      },
    });
    return true;
  } catch (err) {
    console.warn('3D non disponibile, fallback a vista 2D:', err);
    setViewMode('2d');
    return false;
  }
}

async function setViewMode(mode) {
  ui.viewMode = mode;
  if (mode === '3d') {
    board3dEl.classList.remove('hidden');
    canvas.classList.add('hidden');
    el('viewToggleBtn').textContent = 'Vista: 3D';
    el('camPresetSelect').disabled = false;
    el('reload3dBtn').disabled = false;
    const ok = await init3D();
    if (ok && scene3d) { scene3d.resize(); scene3d.sync(state, ui); }
  } else {
    canvas.classList.remove('hidden');
    board3dEl.classList.add('hidden');
    el('viewToggleBtn').textContent = 'Vista: 2D';
    el('camPresetSelect').disabled = true;
    el('reload3dBtn').disabled = true;
    draw();
  }
}

el('menuToggleBtn').onclick = () => {
  const menu = el('setupMenu');
  const collapsed = menu.classList.toggle('hidden');
  el('menuToggleBtn').classList.toggle('active', !collapsed);
  el('menuToggleBtn').textContent = collapsed ? '☰ Setup ▸' : '☰ Setup ▾';
  if (scene3d) scene3d.resize();
};

const expandBoardBtn = el('expandBoardBtn');
if (expandBoardBtn) {
  expandBoardBtn.onclick = () => {
    const expanded = el('gameShell').classList.toggle('board-expanded');
    expandBoardBtn.classList.toggle('active', expanded);
    expandBoardBtn.textContent = expanded ? '🗗 Riduci' : '⛶ Espandi';
    if (scene3d) requestAnimationFrame(() => scene3d.resize());
  };
}

// ---------- Menu Iniziale ----------
let startSelectedMode = 'vs-ai';

function refreshStartScreen(syncSelects = false) {
  el('startRatingBadge').textContent = `Rating ${learningBrain.rating}`;
  el('startPlayBtn').textContent = startSelectedMode === 'tournament' ? '🏆 Avvia torneo'
    : startSelectedMode === 'statistics' ? '📊 Avvia simulazione'
    : startSelectedMode === 'series' ? '🧪 Apri Prova in Serie'
    : startSelectedMode === 'duel' ? '🤺 Apri Duello 1 vs 1'
    : '⚔ Scendi in Campo';
  try { el('startContinueBtn').disabled = !localStorage.getItem('c5_saved_game'); }
  catch { el('startContinueBtn').disabled = true; }
  if (syncSelects) {
    el('startPresetSelect').value = el('presetSelect').value;
    el('startTerrainSelect').value = el('terrainSelect').value;
    el('startScenarioSelect').value = el('scenarioSelect').value;
    el('startDifficultySelect').value = el('difficultySelect').value;
    el('startViewSelect').value = ui.viewMode;
  }
}

async function enterGame({ restoreSaved = false, keepCustom = false } = {}) {
  stopAuto();
  el('presetSelect').value = el('startPresetSelect').value;
  el('terrainSelect').value = el('startTerrainSelect').value;
  el('scenarioSelect').value = el('startScenarioSelect').value;
  el('difficultySelect').value = el('startDifficultySelect').value;

  const isAuto = startSelectedMode === 'auto';
  ui.mode = isAuto ? 'vs-ai' : startSelectedMode;
  if (!isAuto) el('modeSelect').value = ui.mode;
  ui.difficulty = el('difficultySelect').value;

  el('startScreen').classList.add('hidden');
  el('gameShell').classList.remove('hidden');

  if (restoreSaved) {
    const raw = localStorage.getItem('c5_saved_game');
    if (raw) {
      const s = el('seedInput').value.trim();
      state = deserializeState(raw, s ? Number(s) : null);
      ui.selectedUid = null; ui.combatSession = null; ui.pendingMystic = null;
      replay.reset(state);
    }
  } else {
    if (!keepCustom) ui.customArmies = null;
    newGame(el('presetSelect').value);
  }

  await setViewMode(el('startViewSelect').value || '3d');
  renderUI();
  if (isAuto) {
    ui.auto = true;
    el('autoBtn').textContent = '⏸ Ferma';
    ui.autoTimer = setInterval(botTick, 350);
  }
}

el('startPresetSelect').innerHTML = el('presetSelect').innerHTML;
el('startTerrainSelect').innerHTML = el('terrainSelect').innerHTML;
el('startScenarioSelect').innerHTML = el('scenarioSelect').innerHTML;

for (const btn of document.querySelectorAll('#startModes .mode-card')) {
  btn.onclick = () => {
    document.querySelectorAll('#startModes .mode-card').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    startSelectedMode = btn.dataset.mode;
    el('startDifficultySelect').disabled = ['local', 'vs-learning', 'tournament', 'statistics', 'duel', 'series'].includes(startSelectedMode);
    refreshStartScreen();
  };
}

const arenaUi = initArenaUi({
  el,
  getLearningBrain: () => learningBrain,
  setLearningBrain: b => { learningBrain = b; },
  saveBrain,
  stopAuto,
  refreshStartScreen,
});

const duelUi = initDuelUi({
  el,
  getUnits: () => RUNTIME_UNITS,
  stopAuto,
  refreshStartScreen,
});

el('startBuilderBtn').onclick = () => {
  el('presetSelect').value = el('startPresetSelect').value;
  openBuilder();
};
el('startPlayBtn').onclick = () => {
  if (startSelectedMode === 'tournament' || startSelectedMode === 'statistics' || startSelectedMode === 'series') {
    arenaUi.open(startSelectedMode);
  } else if (startSelectedMode === 'duel') {
    duelUi.open();
  } else {
    enterGame();
  }
};
el('startContinueBtn').onclick = () => enterGame({ restoreSaved: true });
el('homeBtn').onclick = () => {
  stopAuto();
  replay.stopPlay();
  el('gameShell').classList.add('hidden');
  el('startScreen').classList.remove('hidden');
  refreshStartScreen(true);
};

el('viewToggleBtn').onclick = () => setViewMode(ui.viewMode === '3d' ? '2d' : '3d');
el('camPresetSelect').onchange = () => { if (scene3d) scene3d.setCameraPreset(el('camPresetSelect').value); };
el('reload3dBtn').onclick = async () => {
  if (scene3d) {
    await scene3d.reloadModels();
    const s = scene3d.registry.stats;
    el('hint').textContent = `Modelli 3D ricaricati: ${s.stl} STL da Modelli/, ${s.gltf} GLB da assets/models/, ${s.procedural} procedurali.`;
  }
};

replay.bind();
newGame();
refreshStartScreen(true);
