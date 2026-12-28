// Tornei e sessioni statistiche tra più IA evolutive per Confrontation 5
import { UNITS } from '../data/units.js';
import { MYSTIC } from '../data/mystic.js';
import { PRESETS } from '../data/presets.js';
import { createGame, mulberry32 } from './state.js';
import { TERRAIN_PRESETS } from './terrain.js';
import { SCENARIOS, computeScenarioVP } from './scenarios.js';
import { generateArmyFromAnswers } from './armyGenerator.js';
import {
  DEFAULT_WEIGHTS, createBrain, createTrace,
  learningStep, learnFromMatch,
} from './learningAi.js';

export const ARENA_COLORS = [
  '#e5bc63', '#66a6f0', '#e56f60', '#8bc34a',
  '#c58cf0', '#5cd2c6', '#f08c4b', '#d98bb8',
  '#a3b8ff', '#b7d96a', '#ff9e9e', '#7fd1ff',
];

// Personalità iniziali: pesi diversi fanno partire le IA con stili tattici distinguibili
export const PERSONALITIES = [
  {
    id: 'equilibrato', name: 'Equilibrato', icon: '⚖', desc: 'Pesi iniziali neutrali, si adatta ai risultati',
    weights: {},
  },
  {
    id: 'aggressivo', name: 'Aggressivo', icon: '🔥', desc: 'Cerca lo scontro ravvicinato e attacca con tutto',
    weights: { tDistance: 1.1, cAttackBias: 0.9, cFurious: 0.8, aPass: -0.6, aObjective: -0.3, cSustained: -0.5 },
  },
  {
    id: 'difensivo', name: 'Difensivo', icon: '🛡', desc: 'Difesa sostenuta, pazienza e controllo del campo',
    weights: { cAttackBias: -0.9, cSustained: 1.1, aPass: 0.5, tCost: 0.5, aReserve: 0.6, tDistance: -0.7 },
  },
  {
    id: 'cacciatore', name: 'Cacciatore', icon: '🎯', desc: 'Concentra il fuoco su feriti, Generale e bersagli fragili',
    weights: { tFinishable: 1.1, tWounded: 0.9, tGeneral: 0.8, tLowRes: 0.8, tUnactivated: 0.5 },
  },
  {
    id: 'mistico', name: 'Mistico', icon: '✦', desc: 'Potenzia gli alleati, cura e contrasta la magia nemica',
    weights: { aMagicMastery: 1.1, aHealAlly: 0.9, aBuffAlly: 0.9, cCounterMagic: 1.0, tMystic: 0.9 },
  },
  {
    id: 'tattico', name: 'Tattico', icon: '♟', desc: 'Obiettivi di scenario, riserva e attivazioni combinate',
    weights: { aObjective: 1.1, aReserve: 0.8, aIncludeReserve: 0.8, tUnactivated: 0.8, aPass: 0.3 },
  },
  {
    id: 'veloce', name: 'Veloce', icon: '🪽', desc: 'Volo, Tossico e prize-taking prima dell’attivazione nemica',
    weights: { aFlyTakeoff: 1.1, tUnactivated: 0.9, aToxic: 0.8, tDistance: 0.4, aObjective: 0.4 },
  },
  {
    id: 'caotico', name: 'Caotico', icon: '🎲', desc: 'Esplorazione elevata e pesi sparsi: imprevedibile',
    weights: { tCost: -0.6, cAttackBias: 0.4, aPass: -0.4, aMagicMastery: -0.5, aObjective: 0.6 },
    exploration: 0.36,
    lr: 0.13,
  },
];

const clampWeight = v => Math.max(-2.8, Math.min(2.8, v));
const clone = o => JSON.parse(JSON.stringify(o));
const nextFrame = () => new Promise(resolve => setTimeout(resolve, 0));

export function createContenders({
  count = 6,
  includeLocal = false,
  localBrain = null,
  seed = 1,
} = {}) {
  const rng = mulberry32(seed);
  const contenders = [];

  const add = (brain, meta) => {
    Object.assign(brain, meta, { color: ARENA_COLORS[contenders.length % ARENA_COLORS.length] });
    contenders.push(brain);
  };

  if (includeLocal && localBrain) {
    const b = createBrain(clone(localBrain));
    add(b, { id: 'locale', name: 'La mia IA', icon: '🧠', personality: 'locale' });
  }

  let pIdx = includeLocal ? 1 : 0;
  while (contenders.length < count) {
    const p = PERSONALITIES[pIdx % PERSONALITIES.length];
    pIdx++;
    const b = createBrain();
    b.weights = Object.fromEntries(
      Object.keys(DEFAULT_WEIGHTS).map(k => [k, clampWeight((DEFAULT_WEIGHTS[k] ?? 0) + (p.weights[k] ?? 0))]),
    );
    if (p.exploration != null) b.exploration = p.exploration;
    if (p.lr != null) b.lr = p.lr;
    // piccola variazione deterministica per rendere uniche anche due personalità uguali
    if (contenders.length >= PERSONALITIES.length) {
      const k = Object.keys(DEFAULT_WEIGHTS)[Math.floor(rng() * Object.keys(DEFAULT_WEIGHTS).length)];
      b.weights[k] = clampWeight(b.weights[k] + (rng() - 0.5) * 0.6);
    }
    add(b, { id: `${p.id}-${contenders.length}`, name: p.name, icon: p.icon, personality: p.id });
  }
  return contenders.slice(0, count);
}

const GENERATOR_STYLES = ['melee', 'ranged', 'mobility', 'balanced'];
const GENERATOR_MYSTIC = ['none', 'magic', 'faith', 'both'];
const GENERATOR_STRUCTURE = ['balanced', 'elite', 'horde'];
const GENERATOR_PRIORITY = ['lethal', 'tough', 'command'];

// Pool di armate valide e varie, generate in modo deterministico
export function buildArmyPool({
  count = 24,
  formatPA = '200',
  seed = 1,
  units = UNITS,
  mysticData = MYSTIC,
  presetsOnly = false,
} = {}) {
  const rng = mulberry32(seed);
  const formats = formatPA === 'misto' ? ['100', '200', '400'] : [String(formatPA)];

  if (presetsOnly) {
    const base = PRESETS.flatMap(p => p.armies.map((a, i) => ({
      id: `preset-${i}-${a.faction}`,
      army: clone(a), faction: a.faction, formatPA: null, style: 'preset', name: a.name,
    })));
    return Array.from({ length: Math.max(1, count) }, (_, i) => base[i % base.length]);
  }

  const factions = [...new Set(units.map(u => u.faction))].filter(f => f !== 'Elementali');
  const pool = [];
  for (let attempt = 0; attempt < count * 12 && pool.length < count; attempt++) {
    const answers = {
      formatPA: formats[pool.length % formats.length],
      faction: rng() < 0.6 ? 'auto' : factions[Math.floor(rng() * factions.length)],
      combatStyle: GENERATOR_STYLES[Math.floor(rng() * GENERATOR_STYLES.length)],
      mystic: GENERATOR_MYSTIC[Math.floor(rng() * GENERATOR_MYSTIC.length)],
      structure: GENERATOR_STRUCTURE[Math.floor(rng() * GENERATOR_STRUCTURE.length)],
      priority: GENERATOR_PRIORITY[Math.floor(rng() * GENERATOR_PRIORITY.length)],
    };
    const res = generateArmyFromAnswers(answers, { units, mysticData, rng });
    if (res.validation?.ok) {
      pool.push({
        id: `gen-${pool.length}-${res.army.faction}`,
        army: res.army,
        faction: res.army.faction,
        formatPA: Number(answers.formatPA),
        style: answers.combatStyle,
        name: res.army.name,
      });
    }
  }

  if (!pool.length) {
    for (const p of PRESETS) {
      for (const a of p.armies) {
        pool.push({
          id: `fallback-${a.faction}-${pool.length}`,
          army: clone(a), faction: a.faction, formatPA: null, style: 'preset', name: a.name,
        });
      }
    }
  }
  return pool;
}

// Assegna a ogni IA un'armata dedicata dallo stesso formato PA (per modalità "armata fissa")
export function assignFixedArmies(contenders, armyPool, seed = 1) {
  const rng = mulberry32(seed);
  const byFormat = new Map();
  for (const entry of armyPool) {
    const key = entry.formatPA ?? 'preset';
    if (!byFormat.has(key)) byFormat.set(key, []);
    byFormat.get(key).push(entry);
  }
  const groups = [...byFormat.values()].filter(g => g.length >= 2);
  const exact = groups.find(g => g.length >= contenders.length);
  const group = exact || groups[Math.floor(rng() * groups.length)] || armyPool;
  return contenders.map((_, i) => group[i % group.length]);
}

function pickArmyPair(pool, rng, matchIndex) {
  const sameFormat = pool.filter(e => e.formatPA === pool[matchIndex % pool.length].formatPA);
  const group = sameFormat.length >= 2 ? sameFormat : pool;
  const i0 = Math.floor(rng() * group.length);
  let i1 = Math.floor(rng() * (group.length - 1));
  if (i1 >= i0) i1++;
  const flip = matchIndex % 2 === 1;
  return flip ? [group[i1], group[i0]] : [group[i0], group[i1]];
}

function pickFrom(list, rng, index) {
  if (!list?.length) return undefined;
  return list[index % list.length];
}

const ALL_TERRAINS = TERRAIN_PRESETS.map(t => t.id);
const ALL_SCENARIOS = SCENARIOS.map(s => s.id);

// Gioca una singola partita tra due cervelli e aggiorna entrambi
export function simulateMatch({
  contenders,
  armyPool,
  side0,
  side1,
  terrain = 'rovine',
  scenario = 'annientamento',
  seed = 1,
  maxSteps = 6000,
  label = '',
  pair = null,
  units = UNITS,
} = {}) {
  const brain0 = contenders[side0];
  const brain1 = contenders[side1];
  const rng = mulberry32(seed);
  const [entry0, entry1] = pair || pickArmyPair(armyPool, rng, seed);
  const start = Date.now();
  const st = createGame({
    armies: [clone(entry0.army), clone(entry1.army)],
    units,
    terrain,
    scenario,
    aiDifficulty: ['normale', 'normale'],
    seed: seed + 17,
  });
  const traces = [createTrace(0), createTrace(1)];
  const memory = { acted: new Set() };
  const ratingBefore = [brain0.rating, brain1.rating];
  let steps = 0;
  while (learningStep(st, [brain0, brain1], null, traces, memory) && steps++ < maxSteps) { /* simula */ }

  const vp = computeScenarioVP(st);
  const dead = [0, 1].map(side => st.models.filter(m => m.side === side && !m.alive).length);
  const profileSummaries = st.models.map(m => ({
    profileId: m.profile.id,
    name: m.profile.name,
    faction: m.profile.faction,
    cost: m.profile.cost || 0,
    side: m.side,
    alive: m.alive,
    woundsTaken: m.wounds || 0,
  }));
  learnFromMatch(brain0, traces[0], st, 0, ratingBefore[1]);
  learnFromMatch(brain1, traces[1], st, 1, ratingBefore[0]);

  return {
    label,
    seed,
    winner: st.winner,
    turns: st.turn,
    steps,
    vp,
    dead,
    profileSummaries,
    durationMs: Date.now() - start,
    sides: [brain0.id, brain1.id],
    names: [brain0.name, brain1.name],
    armies: [entry0.name, entry1.name],
    armyIds: [entry0.id, entry1.id],
    factions: [entry0.faction, entry1.faction],
    formats: [entry0.formatPA, entry1.formatPA],
    styles: [entry0.style, entry1.style],
    terrain,
    scenario,
    ratingBefore,
    ratingAfter: [brain0.rating, brain1.rating],
  };
}

// ---------- Aggregazione statistiche ----------
export function aggregateStats(contenders, records, initialRatings = {}) {
  const byId = new Map(contenders.map(c => [c.id, c]));
  const rows = new Map(contenders.map(c => [c.id, {
    id: c.id,
    name: c.name,
    icon: c.icon,
    color: c.color,
    personality: c.personality,
    ratingStart: initialRatings[c.id] ?? c.rating,
    rating: c.rating,
    games: 0, wins: 0, losses: 0, draws: 0, points: 0,
    vpFor: 0, vpAgainst: 0, turns: 0, kills: 0,
    form: [], timeline: [], armyUsage: new Map(), factionUsage: new Map(),
  }]));

  const h2h = new Map(contenders.map(a => [a.id, new Map(contenders.map(b => [b.id, {
    games: 0, wins: 0, losses: 0, draws: 0,
  }]))]));
  const factionMap = new Map();
  const armyMap = new Map();
  const terrainMap = new Map();
  const scenarioMap = new Map();
  const factionPairMap = new Map();
  const profileMap = new Map();

  const bump = (map, key, side, rec) => {
    if (!map.has(key)) map.set(key, { key, games: 0, wins: 0, losses: 0, draws: 0, vpFor: 0, vpAgainst: 0 });
    const r = map.get(key);
    r.games++;
    r.vpFor += rec.vp[side];
    r.vpAgainst += rec.vp[1 - side];
    if (rec.winner === null) r.draws++;
    else if (rec.winner === side) r.wins++;
    else r.losses++;
  };

  for (const rec of records) {
    for (const side of [0, 1]) {
      const id = rec.sides[side];
      const row = rows.get(id);
      const oppId = rec.sides[1 - side];
      if (!row) continue;
      row.games++;
      row.vpFor += rec.vp[side];
      row.vpAgainst += rec.vp[1 - side];
      row.turns += rec.turns;
      row.kills += rec.dead[1 - side];
      if (rec.winner === null) { row.draws++; row.points += 1; row.form.push('P'); }
      else if (rec.winner === side) { row.wins++; row.points += 3; row.form.push('V'); }
      else { row.losses++; row.form.push('S'); }
      row.rating = rec.ratingAfter[side];
      row.timeline.push({
        game: row.games,
        rating: rec.ratingAfter[side],
        won: rec.winner === side,
        vpDiff: rec.vp[side] - rec.vp[1 - side],
      });
      if (row.form.length > 10) row.form.shift();

      const armyKey = rec.armyIds?.[side] || rec.armies[side];
      if (!row.armyUsage.has(armyKey)) {
        row.armyUsage.set(armyKey, {
          id: armyKey, name: rec.armies[side], faction: rec.factions[side],
          formatPA: rec.formats?.[side] ?? null, style: rec.styles?.[side] ?? null,
          games: 0, wins: 0, losses: 0, draws: 0, vpFor: 0, vpAgainst: 0,
        });
      }
      const au = row.armyUsage.get(armyKey);
      au.games++;
      au.vpFor += rec.vp[side];
      au.vpAgainst += rec.vp[1 - side];
      if (rec.winner === null) au.draws++;
      else if (rec.winner === side) au.wins++;
      else au.losses++;

      const fKey = rec.factions[side];
      if (!row.factionUsage.has(fKey)) {
        row.factionUsage.set(fKey, { faction: fKey, games: 0, wins: 0, losses: 0, draws: 0 });
      }
      const fu = row.factionUsage.get(fKey);
      fu.games++;
      if (rec.winner === null) fu.draws++;
      else if (rec.winner === side) fu.wins++;
      else fu.losses++;

      const cell = h2h.get(id)?.get(oppId);
      if (cell) {
        cell.games++;
        if (rec.winner === null) cell.draws++;
        else if (rec.winner === side) cell.wins++;
        else cell.losses++;
      }
      bump(factionMap, rec.factions[side], side, rec);
      bump(armyMap, rec.armies[side], side, rec);
      bump(terrainMap, rec.terrain, side, rec);
      bump(scenarioMap, rec.scenario, side, rec);
    }
    const pairKey = [rec.factions[0], rec.factions[1]].sort().join(' · ');
    if (!factionPairMap.has(pairKey)) factionPairMap.set(pairKey, { key: pairKey, games: 0, w0: 0, w1: 0, draws: 0 });
    const pm = factionPairMap.get(pairKey);
    pm.games++;
    if (rec.winner === null) pm.draws++;
    else if (rec.winner === 0) pm.w0++;
    else pm.w1++;

    for (const ps of rec.profileSummaries || []) {
      const pk = ps.profileId || ps.name;
      if (!profileMap.has(pk)) {
        profileMap.set(pk, { id: pk, name: ps.name, faction: ps.faction, cost: ps.cost, games: 0, survived: 0, listWins: 0 });
      }
      const pr = profileMap.get(pk);
      pr.games++;
      if (ps.alive) pr.survived++;
      if (rec.winner === ps.side) pr.listWins++;
    }
  }

  const decorate = r => ({
    ...r,
    winRate: r.games ? Math.round((r.wins / r.games) * 1000) / 10 : 0,
    avgVp: r.games ? Math.round(r.vpFor / r.games) : 0,
    avgVpDiff: r.games ? Math.round((r.vpFor - r.vpAgainst) / r.games) : 0,
    avgTurns: r.games ? Math.round((r.turns / r.games) * 10) / 10 : 0,
    avgKills: r.games ? Math.round((r.kills / r.games) * 10) / 10 : 0,
    ratingDelta: r.rating - r.ratingStart,
  });

  const contenderRows = [...rows.values()].map(r => {
    const d = decorate(r);
    d.armiesUsed = [...r.armyUsage.values()]
      .map(a => ({
        ...a,
        winRate: a.games ? Math.round((a.wins / a.games) * 1000) / 10 : 0,
        avgVp: a.games ? Math.round(a.vpFor / a.games) : 0,
        avgVpDiff: a.games ? Math.round((a.vpFor - a.vpAgainst) / a.games) : 0,
      }))
      .sort((a, b) => b.games - a.games || b.winRate - a.winRate);
    d.factionsUsed = [...r.factionUsage.values()].sort((a, b) => b.games - a.games);
    d.primaryArmy = d.armiesUsed[0] || null;
    return d;
  }).sort((a, b) => b.points - a.points || b.winRate - a.winRate || b.rating - a.rating);
  const sortedMap = (map) => [...map.values()].map(decorate)
    .sort((a, b) => b.winRate - a.winRate || b.games - a.games || b.key.localeCompare(a.key));

  const totalDuration = records.reduce((s, r) => s + r.durationMs, 0);
  const draws = records.filter(r => r.winner === null).length;

  const profileStats = [...profileMap.values()].map(p => ({
    ...p,
    survivalRate: p.games ? Math.round((p.survived / p.games) * 1000) / 10 : 0,
    listWinRate: p.games ? Math.round((p.listWins / p.games) * 1000) / 10 : 0,
  })).sort((a, b) => b.listWinRate - a.listWinRate || b.games - a.games);

  return {
    totals: {
      matches: records.length,
      draws,
      drawRate: records.length ? Math.round((draws / records.length) * 1000) / 10 : 0,
      avgTurns: records.length ? Math.round((records.reduce((s, r) => s + r.turns, 0) / records.length) * 10) / 10 : 0,
      durationMs: totalDuration,
      avgDurationMs: records.length ? Math.round(totalDuration / records.length) : 0,
    },
    contenders: contenderRows,
    h2h: Object.fromEntries([...h2h.entries()].map(([id, m]) => [id, Object.fromEntries(m)])),
    factions: sortedMap(factionMap),
    armies: sortedMap(armyMap),
    terrains: sortedMap(terrainMap),
    scenarios: sortedMap(scenarioMap),
    factionPairs: [...factionPairMap.values()].sort((a, b) => b.games - a.games),
    profiles: profileStats,
    names: Object.fromEntries([...byId.entries()].map(([id, c]) => [id, c.name])),
    records,
  };
}

// ---------- Sessione statistica (round-robin) ----------
export async function runStatistics({
  contenders,
  armyPool,
  matchesPerPair = 4,
  totalMatches = null,
  armyMode = 'pool',
  terrain = 'rotazione',
  scenario = 'rotazione',
  seed = 1,
  onProgress = null,
  signal = null,
  yieldFrame = true,
  units = UNITS,
} = {}) {
  const pairList = [];
  for (let i = 0; i < contenders.length; i++) {
    for (let j = i + 1; j < contenders.length; j++) pairList.push([i, j]);
  }
  // Con totalMatches le coppie si ripetono a rotazione fino a raggiungere esattamente il numero richiesto
  const total = totalMatches != null ? Math.max(0, Math.floor(totalMatches)) : pairList.length * matchesPerPair;
  const initialRatings = Object.fromEntries(contenders.map(c => [c.id, c.rating]));
  const assigned = armyMode === 'fixed' ? assignFixedArmies(contenders, armyPool, seed) : null;
  const records = [];
  const started = Date.now();

  for (let k = 0; k < total; k++) {
    if (signal?.aborted) break;
    const [i, j] = pairList[k % pairList.length];
    const cycle = Math.floor(k / pairList.length);
    const flip = cycle % 2 === 1;
    const s0 = flip ? j : i;
    const s1 = flip ? i : j;
    const seedVal = seed + 1009 * (k + 1);
    const rng = mulberry32(seedVal);
    const rec = simulateMatch({
      contenders,
      armyPool,
      side0: s0,
      side1: s1,
      pair: assigned ? [assigned[s0], assigned[s1]] : null,
      terrain: terrain === 'rotazione' ? ALL_TERRAINS[Math.floor(rng() * ALL_TERRAINS.length)] : terrain,
      scenario: scenario === 'rotazione' ? ALL_SCENARIOS[Math.floor(rng() * ALL_SCENARIOS.length)] : scenario,
      seed: seedVal,
      label: `${contenders[i].name} vs ${contenders[j].name}`,
      units,
    });
    records.push(rec);
    if (onProgress) {
      onProgress({
        done: records.length,
        total,
        elapsedMs: Date.now() - started,
        record: rec,
      });
    }
    if (yieldFrame) await nextFrame();
  }

  const stats = aggregateStats(contenders, records, initialRatings);
  stats.format = 'statistiche';
  stats.matchesPerPair = matchesPerPair;
  stats.totalMatches = total;
  stats.armyMode = armyMode;
  stats.assignedArmies = assigned
    ? Object.fromEntries(contenders.map((c, i) => [c.id, {
      name: assigned[i].name, faction: assigned[i].faction, formatPA: assigned[i].formatPA,
    }]))
    : null;
  stats.aborted = Boolean(signal?.aborted);
  stats.roster = contenders.map(c => ({ id: c.id, name: c.name, icon: c.icon, color: c.color }));
  return stats;
}

// ---------- Torneo ----------
// Eliminazione diretta (con bye se necessario) oppure girone all'italiana
export async function runTournament({
  contenders,
  armyPool,
  format = 'elimination',
  bestOf = 3,
  armyMode = 'pool',
  terrain = 'rotazione',
  scenario = 'rotazione',
  seed = 1,
  onProgress = null,
  signal = null,
  yieldFrame = true,
  units = UNITS,
} = {}) {
  const initialRatings = Object.fromEntries(contenders.map(c => [c.id, c.rating]));
  const records = [];
  const rounds = [];
  const started = Date.now();
  const assigned = armyMode === 'fixed' ? assignFixedArmies(contenders, armyPool, seed) : null;
  let matchIdx = 0;
  const totalMatches = format === 'round-robin'
    ? (contenders.length * (contenders.length - 1) / 2) * bestOf
    : (contenders.length - 1) * bestOf;

  const playTie = (idxA, idxB, roundNo, tieNo) => {
    const wins = [0, 0];
    const vpBySlot = [0, 0];
    const matches = [];
    const needed = Math.ceil(bestOf / 2);
    let gameNo = 0;
    while (gameNo < bestOf && wins[0] < needed && wins[1] < needed) {
      const flip = gameNo % 2 === 1;
      const s0 = flip ? idxB : idxA;
      const s1 = flip ? idxA : idxB;
      const seedVal = seed + 1009 * (++matchIdx);
      const rng = mulberry32(seedVal);
      const rec = simulateMatch({
        contenders,
        armyPool,
        side0: s0,
        side1: s1,
        pair: assigned ? [assigned[s0], assigned[s1]] : null,
        terrain: terrain === 'rotazione' ? ALL_TERRAINS[Math.floor(rng() * ALL_TERRAINS.length)] : terrain,
        scenario: scenario === 'rotazione' ? ALL_SCENARIOS[Math.floor(rng() * ALL_SCENARIOS.length)] : scenario,
        seed: seedVal,
        label: `R${roundNo} · ${contenders[idxA].name} vs ${contenders[idxB].name}`,
        units,
      });
      records.push(rec);
      matches.push(rec);
      // il vincitore della singola partita è sempre il giocatore che occupava lo slot A o B
      const winnerSlot = rec.winner === null ? null : (flip ? 1 - rec.winner : rec.winner);
      if (winnerSlot !== null) wins[winnerSlot]++;
      vpBySlot[0] += rec.vp[flip ? 1 : 0];
      vpBySlot[1] += rec.vp[flip ? 0 : 1];
      gameNo++;
    }
    const tieBreak = wins[0] === wins[1];
    const winner = wins[0] > wins[1] ? idxA
      : wins[1] > wins[0] ? idxB
      : vpBySlot[0] > vpBySlot[1] ? idxA
      : vpBySlot[1] > vpBySlot[0] ? idxB
      : idxA;
    return {
      round: roundNo,
      tie: tieNo,
      a: idxA,
      b: idxB,
      wins,
      tieBreak,
      winner,
      matches,
    };
  };

  if (format === 'round-robin') {
    const round = { round: 1, name: 'Girone all’italiana', ties: [] };
    for (let i = 0; i < contenders.length; i++) {
      for (let j = i + 1; j < contenders.length; j++) {
        if (signal?.aborted) break;
        const tie = playTie(i, j, 1, round.ties.length + 1);
        round.ties.push(tie);
        if (onProgress) onProgress({
          done: records.length, total: totalMatches,
          elapsedMs: Date.now() - started, record: records[records.length - 1],
        });
        if (yieldFrame) await nextFrame();
      }
      if (signal?.aborted) break;
    }
    rounds.push(round);
  } else {
    // Accoppiamenti iniziali mescolati in modo deterministico
    const rng = mulberry32(seed);
    let alive = contenders.map((_, i) => i);
    for (let i = alive.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [alive[i], alive[j]] = [alive[j], alive[i]];
    }
    let roundNo = 1;
    while (alive.length > 1 && !signal?.aborted) {
      const round = { round: roundNo, name: `Turno ${roundNo}`, ties: [] };
      const next = [];
      for (let i = 0; i < alive.length; i += 2) {
        if (signal?.aborted) break;
        if (i + 1 >= alive.length) {
          next.push(alive[i]); // bye
          continue;
        }
        const tie = playTie(alive[i], alive[i + 1], roundNo, round.ties.length + 1);
        round.ties.push(tie);
        next.push(tie.winner);
        if (onProgress) onProgress({
          done: records.length, total: totalMatches,
          elapsedMs: Date.now() - started, record: records[records.length - 1],
        });
        if (yieldFrame) await nextFrame();
      }
      rounds.push(round);
      alive = next;
      roundNo++;
    }
  }

  const stats = aggregateStats(contenders, records, initialRatings);
  const championIdx = format === 'round-robin'
    ? contenders.findIndex(c => c.id === stats.contenders[0]?.id)
    : (rounds[rounds.length - 1]?.ties[0]?.winner ?? null);

  return {
    format: 'tournament',
    tournamentFormat: format,
    bestOf,
    armyMode,
    assignedArmies: assigned
      ? Object.fromEntries(contenders.map((c, i) => [c.id, {
        name: assigned[i].name, faction: assigned[i].faction, formatPA: assigned[i].formatPA,
      }]))
      : null,
    roster: contenders.map(c => ({ id: c.id, name: c.name, icon: c.icon, color: c.color })),
    rounds,
    champion: championIdx !== null && championIdx >= 0 ? contenders[championIdx] : null,
    standings: stats.contenders,
    stats,
    aborted: Boolean(signal?.aborted),
  };
}

// ---------- Prova in serie (una lista contro più avversarie e scenari) ----------
export async function runSeriesTrial({
  armyA,
  opponents,
  scenarios = ['annientamento'],
  matchesPerCell = 6,
  terrain = 'rovine',
  seed = 1,
  units = UNITS,
  signal = null,
  onProgress = null,
  yieldFrame = true,
} = {}) {
  const started = Date.now();
  const contenders = [
    createBrain({ id: 'listaA', name: armyA.name, icon: '⚔', color: '#e5bc63' }),
    createBrain({ id: 'opp', name: 'Avversario', icon: '🛡', color: '#5c9ded' }),
  ];
  const matrix = [];
  const allRecords = [];
  const total = opponents.length * scenarios.length * matchesPerCell;
  let done = 0;

  for (const opp of opponents) {
    const row = { opponent: opp.name, faction: opp.faction, byScenario: {} };
    for (const sc of scenarios) {
      let wA = 0, wB = 0, dr = 0;
      for (let g = 0; g < matchesPerCell; g++) {
        if (signal?.aborted) break;
        const mSeed = seed + (++done) * 97;
        const rec = simulateMatch({
          contenders,
          armyPool: [],
          side0: 0,
          side1: 1,
          pair: [
            { id: 'a', name: armyA.name, faction: armyA.faction, formatPA: 200, style: 'custom', army: armyA },
            { id: opp.id || opp.name, name: opp.name, faction: opp.faction, formatPA: 200, style: 'custom', army: opp },
          ],
          terrain: terrain === 'rotazione' ? ALL_TERRAINS[done % ALL_TERRAINS.length] : terrain,
          scenario: sc,
          seed: mSeed,
          label: `${armyA.name} vs ${opp.name} (${sc})`,
          units,
        });
        allRecords.push(rec);
        if (rec.winner === 0) wA++;
        else if (rec.winner === 1) wB++;
        else dr++;
        if (onProgress) onProgress({ done, total, elapsedMs: Date.now() - started, record: rec });
        if (yieldFrame && done % 3 === 0) await nextFrame();
      }
      const played = wA + wB + dr;
      row.byScenario[sc] = {
        winsA: wA,
        winsB: wB,
        draws: dr,
        played,
        winRateA: played ? Math.round((wA / played) * 1000) / 10 : 0,
      };
      if (signal?.aborted) break;
    }
    matrix.push(row);
    if (signal?.aborted) break;
  }

  return {
    format: 'series',
    armyA: armyA.name,
    scenarios,
    matrix,
    stats: aggregateStats(contenders, allRecords),
    aborted: Boolean(signal?.aborted),
  };
}
