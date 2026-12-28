import test from 'node:test';
import assert from 'node:assert/strict';

import { UNITS } from '../src/data/units.js';
import { MYSTIC } from '../src/data/mystic.js';
import {
  PERSONALITIES, createContenders, buildArmyPool, assignFixedArmies,
  simulateMatch, runStatistics, runTournament, aggregateStats,
} from '../src/engine/arena.js';
import { createBrain } from '../src/engine/learningAi.js';
import { validateArmy } from '../src/engine/armyBuilder.js';

const pool = buildArmyPool({ count: 12, formatPA: '200', seed: 7, units: UNITS, mysticData: MYSTIC });

test('arena: personalità, pool di armate e creazione deterministica dei contendenti', () => {
  assert.ok(PERSONALITIES.length >= 6);
  const cs = createContenders({ count: 6, seed: 3 });
  assert.equal(cs.length, 6);
  assert.equal(new Set(cs.map(c => c.id)).size, 6);
  assert.equal(new Set(cs.map(c => c.name)).size, 6);
  assert.ok(cs.every(c => c.games === 0 && c.rating === 1000));
  assert.notDeepEqual(cs[0].weights, cs[1].weights, 'personalità diverse devono avere pesi diversi');

  const local = createBrain();
  local.rating = 1333;
  local.weights.tGeneral = 1.7;
  const withLocal = createContenders({ count: 4, includeLocal: true, localBrain: local, seed: 3 });
  assert.equal(withLocal[0].name, 'La mia IA');
  assert.equal(withLocal[0].rating, 1333);
  withLocal[0].weights.tGeneral = -2;
  assert.equal(local.weights.tGeneral, 1.7, 'non deve mutare il cervello locale');

  assert.equal(pool.length, 12);
  const unitsMap = new Map(UNITS.map(u => [u.id, u]));
  for (const entry of pool) {
    assert.equal(validateArmy(entry.army, unitsMap, 200).ok, true, `armata non valida: ${entry.name}`);
  }
  assert.deepEqual(
    buildArmyPool({ count: 6, formatPA: '200', seed: 7 }).map(e => e.name),
    buildArmyPool({ count: 6, formatPA: '200', seed: 7 }).map(e => e.name),
    'stesso seme deve produrre lo stesso pool',
  );
});

test('arena: partita tra due IA evolutive aggiorna entrambi i cervelli', () => {
  const cs = createContenders({ count: 2, seed: 11 });
  const rec = simulateMatch({ contenders: cs, armyPool: pool, side0: 0, side1: 1, seed: 99 });
  assert.equal(cs[0].games, 1);
  assert.equal(cs[1].games, 1);
  assert.equal(cs[0].wins + cs[0].losses + cs[0].draws, 1);
  assert.equal(cs[1].wins + cs[1].losses + cs[1].draws, 1);
  assert.ok([0, 1, null].includes(rec.winner));
  assert.ok(rec.vp[0] >= 0 && rec.vp[1] >= 0);
  assert.ok(rec.steps > 0 && rec.durationMs >= 0);
  assert.equal(rec.sides.length, 2);
  if (rec.winner === 0) assert.equal(cs[0].wins, 1);
  if (rec.winner === 1) assert.equal(cs[1].wins, 1);
});

test('arena: sessione statistica round-robin produce classifica, matricia e totali coerenti', async () => {
  const cs = createContenders({ count: 4, seed: 5 });
  const stats = await runStatistics({
    contenders: cs, armyPool: pool, matchesPerPair: 1, seed: 42, yieldFrame: false,
  });
  assert.equal(stats.totals.matches, 6);
  assert.equal(stats.contenders.length, 4);
  assert.equal(stats.contenders.reduce((s, r) => s + r.games, 0), 12);
  assert.equal(stats.contenders.reduce((s, r) => s + r.wins, 0), 6 - stats.totals.draws);
  assert.ok(stats.factions.length > 0);
  assert.ok(stats.armies.length > 0);
  assert.ok(stats.terrains.length > 0);
  assert.ok(stats.scenarios.length > 0);
  for (const a of cs) {
    for (const b of cs) {
      assert.ok(stats.h2h[a.id][b.id], `manca cella scontro ${a.id} vs ${b.id}`);
    }
    assert.equal(cs.find(c => c.id === a.id).games, 3);
  }
  // aggregazione su record vuoti è stabile
  const empty = aggregateStats(cs, []);
  assert.equal(empty.totals.matches, 0);
  assert.equal(empty.contenders.length, 4);
});

test('arena: torneo a eliminazione e girone all’italiana assegnano correttamente i vincitori', async () => {
  const cs = createContenders({ count: 4, seed: 9 });
  const elim = await runTournament({
    contenders: cs, armyPool: pool, format: 'elimination', bestOf: 1, seed: 21, yieldFrame: false,
  });
  assert.equal(elim.rounds.length, 2);
  assert.equal(elim.rounds[0].ties.length, 2);
  assert.equal(elim.rounds[1].ties.length, 1);
  assert.equal(elim.stats.totals.matches, 3);
  assert.equal(elim.champion.id, cs[elim.rounds[1].ties[0].winner].id);
  assert.ok(elim.standings.length === 4);

  const cs2 = createContenders({ count: 4, seed: 9 });
  const rr = await runTournament({
    contenders: cs2, armyPool: pool, format: 'round-robin', bestOf: 1, seed: 21, yieldFrame: false,
  });
  assert.equal(rr.rounds[0].ties.length, 6);
  assert.equal(rr.stats.totals.matches, 6);
  assert.ok(rr.champion);
  // il campione del girone è il primo in classifica
  assert.equal(rr.champion.id, rr.standings[0].id);
});

test('arena: numero esatto di partite configurabile (fino a 1000) con rotazione equilibrata', async () => {
  const cs = createContenders({ count: 6, seed: 13 });
  let lastProgress = null;
  const stats = await runStatistics({
    contenders: cs,
    armyPool: pool,
    totalMatches: 25,
    seed: 88,
    yieldFrame: false,
    onProgress: p => { lastProgress = p; },
  });
  assert.equal(stats.totals.matches, 25);
  assert.equal(stats.totalMatches, 25);
  assert.equal(lastProgress.total, 25);
  assert.equal(lastProgress.done, 25);
  // 50 slot di gioco distribuiti in modo bilanciato tra 6 IA
  assert.equal(stats.contenders.reduce((s, r) => s + r.games, 0), 50);
  for (const r of stats.contenders) {
    assert.ok(r.games >= 7 && r.games <= 11, `partite sbilanciate per ${r.name}: ${r.games}`);
  }
  const h2hGames = cs.reduce((sum, a) => sum + cs.reduce((s, b) => s + (stats.h2h[a.id][b.id]?.games || 0), 0), 0) / 2;
  assert.equal(h2hGames, 25);
});

test('arena: torneo con serie lunghe (best-of 11) rispetta il limite di partite', async () => {
  const cs = createContenders({ count: 2, seed: 17 });
  const res = await runTournament({
    contenders: cs, armyPool: pool, format: 'elimination', bestOf: 11, seed: 31, yieldFrame: false,
  });
  assert.equal(res.rounds[0].ties.length, 1);
  assert.ok(res.rounds[0].ties[0].matches.length <= 11);
  assert.equal(res.stats.totals.matches, res.rounds[0].ties[0].matches.length);
  assert.ok(res.champion);
});

test('arena: ogni IA associa le armate usate e supporta armata fissa dedicata', async () => {
  const cs = createContenders({ count: 4, seed: 29 });
  const stats = await runStatistics({
    contenders: cs, armyPool: pool, totalMatches: 12, seed: 55,
    armyMode: 'fixed', yieldFrame: false,
  });
  assert.equal(stats.armyMode, 'fixed');
  assert.equal(Object.keys(stats.assignedArmies).length, 4);
  for (const r of stats.contenders) {
    assert.equal(r.armiesUsed.length, 1);
    assert.equal(r.armiesUsed[0].games, r.games);
    assert.equal(r.armiesUsed[0].name, stats.assignedArmies[r.id].name);
    assert.equal(r.factionsUsed.length, 1);
    assert.equal(r.primaryArmy.name, stats.assignedArmies[r.id].name);
  }
  const fixed = assignFixedArmies(cs, pool, 55);
  assert.equal(new Set(fixed.map(e => e.id)).size, 4);

  const rot = await runStatistics({
    contenders: cs, armyPool: pool, totalMatches: 12, seed: 55,
    armyMode: 'pool', yieldFrame: false,
  });
  assert.equal(rot.assignedArmies, null);
  assert.ok(rot.contenders.some(r => r.armiesUsed.length > 1), 'la rotazione deve far provare più armate');
  for (const r of rot.contenders) {
    assert.equal(r.armiesUsed.reduce((s, a) => s + a.games, 0), r.games);
    assert.ok(r.armiesUsed.every(a => a.name && a.faction));
  }
  const rec = rot.records[0];
  assert.ok(rec.armyIds[0] && rec.armyIds[1]);
  assert.ok(rec.formats.length === 2 && rec.styles.length === 2);
});

test('arena: interruzione tramite AbortController restituisce risultati parziali', async () => {
  const cs = createContenders({ count: 5, seed: 15 });
  const controller = new AbortController();
  const stats = await runStatistics({
    contenders: cs,
    armyPool: pool,
    matchesPerPair: 2,
    seed: 77,
    yieldFrame: false,
    signal: controller.signal,
    onProgress: ({ done }) => { if (done >= 2) controller.abort(); },
  });
  assert.equal(stats.aborted, true);
  assert.equal(stats.totals.matches, 2);
});
