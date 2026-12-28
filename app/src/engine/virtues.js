import { VIRTUES } from '../data/virtues.js';

const norm = s => String(s || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const LIGHT_FACTIONS = new Set(['Leoni', 'Sessair', 'Grifoni', 'Cynwall', 'Tir-Na-Bor']);
const DESTINY_FACTIONS = new Set(['Wolfen', 'Orchi', 'Behemoth', 'Daikinee', 'Concordato', 'Goblin']);
const DARKNESS_FACTIONS = new Set(['Acheron', 'Divoratori', 'MidNor', 'Ofidiani', 'Dirz', 'Druni']);

export function factionCult(faction) {
  if (LIGHT_FACTIONS.has(faction)) return 'Vie della Luce';
  if (DESTINY_FACTIONS.has(faction)) return 'Sentieri del Destino';
  if (DARKNESS_FACTIONS.has(faction)) return 'Meandri delle Tenebre';
  return 'Culto Universale';
}

export function findVirtue(nameOrId) {
  const k = norm(nameOrId);
  return VIRTUES.find(v => norm(v.id) === k || norm(v.name) === k || norm(v.nameEn) === k) || null;
}

export function virtueCost(nameOrId) {
  const v = findVirtue(nameOrId);
  return v ? Number(v.cost) : 0;
}

export function isVirtueEligible(virtue, profile, faction = null) {
  if (!virtue || !profile || !profile.asp) return false;
  const f = faction || profile.faction;
  if (virtue.cult && virtue.cult !== 'Culto Universale') {
    const cult = factionCult(f);
    if (cult !== 'Culto Universale' && cult !== virtue.cult) return false;
  }
  if (virtue.forbiddenAbilities?.length) {
    const ab = String(profile.abilities || '');
    for (const forb of virtue.forbiddenAbilities) {
      if (new RegExp(forb, 'i').test(ab)) return false;
    }
  }
  return true;
}

export function virtuesForUnit(profile, faction = null) {
  if (!profile || !profile.asp) return [];
  return VIRTUES.filter(v => isVirtueEligible(v, profile, faction));
}

export function applyVirtuesToModel(model, virtueNames = []) {
  const list = (virtueNames || []).filter(Boolean);
  if (!list.length) return;
  model.virtues = [...list];
  model.virtueEffects = model.virtueEffects || {};

  for (const raw of list) {
    const v = findVirtue(raw);
    if (!v) continue;
    const eff = v.effect || {};
    if (eff.ignoreMeleeFaithPenalty) model.virtueEffects.ignoreMeleeFaithPenalty = true;
    if (eff.missionAllBelievers) model.virtueEffects.missionAllBelievers = true;
    if (eff.canSacrifice) model.virtueEffects.canSacrifice = true;
    if (eff.pietyPlus) {
      model.virtueEffects.piety = (model.virtueEffects.piety || 0) + eff.pietyPlus;
    }
    if (eff.auraBonus) {
      model.virtueEffects.auraBonus = (model.virtueEffects.auraBonus || 0) + eff.auraBonus;
    }
    if (eff.penitenceAuraPerWound) {
      model.virtueEffects.penitenceAuraPerWound = eff.penitenceAuraPerWound;
    }
    if (eff.perseverance) model.virtueEffects.perseverance = true;
    if (eff.willCensureCost) model.virtueEffects.willCensureCost = Math.max(model.virtueEffects.willCensureCost || 1, eff.willCensureCost);
    if (eff.fervorDiscount) {
      model.virtueEffects.fervorDiscount = (model.virtueEffects.fervorDiscount || 0) + eff.fervorDiscount;
    }
    if (eff.soulCelerity) model.virtueEffects.soulCelerity = true;
    if (eff.shadowVenality) model.virtueEffects.shadowVenality = true;
    if (eff.aspectBonus) {
      model.virtueEffects.aspectBonus = (model.virtueEffects.aspectBonus || 0) + eff.aspectBonus;
    }
  }
}
