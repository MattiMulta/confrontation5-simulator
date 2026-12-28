import test from 'node:test';
import assert from 'node:assert/strict';

import { UNITS } from '../src/data/units.js';
import { MYSTIC } from '../src/data/mystic.js';
import { generateArmyFromAnswers, GENERATOR_QUESTIONS } from '../src/engine/armyGenerator.js';
import { createGame } from '../src/engine/state.js';
import { runAutoMatch } from '../src/engine/bot.js';

const UNITS_MAP = new Map(UNITS.map(u => [u.id, u]));

test('generatore guidato: produce armate valide C5 per diversi stili e formati', () => {
  assert.equal(GENERATOR_QUESTIONS.length, 7);

  const configs = [
    { formatPA: '200', faction: 'auto', combatStyle: 'melee', mystic: 'none', structure: 'elite', priority: 'lethal' },
    { formatPA: '200', faction: 'auto', combatStyle: 'ranged', mystic: 'magic', structure: 'balanced', priority: 'command' },
    { formatPA: '400', faction: 'Wolfen', combatStyle: 'mobility', mystic: 'faith', structure: 'balanced', priority: 'lethal' },
    { formatPA: '100', faction: 'Goblin', combatStyle: 'balanced', mystic: 'none', structure: 'horde', priority: 'tough' },
  ];

  let i = 1;
  for (const ans of configs) {
    const res = generateArmyFromAnswers(ans, { units: UNITS, mysticData: MYSTIC, rng: () => (i++ % 5) * 0.15 });
    assert.equal(res.validation.ok, true, `armata non valida per ${JSON.stringify(ans)}: ${res.validation.errors}`);
    assert.ok(res.validation.totalCost <= Number(ans.formatPA));
    assert.ok(res.validation.totalCost >= Number(ans.formatPA) * 0.75, `PA troppo bassi: ${res.validation.totalCost}/${ans.formatPA}`);
    assert.ok(res.validation.charCount >= 1);

    if (ans.mystic === 'magic') {
      const hasMage = res.army.entries.some(e => UNITS_MAP.get(e.profileId)?.pot != null && e.spells?.length);
      assert.ok(hasMage, 'con mystic=magic deve includere un mago con incantesimi');
    }
    if (ans.mystic === 'faith') {
      const hasBeliever = res.army.entries.some(e => UNITS_MAP.get(e.profileId)?.asp && e.miracles?.length);
      assert.ok(hasBeliever, 'con mystic=faith deve includere un fedele con miracoli');
    }
  }
});

test('armate generate dal quiz giocano una partita completa senza errori', () => {
  const a1 = generateArmyFromAnswers({
    formatPA: '200', faction: 'Leoni', combatStyle: 'ranged', mystic: 'magic', structure: 'balanced', priority: 'command',
  }, { units: UNITS, mysticData: MYSTIC, rng: () => 0.2 }).army;
  const a2 = generateArmyFromAnswers({
    formatPA: '200', faction: 'Acheron', combatStyle: 'melee', mystic: 'none', structure: 'horde', priority: 'tough',
  }, { units: UNITS, mysticData: MYSTIC, rng: () => 0.3 }).army;

  const st = createGame({ armies: [a1, a2], units: UNITS, terrain: 'rovine', seed: 55 });
  runAutoMatch(st);
  assert.equal(st.phase, 'ended');
  assert.notEqual(st.winner, null);
});
