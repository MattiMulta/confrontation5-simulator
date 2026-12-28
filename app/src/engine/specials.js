import { SPECIALS } from '../data/specials.js';

const norm = s => String(s || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

export function findSpecial(nameOrId) {
  const k = norm(nameOrId);
  return SPECIALS.find(s => norm(s.id) === k || norm(s.name) === k || norm(s.nameEn) === k) || null;
}

export function specialCost(nameOrId, profile = null) {
  const s = findSpecial(nameOrId);
  if (!s) return 0;
  const base = Number(s.cost) || 0;
  const surcharge = (s.characterSurcharge && profile?.isCharacter) ? Number(s.characterSurcharge) : 0;
  return base + surcharge;
}

export function isSpecialEligible(special, profile, faction = null, affiliation = null) {
  if (!special || !profile) return false;
  const f = faction || profile.faction;
  const allowedFactions = [special.faction, ...(special.alsoFactions || [])];
  if (!allowedFactions.includes(f) && !allowedFactions.includes(profile.faction)) return false;
  if (special.nonCharacterOnly && profile.isCharacter) return false;
  if (special.requiresAim && profile.tir == null) return false;
  if (special.matchName && !special.matchName.test(profile.name || '')) return false;
  if (special.excludeAbility && special.excludeAbility.test(profile.abilities || '')) return false;
  if (special.requiredAffiliation && affiliation && norm(affiliation) !== norm(special.requiredAffiliation)) return false;
  return true;
}

export function specialsForUnit(profile, faction = null, affiliation = null) {
  if (!profile) return [];
  return SPECIALS.filter(s => isSpecialEligible(s, profile, faction, affiliation));
}

export function collectSpecialEffects(specialNames = [], profile = null) {
  const statMods = {};
  const statOverrides = {};
  const rollMods = {};
  const equip = {};
  const abilities = [];
  let rangedOverride = null;
  const flags = {};

  for (const raw of specialNames || []) {
    const s = findSpecial(raw);
    if (!s) continue;
    if (s.statMods) {
      for (const [k, v] of Object.entries(s.statMods)) statMods[k] = (statMods[k] || 0) + v;
    }
    if (s.statOverrides) Object.assign(statOverrides, s.statOverrides);
    if (s.rollMods) {
      for (const [k, v] of Object.entries(s.rollMods)) rollMods[k] = (rollMods[k] || 0) + v;
    }
    if (s.equip) Object.assign(equip, s.equip);
    if (s.abilities) abilities.push(s.abilities);
    if (s.grantIfAim && (profile?.tir != null || statOverrides.tir != null)) abilities.push(s.grantIfAim);
    if (s.grantIfNoAim && profile?.tir == null && statOverrides.tir == null) abilities.push(s.grantIfNoAim);
    if (s.ranged) rangedOverride = { ...s.ranged };
    if (s.chargeStrBonus) flags.chargeStrBonus = (flags.chargeStrBonus || 0) + s.chargeStrBonus;
    if (s.exceptionalKill) flags.exceptionalKill = true;
    if (s.doubleShotMediumLong) flags.doubleShotMediumLong = true;
    if (s.hordeAura) flags.hordeAura = { ...s.hordeAura };
    if (s.pressureRerollRadius) flags.pressureRerollRadius = s.pressureRerollRadius;
    if (s.manaRecoveryBonus) flags.manaRecoveryBonus = { ...s.manaRecoveryBonus };
    if (s.antiSummonRadius) flags.antiSummonRadius = s.antiSummonRadius;
  }

  return { statMods, statOverrides, rollMods, equip, abilities: abilities.join('; '), rangedOverride, flags };
}
