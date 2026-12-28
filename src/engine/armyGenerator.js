// Generatore guidato di armate C5 basato sulle risposte del giocatore
import { validateArmy, spellBudget } from './armyBuilder.js';

export const GENERATOR_QUESTIONS = [
  {
    id: 'formatPA',
    label: '1. Formato della partita (Punti Armata)',
    options: [
      { value: '100', label: '100 PA — Schermaglia rapida' },
      { value: '200', label: '200 PA — Formato standard base' },
      { value: '400', label: '400 PA — Battaglia media' },
      { value: '600', label: '600 PA — Grande battaglia' },
      { value: '800', label: '800 PA — Campale' },
    ],
  },
  {
    id: 'faction',
    label: '2. Fazione preferita',
    options: [
      { value: 'auto', label: 'Consigliami la fazione più adatta alle mie risposte' },
    ],
  },
  {
    id: 'combatStyle',
    label: '3. Come vuoi dominare il campo di battaglia?',
    options: [
      { value: 'melee', label: 'Assalto e corpo a corpo brutale' },
      { value: 'ranged', label: 'Tiro dalla distanza e controllo linee di vista' },
      { value: 'mobility', label: 'Mobilità, fiancheggiamento, cavalleria e volo' },
      { value: 'balanced', label: 'Equilibrio tra mischia, tiro e supporto' },
    ],
  },
  {
    id: 'mystic',
    label: '4. Che ruolo devono avere Magia e Fede?',
    options: [
      { value: 'none', label: 'Solo acciaio e disciplina (niente mistici)' },
      { value: 'magic', label: 'Potere arcano (Maghi e incantesimi)' },
      { value: 'faith', label: 'Fervore divino (Fedeli e miracoli)' },
      { value: 'both', label: 'Entrambi: supporto mistico completo' },
    ],
  },
  {
    id: 'structure',
    label: '5. Che struttura preferisci per l’esercito?',
    options: [
      { value: 'horde', label: 'Orda numerosa (tante miniature economiche)' },
      { value: 'balanced', label: 'Bilanciata (nucleo solido + specialisti)' },
      { value: 'elite', label: 'Élite / Creature (poche miniature ad alto impatto)' },
    ],
  },
  {
    id: 'priority',
    label: '6. Qual è la tua priorità tattica principale?',
    options: [
      { value: 'lethal', label: 'Letalità pura (FOR/ATT alti, Furia, Uccisore Nato)' },
      { value: 'tough', label: 'Resistenza (RES/DIF alti, Ossoduro, Rigenerazione)' },
      { value: 'command', label: 'Comando e morale (DIS alto, Comando, Musici/Stendardi)' },
    ],
  },
  {
    id: 'opponent',
    label: '7. Vuoi generare anche l’armata avversaria?',
    options: [
      { value: 'generate_b', label: 'Sì, genera un’Armata B rivale bilanciata' },
      { value: 'keep_b', label: 'No, tieni l’Armata B attuale' },
    ],
  },
];

function scoreUnit(u, answers) {
  let s = 1;
  const ab = u.abilities || '';
  const style = answers.combatStyle || 'balanced';
  const mystic = answers.mystic || 'none';
  const struct = answers.structure || 'balanced';
  const prio = answers.priority || 'lethal';

  // Stile combattimento
  if (style === 'melee') {
    s += ((u.att || 0) + (u.for || 0)) * 0.9;
    if (/Furia|Uccisore|Carica|Colpo da Maestro|Brutale/i.test(ab)) s += 5;
    if (u.ranged) s -= 2;
  } else if (style === 'ranged') {
    if (u.ranged) s += 16 + (u.tir || 0) * 1.5;
    else if (u.isCharacter) s += 2;
    else s -= 1;
    if (/Precisione|Tiro/i.test(ab)) s += 4;
  } else if (style === 'mobility') {
    s += Math.max(0, (u.mov || 10) - 10) * 1.8;
    if (u.base === 'Cavalleria') s += 8;
    if (/Volo|Esploratore|Balzo/i.test(ab)) s += 7;
  } else {
    s += ((u.att || 0) + (u.for || 0) + (u.dif || 0)) * 0.45 + (u.ranged ? 5 : 0);
  }

  // Mistica
  const isMage = u.pot != null;
  const isBel = Boolean(u.asp);
  if (mystic === 'magic') {
    if (isMage) s += 22 + (u.pot || 0) * 2;
    else if (isBel) s -= 3;
  } else if (mystic === 'faith') {
    if (isBel) s += 24;
    else if (isMage) s -= 3;
  } else if (mystic === 'both') {
    if (isMage || isBel) s += 18;
  } else if (mystic === 'none') {
    if (isMage || isBel) s -= 12;
    else s += 3;
  }

  // Struttura
  if (struct === 'horde') {
    s += Math.max(-8, (22 - u.cost) * 0.7);
  } else if (struct === 'elite') {
    s += Math.min(18, u.cost * 0.35);
    if (u.size === 'Grande' || u.size === 'Molto Grande') s += 6;
  } else {
    s += u.cost >= 10 && u.cost <= 36 ? 4 : 0;
  }

  // Priorità
  if (prio === 'lethal') {
    s += (u.for || 0) * 0.8 + (u.att || 0) * 0.8;
    if (/Uccisore|Furia|Colpo da Maestro|Assassino/i.test(ab)) s += 4;
  } else if (prio === 'tough') {
    s += (u.res || 0) * 0.9 + (u.dif || 0) * 0.7;
    if (/Ossoduro|Rigenerazione|Robustezza|Armatura/i.test(ab)) s += 6;
  } else if (prio === 'command') {
    s += (u.dis || 0) * 0.9 + (u.cor || 0) * 0.4;
    if (/Comando|Musico|Porta[\s-]?Stendardo|Autorit/i.test(ab)) s += 7;
  }

  return s;
}

export function pickBestFaction(units, answers, rng = Math.random) {
  const byFac = new Map();
  for (const u of units) {
    if (u.cost <= 0) continue;
    if (!byFac.has(u.faction)) byFac.set(u.faction, []);
    byFac.get(u.faction).push(u);
  }
  const formatPA = Number(answers.formatPA) || 200;
  const candidates = [];
  for (const [fac, list] of byFac.entries()) {
    const chars = list.filter(u => u.isCharacter && u.cost <= formatPA * 0.5);
    const troops = list.filter(u => !u.isCharacter && u.cost <= formatPA * 0.5);
    if (!chars.length || !troops.length) continue;

    // Punteggio della fazione sulle sue top unità
    const topChars = chars.map(u => scoreUnit(u, answers)).sort((a, b) => b - a).slice(0, 2);
    const topTroops = troops.map(u => scoreUnit(u, answers)).sort((a, b) => b - a).slice(0, 5);
    let fScore = topChars.reduce((a, b) => a + b, 0) / topChars.length
      + topTroops.reduce((a, b) => a + b, 0) / topTroops.length;
    if (answers.mystic === 'faith' && !list.some(u => u.asp)) fScore -= 25;
    if (answers.mystic === 'magic' && !list.some(u => u.pot != null)) fScore -= 25;
    if (answers.combatStyle === 'ranged' && list.filter(u => u.ranged).length < 2) fScore -= 12;
    candidates.push({ fac, fScore });
  }
  candidates.sort((a, b) => b.fScore - a.fScore);
  const topN = candidates.slice(0, Math.min(3, candidates.length));
  return topN[Math.floor(rng() * topN.length)]?.fac || 'Wolfen';
}

function assignMysticLoadout(entry, profile, mysticData) {
  if (profile.pot != null && mysticData?.spells?.length) {
    const budget = spellBudget(profile);
    const preferred = ['Freccia di Mana', 'Guarigione Minore', 'Galvanizzazione Mistica', 'Catene Elementali'];
    const picked = [];
    let spent = 0;
    for (const name of preferred) {
      const sp = mysticData.spells.find(s => s.name === name);
      const pCost = sp ? Number(sp.Potere) || 1 : 99;
      if (sp && pCost <= profile.pot && spent + pCost <= budget) {
        picked.push(sp.name);
        spent += pCost;
      }
    }
    if (!picked.length) {
      const fallback = mysticData.spells.find(s => (Number(s.Potere) || 1) <= Math.min(profile.pot, budget));
      if (fallback) picked.push(fallback.name);
    }
    if (picked.length) entry.spells = picked;
  }
  if (profile.asp && mysticData?.miracles?.length) {
    entry.miracles = ["Aura d'Ardimento", 'Abnegazione', 'Collassare']
      .filter(n => mysticData.miracles.some(m => m.name === n))
      .slice(0, 2);
  }
}

export function generateArmyFromAnswers(answers, { units, mysticData = null, rng = Math.random } = {}) {
  const formatPA = Math.max(100, Number(answers.formatPA) || 200);
  const faction = (!answers.faction || answers.faction === 'auto')
    ? pickBestFaction(units, answers, rng)
    : answers.faction;

  const unitsMap = new Map(units.map(u => [u.id, u]));
  const pool = units.filter(u => u.faction === faction && u.cost > 0 && u.cost <= formatPA * 0.5);
  let chars = pool.filter(u => u.isCharacter);
  let troops = pool.filter(u => !u.isCharacter);
  if (!chars.length) chars = units.filter(u => u.isCharacter && u.cost > 0 && u.cost <= formatPA * 0.5);
  if (!troops.length) troops = pool;

  const scoredChars = chars.map(u => ({ u, s: scoreUnit(u, answers) + (rng() - 0.5) * 3 })).sort((a, b) => b.s - a.s);
  const scoredTroops = troops.map(u => ({ u, s: scoreUnit(u, answers) + (rng() - 0.5) * 3 })).sort((a, b) => b.s - a.s);

  const entries = [];
  let spent = 0;
  let fierceCount = 0;
  const maxFierce = 5 * Math.ceil(formatPA / 200);
  let machineCost = 0;
  const maxMachine = Math.floor(formatPA * 0.30);

  const canAdd = (u) => {
    if (spent + u.cost > formatPA) return false;
    if (/Accanito/i.test(u.abilities || '') && fierceCount + 1 > maxFierce) return false;
    if (/MACCHINE|ELEMENTALI|IMMORTALI/i.test(u.section || '') && machineCost + u.cost > maxMachine) return false;
    return true;
  };
  const addUnit = (u) => {
    const existing = !u.isCharacter ? entries.find(e => e.profileId === u.id) : null;
    if (existing) existing.count++;
    else {
      const entry = { profileId: u.id, count: 1 };
      assignMysticLoadout(entry, u, mysticData);
      entries.push(entry);
    }
    spent += u.cost;
    if (/Accanito/i.test(u.abilities || '')) fierceCount++;
    if (/MACCHINE|ELEMENTALI|IMMORTALI/i.test(u.section || '')) machineCost += u.cost;
  };

  // 1. Personaggi (15–45% del formato)
  const charMaxPA = Math.floor(formatPA * 0.45);
  const maxChars = formatPA >= 600 ? 4 : formatPA >= 400 ? 3 : 2;
  let charSpent = 0;

  // Assicura almeno 1 personaggio; se richiesto mistico, prioritizza il primo mistico
  let firstChar = scoredChars.find(x => x.u.cost <= charMaxPA)?.u || scoredChars.at(-1)?.u;
  if (answers.mystic === 'magic') {
    firstChar = scoredChars.find(x => x.u.pot != null && x.u.cost <= charMaxPA)?.u || firstChar;
  } else if (answers.mystic === 'faith') {
    firstChar = scoredChars.find(x => x.u.asp && x.u.cost <= charMaxPA)?.u || firstChar;
  }
  if (firstChar && canAdd(firstChar)) {
    addUnit(firstChar);
    charSpent += firstChar.cost;
  }
  for (const { u } of scoredChars) {
    if (entries.length >= maxChars) break;
    if (entries.some(e => e.profileId === u.id)) continue;
    if (charSpent + u.cost > charMaxPA) continue;
    if (answers.mystic === 'none' && (u.pot != null || u.asp)) continue;
    if (canAdd(u)) {
      addUnit(u);
      charSpent += u.cost;
    }
  }

  // 2. Nucleo truppe secondo struttura
  const targetMinPack = answers.structure === 'horde' ? 3 : answers.structure === 'elite' ? 1 : 2;
  const targetMaxPack = answers.structure === 'horde' ? 5 : answers.structure === 'elite' ? 2 : 3;

  // Se stile ranged, includi anche una truppa di prima linea se le top sono tutte tiratrici
  const topPool = scoredTroops.slice(0, Math.min(8, scoredTroops.length));
  for (const { u } of topPool) {
    if (spent >= formatPA - 5) break;
    const copies = Math.min(targetMaxPack, Math.max(1, targetMinPack));
    for (let k = 0; k < copies; k++) {
      if (canAdd(u)) addUnit(u);
    }
  }

  // 3. Riempimento finale fino al limite PA con le truppe economiche più affini
  const filler = scoredTroops.slice().sort((a, b) => a.u.cost - b.u.cost || b.s - a.s);
  let guard = 0;
  while (guard++ < 40) {
    const pick = filler.find(({ u }) => canAdd(u));
    if (!pick) break;
    addUnit(pick.u);
  }

  const army = {
    name: `${faction} (${labelStyle(answers)})`,
    faction,
    entries,
  };
  const validation = validateArmy(army, unitsMap, formatPA);

  return {
    army,
    formatPA,
    validation,
    summary: buildSummary(army, unitsMap, answers, validation),
  };
}

function labelStyle(answers) {
  return {
    melee: 'Assalto',
    ranged: 'Tiro',
    mobility: 'Mobilità',
    balanced: 'Bilanciata',
  }[answers.combatStyle] || 'Custom';
}

function buildSummary(army, unitsMap, answers, val) {
  const rows = army.entries.map(e => {
    const u = unitsMap.get(e.profileId);
    return `${u?.name || e.profileId} ×${e.count} (${(u?.cost || 0) * e.count} PA)`;
  });
  const totalModels = army.entries.reduce((s, e) => s + e.count, 0);
  const reasons = [
    `Fazione scelta: ${army.faction}`,
    `Totale: ${val.totalCost}/${answers.formatPA || 200} PA (${totalModels} miniature, ${val.charCount} Personaggi)`,
  ];
  return { rows, reasons };
}
