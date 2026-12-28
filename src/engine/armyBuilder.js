// Validazione composizione armata C5 (formati 100 / 200 / 400 / 600 / 800 PA) + affiliazioni + artefatti + importazione Costruttore/Officina
import { computeAffiliationEntryCost } from './affiliations.js';
import { findVirtue, isVirtueEligible } from './virtues.js';
import { findSpecial, isSpecialEligible } from './specials.js';

const norm = s => String(s || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

export function validateArmy(army, unitsMap, formatPA = 200) {
  const errors = [];
  const warnings = [];
  let totalCost = 0;
  let charCost = 0;
  let charCount = 0;
  let fierceCount = 0;
  let machineElemCost = 0;

  for (const entry of army.entries || []) {
    const u = unitsMap.get(entry.profileId);
    if (!u) { errors.push(`Profilo mancante: ${entry.profileId}`); continue; }
    const count = Math.max(1, Number(entry.count) || 1);
    const affInfo = computeAffiliationEntryCost(
      army.affiliation,
      army.faction || u.faction,
      u,
      entry.artifacts || [],
      entry.virtues || [],
      entry.specials || []
    );
    const unitCost = Math.max(1, u.cost + affInfo.unitDelta);
    const entryCost = unitCost * count + (affInfo.artTotal || 0) + ((affInfo.virtueTotal || 0) + (affInfo.specialTotal || 0)) * count;
    totalCost += entryCost;
    if ((entry.virtues || []).length > 0) {
      if (!u.asp) {
        errors.push(`${u.name}: le Virtù sono riservate ai Fedeli`);
      } else {
        for (const vName of entry.virtues) {
          const v = findVirtue(vName);
          if (!v) errors.push(`${u.name}: Virtù sconosciuta (${vName})`);
          else if (!isVirtueEligible(v, u, army.faction || u.faction)) {
            errors.push(`${u.name}: Virtù non ammessa (${v.name})`);
          }
        }
      }
    }
    if ((entry.specials || []).length > 0) {
      for (const sName of entry.specials) {
        const sp = findSpecial(sName);
        if (!sp) errors.push(`${u.name}: Capacità speciale sconosciuta (${sName})`);
        else if (!isSpecialEligible(sp, u, army.faction || u.faction, army.affiliation)) {
          errors.push(`${u.name}: Capacità speciale non ammessa (${sp.name})`);
        }
      }
    }
    if (unitCost > formatPA * 0.5) {
      errors.push(`${u.name} (${unitCost} PA) supera il 50% del formato (${formatPA * 0.5} PA)`);
    }
    if (u.isCharacter) {
      charCost += entryCost;
      charCount += count;
    }
    if ((entry.artifacts || []).length > 0) {
      const mCap = (u.abilities || '').match(/Artefatto\s*\/\s*(\d+)/i);
      const baseSlots = mCap ? Number(mCap[1]) : (u.isCharacter ? 2 : 0);
      const maxSlots = baseSlots + affInfo.extraArtifactSlots;
      if (entry.artifacts.length > maxSlots && maxSlots >= 0) {
        warnings.push(`${u.name}: ${entry.artifacts.length} artefatti (limite consigliato ${maxSlots})`);
      }
    }
    if (/Accanito/i.test(u.abilities || '')) fierceCount += count;
    if (/MACCHINE|ELEMENTALI|IMMORTALI/i.test(u.section || '')) machineElemCost += entryCost;
  }

  if (totalCost === 0) errors.push('Armata vuota');
  if (totalCost > formatPA) errors.push(`Costo totale ${totalCost} PA > formato ${formatPA} PA`);
  if (charCount < 1) errors.push('Serve almeno 1 Personaggio');
  const minChar = Math.floor(formatPA * 0.15);
  const maxChar = Math.ceil(formatPA * 0.50);
  if (totalCost > 0 && (charCost < minChar || charCost > maxChar)) {
    warnings.push(`Personaggi: ${charCost} PA (consigliato 15–50%: ${minChar}–${maxChar} PA)`);
  }
  const maxFierce = 5 * Math.ceil(formatPA / 200);
  if (fierceCount > maxFierce) errors.push(`Troppi Accanito (${fierceCount} > ${maxFierce})`);
  if (machineElemCost > formatPA * 0.30) {
    warnings.push(`Macchine/Elementali: ${machineElemCost} PA (> 30% = ${Math.floor(formatPA * 0.30)} PA)`);
  }

  return { ok: errors.length === 0, totalCost, charCost, charCount, errors, warnings };
}

export function spellBudget(profile) {
  if (!profile || profile.pot == null) return 0;
  const wm = /Guerriero[\s-]?Mago/i.test(profile.abilities || '');
  return wm ? profile.pot : profile.pot * 2;
}

// Importa profili sperimentali esportati dall'Officina ({ profili: [...] })
export function parseOfficinaProfiles(json) {
  const out = [];
  const num = (s, d = 0) => {
    const m = String(s ?? '').match(/-?\d+(?:[.,]\d+)?/);
    return m ? parseFloat(m[0].replace(',', '.')) : d;
  };
  const hasNum = s => /\d/.test(String(s || ''));
  const baseMap = { Fanteria: 'Fanteria', Cavalleria: 'Cavalleria', Creatura: 'Creatura', 'Creatura Grande': 'Creatura Grande' };

  for (const pr of json?.profili || []) {
    const d = pr.dati || {};
    const faction = String(pr.popolo || d.popolo || 'In prova');
    const name = String(pr.nome || 'Profilo Officina');
    const id = `officina_${norm(faction)}_${norm(name)}`.replace(/\s+/g, '_');
    const ab = String(d.abilita || '').replace(/\s+/g, ' ').trim();
    const isChar = /personagg/i.test(String(d.sezione || pr.tipo || ''));
    const isFear = /paura/i.test(String(d.corpau_tipo || ''));
    const corpau = Math.abs(Math.round(num(d.corpau, 4)));
    const movParts = String(d.mov || '10').match(/\d+(?:[.,]\d+)?/g) || ['10'];
    const size = d.taglia || 'Media';
    const wounds = size === 'Molto Grande' ? 6 : size === 'Grande' ? 5 : 4;
    const puissance = size === 'Molto Grande' ? 3 : size === 'Grande' ? 2 : 1;
    const aspStr = (hasNum(d.asp1) || hasNum(d.asp2) || hasNum(d.asp3))
      ? `${Math.round(num(d.asp1, 0))} ${Math.round(num(d.asp2, 0))} ${Math.round(num(d.asp3, 0))}`
      : null;

    out.push({
      id,
      faction,
      name: `⚗ ${name}`,
      cost: Math.round(num(pr.pa ?? d.pa, 20)),
      mov: parseFloat(movParts[0].replace(',', '.')),
      airMov: movParts.length > 1 ? parseFloat(movParts[1].replace(',', '.')) : null,
      ini: Math.round(num(d.ini, 3)),
      att: Math.round(num(d.att, 3)),
      for: Math.round(num(d.forza ?? d.for, 4)),
      dif: Math.round(num(d.dif, 3)),
      res: Math.round(num(d.res, 5)),
      tir: hasNum(d.tir) ? Math.round(num(d.tir, 0)) : null,
      cor: isFear ? null : corpau,
      pau: isFear ? corpau : null,
      dis: Math.round(num(d.dis, 3)),
      pot: hasNum(d.pot) ? Math.round(num(d.pot, 0)) : null,
      asp: aspStr,
      abilities: ab,
      equip: String(d.equip || '').replace(/\s+/g, ' ').trim(),
      ranged: null,
      size,
      base: baseMap[d.base] || 'Fanteria',
      wounds: wounds + (isChar && !hasNum(d.pot) && !aspStr ? 1 : 0),
      puissance,
      isCharacter: isChar,
      section: isChar ? 'PERSONAGGI' : 'TRUPPA',
      isTestProfile: true,
    });
  }
  return out;
}

// Importa liste dal Costruttore v275 ({ selected: [...] }) o formato nativo
export function importExternalArmyJson(data, unitsList) {
  if (!data || typeof data !== 'object') return null;
  if (Array.isArray(data.armies)) return data;
  if (!Array.isArray(data.selected)) return null;

  const byName = new Map();
  for (const u of unitsList) {
    byName.set(norm(u.name), u);
  }

  const entries = [];
  let faction = data.faction || '';
  for (const row of data.selected) {
    const uName = row.name || row.n || row.profilo || '';
    const u = unitsList.find(x => x.id === row.profileId) || byName.get(norm(uName))
      || unitsList.find(x => norm(x.name).includes(norm(uName)) && norm(uName).length >= 4);
    if (!u) continue;
    if (!faction) faction = u.faction;
    const spells = (row.spells || row.magie || []).map(s => typeof s === 'string' ? s : s.name || s.n).filter(Boolean);
    const miracles = (row.miracles || row.miracoli || []).map(m => typeof m === 'string' ? m : m.name || m.n).filter(Boolean);
    const artifacts = (row.artifacts || row.artefatti || []).map(a => typeof a === 'string' ? a : a.name || a.n).filter(Boolean);
    entries.push({
      profileId: u.id,
      count: Math.max(1, Number(row.qty ?? row.q ?? row.count ?? 1)),
      ...(spells.length ? { spells } : {}),
      ...(miracles.length ? { miracles } : {}),
      ...(artifacts.length ? { artifacts } : {}),
    });
  }

  if (!entries.length) return null;
  return {
    formatPA: Number(data.formatPA || data.formato || 200),
    armies: [{
      name: data.name || data.nome || `Lista importata (${faction || 'C5'})`,
      faction: faction || 'Leoni',
      affiliation: data.affiliation || data.affiliazione || null,
      entries,
    }],
  };
}
