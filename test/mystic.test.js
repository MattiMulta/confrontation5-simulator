import test from 'node:test';
import assert from 'node:assert/strict';

import { UNITS } from '../src/data/units.js';
import { MYSTIC } from '../src/data/mystic.js';
import { PRESETS } from '../src/data/presets.js';
import { createGame, aliveModels } from '../src/engine/state.js';
import { effectiveStat } from '../src/engine/rules.js';
import {
  findSpell, findMiracle, castSpell, invokeMiracle,
  recoverMana, distributeFaith, clearMysticEffects,
} from '../src/engine/mystic.js';
import { runAutoMatch } from '../src/engine/bot.js';

const seq = (...faces) => { let i = 0; return () => (faces[Math.min(i++, faces.length - 1)] - 0.5) / 6; };

test('database magie e miracoli caricato correttamente', () => {
  assert.ok(MYSTIC.spells.length >= 590);
  assert.ok(MYSTIC.miracles.length >= 240);
  assert.equal(findSpell('Freccia di Mana').Potere, '1');
  assert.equal(findMiracle("Aura d'Ardimento").Fervore, '1');
});

test('recupero mana e penalità corpo a corpo per mago puro', () => {
  const st = createGame({ armies: PRESETS[2].armies, units: UNITS, seed: 5 });
  const sardar = st.models.find(m => m.profile.id === 'leoni_sardar_il_puro'); // POT 5, Maestria/Adepto
  const loNua = st.models.find(m => m.profile.id === 'acheron_lo_nua');         // Necromante POT 4
  const enemy = st.models.find(m => m.side === 1 && m.uid !== loNua.uid);
  sardar.mana = 0;
  loNua.mana = 0;
  // Sardar isolato, tiro 4 -> POT 5 + 4 = 9 -> 4/5 gemme
  st.rng = seq(4, 4);
  for (const m of st.models) m.y = m.side === 0 ? 10 : 110;
  recoverMana(st);
  const isolatedGain = sardar.mana;
  assert.ok(isolatedGain >= 4);

  // Metti un nemico in contatto con Sardar (mago puro Ermetismo? No, Leoni ha Ermetismo! Verifichiamo su un mago non esente)
  const dirz = UNITS.find(u => u.id === 'dirz_sasia_samaris_la_rosa_delle_sabbie'); // mago puro Tecnomanzia/Ctonia
  const st2 = createGame({
    armies: [
      { name: 'Dirz', faction: 'Dirz', entries: [{ profileId: dirz.id, count: 1 }] },
      { name: 'Leoni', faction: 'Leoni', entries: [{ profileId: 'leoni_lanciere_d_alahan', count: 1 }] },
    ],
    units: UNITS,
    seed: 1,
  });
  const mage = st2.models[0];
  const opp = st2.models[1];
  mage.mana = 0; mage.x = 0; mage.y = 50;
  opp.x = 0; opp.y = 58;
  st2.rng = seq(4); // POT 6 + 4 = 10 -> riga 10/12
  recoverMana(st2);
  const freeGain = mage.mana;
  mage.mana = 0;
  opp.y = 50 + (mage.h + opp.h) / 2; // contatto di base esatto: 6+4-1=9 (riga 7/9) e -1 gemma
  st2.rng = seq(4);
  recoverMana(st2);
  assert.equal(mage.mana, freeGain - 2);
});

test('lancio magia: Freccia di Mana, fuori portata, assorbimento e contrasto', () => {
  const st = createGame({ armies: PRESETS[2].armies, units: UNITS, seed: 10 });
  const sardar = st.models.find(m => m.profile.id === 'leoni_sardar_il_puro');
  const loNua = st.models.find(m => m.profile.id === 'acheron_lo_nua');
  const target = st.models.find(m => m.profile.id === 'acheron_lanciere_scheletro');
  for (const m of st.models) { m.x = -25; m.y = m.side === 0 ? 5 : 115; }
  sardar.x = 0; sardar.y = 40;
  target.x = 0; target.y = 70; // 30 cm > portata 20 cm di Freccia di Mana
  loNua.x = 10; loNua.y = 55;

  const manaBefore = sardar.mana;
  const rOut = castSpell(st, sardar, 'Freccia di Mana', target, { counterMode: 'none' });
  assert.equal(rOut.ok, true);
  assert.equal(rOut.outOfRange, true);
  assert.equal(sardar.mana, manaBefore - 1); // gemma persa

  // Ritorna a 15 cm, Lo Nua assorbe
  target.y = 55;
  sardar.mana = 5; loNua.mana = 4;
  sardar.castThisTurn = [];
  const rAbs = castSpell(st, sardar, 'Freccia di Mana', target, { counterMode: 'assorbimento', counterMage: loNua });
  assert.equal(rAbs.countered, 'assorbimento');
  assert.equal(loNua.mana, 3);

  // Contrasto riuscito: Sardar POT 5 + dado 2 = 7 (vs diff 9? No, Freccia di Mana per POT 5 ha diff 9! Mettiamo 4 -> 9; Lo Nua POT 4 + 5 = 9 >= 9!)
  sardar.mana = 5; loNua.mana = 4;
  sardar.castThisTurn = [];
  st.rng = seq(4, 5);
  const rCnt = castSpell(st, sardar, 'Freccia di Mana', target, { counterMode: 'contrasto', counterMage: loNua });
  assert.equal(rCnt.countered, 'contrasto');

  // Lancio riuscito senza contromagia: ferisce target
  sardar.castThisTurn = [];
  st.rng = seq(5, 4, 5); // test magia: 5+5=10 >= 9; ferita: 4,5 su Torace/Testa FOR 5 vs RES 3
  const rHit = castSpell(st, sardar, 'Freccia di Mana', target, { counterMode: 'none' });
  assert.equal(rHit.success, true);
  assert.ok(target.wounds >= 1 || !target.alive);
});

test('fede e miracoli: F.T., Aura d Ardimento, Censura e Collassare', () => {
  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, seed: 22 });
  const syriak = st.models.find(m => m.profile.id === 'wolfen_syriak_l_intrepido_zeloti'); // Zelota Wolfen
  const orhain = st.models.find(m => m.profile.id === 'sessair_orhain_l_erudito');         // Fedele Sessair
  const pentiti = st.models.filter(m => m.profile.id === 'wolfen_pentito_wolfen_devozione');
  for (const m of st.models) { m.x = -20; m.y = m.side === 0 ? 15 : 90; }
  pentiti.forEach((p, i) => { p.x = (i - 2) * 5; p.y = 36; });
  syriak.x = 0; syriak.y = 30;
  // 5 pentiti entro aura di Syriak -> Zelota (3 + ceil(5/2)=3) = 6 F.T.
  distributeFaith(st);
  assert.equal(syriak.ft, 6);

  // Pentito in rotta viene recuperato da Aura d'Ardimento (diff 6, FEDE Syriak = 3)
  pentiti[0].routed = true;
  st.rng = seq(4); // 3 + 4 = 7 >= 6
  const rAura = invokeMiracle(st, syriak, "Aura d'Ardimento", syriak, { censorMode: 'none' });
  assert.equal(rAura.success, true);
  assert.equal(pentiti[0].routed, false);
  assert.equal(pentiti[0].rollMods.cor, 1);

  // Censura: Orhain spende 2 FT, Syriak fa 3+4-2 = 5 < 7 -> fallisce
  syriak.castThisTurn = [];
  orhain.x = 25; orhain.y = 30;
  orhain.ft = 3;
  st.rng = seq(4);
  const rCens = invokeMiracle(st, syriak, 'Abnegazione', pentiti[2], { censorFt: 2 });
  assert.equal(rCens.ok, true);
  assert.equal(rCens.success, false);
  assert.equal(orhain.ft, 1);

  // Effetti temporanei azzerati a inizio turno
  clearMysticEffects(st);
  assert.equal(pentiti[0].rollMods.cor, undefined);
});

test('partita automatica completa con armate magiche (Leoni vs Acheron)', () => {
  for (const seed of [3, 19, 77]) {
    const st = createGame({ armies: PRESETS[2].armies, units: UNITS, seed });
    runAutoMatch(st);
    assert.equal(st.phase, 'ended', `seed ${seed} non terminato`);
    assert.notEqual(st.winner, null);
  }
});
