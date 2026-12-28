import test from 'node:test';
import assert from 'node:assert/strict';

import { UNITS } from '../src/data/units.js';
import { PRESETS } from '../src/data/presets.js';
import { createGame } from '../src/engine/state.js';
import {
  createBrain, createTrace, learningStep, learnFromMatch, trainBrain, DEFAULT_WEIGHTS,
} from '../src/engine/learningAi.js';

test('IA evolutiva: creazione cervello, serializzazione e aggiornamento pesi dopo una partita', () => {
  const brain = createBrain();
  assert.equal(brain.games, 0);
  assert.equal(brain.rating, 1000);

  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, terrain: 'rovine', seed: 42 });
  const trace = createTrace(1);
  const mem = { acted: new Set() };
  let steps = 0;
  while (learningStep(st, brain, 1, trace, mem) && steps++ < 5000) { /* simula */ }
  assert.equal(st.phase, 'ended');
  assert.ok(trace.events.length > 0, 'deve aver registrato decisioni durante il match');

  const res = learnFromMatch(brain, trace, st, 1, 1050);
  assert.equal(brain.games, 1);
  assert.equal(brain.wins + brain.losses + brain.draws, 1);
  assert.ok(Object.keys(res.delta).length > 0, 'almeno alcuni pesi devono aggiornarsi');
  assert.ok(brain.exploration < 0.18, 'esplorazione deve decrescere con l’esperienza');

  // Serializzazione JSON
  const restored = createBrain(JSON.parse(JSON.stringify(brain)));
  assert.equal(restored.games, 1);
  assert.equal(restored.rating, brain.rating);
  assert.deepEqual(restored.weights, brain.weights);
});

test('IA evolutiva: addestramento batch migliora esperienza e mantiene i pesi limitati', () => {
  const brain = createBrain();
  const summary = trainBrain(brain, {
    games: 12,
    presets: PRESETS,
    units: UNITS,
    opponentDiff: 'facile',
    terrain: 'rovine',
    seedBase: 100,
  });
  assert.equal(summary.totalGames, 12);
  assert.equal(brain.history.length, 12);
  assert.ok(summary.wins >= 6, `contro Facile ci si aspetta almeno il 50% di vittorie (${summary.wins}/12)`);
  for (const [k, v] of Object.entries(brain.weights)) {
    assert.ok(v >= -2.8 && v <= 2.8, `peso ${k} fuori limiti: ${v}`);
    assert.ok(k in DEFAULT_WEIGHTS);
  }
});
