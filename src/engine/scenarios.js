// Scenari e condizioni di vittoria per Confrontation 5
export const SCENARIOS = [
  {
    id: 'annientamento',
    name: 'Annientamento',
    maxTurns: null,
    objectives: [],
    description: 'Vince chi elimina completamente l’armata avversaria.',
  },
  {
    id: 'scontro',
    name: 'Scontro Campale (6 turni)',
    maxTurns: 6,
    objectives: [],
    description: '6 turni: 1 PV per ogni PA avversario eliminato (+25 PV per il Generale nemico).',
  },
  {
    id: 'obiettivi',
    name: 'Controllo Obiettivi (6 turni)',
    maxTurns: 6,
    objectives: [
      { id: 'obj1', label: 'Obiettivo Ovest', x: -15, y: 60, r: 5 },
      { id: 'obj2', label: 'Obiettivo Centro', x: 0, y: 60, r: 5 },
      { id: 'obj3', label: 'Obiettivo Est', x: 15, y: 60, r: 5 },
    ],
    description: '6 turni: +15 PV a fine turno per ogni obiettivo controllato (maggior Possanza entro 5 cm) + PA eliminati.',
  },
  {
    id: 'generale',
    name: 'Caccia al Generale (6 turni)',
    maxTurns: 6,
    objectives: [],
    description: '6 turni: +100 PV per l’eliminazione del Generale avversario + PA eliminati.',
  },
];

export function resolveScenario(id) {
  return SCENARIOS.find(s => s.id === id) || SCENARIOS[0];
}

export function selectGeneralUid(state, side) {
  const models = state.models.filter(m => m.side === side);
  const chars = models.filter(m => m.profile.isCharacter);
  const pool = chars.length ? chars : models;
  const sorted = pool.slice().sort((a, b) => (b.profile.dis ?? 0) - (a.profile.dis ?? 0) || (b.profile.cost ?? 0) - (a.profile.cost ?? 0));
  return sorted[0]?.uid || null;
}

export function scoreObjectives(state) {
  const objs = state.objectives || [];
  if (!objs.length) return [0, 0];
  const gained = [0, 0];
  for (const obj of objs) {
    const p = [0, 0];
    for (const m of state.models) {
      if (!m.alive || m.critical || (m.altitude || 0) > 0 || m.routed) continue;
      if (Math.hypot(m.x - obj.x, m.y - obj.y) <= obj.r + Math.max(m.w, m.h) / 2) {
        p[m.side] += m.profile.puissance || 1;
      }
    }
    if (p[0] > p[1]) gained[0] += 15;
    else if (p[1] > p[0]) gained[1] += 15;
  }
  state.objectiveVP[0] += gained[0];
  state.objectiveVP[1] += gained[1];
  return gained;
}

export function computeScenarioVP(state) {
  const scen = resolveScenario(state.scenarioId);
  const vp = [state.objectiveVP?.[0] || 0, state.objectiveVP?.[1] || 0];
  for (let side = 0; side < 2; side++) {
    const opp = 1 - side;
    const deadOpp = state.models.filter(m => m.side === opp && !m.alive);
    vp[side] += deadOpp.reduce((s, m) => s + (m.profile.cost || 0), 0);
    const genUid = state.generalUid?.[opp];
    if (genUid) {
      const gen = state.models.find(m => m.uid === genUid);
      if (gen && !gen.alive) {
        if (scen.id === 'scontro') vp[side] += 25;
        else if (scen.id === 'generale') vp[side] += 100;
      }
    }
  }
  return vp;
}
