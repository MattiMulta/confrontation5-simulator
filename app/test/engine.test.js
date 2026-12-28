import test from 'node:test';
import assert from 'node:assert/strict';

import { openDie, statTest, opposedTest, roll2d6 } from '../src/engine/dice.js';
import { WOUND_TABLE, effectiveStat, woundPenalty, roundHalfUpToHalf } from '../src/engine/rules.js';
import { woundRoll, woundForce, woundResistance, applyWounds } from '../src/engine/wound.js';
import { rectsOverlap, rectOf, inContact, lineOfSight, moveToward, findContactPosition, moveByDrag, setFacing, positionFree } from '../src/engine/geometry.js';
import { createGame, modelByUid, aliveModels, cardRemaining, cardModels } from '../src/engine/state.js';
import { createModel } from '../src/engine/state.js';
import { effectiveCommand } from '../src/engine/command.js';
import {
  beginActivation, playDeclaration, finishDeclaration, reserveTop, canPass,
  performExclusive, performMarch, performShoot, performDisengage,
  isFree, chargeTargets, shootingDifficulty, computeTacticalTest, rallyRouted,
} from '../src/engine/actions.js';
import { splitMelees, resolveCombat, resolveCombatPhase, defaultAllocation } from '../src/engine/combat.js';
import { beginMatch, endStrategic, endActivation, endCombat, endMystic, checkVictory } from '../src/engine/phases.js';
import { UNITS } from '../src/data/units.js';
import { PRESETS } from '../src/data/presets.js';
import { runAutoMatch } from '../src/engine/bot.js';

// Converte una sequenza di facce desiderate in un rng compatibile con d6()
const seq = (...faces) => { let i = 0; return () => (faces[Math.min(i++, faces.length - 1)] - 0.5) / 6; };

test('apertura dei dadi: esempi del regolamento', () => {
  // ATT 5, 6 -> 4 = 15
  assert.equal(5 + openDie(seq(6, 4)).total, 15);
  // ATT 5, 1 -> 3 = 2
  assert.equal(5 + openDie(seq(1, 3)).total, 2);
  // ATT 5, 6 -> 1 -> 3 = 2
  const chain = openDie(seq(6, 1, 3));
  assert.equal(5 + chain.total, 2);
  assert.equal(chain.autoFail, false);
  // ATT 8, 1 -> 5 = 0 (fallimento automatico)
  const fail = openDie(seq(1, 5));
  assert.equal(fail.autoFail, true);
  const t = statTest({ stat: 8, difficulty: 7, rng: seq(1, 5) });
  assert.equal(t.final, 0);
  assert.equal(t.success, false);
  // 6 -> 6 -> 2 apertura positiva ricorsiva
  assert.equal(statTest({ stat: 3, difficulty: 0, rng: seq(6, 6, 2) }).final, 17);
});

test('test con più dadi sceglie il migliore dopo apertura', () => {
  const t = statTest({ stat: 4, difficulty: 10, dice: 3, rng: seq(2, 6, 1, 5) });
  assert.equal(t.final, 9); // 6->1 = -1; migliore è 4+5=9
  assert.equal(t.success, false);
});

test('test contrapposto ribatte le parità', () => {
  const r = opposedTest({ left: { stat: 5 }, right: { stat: 5 }, rng: seq(3, 3, 4, 2) });
  assert.notEqual(r.left.final, r.right.final);
  assert.equal(r.winner, r.left.final > r.right.final ? 'left' : 'right');
  assert.equal(r.tieRerolls, 1);
});

test('penalità da ferite e Stordito non si cumulano', () => {
  assert.equal(woundPenalty(0), 0);
  assert.equal(woundPenalty(1), -1);
  assert.equal(woundPenalty(2), -2);
  assert.equal(woundPenalty(4), -3);
  const m = createModel(UNITS.find(u => u.id === 'wolfen_pentito_wolfen_devozione'), 0, 'c0', 0, { x: 0, y: 10 });
  m.wounds = 1; m.stordito = true;
  assert.equal(effectiveStat(m, 'att'), m.profile.att - 1);
  m.stordito = false;
  m.chargePenalty = true;
  assert.equal(effectiveStat(m, 'att'), m.profile.att - 2);
  assert.equal(effectiveStat(m, 'for'), m.profile.for - 1); // carica non penalizza FOR
});

test('tabella delle ferite: righe e localizzazioni', () => {
  assert.equal(WOUND_TABLE.length, 11);
  const a = createModel({ ...UNITS.find(u => u.id === 'wolfen_pentito_grande_zanna_urlante') }, 0, 'a', 0, { x: 0, y: 10 });
  const d = createModel({ ...UNITS.find(u => u.id === 'wolfen_pentito_wolfen_devozione') }, 1, 'd', 0, { x: 0, y: 20 });
  // 1+3: dado basso 1 (Gambe), alto 3, FOR 9 - RES 6 = 6 → Gambe 1
  const r1 = woundRoll({ attacker: a, defender: d, rng: seq(1, 3) });
  assert.equal(r1.location, 'Gambe');
  assert.equal(r1.rowValue, 6);
  assert.equal(r1.wounds, 1);
  // 2+2: doppio 2 (eccezionale), basso 2 Braccia, alto 2 + 3 = 5 → Braccia 1
  const r2 = woundRoll({ attacker: a, defender: d, rng: seq(2, 2) });
  assert.equal(r2.exceptional, true);
  assert.equal(r2.wounds, 1);
  // doppio 6: minimo 3 ferite letto su Testa
  const r3 = woundRoll({ attacker: a, defender: d, rng: seq(6, 6) });
  assert.equal(r3.location, 'Testa');
  assert.ok(r3.wounds >= 3);
  // FOR/RES capped a 15 salvo valori >15 stampati sulla carta
  a.profile.for = 9; a.statMods.for = 10; d.profile.res = 2; d.statMods.res = 20;
  assert.equal(woundForce(a), 15);
  assert.equal(woundResistance(d), 15);
  a.statMods.for = 0; a.profile.for = 16; // Troll Rosso: 16 stampato sulla carta
  assert.equal(woundForce(a), 16);
});

test('geometria: contatto, linea di vista, movimento', () => {
  let uidSeq = 0;
  const m = (x, y, size = 'Media', base = 'Fanteria', side = 0) => createModel(
    { ...UNITS[0], size, base, wounds: 4, puissance: 1 }, side, 'x', uidSeq++, { x, y });
  const a = m(0, 0), b = m(2.6, 0);
  assert.equal(inContact(a, b), true);
  assert.equal(inContact(a, m(10, 0)), false);
  assert.equal(rectsOverlap({ x0:0,x1:2,y0:0,y1:2 }, { x0:1,x1:3,y0:1,y1:3 }), true);
  const blocker = m(5, 0, 'Media');
  const los = lineOfSight(m(0, 0), m(10, 0), [blocker]);
  assert.equal(los.state, 'none');
  assert.equal(lineOfSight(m(0, 0), m(10, 0), [m(5, 0, 'Piccola')]).state, 'partial');
  assert.equal(lineOfSight(m(0, 0), m(10, 0), []).state, 'full');
  const walk = moveToward(a, { x: 10, y: 0 }, 8, [blocker]);
  assert.ok(walk.traveled <= 8.01);
  assert.equal(rectsOverlap({ x0:a.x-a.w/2,x1:a.x+a.w/2,y0:a.y-a.h/2,y1:a.y+a.h/2 },
                            { x0:blocker.x-blocker.w/2,x1:blocker.x+blocker.w/2,y0:blocker.y-blocker.h/2,y1:blocker.y+blocker.h/2 }), false);
});

test('Stato Maggiore: +2 COR/DIS e portata', () => {
  const preset = PRESETS[0];
  const st = createGame({ armies: preset.armies, units: UNITS, seed: 42 });
  // Costruisci uno Stato Maggiore Sessair artificiale
  const gen = st.models.find(m => m.profile.id === 'sessair_gwenlaen_l_orgogliosa');
  const mus = st.models.find(m => m.profile.id === 'sessair_centauro_keltois_1');
  const std = st.models.find(m => m.profile.id === 'sessair_centauro_keltois_1' && m.uid !== mus.uid);
  mus.abilities.musician = true;
  std.abilities.standardBearer = true;
  const trooper = st.models.find(m => m.profile.id === 'sessair_centauro_keltois_1' && ![mus.uid, std.uid].includes(m.uid));
  gen.x = 0; gen.y = 60;
  mus.x = 5; mus.y = 60;
  std.x = -5; std.y = 60;
  trooper.x = 0; trooper.y = 65;
  const cmd = effectiveCommand(st, trooper);
  assert.equal(cmd.staff, true);
  assert.equal(cmd.corBonus, 2);
  assert.equal(cmd.disBonus, 2);
  assert.equal(cmd.cor, Math.max(trooper.profile.cor, gen.profile.cor));
});

test('dichiarazioni, riserva e passaggio', () => {
  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, seed: 7 });
  beginMatch(st);
  endStrategic(st, { newTurn: false });
  const side = st.activeSide;
  assert.equal(st.phase, 'activation');
  assert.equal(st.reserveLimit[side], 2);
  assert.equal(canPass(st, side), false);
  assert.equal(reserveTop(st, side).ok, true);
  assert.equal(st.reserve[side].length, 1);
  const decl = playDeclaration(st, side);
  assert.equal(decl.ok, true);
  assert.equal(st.declaration.side, side);
  finishDeclaration(st);
  assert.equal(st.activeSide, 1 - side);
});

test('carica con test di coraggio e penalità di possanza', () => {
  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, seed: 3 });
  const charger = st.models.find(m => m.profile.id === 'wolfen_syriak_l_intrepido_zeloti');
  const target = st.models.find(m => m.profile.id === 'sessair_centauro_keltois_1');
  // Rendi il test di coraggio automaticamente riuscito impostando immunità
  charger.abilities.immuneFear = true;
  target.abilities.immuneFear = true;
  charger.x = 0; charger.y = 40;
  target.x = 0; target.y = 55;
  for (const m of st.models) if (m.uid !== charger.uid && m.uid !== target.uid) m.y = m.side === 0 ? 5 : 115;
  beginActivation(st, 0);
  // Attiva esplicitamente la carta di Syriak
  st.deck[0] = st.deck[0].filter(id => id !== charger.cardId);
  st.deck[0].unshift(charger.cardId);
  playDeclaration(st, 0);
  assert.ok(chargeTargets(st, charger).includes(target));
  const r = performExclusive(st, charger, 'caricare', { target: target.uid });
  assert.equal(r.ok, true);
  assert.equal(inContact(charger, target, 0.4), true);
  assert.equal(target.chargePenalty, true); // possanza 2 >= 2
  assert.equal(effectiveStat(target, 'att'), target.profile.att - 1);
});

test('tiro: difficoltà, linea di vista e ferite', () => {
  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, seed: 11 });
  const shooter = st.models.find(m => m.profile.id === 'wolfen_kaeliss_il_silenzioso_urlante');
  const target = st.models.find(m => m.profile.id === 'sessair_centauro_keltois_1');
  for (const m of st.models) if (m.uid !== shooter.uid && m.uid !== target.uid) { m.x = -25; m.y = m.side === 0 ? 5 : 115; }
  shooter.x = 0; shooter.y = 30;
  target.x = 0; target.y = 45;
  assert.equal(shootingDifficulty(st, shooter, target).difficulty, 3); // corta 4, bersaglio Grande -1
  const r = performShoot(st, shooter, target.uid);
  assert.equal(r.ok, true);
  assert.equal(r.roll.final >= 0, true);
});

test('mischia: assegnazione dadi, iniziativa, attacchi e inseguimento', () => {
  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, seed: 99 });
  const a = st.models.find(m => m.profile.id === 'wolfen_pentito_wolfen_devozione');
  const b = st.models.find(m => m.profile.id === 'sessair_centauro_keltois_1');
  for (const m of st.models) if (m.uid !== a.uid && m.uid !== b.uid) { m.x = -25; m.y = m.side === 0 ? 5 : 115; }
  a.x = 0; a.y = 58;
  b.x = 0; b.y = 62.5;
  assert.equal(inContact(a, b, 0.4), true);
  const combat = { single: a.uid, opponents: [b.uid] };
  const alloc = defaultAllocation(st, combat);
  assert.equal(alloc[a.uid].attack + alloc[a.uid].defense, 3); // 1 base + 1 opp + 1 Uccisore Nato
  assert.equal(alloc[b.uid].attack + alloc[b.uid].defense, 3); // 1 base + 1 opp + 1 Furia Guerriera
  const res = resolveCombat(st, combat);
  assert.ok(res);
  assert.ok([0, 1].includes(res.initiativeWinner));
  assert.ok(st.log.length > 0);
});

test('simulazione completa di una partita fino alla vittoria (deterministica)', () => {
  const st = createGame({ armies: PRESETS[0].armies, units: UNITS, seed: 12345 });
  beginMatch(st);
  const step = () => {
    if (st.phase === 'ended') return;
    if (st.phase === 'strategic') { endStrategic(st); beginActivation(st, st.tacticalWinner); return; }
    if (st.phase === 'activation') {
      const side = st.activeSide;
      if (!st.declaration) {
        if (cardRemaining(st, side) === 0) { endActivation(st); return; }
        if (canPass(st, side)) { st.passed[side] = true; st.activeSide = 1 - side; return; }
        if (!playDeclaration(st, side).ok) endActivation(st);
        return;
      }
      const models = st.declaration.cardIds.flatMap(id => cardModels(st, id));
      for (const m of models) {
        if (!m.alive) continue;
        const enemies = aliveModels(st, 1 - m.side);
        if (!enemies.length) break;
        if (!isFree(m, st)) { performDisengage(st, m, 'ini'); continue; }
        if (m.profile.ranged) {
          const tg = enemies.find(e => lineOfSight(m, e, aliveModels(st)).state !== 'none'
            && Math.hypot(m.x - e.x, m.y - e.y) <= m.profile.ranged.range[2]);
          if (tg) { performShoot(st, m, tg.uid); continue; }
        }
        const target = enemies.sort((x, y) => Math.hypot(m.x - x.x, m.y - x.y) - Math.hypot(m.x - y.x, m.y - y.y))[0];
        const d = Math.hypot(m.x - target.x, m.y - target.y);
        if (d <= effectiveStat(m, 'mov') * 2) {
          const r = performExclusive(st, m, 'ingaggiare', { target: target.uid });
          if (r.ok) continue;
        }
        performExclusive(st, m, 'correre', { dest: { x: target.x, y: target.y } });
      }
      finishDeclaration(st);
      if (cardRemaining(st, 0) === 0 && cardRemaining(st, 1) === 0) endActivation(st);
      return;
    }
    if (st.phase === 'combat') { endCombat(st); return; }
    if (st.phase === 'mystic') { endMystic(st); return; }
  };
  for (let i = 0; i < 4000 && st.phase !== 'ended'; i++) step();
  assert.ok(st.turn >= 2);
  assert.notEqual(st.winner, null);
  assert.ok(st.log.length > 100);
  console.log(`  → partita conclusa al turno ${st.turn}, vincitore: ${st.armies[st.winner].name}, eventi: ${st.log.length}`);
});

test('bot: partite automatiche complete su entrambi i preset e più semi', () => {
  for (const preset of PRESETS) {
    for (const seed of [1, 7, 42, 2025]) {
      const st = createGame({ armies: preset.armies, units: UNITS, seed });
      runAutoMatch(st);
      assert.equal(st.phase, 'ended', `partita non terminata: ${preset.id} seed ${seed}`);
      assert.notEqual(st.winner, null);
      assert.ok(st.turn >= 1);
      assert.ok(aliveModels(st, 0).length === 0 || aliveModels(st, 1).length === 0,
        'deve restare una sola armata in campo');
    }
  }
});

test('abilità speciali: Ossoduro, Vulnerabile, Posseduto, Audacia, Rigenerazione, Colpo da Maestro', () => {
  const base = { ...UNITS.find(u => u.id === 'cadwallon_gladiatore_cadwe') };
  // Audacia: 5 si apre come 6 e 1 non fallisce su COR
  assert.equal(openDie(seq(5, 2), { openOnFive: true }).total, 7);
  assert.equal(openDie(seq(1), { noFailOne: true }).total, 1);

  // Posseduto: 1 ferita -> nessuna penalità alle stat
  const pos = createModel({ ...base, abilities: 'Posseduto' }, 0, 'c', 0, { x: 0, y: 10 });
  pos.wounds = 1;
  assert.equal(effectiveStat(pos, 'att'), base.att);
  pos.wounds = 2;
  assert.equal(effectiveStat(pos, 'att'), base.att - 1);

  // Ossoduro & Vulnerabile su Tiro per Ferire
  const atk = createModel({ ...base, for: 6 }, 0, 'a', 0, { x: 0, y: 10 });
  const normalDef = createModel({ ...base, res: 6, abilities: '' }, 1, 'd1', 0, { x: 0, y: 20 });
  const ossoduroDef = createModel({ ...base, res: 6, abilities: 'Ossoduro' }, 1, 'd2', 0, { x: 0, y: 20 });
  const vulnDef = createModel({ ...base, res: 6, abilities: 'Vulnerabile' }, 1, 'd3', 0, { x: 0, y: 20 });
  // 2d6 = 4, 5 -> Testa, FOR 6 - RES 6 + 5 = riga 5/6 -> Testa 3; Ossoduro sale a riga 3/4 -> Testa 3, proviamo Torace (4,4 o 3,5 -> Addome 2 vs 1)
  const wNorm = woundRoll({ attacker: atk, defender: normalDef, rng: seq(3, 5) }); // row 5/6, Addome = 2
  const wOsso = woundRoll({ attacker: atk, defender: ossoduroDef, rng: seq(3, 5) }); // row 3/4, Addome = 1
  const wVuln = woundRoll({ attacker: atk, defender: vulnDef, rng: seq(3, 5) }); // 2 + 1 = 3
  assert.equal(wNorm.wounds, 2);
  assert.equal(wOsso.wounds, 1);
  assert.equal(wVuln.wounds, 3);

  // Rigenerazione/5 in fase di mantenimento
  const st = createGame({ armies: PRESETS[1].armies, units: UNITS, seed: 4 });
  const z = st.models.find(m => m.profile.id === 'cadwallon_guerriero_zombie_con_spada');
  z.wounds = 2;
  st.rng = seq(5, 6, 3); // due successi >= 5 -> cura 2 ferite, poi dadi tattica 3
  endMystic(st);
  assert.equal(z.wounds, 0);
});

test('fisica dei corpi: nessuna sovrapposizione in schieramento, drag, rotazione cavalleria e carica', () => {
  // 1. Schieramento con 5+ carte e terreno rovine: nessuna coppia si sovrappone
  const manyEntries = UNITS.slice(0, 6).map(u => ({ profileId: u.id, count: 3 }));
  const st = createGame({
    armies: [
      { name: 'A', faction: UNITS[0].faction, entries: manyEntries },
      { name: 'B', faction: UNITS[0].faction, entries: manyEntries },
    ],
    units: UNITS,
    terrain: 'rovine',
    seed: 11,
  });
  for (let i = 0; i < st.models.length; i++) {
    for (let j = i + 1; j < st.models.length; j++) {
      assert.equal(
        rectsOverlap(rectOf(st.models[i], -0.02), rectOf(st.models[j], 0.02)),
        false,
        `Sovrapposizione iniziale tra ${st.models[i].uid} e ${st.models[j].uid}`,
      );
    }
  }

  // 2. Drag: non attraversa un altro modello né esce dalla zona, e scivola attorno all'ostacolo
  const cavProfile = UNITS.find(u => u.base === 'Cavalleria') || { ...UNITS[0], base: 'Cavalleria', size: 'Grande' };
  const a = createModel(UNITS[0], 0, 'c0', 0, { x: 0, y: 10 });
  const b = createModel(UNITS[0], 0, 'c1', 0, { x: 0, y: 16 });
  const dragged = moveByDrag(a, 0, 22, [b], [], { minY: 2, maxY: 30 });
  assert.equal(rectsOverlap(rectOf({ ...a, ...dragged }, -0.01), rectOf(b, 0.01)), false);
  assert.ok(dragged.y <= b.y - b.h / 2 - a.h / 2 + 0.05);

  // Drag laterale leggermente sfalsato: scivola oltre b senza attraversarlo
  const slid = moveByDrag(a, 4, 22, [b], [], { minY: 2, maxY: 30 });
  assert.equal(rectsOverlap(rectOf({ ...a, ...slid }, -0.01), rectOf(b, 0.01)), false);

  // 3. Cavalleria: setFacing mantiene w/h coerenti con state.js e scene3d.js
  const cav = createModel(cavProfile, 0, 'cav', 0, { x: 0, y: 20 });
  assert.equal(cav.w, 2.5);
  assert.equal(cav.h, 5.0);
  setFacing(cav, Math.PI / 2);
  assert.equal(cav.w, 2.5);
  assert.equal(cav.h, 5.0);
  setFacing(cav, 0);
  assert.equal(cav.w, 5.0);
  assert.equal(cav.h, 2.5);

  // 4. Carica non attraversa un muro di modelli per atterrare dietro senza spazio
  const att = createModel(UNITS[0], 0, 'att', 0, { x: 0, y: 40 });
  const tgt = createModel(UNITS[0], 1, 'tgt', 0, { x: 0, y: 50 });
  const wall = [-3, 0, 3].map((wx, k) => createModel(UNITS[0], 1, `w${k}`, 0, { x: wx, y: 45 }));
  const contact = findContactPosition(att, tgt, 12, [tgt, ...wall], {});
  if (contact) {
    assert.equal(positionFree(contact.x, contact.y, att, [tgt, ...wall]), true);
  }
});
