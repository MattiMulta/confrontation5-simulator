import { ARTIFACTS } from '../data/artifacts.js';

export const FACTION_TO_BOOK = {
  Acheron: 'Acheron',
  Behemoth: 'Orchi del Clan del Behemoth',
  Cadwallon: 'Cadwallon',
  Concordato: 'Concordato del Faathi',
  Cynwall: 'Cynwall',
  Daikinee: 'Elfi Daikinee',
  Dirz: 'Alchimisti di Dirz',
  Divoratori: 'Divoratori di Vile-Tis',
  Druni: 'Keltois del Clan dei Druni',
  Goblin: 'Goblin di No-Dan-Kar',
  Grifoni: "Grifoni d'Akkylannie",
  Leoni: "Leoni d'Alahan",
  MidNor: 'Nani di Mid-Nor',
  Ofidiani: 'Ofidiani',
  Orchi: 'Orchi di Bran-Ô-Kor',
  Sessair: 'Keltois del Clan Sessair',
  'Tir-Na-Bor': 'Nani di Tir-Na-Bor',
  Wolfen: "Wolfen d'Yllia",
};

const norm = s => String(s || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const ART_BY_KEY = new Map();
for (const a of ARTIFACTS) {
  const k = norm(a.n);
  if (!ART_BY_KEY.has(k)) ART_BY_KEY.set(k, []);
  ART_BY_KEY.get(k).push(a);
}

// Effetti curati per artefatti comuni e iconici (allineati a Simulatore.rar)
const CURATED_ARTIFACTS = {
  'pozione minore di forza': { potion: { stat: 'for', bonus: 2 } },
  'pozione maggiore di forza': { potion: { stat: 'for', bonus: 3 } },
  'pozione suprema di forza': { potion: { stat: 'for', bonus: 4 } },
  'pozione minore di resistenza': { potion: { stat: 'res', bonus: 2 } },
  'pozione maggiore di resistenza': { potion: { stat: 'res', bonus: 3 } },
  'pozione suprema di resistenza': { potion: { stat: 'res', bonus: 4 } },
  'pozione minore di vivacita': { potion: { stat: 'ini', bonus: 2 } },
  'pozione maggiore di vivacita': { potion: { stat: 'ini', bonus: 3 } },
  'pozione suprema di vivacita': { potion: { stat: 'ini', bonus: 4 } },
  'pozione curativa': { curative: true },
  'runa della volonta': { statMods: { cor: 2, dis: 2 } },
  'runa della guarigione': { abilities: 'Rigenerazione/5' },
  'anello della fortuna': { abilities: 'Fortuna' },
  "anello dell'audacia": { abilities: 'Audacia' },
  'anello della luce': { abilities: 'Immunità/Paura' },
  'fiamma pura': { abilities: 'Arma Sacra; Rigenerazione/5' },
  'la corona': { abilities: 'Comando/10; Autorità' },
  "l'athanor": { statMods: { pot: 1 }, manaBonus: 1 },
  'armatura di alerion': { equip: { alerionArmor: true } },
};

export function normalizeFactionName(faction) {
  return FACTION_TO_BOOK[faction] || faction || '';
}

export function findArtifact(name, faction = null) {
  const list = ART_BY_KEY.get(norm(name));
  if (!list || !list.length) return null;
  if (faction) {
    const book = normalizeFactionName(faction);
    const exact = list.find(a => a.po === book || a.po === faction);
    if (exact) return exact;
  }
  return list.find(a => a.po === '*') || list[0];
}

export function artifactCost(name, faction = null) {
  const a = findArtifact(name, faction);
  return a && Number.isFinite(Number(a.c)) ? Number(a.c) : 0;
}

export function artifactsForUnit(profile, faction = null) {
  const book = normalizeFactionName(faction || profile?.faction);
  const common = [];
  const factionList = [];
  for (const a of ARTIFACTS) {
    if (a.po === '*') common.push(a);
    else if (a.po === book || a.po === faction || (book.startsWith('Keltois') && a.po === 'Keltois')) {
      factionList.push(a);
    }
  }
  return { faction: factionList, common };
}

export function parseArtifactEffect(name, faction = null) {
  const k = norm(name);
  if (CURATED_ARTIFACTS[k]) return { ...CURATED_ARTIFACTS[k], known: true };
  const raw = findArtifact(name, faction);
  if (!raw || !raw.t) return { known: false };
  const t = raw.t;
  const out = { statMods: {}, rollMods: {}, equip: {}, abilities: [], known: false };

  // Pattern generici affidabili dal testo ufficiale
  for (const m of t.matchAll(/([+-]\d+)\s+(?:in|a|alla|alle|di)\s+(INI|ATT|DIF|FOR|RES|MOV|TIR|COR|DIS|POT)\b/gi)) {
    const val = Number(m[1]);
    const st = m[2].toLowerCase();
    out.statMods[st] = (out.statMods[st] || 0) + val;
    out.known = true;
  }
  for (const m of t.matchAll(/\b(INI|ATT|DIF|FOR|RES|MOV|TIR|COR|DIS|POT)\s*([+-]\d+)/gi)) {
    const st = m[1].toLowerCase();
    const val = Number(m[2]);
    out.statMods[st] = (out.statMods[st] || 0) + val;
    out.known = true;
  }

  const grants = [
    [/Rigenerazione\s*\/\s*(\d+)/i, m => `Rigenerazione/${m[1]}`],
    [/Tossico\s*\/\s*(\d+)/i, m => `Tossico/${m[1]}`],
    [/Mutageno\s*\/\s*([+-]?\d+)/i, m => `Mutageno/${m[1]}`],
    [/Concentrazione\s*\/\s*(\d+)/i, m => `Concentrazione/${m[1]}`],
    [/Risolutezza\s*\/\s*(\d+)/i, m => `Risolutezza/${m[1]}`],
    [/Colpo\s+da\s+Maestro\s*\/\s*(\d+)/i, m => `Colpo da Maestro/${m[1]}`],
    [/Sequenza\s+di\s+Colpi\s*\/\s*(\d+)/i, m => `Sequenza di Colpi/${m[1]}`],
    [/Implacabile\s*\/\s*(\d+)/i, m => `Implacabile/${m[1]}`],
    [/Comando\s*\/\s*(\d+)/i, m => `Comando/${m[1]}`],
    [/\bOssoduro\b/i, () => 'Ossoduro'],
    [/\bFortuna\b/i, () => 'Fortuna'],
    [/\bAudacia\b/i, () => 'Audacia'],
    [/\bFeroce\b/i, () => 'Feroce'],
    [/\bEtereo\b/i, () => 'Etereo'],
    [/\bBrutale\b/i, () => 'Brutale'],
    [/\bRobustezza\b/i, () => 'Robustezza'],
    [/\bParata\b/i, () => 'Parata'],
    [/\bFine\s+Lama\b/i, () => 'Fine Lama'],
    [/\bSchivata\b/i, () => 'Schivata'],
    [/\bRiflessi\b/i, () => 'Riflessi'],
    [/\bContrattacco\b/i, () => 'Contrattacco'],
    [/\bSpadaccino\b/i, () => 'Spadaccino'],
    [/\bFinta\b/i, () => 'Finta'],
    [/\bUccisore\s+Nato\b/i, () => 'Uccisore Nato'],
    [/\bFuria\s+Guerriera\b/i, () => 'Furia Guerriera'],
    [/\bAmbidestro\b/i, () => 'Ambidestro'],
    [/\bAccanito\b/i, () => 'Accanito'],
    [/\bAssassino\b/i, () => 'Assassino'],
    [/\bFanatismo\b/i, () => 'Fanatismo'],
    [/\bAutorit[àa]\b/i, () => 'Autorità'],
    [/\bRinforzi\b/i, () => 'Rinforzi'],
    [/\bImmunit[àa]\s*\/\s*Paura\b|\bImmune\s*\(\s*Paura\)/i, () => 'Immunità/Paura'],
    [/\bSenza\s+Paura\b/i, () => 'Senza Paura'],
    [/\bArmatura\s+Sacra\b/i, () => 'Armatura Sacra'],
    [/\bArma\s+Sacra\b/i, () => 'Arma Sacra'],
    [/\bVolo\b/i, () => 'Volo'],
  ];
  for (const [re, fn] of grants) {
    const m = t.match(re);
    if (m) { out.abilities.push(fn(m)); out.known = true; }
  }
  if (/cura(?:re)?\s+(?:una|1)\s+ferit/i.test(t)) { out.curative = true; out.known = true; }
  if (/Arma\s+Sacra/i.test(t)) { out.equip.sacredWeapon = true; out.known = true; }
  if (/Armatura\s+Sacra/i.test(t)) { out.equip.sacredArmor = true; out.known = true; }
  return {
    ...out,
    abilities: out.abilities.join('; '),
  };
}

export function parseEquipment(eqText = '') {
  const s = norm(eqText);
  return {
    spadaAscia: /spada[\s-]*ascia/.test(s),
    sacredWeapon: /arma\s+sacra|lame\s+sacre|spada\s+sacra/.test(s),
    sacredArmor: /armatura\s+sacra|corazza\s+sacra/.test(s),
    symbioticWeapon: /arma\s+simbiotica/.test(s),
    symbioticArmor: /armatura\s+simbiotica/.test(s),
    dorsalBlades: /lame\s+dorsali/.test(s),
    lance: /\blancia\b/.test(s),
    steed: /\bdestriero\b/.test(s),
  };
}
