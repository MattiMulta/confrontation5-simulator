import { BASE_DIMS, TABLE } from './rules.js';
import { resolveTerrain } from './terrain.js';
import { resolveScenario, selectGeneralUid } from './scenarios.js';
import { positionFree, nudgeFree } from './geometry.js';

export function parseAbilities(text = '') {
  const s = text || '';
  const num = (re) => { const m = s.match(re); return m ? Number(m[1]) : null; };
  const snum = (re) => { const m = s.match(re); return m ? Number(m[1]) : null; };
  const has = (re) => re.test(s);
  const strArg = (re) => { const m = s.match(re); return m ? m[1].trim() : null; };
  return {
    command: num(/Comando\s*\/\s*(\d+)/i),
    musician: has(/Musico\b/i),
    standardBearer: has(/Porta[\s-]?Stendardo\b/i),
    nonDead: has(/Non[\s-]?Morto/i),
    construct: has(/Costrutto/i),
    immortal: has(/Immortale/i),
    warriorMage: has(/Guerriero[\s-]?Mago/i),
    monkWarrior: has(/Monaco[\s-]?Guerriero/i),
    immuneFear: has(/Immune\s*\(\s*Paura/i) || has(/Immunit[àa]\s*\/\s*Paura/i) || has(/Inalterabile/i),
    fearless: has(/Senza\s*Paura/i),
    regeneration: num(/Rigenerazione\s*\/\s*(\d+)/i),
    ambidextrous: has(/Ambidestro/i),
    counterAttack: has(/Contrattacco/i),
    feint: has(/Finta/i),
    sustained: has(/Difesa\s*Sostenuta/i),
    severalAttacks: num(/(\d+)\s*attacchi/i),
    scouting: has(/Esploratore/i),
    leap: has(/Balzo/i),
    flight: has(/Volo/i),
    toxic: num(/Tossico\s*\/\s*(\d+)/i),
    armoredSacred: has(/Armatura\s*Sacra/i),
    hardBone: has(/Ossoduro/i),
    flagellum: strArg(/Flagello\s*\/\s*([^;]+)/i),
    furious: has(/Furia\s*Guerriera/i),
    bornKiller: has(/Uccisore\s*Nato/i),
    beastCharge: has(/Carica\s*Bestiale/i),
    parry: has(/Parata\b/i),
    audacity: has(/Audacia/i),
    liveliness: has(/Vivacit[àa]/i),
    precision: has(/Precisione/i),
    paria: has(/Paria/i),
    vulnerable: has(/Vulnerabile/i),
    possessed: has(/Posseduto/i),
    robust: has(/Robustezza/i),
    crude: has(/Rozzo/i),
    fineBlade: has(/Fine\s*Lama/i),
    dodge: has(/Schivata/i),
    focus: has(/Focus/i),
    brutal: has(/Brutale/i),
    assassin: has(/Assassino/i),
    fanatic: has(/Fanatismo/i),
    relentless: num(/Implacabile\s*\/\s*(\d+)/i),
    fierce: has(/Accanito/i),
    flurry: num(/Sequenza\s*di\s*Colpi\s*\/\s*(\d+)/i),
    concentration: num(/Concentrazione\s*\/\s*(\d+)/i),
    mutagen: snum(/Mutageno\s*\/\s*([+-]?\d+)/i),
    resolute: num(/Risolutezza\s*\/\s*(\d+)/i),
    warCry: num(/Grido\s*di\s*Guerra\s*\/\s*(\d+)/i),
    masterStrike: num(/Colpo\s*da\s*Maestro\s*\/\s*(\d+)/i),
    swordsman: has(/Spadaccino/i),
    just: has(/Giusto/i),
    rigor: has(/Rigore/i),
    strategist: has(/Stratega/i),
    irremovable: has(/Irremovibile/i),
    ferocious: has(/Feroce/i),
    reinforcements: has(/Rinforzi/i),
    authority: has(/Autorit[àa]/i),
    raw: s,
  };
}

export function createModel(profile, side, cardId, index, pos) {
  const dims = BASE_DIMS[profile.base] || BASE_DIMS.Fanteria;
  const abilities = parseAbilities(profile.abilities);
  const asp = profile.asp ? String(profile.asp).split(/[\s+,/\\]+/).map(Number).filter(n => !Number.isNaN(n)) : [];
  return {
    uid: `${side}-${cardId}-${index}`,
    side,
    cardId,
    profile,
    abilities,
    index,
    x: pos.x,
    y: pos.y,
    w: dims.w,
    h: dims.h,
    w0: dims.w,
    h0: dims.h,
    facing: side === 0 ? Math.PI / 2 : -Math.PI / 2,
    altitude: 0, // 0 = suolo, 1 = volo basso, 2 = volo alto
    changedAltitudeThisTurn: false,
    altitudeMovePenalty: 0,
    diving: false,
    wounds: 0,
    stordito: false,
    routed: false,
    fearImmunity: -1,
    chargePenalty: false,
    cover: false,
    alive: true,
    critical: false, // Accanito ucciso in attesa di rimozione a fine fase
    status: 'active', // active | killed | fled
    hasActivated: false,
    hasFought: false,
    hasPursued: false,
    disengageFailed: false,
    sustainedDefense: false,
    defenseToken: false,
    attackDice: 0,
    defenseDice: 0,
    resoluteUsed: false,
    resoluteActive: false,
    concentrationPool: abilities.concentration || 0,
    mutagenDie: false,
    mutagenPool: 0,
    hasToxicToken: false,
    // risorse mistiche
    isMage: profile.pot != null,
    isBeliever: asp.length > 0,
    aspects: asp,
    fede: asp.reduce((a, b) => a + b, 0),
    faith: asp.reduce((a, b) => a + b, 0), // alias (FEDE)
    ft: asp.reduce((a, b) => a + b, 0),    // F.T. iniziale = somma degli Aspetti
    mana: profile.pot != null ? profile.pot : 0,
    maxMana: profile.pot != null ? profile.pot * 2 : 0,
    statMods: {},
    rollMods: {},
    spells: [],
    miracles: [],
    castThisTurn: [],
    activeEffects: [], // { source, name, statMods, rollMods, flags, duration }
  };
}

export function defaultDeployment(side, count, cardIndex, cardsPerSide) {
  const cols = Math.min(8, Math.max(2, Math.ceil(Math.sqrt(count * 2))));
  const rowStart = side === 0 ? 10 : TABLE.height - 10;
  const rowDir = side === 0 ? 1 : -1;
  const spacing = 5.5;
  const laneCols = Math.max(2, Math.floor((TABLE.width - 12) / spacing));
  const startCol = (cardIndex * Math.max(cols, 3)) % laneCols;
  const bandRow = Math.floor((cardIndex * Math.max(cols, 3)) / laneCols) * 2;
  const positions = [];
  for (let i = 0; i < count; i++) {
    const col = (startCol + (i % cols)) % laneCols;
    const row = bandRow + Math.floor(i / cols) + Math.floor((startCol + (i % cols)) / laneCols);
    const x = -TABLE.width / 2 + 6 + col * spacing + (side === 1 ? 1.5 : 0);
    const y = rowStart + rowDir * row * spacing;
    positions.push({ x, y: Math.min(TABLE.height - 3, Math.max(3, y)) });
  }
  return positions;
}

// army: { name, side, entries: [{ profileId, count, spells?, miracles? }] }
export function createGame({ armies, units, seed = null, terrain = 'vuoto', scenario = 'annientamento', difficulty = 'normale', aiDifficulty = null }) {
  const profileMap = new Map(units.map(u => [u.id, u]));
  const scen = resolveScenario(scenario);
  const state = {
    turn: 1,
    phase: 'deploy',
    phaseStep: 0,
    difficulty,
    aiDifficulty: aiDifficulty || [difficulty, difficulty],
    armies: armies.map((a, i) => ({ name: a.name, side: i, faction: a.faction })),
    terrainId: typeof terrain === 'string' ? terrain : 'custom',
    terrain: resolveTerrain(terrain),
    scenarioId: scen.id,
    maxTurns: scen.maxTurns,
    objectives: scen.objectives.map(o => ({ ...o })),
    objectiveVP: [0, 0],
    generalUid: [null, null],
    cards: [[], []],
    models: [],
    deck: [[], []],
    reserve: [[], []],
    reserveUsed: [0, 0],
    reserveLimit: [1, 1],
    passed: [false, false],
    authority: [0, 0],
    authorityUsedThisTurn: [[], []],
    blockPassSide: null,
    reinforcements: [[], []],
    activeSide: 0,
    tacticalWinner: null,
    declaration: null,
    log: [],
    rng: seed !== null ? mulberry32(seed) : Math.random,
    lastRolls: [],
    pendingCombat: null,
    winner: null,
  };

  armies.forEach((army, side) => {
    army.entries.forEach((entry, idx) => {
      const profile = profileMap.get(entry.profileId);
      if (!profile) throw new Error(`Profilo non trovato: ${entry.profileId}`);
      const cardId = `s${side}c${idx}`;
      const count = entry.count ?? 1;
      const positions = entry.positions || defaultDeployment(side, count, idx, army.entries.length);
      const uids = [];
      for (let i = 0; i < count; i++) {
        const m = createModel(profile, side, cardId, i, positions[i] || defaultDeployment(side, 1, idx, 1)[0]);
        m.spells = entry.spells || [];
        m.miracles = entry.miracles || [];
        if (!entry.positions) {
          const bounds = {
            minX: -TABLE.width / 2 + m.w / 2 + 0.1,
            maxX: TABLE.width / 2 - m.w / 2 - 0.1,
            minY: side === 0 ? m.h / 2 + 0.5 : 90 + m.h / 2,
            maxY: side === 0 ? 30 - m.h / 2 : TABLE.height - m.h / 2 - 0.5,
          };
          if (!positionFree(m.x, m.y, m, state.models, 0.05, state.terrain, bounds)) {
            const free = nudgeFree(m, state.models, state.terrain, bounds, 28)
              || nudgeFree(m, state.models, state.terrain, null, 28);
            if (free) { m.x = free.x; m.y = free.y; }
          }
        }
        state.models.push(m);
        uids.push(m.uid);
      }
      const card = { id: cardId, side, label: count > 1 ? `${profile.name} ×${count}` : profile.name, uids, profileIds: [profile.id] };
      state.cards[side].push(card);
      state.deck[side].push(cardId);
    });
  });
  state.generalUid = [selectGeneralUid(state, 0), selectGeneralUid(state, 1)];
  return state;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function log(state, text, detail = null) {
  const entry = { turn: state.turn, phase: state.phase, text, detail, time: Date.now() };
  state.log.push(entry);
  if (state.log.length > 600) state.log.shift();
  return entry;
}

export function modelByUid(state, uid) {
  return state.models.find(m => m.uid === uid) || null;
}

export function aliveModels(state, side = null) {
  return state.models.filter(m => m.alive && (side === null || m.side === side));
}

export function cardOf(state, cardId) {
  return state.cards[0].find(c => c.id === cardId) || state.cards[1].find(c => c.id === cardId);
}

export function cardModels(state, cardId) {
  const c = cardOf(state, cardId);
  return c ? c.uids.map(uid => modelByUid(state, uid)).filter(m => m && m.alive) : [];
}

export function cardRemaining(state, side) {
  return state.deck[side].length + state.reserve[side].length;
}

export function setPhase(state, phase) {
  state.phase = phase;
  state.phaseStep = 0;
  log(state, `=== ${phase.toUpperCase()} ===`);
}

export function cleanupCritical(state) {
  for (const m of state.models) {
    if (m.critical && m.alive) {
      m.alive = false;
      m.critical = false;
      m.status = 'killed';
      if (m.abilities?.reinforcements && state.reinforcements?.[m.side] && !state.reinforcements[m.side].includes(m.uid)) {
        state.reinforcements[m.side].push(m.uid);
        log(state, `${m.profile.name} (Accanito) rimosso e posto nei Rinforzi`);
      } else {
        log(state, `${m.profile.name} (Accanito) viene rimosso al termine della fase`);
      }
    }
  }
}

export function serializeState(state) {
  const copy = { ...state, rng: undefined };
  copy.turnSpellHits = state.turnSpellHits ? [...state.turnSpellHits] : [];
  copy.turnMiracleHits = state.turnMiracleHits ? [...state.turnMiracleHits] : [];
  return JSON.stringify(copy);
}

export function deserializeState(json, seed = null) {
  const parsed = typeof json === 'string' ? JSON.parse(json) : json;
  parsed.rng = seed !== null ? mulberry32(seed) : Math.random;
  parsed.turnSpellHits = new Set(parsed.turnSpellHits || []);
  parsed.turnMiracleHits = new Set(parsed.turnMiracleHits || []);
  return parsed;
}
