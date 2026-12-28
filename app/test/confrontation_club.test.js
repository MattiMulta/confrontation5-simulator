import test from 'node:test';
import assert from 'node:assert/strict';

import { UNITS } from '../src/data/units.js';
import { VIRTUES } from '../src/data/virtues.js';
import { SPECIAL_GROUPS, SPECIALS } from '../src/data/specials.js';
import { PRESETS } from '../src/data/presets.js';
import { createGame, createModel } from '../src/engine/state.js';
import { effectiveStat } from '../src/engine/rules.js';
import { faithAuraRadius, distributeFaith, invokeMiracle } from '../src/engine/mystic.js';
import { virtuesForUnit, virtueCost } from '../src/engine/virtues.js';
import { specialsForUnit, specialCost } from '../src/engine/specials.js';
import { computeAffiliationEntryCost } from '../src/engine/affiliations.js';
import { validateArmy } from '../src/engine/armyBuilder.js';

const UNITS_MAP = new Map(UNITS.map(u => [u.id, u]));
const seq = (...faces) => { let i = 0; return () => (faces[Math.min(i++, faces.length - 1)] - 0.5) / 6; };

test('cataloghi confrontation.club v3.5: 12 virtù, 12 gruppi speciali e 119 profili aggiunti', () => {
  assert.equal(VIRTUES.length, 12);
  assert.equal(SPECIAL_GROUPS.length, 12);
  assert.ok(SPECIALS.length >= 26);

  const v35 = UNITS.filter(u => u.source === 'confrontation.club v3.5');
  assert.equal(v35.length, 119);
  assert.equal(UNITS.length, 1143);

  for (const id of [
    'acheron_kain_the_scourge',
    'acheron_asura_de_sarlath',
    'grifoni_aerth_prelate_general',
    'dirz_tarascus',
    'tir_na_bor_armoured_chariot',
    'goblin_the_babayagob',
    'druni_formor_fiend',
  ]) {
    const u = UNITS_MAP.get(id);
    assert.ok(u, `manca ${id}`);
    assert.ok(Number.isFinite(u.cost) && u.cost > 0);
  }

  // Grifoni, Tir-Na-Bor e Goblin ora hanno Fedeli
  assert.ok(UNITS.filter(u => u.faction === 'Grifoni' && u.asp).length >= 10);
  assert.ok(UNITS.filter(u => u.faction === 'Tir-Na-Bor' && u.asp).length >= 2);
  assert.ok(UNITS.filter(u => u.faction === 'Goblin' && u.asp).length >= 5);
});

test('virtù dei fedeli: costi, restrizioni culto/abilità, sconto affiliazione ed effetti mistici', () => {
  const sardar = UNITS_MAP.get('leoni_misan_il_chiaroveggente');
  const kain = UNITS_MAP.get('acheron_kain_the_scourge');
  const warrior = UNITS_MAP.get('leoni_lanciere_d_alahan');

  // Non-fedeli non possono avere virtù
  assert.equal(virtuesForUnit(warrior, 'Leoni').length, 0);
  const badVal = validateArmy({ faction: 'Leoni', entries: [{ profileId: warrior.id, count: 1, virtues: ['Devozione'] }] }, UNITS_MAP, 200);
  assert.equal(badVal.ok, false);

  // Restrizioni di culto: Vie della Luce vs Meandri delle Tenebre
  assert.ok(virtuesForUnit(sardar, 'Leoni').some(v => v.name === 'Favore Divino'));
  assert.ok(!virtuesForUnit(sardar, 'Leoni').some(v => v.name === 'Venalità delle Tenebre'));
  assert.ok(virtuesForUnit(kain, 'Acheron').some(v => v.name === 'Venalità delle Tenebre'));
  assert.ok(!virtuesForUnit(kain, 'Acheron').some(v => v.name === 'Favore Divino'));

  // Penitenza vietata con Rigenerazione/Taumaturgo
  const regenBeliever = { ...sardar, abilities: 'Rigenerazione/5' };
  assert.ok(!virtuesForUnit(regenBeliever, 'Leoni').some(v => v.name === 'Penitenza'));

  // Sconto virtù dell'affiliazione Tanit (Custode)
  assert.equal(virtueCost('Devozione'), 8);
  const tanitCost = computeAffiliationEntryCost('Tanit', 'Acheron', kain, [], ['Devozione']);
  assert.equal(tanitCost.virtueDiscount, 1);
  assert.equal(tanitCost.virtueTotal, 7);

  // Effetti su modello: Devozione (+2.5 aura), Penitenza (+2.5 per ferita), Ispirazione (+1 fede/FT)
  const m = createModel(sardar, 0, 'c0', 0, { x: 0, y: 40 }, {
    virtues: ['Devozione', 'Penitenza', 'Ispirazione', 'Favore Divino', 'Volontà'],
  });
  const baseAura = faithAuraRadius(createModel(sardar, 0, 'c0', 0, { x: 0, y: 40 }));
  assert.equal(faithAuraRadius(m), baseAura + 2.5);
  m.totalWoundsTaken = 2;
  assert.equal(faithAuraRadius(m), baseAura + 2.5 + 5);
  assert.equal(m.fede, createModel(sardar, 0, 'c0', 0, { x: 0, y: 40 }).fede + 1);

  // Venalità delle Tenebre e Favore Divino durante invokeMiracle
  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, seed: 5 });
  for (const x of st.models) { x.x = -25; x.y = x.side === 0 ? 5 : 115; }
  const km = createModel(kain, 0, 'ck', 0, { x: 0, y: 40 }, {
    virtues: ['Favore Divino', 'Venalità delle Tenebre', 'Perseveranza'],
  });
  km.miracles = ["Aura d'Ardimento"];
  km.ft = 10;
  st.models.push(km);
  st.rng = seq(6, 6); // successo miracolo + 6 per Venalità
  const r1 = invokeMiracle(st, km, "Aura d'Ardimento", km, { censorMode: 'none' });
  assert.equal(r1.success, true);
  assert.equal(km.ft, 10, 'Venalità delle Tenebre deve rimborsare i F.T. su 5+');
  // Perseveranza permette 2 invocazioni nello stesso turno (su bersaglio diverso)
  const ally = st.models.find(x => x.side === 0 && x.uid !== km.uid);
  ally.x = 2; ally.y = 40;
  st.rng = seq(6, 1);
  const r2 = invokeMiracle(st, km, "Aura d'Ardimento", ally, { censorMode: 'none' });
  assert.equal(r2.ok, true);

  // Meditazione annulla penalità di mischia nel calcolo F.T.
  const mMed = createModel(sardar, 0, 'cm', 0, { x: 0, y: 40 }, { virtues: ['Meditazione'] });
  const mNorm = createModel(sardar, 0, 'cn', 0, { x: 10, y: 40 });
  const enemy1 = st.models.find(x => x.side === 1);
  enemy1.x = mMed.x; enemy1.y = mMed.y + 1;
  st.models.push(mMed, mNorm);
  distributeFaith(st);
  assert.ok(mMed.ft >= mNorm.ft);
});

test('capacità speciali v3.5: costi, sovrapprezzo personaggi ed effetti in gioco', () => {
  const dwarfChar = UNITS_MAP.get('tir-na-bor_pilgrim_l_orbo');
  const dwarfTroop = UNITS_MAP.get('tir-na-bor_soldato_delle_pianure_con_spada');
  const kain = UNITS_MAP.get('acheron_kain_the_scourge');
  const goblinNinja = UNITS_MAP.get('goblin_the_babayagob');
  const formor = UNITS_MAP.get('druni_formor_fiend');
  const archer = UNITS_MAP.get('leoni_arciere_d_alahan');
  const gargoyle = UNITS_MAP.get('acheron_gargoile_d_acheron');

  // Sovrapprezzo +3 PA per Armaioli Nani sui Personaggi
  assert.equal(specialCost('Guardia di Alphax', dwarfTroop), 4);
  assert.equal(specialCost('Guardia di Alphax', dwarfChar), 7);

  // Effetto Guardia di Alphax (+1 ATT)
  const mDwarf = createModel(dwarfTroop, 0, 'd0', 0, { x: 0, y: 40 }, { specials: ['Guardia di Alphax'] });
  assert.equal(effectiveStat(mDwarf, 'att'), dwarfTroop.att + 1);

  // Effetti Kaïn (Codice del Flagello)
  assert.ok(specialsForUnit(kain, 'Acheron').some(s => s.name === 'Flagello delle Battaglie (Kaïn)'));
  const mKain = createModel(kain, 0, 'k0', 0, { x: 0, y: 40 }, { specials: ['Flagello delle Battaglie (Kaïn)', 'Signore dei Flagelli (Kaïn)'] });
  assert.equal(mKain.abilities.hardBone, true);
  assert.equal(mKain.abilities.command, 15);

  // Arco di Icquor su Arciere d'Alahan
  const mArch = createModel(archer, 0, 'a0', 0, { x: 0, y: 40 }, { specials: ['Arco di Icquor'] });
  assert.equal(mArch.profile.ranged?.name, 'Arco di Icquor');
  assert.deepEqual(mArch.profile.ranged?.range, [25, 45, 65]);

  // Macchia Corrosiva su Gargoyle d'Acheron (Casata Vanth)
  const mGarg = createModel(gargoyle, 0, 'g0', 0, { x: 0, y: 40 }, { specials: ['Solo / Macchia Corrosiva'], affiliation: 'Vanth' });
  assert.equal(mGarg.profile.tir, 4);
  assert.equal(mGarg.abilities.harass, true);
  assert.equal(mGarg.profile.ranged?.name, 'Macchia Corrosiva');

  // Aura del Flagello su Demone Formor
  const mFormor = createModel(formor, 0, 'f0', 0, { x: 0, y: 40 }, { specials: ['Aura del Flagello'] });
  assert.equal(mFormor.abilities.ferocious, true);

  // Validazione armata somma il costo delle capacità speciali
  const val = validateArmy({
    faction: 'Acheron',
    entries: [{ profileId: kain.id, count: 1, specials: ['Flagello delle Battaglie (Kaïn)'] }],
  }, UNITS_MAP, 400);
  assert.equal(val.totalCost, kain.cost + 12);
  assert.equal(val.ok, true);
  assert.ok(goblinNinja);
});
