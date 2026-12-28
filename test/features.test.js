import test from 'node:test';
import assert from 'node:assert/strict';

import { UNITS } from '../src/data/units.js';
import { PRESETS } from '../src/data/presets.js';
import {
  shootingDifficulty, performExclusive, performShoot, changeAltitude, activateResolute,
  spendConcentration, rollMutagen, spendMutagen, spendAuthority, canPass,
} from '../src/engine/actions.js';
import { woundRoll, toxicWoundRoll, applyWounds } from '../src/engine/wound.js';
import { effectiveStat } from '../src/engine/rules.js';
import { inContact, lineOfSight, moveToward } from '../src/engine/geometry.js';
import { resolveTerrain } from '../src/engine/terrain.js';
import { createGame, createModel, aliveModels, cleanupCritical, serializeState, deserializeState } from '../src/engine/state.js';
import { resolveCombat, startInteractiveCombat, stepInteractiveAttack, stepInteractivePursuit } from '../src/engine/combat.js';
import { allocateTurnResources, processReinforcements, endMystic } from '../src/engine/phases.js';
import { scoreObjectives, computeScenarioVP } from '../src/engine/scenarios.js';
import { castSpell } from '../src/engine/mystic.js';
import { validateArmy } from '../src/engine/armyBuilder.js';
import { DIFFICULTIES, botCombatOptions, runAutoMatch } from '../src/engine/bot.js';

const seq = (...faces) => { let i = 0; return () => (faces[Math.min(i++, faces.length - 1)] - 0.5) / 6; };
const UNITS_MAP = new Map(UNITS.map(u => [u.id, u]));

test('terreno: pilastri alti bloccano LoS/movimento, muretti danno copertura parziale', () => {
  const terrain = resolveTerrain('rovine');
  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, terrain: 'rovine', seed: 1 });
  const a = st.models[0], b = st.models[1];
  for (const m of st.models) { m.x = -25; m.y = m.side === 0 ? 5 : 115; }
  // Pilastro alto a (-14, 56, 6x6): blocca tra (-14, 45) e (-14, 65)
  a.x = -14; a.y = 45;
  b.x = -14; b.y = 65;
  assert.equal(lineOfSight(a, b, [], terrain).state, 'none');
  const walk = moveToward(a, { x: -14, y: 65 }, 20, [], { terrain });
  assert.ok(walk.y < 53.5, 'deve fermarsi o aggirare il pilastro');

  // Muretto basso a (0, 47, 12x2.5): copertura parziale (+1 al tiro)
  const shooter = createModel(UNITS_MAP.get('wolfen_kaeliss_il_silenzioso_urlante'), 0, 's', 0, { x: 0, y: 40 });
  const target = createModel(UNITS_MAP.get('cadwallon_feditore_d_alahan'), 1, 't', 0, { x: 0, y: 52 });
  st.models.push(shooter, target);
  const sd = shootingDifficulty(st, shooter, target);
  assert.equal(sd.ok, true);
  assert.equal(sd.los.partialCover, true);
  assert.equal(sd.difficulty, 5); // corta 4 + 1 copertura parziale
});

test('abilità: Accanito, Assassino, Flagello, Robustezza, Brutale, Grido di Guerra', () => {
  const base = UNITS_MAP.get('cadwallon_gladiatore_cadwe');
  // Robustezza ignora 1 ferita e stordito
  const rob = createModel({ ...base, abilities: 'Robustezza' }, 0, 'r', 0, { x: 0, y: 10 });
  rob.wounds = 1; rob.stordito = true;
  assert.equal(effectiveStat(rob, 'att'), base.att);

  // Accanito resta critico fino a cleanupCritical
  const acc = createModel({ ...base, abilities: 'Accanito', wounds: 4 }, 0, 'a', 0, { x: 0, y: 10 });
  applyWounds(acc, { wounds: 4, stordito: false });
  assert.equal(acc.alive, true);
  assert.equal(acc.critical, true);
  assert.equal(effectiveStat(acc, 'att'), base.att - 3);
  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, seed: 2 });
  st.models.push(acc);
  cleanupCritical(st);
  assert.equal(acc.alive, false);

  // Assassino (3d6 tieni 2) + Flagello/Wolfen (+1 riga)
  const asn = createModel({ ...base, for: 6, abilities: 'Assassino; Flagello/Wolfen' }, 0, 'as', 0, { x: 0, y: 10 });
  const wolf = createModel({ ...UNITS_MAP.get('wolfen_pentito_wolfen_devozione'), res: 6, abilities: '' }, 1, 'w', 0, { x: 0, y: 20 });
  const wr = woundRoll({ attacker: asn, defender: wolf, assassin: true, rng: seq(1, 3, 5) });
  assert.deepEqual(wr.rolled3, [1, 3, 5]);
  assert.equal(wr.rowValue, 5 + 6 - 6 + 1); // 3+5 tenuti + Flagello -> row 6
});

test('combattimento interattivo passo-passo: Finta, Spadaccino, Contrattacco, Inseguimento', () => {
  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, seed: 12 });
  for (const m of st.models) { m.x = -25; m.y = m.side === 0 ? 5 : 115; }
  const a = createModel({ ...UNITS_MAP.get('cadwallon_isabeau_la_misteriosa_lame'), ini: 8, att: 6, dif: 6, abilities: 'Spadaccino; Finta' }, 0, 'a', 0, { x: 0, y: 50 });
  const b = createModel({ ...UNITS_MAP.get('cadwallon_gladiatore_cadwe'), ini: 2, att: 5, dif: 5, abilities: 'Contrattacco' }, 1, 'b', 0, { x: 0, y: 52.5 });
  st.models.push(a, b);
  const combat = { single: a.uid, opponents: [b.uid] };
  const alloc = {
    [a.uid]: { attack: 1, defense: 0, reserveDie: true },
    [b.uid]: { attack: 0, defense: 2 },
  };
  st.rng = seq(4, 2); // INI: Isabeau vince (8+4 > 2+2)
  const sess = startInteractiveCombat(st, combat, alloc);
  assert.equal(sess.initiativeWinner, 0);
  // Passo 1: Isabeau usa Finta su b -> toglie 1 dado difesa a b
  st.rng = seq(5, 2); // ATT 6+5=11; DIF b (1 dado) 5+2=7 < 11 -> Finta toglie 1 dado!
  const step1 = stepInteractiveAttack(st, sess, { useFeint: true, defenseDice: 1 });
  assert.equal(step1.result.feint, true);
  assert.equal(b.defenseDice, 0);
  // Passo 2: Isabeau usa il dado Spadaccino in attacco e colpisce b
  st.rng = seq(5, 6, 6); // ATT 6+5=11; ferita doppio 6 -> UCCISO
  const step2 = stepInteractiveAttack(st, sess, { useSwordsmanAtk: true, defenseDice: 0 });
  assert.equal(b.alive, false);
  assert.equal(sess.stage, 'pursuit');
  const pur = stepInteractivePursuit(st, sess, false); // sceglie di restare ferma
  assert.equal(pur, null);
  assert.equal(sess.stage, 'done');
});

test('costruttore d armate: validazione composizione C5', () => {
  const valid = validateArmy(PRESETS[0].armies[0], UNITS_MAP, 200);
  assert.equal(valid.ok, true);
  assert.equal(valid.totalCost, 200);

  const noChar = validateArmy({ entries: [{ profileId: 'wolfen_pentito_wolfen_devozione', count: 3 }] }, UNITS_MAP, 200);
  assert.equal(noChar.ok, false);

  const overCost = validateArmy({ entries: [{ profileId: 'wolfen_kaeliss_il_silenzioso_urlante', count: 5 }] }, UNITS_MAP, 200);
  assert.equal(overCost.ok, false);
});

test('bot con terreno rovine conclude la partita senza stalli', () => {
  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, terrain: 'rovine', seed: 99 });
  runAutoMatch(st);
  assert.equal(st.phase, 'ended');
  assert.notEqual(st.winner, null);
});

test('volo e altitudine: decollo, contatto per quota, tiro +2 e carica in Picchiata', () => {
  const flyProf = UNITS_MAP.get('daikinee_silfide_daikinee'); // Volo, mov 12.5, airMov 20
  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, seed: 8 });
  for (const m of st.models) { m.x = -25; m.y = m.side === 0 ? 5 : 115; }
  const flyer = createModel(flyProf, 0, 'f', 0, { x: 0, y: 40 });
  const ground = createModel({ ...UNITS_MAP.get('cadwallon_gladiatore_cadwe'), res: 4, dif: 2 }, 1, 'g', 0, { x: 0, y: 55 });
  st.models.push(flyer, ground);

  assert.equal(changeAltitude(st, flyer, 1).ok, true);
  assert.equal(flyer.altitude, 1);
  assert.equal(effectiveStat(flyer, 'mov'), 20);
  // Modello al suolo non in contatto con volante a quota 1
  const onTop = createModel(UNITS_MAP.get('cadwallon_gladiatore_cadwe'), 1, 'g2', 0, { x: 0, y: 40 });
  assert.equal(inContact(flyer, onTop), false);
  // Tiro su bersaglio a quota diversa: +2 difficoltà
  const archer = createModel(UNITS_MAP.get('leoni_arciere_d_alahan'), 1, 'ar', 0, { x: 0, y: 50 });
  st.models.push(archer);
  assert.equal(shootingDifficulty(st, archer, flyer).difficulty, 4 + 2); // corta 4 + altDiff 2

  // Nuovo turno -> carica in Picchiata da quota 1 su ground (quota 0)
  flyer.changedAltitudeThisTurn = false;
  flyer.altitudeMovePenalty = 0;
  st.rng = seq(4, 4); // test coraggio
  const rDive = performExclusive(st, flyer, 'caricare', { target: ground.uid });
  assert.equal(rDive.ok, true);
  assert.equal(flyer.altitude, 0);
  assert.equal(flyer.diving, true);
  // Nel combattimento, diving dà +2 INI/ATT/ferire e poi si azzera
  st.rng = seq(5, 2, 4, 1, 3, 4);
  resolveCombat(st, { single: flyer.uid, opponents: [ground.uid] });
  assert.equal(flyer.diving, false);
});

test('scenari: Controllo Obiettivi e limite 6 turni', () => {
  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, scenario: 'obiettivi', seed: 12 });
  assert.equal(st.maxTurns, 6);
  assert.equal(st.objectives.length, 3);
  for (const m of st.models) { m.x = -25; m.y = m.side === 0 ? 5 : 115; }
  // Metti modello A sull'obiettivo centrale (0, 60)
  st.models[0].x = 0; st.models[0].y = 60;
  const gained = scoreObjectives(st);
  assert.deepEqual(gained, [15, 0]);
  st.turn = 6;
  endMystic(st);
  assert.equal(st.phase, 'ended');
  assert.equal(st.winner, 0);
});

test('abilità: Tossico/X, Mutageno/X, Concentrazione/X, Risolutezza/X, Rinforzi, Autorità', () => {
  const st = createGame({ armies: PRESETS[1].armies, units: UNITS, seed: 31 });
  // Tossico/3 vs vivente e vs Non-Morto
  const tox = createModel({ ...UNITS_MAP.get('cadwallon_gladiatore_cadwe'), abilities: 'Tossico/3' }, 0, 'tx', 0, { x: 0, y: 10 });
  const living = createModel({ ...UNITS_MAP.get('cadwallon_gladiatore_cadwe'), res: 10, abilities: '' }, 1, 'lv', 0, { x: 0, y: 15 });
  const undead = createModel(UNITS_MAP.get('cadwallon_guerriero_zombie_con_spada'), 1, 'ud', 0, { x: 0, y: 15 });
  const twLiving = toxicWoundRoll(tox, living, seq(4, 5)); // FOR 3, RES 0 -> row 8, Testa 4 ferite!
  assert.equal(twLiving.res, 0);
  assert.ok(twLiving.wounds >= 3);
  assert.equal(toxicWoundRoll(tox, undead, seq(4, 5)).immune, true);

  // Mutageno/1 e Concentrazione/2
  const mut = createModel({ ...UNITS_MAP.get('dirz_kayl_kartan'), abilities: 'Mutageno/1; Concentrazione/2; Risolutezza/2' }, 0, 'mu', 0, { x: 0, y: 10 });
  st.models.push(tox, mut, living, undead);
  allocateTurnResources(st);
  assert.equal(mut.concentrationPool, 2);
  assert.equal(spendConcentration(st, mut, 'att').ok, true);
  assert.equal(mut.statMods.att, 1);
  st.rng = seq(4); // Mutageno/1: 4+1 = 5 punti
  assert.equal(rollMutagen(st, mut).pool, 5);
  assert.equal(spendMutagen(st, mut, 'for').ok, true);
  assert.equal(activateResolute(st, mut).ok, true);
  assert.equal(mut.resoluteActive, true);

  // Rinforzi: ashigaru ucciso rientra con 5-6 in manutenzione
  const ash = st.models.find(m => m.profile.id === 'goblin_ashigaru_goblin_spada_uraken');
  applyWounds(ash, { wounds: 10, stordito: false }, st);
  assert.equal(ash.alive, false);
  assert.ok(st.reinforcements[1].includes(ash.uid));
  st.rng = seq(6);
  processReinforcements(st);
  assert.equal(ash.alive, true);
  assert.equal(ash.wounds, 0);

  // Autorità: permette di passare anche in superiorità numerica
  st.authority[0] = 1;
  st.activeSide = 0;
  assert.equal(spendAuthority(st, 0, 'pass').ok, true);
  assert.equal(st.activeSide, 1);

  // Serializzazione stato
  const saved = serializeState(st);
  const restored = deserializeState(saved, 31);
  assert.equal(restored.models.length, st.models.length);
  assert.equal(restored.turn, st.turn);
});

test('difficoltà IA: facile, normale, difficile, impossibile e confronto prestazioni', () => {
  for (const diff of DIFFICULTIES) {
    const st = createGame({ armies: PRESETS[0].armies, units: UNITS, difficulty: diff, seed: 7 });
    runAutoMatch(st);
    assert.equal(st.phase, 'ended', `difficoltà ${diff} non terminata`);
    assert.notEqual(st.winner, null);
  }
  // Confronta Impossibile (lato 1) vs Facile (lato 0) su più semi su armata simmetrica/equilibrata
  let winsImpossible = 0;
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
  for (const seed of seeds) {
    const st = createGame({
      armies: PRESETS[2].armies,
      units: UNITS,
      aiDifficulty: ['facile', 'impossibile'],
      seed,
    });
    runAutoMatch(st);
    if (st.winner === 1) winsImpossible++;
  }
  assert.ok(winsImpossible >= 5, `Impossibile dovrebbe battere Facile nella maggioranza dei match (${winsImpossible}/${seeds.length})`);
  // Verifica opzioni combattimento distinte
  const stC = createGame({ armies: PRESETS[0].armies, units: UNITS, aiDifficulty: ['facile', 'impossibile'], seed: 1 });
  const m0 = stC.models[0], m1 = stC.models.find(m => m.side === 1);
  const opts = botCombatOptions(stC);
  const alloc = opts.chooseAllocation(stC, { single: m0.uid, opponents: [m1.uid] });
  assert.ok(alloc[m0.uid].attack <= alloc[m0.uid].defense, 'Facile alloca in modo passivo/difensivo');
});
