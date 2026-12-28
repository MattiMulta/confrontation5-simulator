// Validazione composizione armata C5 (formati 200 / 400 / 600 / 800 PA)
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
    const entryCost = u.cost * count;
    totalCost += entryCost;
    if (u.cost > formatPA * 0.5) {
      errors.push(`${u.name} (${u.cost} PA) supera il 50% del formato (${formatPA * 0.5} PA)`);
    }
    if (u.isCharacter) {
      charCost += entryCost;
      charCount += count;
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
