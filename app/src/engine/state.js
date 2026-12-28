import { BASE_DIMS, TABLE } from './rules.js';
import { resolveTerrain } from './terrain.js';
import { resolveScenario, selectGeneralUid } from './scenarios.js';
import { positionFree, nudgeFree } from './geometry.js';
import { parseArtifactEffect, parseEquipment } from './artifacts.js';
import { applyAffiliationEffectsToModel } from './affiliations.js';
import { applyVirtuesToModel } from './virtues.js';
import { collectSpecialEffects } from './specials.js';

export const GEM_ELEMENTS = Object.freeze(['luce', 'tenebre', 'aria', 'fuoco', 'terra', 'acqua']);

export function parseDominatedElements(text = '') {
  const s = String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const out = [];
  if (/\bistintiv/.test(s)) return ['neutra'];
  for (const [el, re] of [
    ['luce', /\bluce\b/],
    ['tenebre', /\btenebr/],
    ['fuoco', /\bfuoco\b/],
    ['acqua', /\bacqua\b/],
    ['aria', /\baria\b/],
    ['terra', /\bterra\b/],
  ]) {
    if (re.test(s)) out.push(el);
  }
  return out;
}

export function attachManaAccessors(model) {
  if (!model || Object.getOwnPropertyDescriptor(model, 'mana')?.get) return model;
  if (!model.manaEl) {
    const val = Number(model._manaVal ?? model.mana ?? 0);
    const dom = model.dominatedElements?.length ? model.dominatedElements : ['neutra'];
    model.manaEl = { luce: 0, tenebre: 0, fuoco: 0, acqua: 0, aria: 0, terra: 0, neutra: 0 };
    if (val > 0) model.manaEl[dom[0]] = val;
  }
  Object.defineProperty(model, 'mana', {
    enumerable: true,
    configurable: true,
    get() {
      let sum = 0;
      for (const k in this.manaEl) sum += this.manaEl[k] || 0;
      return sum;
    },
    set(next) {
      const target = Math.max(0, Math.round(Number(next) || 0));
      let cur = 0;
      for (const k in this.manaEl) cur += this.manaEl[k] || 0;
      let diff = target - cur;
      if (diff === 0) return;
      const dom = this.dominatedElements?.length ? this.dominatedElements : ['neutra'];
      if (diff > 0) {
        let i = 0;
        while (diff > 0) {
          const el = dom[i % dom.length];
          this.manaEl[el] = (this.manaEl[el] || 0) + 1;
          diff--;
          i++;
        }
      } else {
        let rem = -diff;
        const keys = Object.keys(this.manaEl).sort((a, b) => (this.manaEl[b] || 0) - (this.manaEl[a] || 0));
        for (const k of keys) {
          if (rem <= 0) break;
          const take = Math.min(rem, this.manaEl[k] || 0);
          this.manaEl[k] -= take;
          rem -= take;
        }
      }
    },
  });
  return model;
}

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
    cure: num(/\bCura\s*\/\s*(\d+)/i),
    ephemeral: num(/\bEffimero\s*\/\s*(\d+)/i),
    ambidextrous: has(/Ambidestro/i),
    counterAttack: has(/Contrattacco/i),
    feint: has(/Finta/i),
    sustained: has(/Difesa\s*Sostenuta/i),
    severalAttacks: num(/(\d+)\s*attacchi/i),
    scouting: has(/Esploratore/i),
    leap: has(/Balzo/i),
    flight: has(/Volo/i),
    toxic: num(/Tossico\s*\/\s*(\d+)/i),
    sacredArmor: has(/Armatura\s*Sacra/i),
    sacredWeapon: has(/Arma\s*Sacra/i),
    armoredSacred: has(/Armatura\s*Sacra/i),
    hardBone: has(/Ossoduro/i),
    flagellum: strArg(/Flagello\s*\/\s*([^;]+)/i),
    furious: has(/Furia\s*Guerriera/i),
    bornKiller: has(/Uccisore\s*Nato/i),
    beastCharge: has(/Carica\s*Bestiale/i),
    inChargeStr: num(/Forza\s+in\s+Carica\s*\/\s*(\d+)/i),
    impact: has(/\bImpatto\b/i),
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
    reflexes: has(/Riflessi/i),
    focus: has(/\bFocus\b/i),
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
    masterStrike: num(/Colpo\s+da\s+Maestro\s*\/\s*(\d+)/i),
    swordsman: has(/Spadaccino/i),
    just: has(/\bGiusto\b/i),
    rigor: has(/\bRigore\b/i),
    strategist: has(/Stratega/i),
    exalted: has(/Esaltato/i),
    thaumaturge: has(/Taumaturgo/i),
    wild: has(/Selvaggio/i),
    devotion: has(/Devozione/i),
    martyr: has(/Martire/i),
    reorient: has(/Riorientamento/i),
    rallyCry: has(/Grido\s+di\s+Raduno/i),
    hyperion: has(/Iperione/i),
    spiritOf: strArg(/Spirito\s+di\s+([^;]+)/i),
    summoner: has(/Evocatore/i),
    cursed: has(/Maledetto/i),
    desperate: has(/Disperato/i),
    godBeloved: has(/Amato\s+dagli\s+dei/i),
    ethereal: has(/\bEtereo\b/i),
    artificer: has(/Artificiere/i),
    sapper: has(/Geniere/i),
    mechanic: num(/Meccanico\s*\/\s*(\d+)/i),
    awareness: has(/Consapevolezza/i),
    harass: has(/\bAssillo\b/i),
    rapid: has(/Rapidit[àa]/i),
    eliteShooter: has(/Tiratore\s+d['’]élite/i),
    masterArcher: has(/Maestro\s+arciere/i),
    quickReload: has(/Ricarica\s+rapida/i),
    fortuna: has(/\bFortuna\b/i),
    huge: has(/\bEnorme\b/i),
    colossal: has(/\bColossale\b/i),
    gigantic: has(/\bGigantesco\b/i),
    artifactCap: num(/Artefatto\s*\/\s*([+-]?\d+)/i),
    irremovable: has(/Irremovibile/i),
    ferocious: has(/Feroce/i),
    reinforcements: has(/Rinforzi/i),
    authority: has(/Autorit[àa]/i),
    raw: s,
  };
}

export function createModel(profile, side, cardId, index, pos, opts = {}) {
  const dims = BASE_DIMS[profile.base] || BASE_DIMS.Fanteria;
  const equipFlags = parseEquipment(profile.equip || '');
  const artifacts = opts.artifacts ? [...opts.artifacts] : [];
  let extraAbilities = '';
  const artifactStatMods = {};
  const artifactRollMods = {};
  const artifactPotions = [];
  let artifactCurative = 0;
  let manaBonus = 0;

  for (const artName of artifacts) {
    const eff = parseArtifactEffect(artName, profile.faction);
    if (eff.abilities) extraAbilities += '; ' + eff.abilities;
    if (eff.equip) Object.assign(equipFlags, eff.equip);
    if (eff.statMods) for (const [k, v] of Object.entries(eff.statMods)) artifactStatMods[k] = (artifactStatMods[k] || 0) + v;
    if (eff.rollMods) for (const [k, v] of Object.entries(eff.rollMods)) artifactRollMods[k] = (artifactRollMods[k] || 0) + v;
    if (eff.potion) artifactPotions.push({ name: artName, ...eff.potion });
    if (eff.curative) artifactCurative += 1;
    if (eff.manaBonus) manaBonus += eff.manaBonus;
  }

  const specials = opts.specials ? [...opts.specials] : [];
  const specEff = collectSpecialEffects(specials, profile);
  if (specEff.abilities) extraAbilities += '; ' + specEff.abilities;
  if (specEff.equip) Object.assign(equipFlags, specEff.equip);
  for (const [k, v] of Object.entries(specEff.statMods)) artifactStatMods[k] = (artifactStatMods[k] || 0) + v;
  for (const [k, v] of Object.entries(specEff.rollMods)) artifactRollMods[k] = (artifactRollMods[k] || 0) + v;
  const effectiveProfile = (Object.keys(specEff.statOverrides).length || specEff.rangedOverride)
    ? { ...profile, ...specEff.statOverrides, ...(specEff.rangedOverride ? { ranged: specEff.rangedOverride } : {}) }
    : profile;

  const abilities = parseAbilities((profile.abilities || '') + extraAbilities);
  if (equipFlags.steed) abilities.steed = true;
  if (equipFlags.lance && abilities.inChargeStr == null) abilities.inChargeStr = 1;
  if (specEff.flags.chargeStrBonus) abilities.inChargeStr = (abilities.inChargeStr || 0) + specEff.flags.chargeStrBonus;
  const dominatedElements = parseDominatedElements(profile.abilities || '');
  const asp = profile.asp ? String(profile.asp).split(/[\s+,/\\]+/).map(Number).filter(n => !Number.isNaN(n)) : [];
  const initMana = profile.pot != null ? profile.pot + manaBonus : 0;
  const model = {
    uid: `${side}-${cardId}-${index}`,
    side,
    cardId,
    profile: effectiveProfile,
    abilities,
    equipFlags,
    artifacts,
    specials,
    specialFlags: { ...specEff.flags },
    virtues: [],
    virtueEffects: {},
    artifactPotions,
    artifactCurative,
    affiliation: opts.affiliation || null,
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
    dominatedElements,
    aspects: asp,
    fede: asp.reduce((a, b) => a + b, 0),
    faith: asp.reduce((a, b) => a + b, 0), // alias (FEDE)
    ft: asp.reduce((a, b) => a + b, 0),    // F.T. iniziale = somma degli Aspetti
    _manaVal: initMana,
    maxMana: profile.pot != null ? (profile.pot + (artifactStatMods.pot || 0)) * 2 : 0,
    statMods: { ...artifactStatMods },
    rollMods: { ...artifactRollMods },
    baseStatMods: { ...artifactStatMods },
    baseRollMods: { ...artifactRollMods },
    spells: [],
    miracles: [],
    castThisTurn: [],
    activeEffects: [], // { source, name, statMods, rollMods, flags, duration }
    durableEffects: [],
  };
  if (opts.affiliation) applyAffiliationEffectsToModel(model, opts.affiliation);
  if (opts.virtues?.length) {
    applyVirtuesToModel(model, opts.virtues);
    if (model.virtueEffects.aspectBonus) {
      model.fede += model.virtueEffects.aspectBonus;
      model.faith += model.virtueEffects.aspectBonus;
      model.ft += model.virtueEffects.aspectBonus;
    }
  }
  attachManaAccessors(model);
  return model;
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
    armies: armies.map((a, i) => ({ name: a.name, side: i, faction: a.faction, affiliation: a.affiliation || null })),
    terrainId: typeof terrain === 'string' ? terrain : 'custom',
    terrain: resolveTerrain(terrain),
    traps: [],
    mysticZones: [],
    scenarioId: scen.id,
    maxTurns: scen.maxTurns,
    objectives: scen.objectives.map(o => ({ ...o })),
    objectiveVP: [0, 0],
    scenarioData: scen.init ? scen.init() : {},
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
        const m = createModel(profile, side, cardId, i, positions[i] || defaultDeployment(side, 1, idx, 1)[0], {
          artifacts: entry.artifacts,
          virtues: entry.virtues,
          specials: entry.specials,
          affiliation: army.affiliation || null,
        });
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
  for (const m of parsed.models || []) attachManaAccessors(m);
  return parsed;
}
