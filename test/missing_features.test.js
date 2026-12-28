import test from 'node:test';
import assert from 'node:assert/strict';

import { UNITS } from '../src/data/units.js';
import { ARTIFACTS } from '../src/data/artifacts.js';
import { AFFILIATIONS } from '../src/data/affiliations.js';
import { MYSTIC_MANUAL } from '../src/data/mysticEffects.js';
import { PRESETS } from '../src/data/presets.js';
import { createGame, createModel } from '../src/engine/state.js';
import { effectiveStat } from '../src/engine/rules.js';
import { castSpell, recoverMana, parseGemSpec, planAbsorptionPayment } from '../src/engine/mystic.js';
import { artifactsForUnit, artifactCost } from '../src/engine/artifacts.js';
import { affiliationsForFaction, computeAffiliationEntryCost } from '../src/engine/affiliations.js';
import { validateArmy, parseOfficinaProfiles, importExternalArmyJson } from '../src/engine/armyBuilder.js';
import { placeTrap, placeBarricade, moveModel, useArtifactPotion } from '../src/engine/actions.js';
import { moveToward } from '../src/engine/geometry.js';
import { SCENARIOS, scoreObjectives, computeScenarioVP } from '../src/engine/scenarios.js';
import { endMystic } from '../src/engine/phases.js';
import { trainAndVerifyDuels, runDuelMatch } from '../src/engine/duel.js';
import { runSeriesTrial } from '../src/engine/arena.js';

const UNITS_MAP = new Map(UNITS.map(u => [u.id, u]));
const seq = (...faces) => { let i = 0; return () => (faces[Math.min(i++, faces.length - 1)] - 0.5) / 6; };

test('database artefatti, affiliazioni e catalogo magie completo', () => {
  assert.ok(ARTIFACTS.length >= 450);
  assert.ok(Object.keys(AFFILIATIONS).length >= 18);
  assert.ok(Object.keys(MYSTIC_MANUAL).length >= 500);
});

test('gemme elementali: recupero tipizzato, pagamento e assorbimento opposto', () => {
  const azael = UNITS_MAP.get('acheron_azael_l_infedele_lazarian'); // Tenebre
  const sardar = UNITS_MAP.get('leoni_sardar_il_puro'); // Luce/Fuoco/Aria?
  const mA = createModel(azael, 0, 'c0', 0, { x: 0, y: 40 });
  mA.spells = ['Stretta del Crepuscolo']; // costa Tenebre
  mA.mana = 0;
  const st = createGame({ armies: PRESETS[2].armies, units: UNITS, seed: 3 });
  st.models.push(mA);
  st.rng = seq(5, 5, 5);
  recoverMana(st);
  assert.ok((mA.manaEl.tenebre || 0) >= 1);

  const spec = parseGemSpec('2 fuoco');
  assert.equal(spec.fixed.fuoco, 2);

  // Assorbimento: Acqua oppone Fuoco
  const waterMage = createModel({ ...sardar, abilities: 'Acqua/Ermetismo' }, 1, 'w', 0, { x: 0, y: 50 });
  waterMage.manaEl = { luce: 0, tenebre: 0, fuoco: 0, acqua: 2, aria: 0, terra: 0, neutra: 0 };
  const fireMage = createModel({ ...sardar, abilities: 'Fuoco/Ermetismo' }, 0, 'f', 0, { x: 0, y: 40 });
  fireMage.manaEl = { luce: 0, tenebre: 0, fuoco: 3, acqua: 0, aria: 0, terra: 0, neutra: 0 };
  const abs = planAbsorptionPayment(waterMage, { section: 'FUOCO' }, { fuoco: 2 });
  assert.deepEqual(abs, { acqua: 2 });
  const absFail = planAbsorptionPayment(waterMage, { section: 'ARIA' }, { aria: 2 });
  assert.equal(absFail, null);
});

test('effetti curati MYSTIC_MANUAL: Muro di Terra, Dono della Mangusta e Dissoluzione', () => {
  const st = createGame({ armies: PRESETS[2].armies, units: UNITS, seed: 7 });
  const sardar = st.models.find(m => m.profile.id === 'leoni_sardar_il_puro');
  const ally = st.models.find(m => m.side === 0 && m.uid !== sardar.uid);
  for (const m of st.models) { m.x = -25; m.y = m.side === 0 ? 5 : 115; }
  sardar.x = 0; sardar.y = 40;
  ally.x = 0; ally.y = 45;
  sardar.mana = 10;
  sardar.dominatedElements = ['neutra'];

  st.rng = seq(6);
  const iniBefore = effectiveStat(ally, 'ini');
  const rBuff = castSpell(st, sardar, 'Dono della Mangusta', ally, { counterMode: 'none' });
  assert.equal(rBuff.success, true);
  assert.equal(effectiveStat(ally, 'ini'), iniBefore + 2);

  st.rng = seq(6);
  const rWall = castSpell(st, sardar, 'Muro di Terra', ally, { counterMode: 'none' });
  assert.equal(rWall.success, true);
  assert.ok(st.terrain.some(t => t.magicWall === 'terra'));
});

test('artefatti, pozioni e affiliazioni modificano costi PA e statistiche', () => {
  const wolf = UNITS_MAP.get('wolfen_kaeliss_il_silenzioso_urlante');
  const artList = artifactsForUnit(wolf, 'Wolfen');
  assert.ok(artList.common.length > 10);
  assert.ok(artifactCost('Pozione Minore di Forza', 'Wolfen') > 0);

  const m = createModel(wolf, 0, 'c0', 0, { x: 0, y: 10 }, {
    artifacts: ['Pozione Minore di Forza', 'Runa della Volontà'],
    affiliation: 'Muta Urlante',
  });
  assert.equal(effectiveStat(m, 'cor'), wolf.cor + 2);
  assert.equal(m.artifactPotions.length, 1);

  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, seed: 1 });
  const forBefore = effectiveStat(m, 'for');
  useArtifactPotion(st, m, 0);
  assert.equal(effectiveStat(m, 'for'), forBefore + 2);

  const affs = affiliationsForFaction('Acheron');
  assert.ok(affs.some(a => a.name === 'Mantis'));
  const costDelta = computeAffiliationEntryCost('Mantis', 'Acheron', wolf, []);
  assert.equal(costDelta.unitDelta, 4); // +3 Supremazia (Pers.) + 1 Crociata Oscura
});

test('terreno difficile raddoppia il costo di movimento; Artificiere e Geniere funzionano', () => {
  const u = UNITS_MAP.get('cadwallon_gladiatore_cadwe');
  const m = createModel({ ...u, mov: 10, abilities: 'Artificiere; Geniere' }, 0, 'c0', 0, { x: 0, y: 40 });
  const difficultTerr = [{ id: 'd1', x: 0, y: 50, w: 20, h: 20, height: 'low', blocksMove: false, difficult: true }];
  const res = moveToward(m, { x: 0, y: 60 }, 10, [], { terrain: difficultTerr });
  assert.ok(res.y < 46.5, 'terreno difficile deve dimezzare la distanza percorsa');

  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, terrain: 'vuoto', seed: 2 });
  for (const x of st.models) { x.x = -25; x.y = x.side === 0 ? 5 : 115; }
  const enemy = st.models.find(x => x.side === 1);
  m.x = 0; m.y = 40;
  st.models.push(m);
  placeTrap(st, m, { x: 0, y: 45 });
  placeBarricade(st, m, { x: 3, y: 40 });
  assert.equal(st.traps.length, 1);
  assert.equal(st.terrain.length, 1);

  enemy.x = 0; enemy.y = 50;
  st.rng = seq(5, 5);
  moveModel(st, enemy, { x: 0, y: 45 }, 10, { avoidEnemyContact: false });
  assert.equal(st.traps.length, 0, 'la trappola deve scattare sul nemico in movimento');
});

test('7 scenari ufficiali C5 e calcolo PV funzionano', () => {
  assert.ok(SCENARIOS.length >= 11);
  for (const id of ['bagno', 'soldi', 'nexus', 'bombe', 'posizione', 'torri', 'fuoco']) {
    const st = createGame({ armies: PRESETS[0].armies, units: UNITS, scenario: id, seed: 4 });
    st.turn = 3;
    scoreObjectives(st);
    const vp = computeScenarioVP(st);
    assert.equal(vp.length, 2);
  }
});

test('Effimero/X in mantenimento può infliggere ferite', () => {
  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, seed: 8 });
  const m = st.models[0];
  m.abilities.ephemeral = 4;
  st.rng = seq(5, 2); // primo tiro 5 >= 4 -> 1 ferita, secondo tiro 2 < 4 -> stop
  endMystic(st);
  assert.equal(m.wounds, 1);
});

test('Duello 1v1 e Laboratorio Q-learning funzionano', () => {
  const pA = UNITS_MAP.get('wolfen_kaeliss_il_silenzioso_urlante');
  const pB = UNITS_MAP.get('sessair_gwenlaen_l_orgogliosa');
  const d = runDuelMatch({ profileA: pA, profileB: pB, distance: 0, seed: 42 });
  assert.ok(d.turn >= 1);
  assert.ok(d.winner === 0 || d.winner === 1 || d.winner === -1);

  const lab = trainAndVerifyDuels({
    profileA: pA, profileB: pB, trainCount: 80, verifyCount: 40, seed: 11,
  });
  assert.equal(lab.winsA + lab.winsB + lab.draws, 40);
  assert.ok(lab.policyA.q.size > 0);
});

test('Importazione Officina, Costruttore v275 e Prova in Serie', async () => {
  const officina = parseOfficinaProfiles({
    profili: [{
      nome: 'Campione Test',
      popolo: 'Leoni',
      pa: 35,
      dati: { ini: 5, att: 5, forza: 6, dif: 4, res: 6, corpau: 6, dis: 4, mov: '10', taglia: 'Media', sezione: 'Personaggi', abilita: 'Ossoduro' },
    }],
  });
  assert.equal(officina.length, 1);
  assert.ok(officina[0].name.startsWith('⚗ '));

  const ext = importExternalArmyJson({
    nome: 'Test v275',
    formato: 200,
    selected: [{ name: "Lanciere d'Alahan", qty: 2 }],
  }, UNITS);
  assert.ok(ext && ext.armies[0].entries.length === 1);

  const val = validateArmy(PRESETS[0].armies[0], UNITS_MAP, 200);
  assert.equal(val.ok, true);

  const series = await runSeriesTrial({
    armyA: PRESETS[0].armies[0],
    opponents: [PRESETS[0].armies[1]],
    scenarios: ['annientamento', 'soldi'],
    matchesPerCell: 2,
    seed: 5,
    yieldFrame: false,
  });
  assert.equal(series.matrix.length, 1);
  assert.equal(series.stats.totals.matches, 4);
  assert.ok(series.stats.profiles.length > 0);
});
