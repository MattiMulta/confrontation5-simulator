import { AFFILIATIONS, AFFILIATION_COSTS } from '../data/affiliations.js';
import { normalizeFactionName, artifactCost } from './artifacts.js';
import { virtueCost } from './virtues.js';
import { specialCost } from './specials.js';

const norm = s => String(s || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

export function affiliationsForFaction(faction) {
  const book = normalizeFactionName(faction);
  const block = AFFILIATIONS[book] || AFFILIATIONS[faction] || {};
  const costs = AFFILIATION_COSTS[book] || AFFILIATION_COSTS[faction] || {};
  return Object.keys(block).map(name => ({
    name,
    entries: block[name] || [],
    rules: costs[name]?.r || [],
    note: costs[name]?.n || '',
    summary: (block[name] || []).map(e => `${e.t} (${e.c})`).join(' · '),
  }));
}

function matchesQualifier(q, profile) {
  const t = norm(q);
  const hay = norm(`${profile.name} ${profile.section || ''} ${profile.abilities || ''} ${profile.equip || ''}`);
  if (t === 'personaggio') return Boolean(profile.isCharacter);
  if (t === 'truppa') return !profile.isCharacter;
  if (t === 'mago') return profile.pot != null;
  if (t === 'fedele') return Boolean(profile.asp);
  if (t === 'mistico') return profile.pot != null || Boolean(profile.asp);
  if (t === 'tir e arma a distanza' || t === 'tir e arma a distanza sulla carta') return profile.tir != null && Boolean(profile.ranged);
  if (t === 'senza comando') return !/comando/i.test(profile.abilities || '');
  if (t === 'personaggio senza comando') return Boolean(profile.isCharacter) && !/comando/i.test(profile.abilities || '');
  if (t === 'personaggio guerriero puro') return Boolean(profile.isCharacter) && profile.pot == null && !profile.asp;
  if (t === 'creatura') return /creatur/i.test(profile.section || '') || profile.base === 'Creatura' || profile.base === 'Creatura Grande';
  if (t === 'costrutto') return /costrutt/i.test(profile.abilities || '') || /costrutt/i.test(profile.section || '');
  if (t === 'gia posseduto') return /posseduto/i.test(profile.abilities || '');
  return hay.includes(t);
}

export function computeAffiliationEntryCost(affiliationName, faction, profile, artifacts = [], virtues = [], specials = []) {
  if (!affiliationName) {
    const artTotal = (artifacts || []).reduce((s, a) => s + artifactCost(a, faction), 0);
    const virtueTotal = (virtues || []).reduce((s, v) => s + virtueCost(v), 0);
    const specialTotal = (specials || []).reduce((s, sp) => s + specialCost(sp, profile), 0);
    return { unitDelta: 0, artTotal, virtueTotal, specialTotal, artifactDiscount: 0, virtueDiscount: 0, halveArtifacts: false, extraArtifactSlots: 0 };
  }
  const book = normalizeFactionName(faction);
  const entry = AFFILIATION_COSTS[book]?.[affiliationName] || AFFILIATION_COSTS[faction]?.[affiliationName];
  if (!entry) {
    const artTotal = (artifacts || []).reduce((s, a) => s + artifactCost(a, faction), 0);
    const virtueTotal = (virtues || []).reduce((s, v) => s + virtueCost(v), 0);
    const specialTotal = (specials || []).reduce((s, sp) => s + specialCost(sp, profile), 0);
    return { unitDelta: 0, artTotal, virtueTotal, specialTotal, artifactDiscount: 0, virtueDiscount: 0, halveArtifacts: false, extraArtifactSlots: 0 };
  }

  let unitDelta = 0;
  let artifactDiscount = 0;
  let virtueDiscount = 0;
  let halveArtifacts = false;
  let extraArtifactSlots = 0;

  for (const r of entry.r || []) {
    if (r.soloSe && !matchesQualifier(r.soloSe, profile)) continue;
    if (r.escludiSe && r.escludiSe.some(q => matchesQualifier(q, profile))) continue;
    if (r.qualifiers && !r.qualifiers.some(q => matchesQualifier(q, profile))) continue;

    if (r.tipo === 'flat_unita') unitDelta += Number(r.valore) || 0;
    else if (r.tipo === 'flat_personaggio' && profile.isCharacter) unitDelta += Number(r.valore) || 0;
    else if (r.tipo === 'percent_personaggio' && profile.isCharacter) {
      unitDelta -= Math.ceil((profile.cost * (Number(r.valore) || 0)) / 100);
    } else if (r.tipo === 'stat' && r.stat) {
      const val = r.stat.da === 'possanza' ? (profile.puissance || 1) : 1;
      const d = val * (r.stat.mul || 1) + (r.stat.add || 0);
      unitDelta += d;
    } else if (r.tipo === 'sconto_equip' && (!r.soloPersonaggi || profile.isCharacter) && (!r.soloFedeli || profile.asp)) {
      const targets = r.su || ['artefatti'];
      const disc = r.valoreDa === 'rango' ? 1 : (Number(r.valore) || 0);
      if (targets.includes('artefatti')) artifactDiscount += disc;
      if (targets.includes('virtu')) virtueDiscount += disc;
    } else if (r.tipo === 'dimezza_artefatti') {
      halveArtifacts = true;
    } else if (r.tipo === 'artefatto_piu' && (!r.soloPersonaggi || profile.isCharacter)) {
      extraArtifactSlots += 1;
    }
  }

  let artTotal = 0;
  for (const artName of artifacts || []) {
    let c = artifactCost(artName, faction);
    if (halveArtifacts && !/pozione/i.test(artName)) c = Math.ceil(c / 2);
    if (artifactDiscount > 0 && c > 0 && !/pozione/i.test(artName)) c = Math.max(1, c - artifactDiscount);
    artTotal += c;
  }

  let virtueTotal = 0;
  for (const vName of virtues || []) {
    let c = virtueCost(vName);
    if (virtueDiscount > 0 && c > 0) c = Math.max(1, c - virtueDiscount);
    virtueTotal += c;
  }

  const specialTotal = (specials || []).reduce((s, sp) => s + specialCost(sp, profile), 0);

  return { unitDelta, artTotal, virtueTotal, specialTotal, artifactDiscount, virtueDiscount, halveArtifacts, extraArtifactSlots };
}

export function applyAffiliationEffectsToModel(model, affiliationName) {
  if (!affiliationName) return;
  const k = norm(affiliationName);
  model.affiliation = affiliationName;
  if (k === 'mantis') {
    model.abilities.supremacyTieWin = true;
  }
  if (k === 'hestia' && /lanciere scheletro|guerriero scheletro|scheletri in armatura/i.test(model.profile.name)) {
    model.abilities.reinforcements = true;
  }
  if (k === 'lazarian') {
    if (model.abilities.mutagen == null) {
      model.abilities.mutagen = /zombie/i.test(model.profile.name) ? -1 : -2;
      model.mutagenDie = true;
    }
  }
  if ((k === 'loggia di hod' || k === 'compagnia degli orfani di smeraldo') && model.profile.isCharacter && model.abilities.command == null) {
    model.abilities.command = 10;
  }
  if (k === 'indatte' && /onental/i.test(model.profile.name)) {
    model.abilities.authority = true;
  }
  if (k === 'nuham' && /maneos/i.test(model.profile.name) && model.abilities.command == null) {
    model.abilities.command = 10;
  }
  if (k === 'sterminatori' || k === 'daneran') {
    model.abilities.flagellum = model.abilities.flagellum || 'Personaggi';
  }
  if (k === 'algerande' || k === 'benedizione della luce') {
    model.affiliationSummonBonus = true;
  }
  if (k === 'campane tonanti' || k === 'sciami di ratti') {
    model.affiliationRatSwarm = true;
  }
}
