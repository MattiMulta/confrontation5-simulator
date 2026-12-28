// Scenari e condizioni di vittoria per Confrontation 5 (inclusi i 7 Scenari Ufficiali C5)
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
  // 7 Scenari Ufficiali C5
  {
    id: 'bagno',
    name: 'Ufficiale: Bagno di Sangue (6 turni)',
    maxTurns: 6,
    objectives: [],
    description: '6 turni: PV per ogni tranche (1/3) di modelli avversari eliminati e bonus per la prima tranche.',
  },
  {
    id: 'soldi',
    name: 'Ufficiale: Dammi i Soldi (6 turni)',
    maxTurns: 6,
    objectives: [
      { id: 'tomb1', label: 'Tomba Ovest', x: -18, y: 60, r: 5, kind: 'tomb' },
      { id: 'tomb2', label: 'Tomba Centro', x: 0, y: 60, r: 5, kind: 'tomb' },
      { id: 'tomb3', label: 'Tomba Est', x: 18, y: 60, r: 5, kind: 'tomb' },
    ],
    description: '6 turni: a fine turno ogni tomba accumula fino a 5 pedine/lato pari alla Possanza nel raggio; chi ha più pedine vince la tomba.',
  },
  {
    id: 'nexus',
    name: 'Ufficiale: Il Nexus (6 turni)',
    maxTurns: 6,
    objectives: [
      { id: 'nex', label: 'Nexus Centrale', x: 0, y: 60, r: 7.5, kind: 'nexus' },
    ],
    description: '6 turni: controllo del Nexus e, dal turno 3, compaiono 2 Pietre Mistiche ai margini ovest/est.',
  },
  {
    id: 'bombe',
    name: 'Ufficiale: Le Bombe (6 turni)',
    maxTurns: 6,
    objectives: [
      { id: 'b1', label: 'Bomba 1', x: -18, y: 45, r: 4, kind: 'bomb' },
      { id: 'b2', label: 'Bomba 2', x: 18, y: 45, r: 4, kind: 'bomb' },
      { id: 'b3', label: 'Bomba 3', x: 0, y: 60, r: 4, kind: 'bomb' },
      { id: 'b4', label: 'Bomba 4', x: -18, y: 75, r: 4, kind: 'bomb' },
      { id: 'b5', label: 'Bomba 5', x: 18, y: 75, r: 4, kind: 'bomb' },
    ],
    description: '6 turni: nei primi 3 turni una bomba non controllata esplode (FOR 6 nel raggio); le bombe intatte a fine partita danno +30 PV.',
  },
  {
    id: 'posizione',
    name: 'Ufficiale: Presa di Posizione (6 turni)',
    maxTurns: 6,
    objectives: [
      { id: 's1', label: 'Settore SO', x: -15, y: 45, r: 10, kind: 'sector', col: 0, row: 0 },
      { id: 's2', label: 'Settore SE', x: 15, y: 45, r: 10, kind: 'sector', col: 1, row: 0 },
      { id: 's3', label: 'Settore CO', x: -15, y: 60, r: 10, kind: 'sector', col: 0, row: 1 },
      { id: 's4', label: 'Settore CE', x: 15, y: 60, r: 10, kind: 'sector', col: 1, row: 1 },
      { id: 's5', label: 'Settore NO', x: -15, y: 75, r: 10, kind: 'sector', col: 0, row: 2 },
      { id: 's6', label: 'Settore NE', x: 15, y: 75, r: 10, kind: 'sector', col: 1, row: 2 },
    ],
    description: '6 turni: controlla più settori del campo (i settori contesi da adiacenza passano a chi li circonda).',
  },
  {
    id: 'torri',
    name: 'Ufficiale: La Quinta Torre (6 turni)',
    maxTurns: 6,
    objectives: [
      { id: 'tw1', label: 'Torre SO', x: -16, y: 44, r: 4.5, kind: 'tower' },
      { id: 'tw2', label: 'Torre SE', x: 16, y: 44, r: 4.5, kind: 'tower' },
      { id: 'tw3', label: 'Quinta Torre', x: 0, y: 60, r: 5, kind: 'tower', main: true },
      { id: 'tw4', label: 'Torre NO', x: -16, y: 76, r: 4.5, kind: 'tower' },
      { id: 'tw5', label: 'Torre NE', x: 16, y: 76, r: 4.5, kind: 'tower' },
    ],
    description: '6 turni: 5 torri sul campo; dal turno 3 possono crollare torri periferiche non presidiate. Chi controlla più torri vince.',
  },
  {
    id: 'fuoco',
    name: 'Ufficiale: Bruciateli Tutti (6 turni)',
    maxTurns: 6,
    objectives: [
      { id: 'ft', label: 'Torre Centrale', x: 0, y: 60, r: 5, kind: 'tower' },
      { id: 'fhA', label: 'Casa A', x: -14, y: 26, r: 4, kind: 'house', ownerSide: 0, burned: false },
      { id: 'fhA2', label: 'Deposito A', x: 14, y: 26, r: 4, kind: 'house', ownerSide: 0, burned: false },
      { id: 'fhB', label: 'Casa B', x: -14, y: 94, r: 4, kind: 'house', ownerSide: 1, burned: false },
      { id: 'fhB2', label: 'Deposito B', x: 14, y: 94, r: 4, kind: 'house', ownerSide: 1, burned: false },
    ],
    description: '6 turni: difendi le tue case dall’incendio nemico, brucia quelle avversarie e controlla la Torre Centrale.',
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

function zonePuissance(state, obj) {
  const p = [0, 0];
  for (const m of state.models) {
    if (!m.alive || m.critical || (m.altitude || 0) > 0 || m.routed) continue;
    const dist = Math.hypot(m.x - obj.x, m.y - obj.y);
    if (dist <= obj.r + Math.max(m.w, m.h) / 2) {
      p[m.side] += m.profile.puissance || 1;
    }
  }
  return p;
}

export function scoreObjectives(state) {
  const objs = state.objectives || [];
  const scen = resolveScenario(state.scenarioId);
  const gained = [0, 0];

  if (scen.id === 'obiettivi') {
    for (const obj of objs) {
      const p = zonePuissance(state, obj);
      if (p[0] > p[1]) gained[0] += 15;
      else if (p[1] > p[0]) gained[1] += 15;
    }
  } else if (scen.id === 'soldi') {
    for (const obj of objs) {
      obj.tokens = obj.tokens || [0, 0];
      const p = zonePuissance(state, obj);
      obj.tokens[0] += Math.min(5, p[0]);
      obj.tokens[1] += Math.min(5, p[1]);
    }
  } else if (scen.id === 'nexus') {
    if (state.turn === 3 && !objs.some(o => o.id === 'nex_w')) {
      objs.push(
        { id: 'nex_w', label: 'Pietra Mistica Ovest', x: -24, y: 60, r: 5, kind: 'nexus' },
        { id: 'nex_e', label: 'Pietra Mistica Est', x: 24, y: 60, r: 5, kind: 'nexus' },
      );
    }
    for (const obj of objs) {
      const p = zonePuissance(state, obj);
      if (p[0] > p[1]) gained[0] += 15;
      else if (p[1] > p[0]) gained[1] += 15;
    }
  } else if (scen.id === 'bombe' && state.turn <= 3) {
    const intact = objs.filter(o => !o.exploded);
    if (intact.length > 2) {
      // Esplode la bomba meno presidiata
      intact.sort((a, b) => {
        const pa = zonePuissance(state, a);
        const pb = zonePuissance(state, b);
        return (pa[0] + pa[1]) - (pb[0] + pb[1]);
      });
      intact[0].exploded = true;
    }
  } else if (scen.id === 'torri' && state.turn >= 3) {
    const periph = objs.filter(o => !o.main && !o.exploded);
    if (periph.length > 2) {
      periph.sort((a, b) => {
        const pa = zonePuissance(state, a);
        const pb = zonePuissance(state, b);
        return (pa[0] + pa[1]) - (pb[0] + pb[1]);
      });
      periph[0].exploded = true;
    }
  } else if (scen.id === 'fuoco') {
    for (const obj of objs) {
      if (obj.kind === 'house' && !obj.burned) {
        const p = zonePuissance(state, obj);
        const attacker = 1 - obj.ownerSide;
        if (p[attacker] > p[obj.ownerSide]) {
          obj.burned = true;
          gained[attacker] += 30;
        }
      } else if (obj.kind === 'tower') {
        const p = zonePuissance(state, obj);
        if (p[0] > p[1]) gained[0] += 10;
        else if (p[1] > p[0]) gained[1] += 10;
      }
    }
  } else if (scen.id === 'bagno') {
    state.scenarioData = state.scenarioData || {};
    for (const side of [0, 1]) {
      const opp = 1 - side;
      const totalOpp = state.models.filter(m => m.side === opp).length;
      const deadOpp = state.models.filter(m => m.side === opp && !m.alive).length;
      const tranche = Math.max(1, Math.floor(totalOpp / 3));
      if (deadOpp >= tranche && state.scenarioData.firstTranche == null) {
        state.scenarioData.firstTranche = side;
        gained[side] += 25;
      }
    }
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

  // Punti finali / correnti per gli scenari ufficiali basati su controllo
  if (scen.id === 'soldi') {
    for (const obj of state.objectives || []) {
      const t = obj.tokens || [0, 0];
      if (t[0] > t[1]) vp[0] += 35;
      else if (t[1] > t[0]) vp[1] += 35;
    }
  } else if (scen.id === 'bombe' || scen.id === 'torri') {
    for (const obj of state.objectives || []) {
      if (obj.exploded) continue;
      const p = zonePuissance(state, obj);
      const pts = obj.main ? 45 : 30;
      if (p[0] > p[1]) vp[0] += pts;
      else if (p[1] > p[0]) vp[1] += pts;
    }
  } else if (scen.id === 'posizione') {
    const ctrl = new Map();
    const objs = state.objectives || [];
    for (const o of objs) {
      const p = zonePuissance(state, o);
      ctrl.set(o.id, p[0] > p[1] ? 0 : p[1] > p[0] ? 1 : null);
    }
    for (const o of objs) {
      let c = ctrl.get(o.id);
      if (c === null) {
        const adj = objs.filter(x => x !== o && ((x.col === o.col && Math.abs(x.row - o.row) === 1) || (x.row === o.row && Math.abs(x.col - o.col) === 1)));
        if (adj.length && adj.every(x => ctrl.get(x.id) !== null && ctrl.get(x.id) === ctrl.get(adj[0].id))) {
          c = ctrl.get(adj[0].id);
        }
      }
      if (c === 0) vp[0] += 25;
      else if (c === 1) vp[1] += 25;
    }
  } else if (scen.id === 'fuoco') {
    for (const obj of state.objectives || []) {
      if (obj.kind === 'house' && !obj.burned) vp[obj.ownerSide] += 20;
    }
  } else if (scen.id === 'bagno') {
    for (const side of [0, 1]) {
      const opp = 1 - side;
      const totalOpp = state.models.filter(m => m.side === opp).length;
      const deadOpp = state.models.filter(m => m.side === opp && !m.alive).length;
      const tr = Math.min(3, Math.floor(deadOpp / Math.max(1, Math.floor(totalOpp / 3))));
      vp[side] += tr * 25;
    }
  }
  return vp;
}
