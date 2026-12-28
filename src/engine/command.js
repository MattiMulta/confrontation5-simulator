import { baseDistance } from './geometry.js';

// Portata dell'aura di comando: X cm, aumentabile fino a +15 cm da effetti esterni
export function commandRadius(model) {
  if (model.abilities.command == null) return 0;
  const bonus = Math.min(model.auraBonus ?? 0, 15);
  return model.abilities.command + bonus;
}

export function staffMembers(state, side, commander) {
  if (!commander.abilities.command || !commander.profile.isCharacter) return null;
  const r = commandRadius(commander);
  const allies = state.models.filter(m => m.alive && m.side === side && m.uid !== commander.uid
    && m.profile.faction === commander.profile.faction);
  const musician = allies.find(m => m.abilities.musician && baseDistance(m, commander) <= r);
  const standard = allies.find(m => m.abilities.standardBearer && baseDistance(m, commander) <= r);
  if (!musician || !standard) return null;
  return [commander, musician, standard];
}

// Ritorna il miglior valore di COR/DIS disponibile per `model` (proprio o di un comandante in aura)
export function effectiveCommand(state, model) {
  const side = model.side;
  const allies = state.models.filter(m => m.alive && m.side === side
    && m.profile.faction === model.profile.faction);

  let cor = model.profile.cor ?? model.profile.pau ?? 0;
  let dis = model.profile.dis ?? 0;
  let corBonus = 0, disBonus = 0, pauBonus = 0;
  let commander = null, staff = false;

  for (const c of allies) {
    if (!c.abilities.command) continue;
    const members = staffMembers(state, side, c);
    const inAura = members
      ? members.some(mem => baseDistance(mem, model) <= commandRadius(c))
      : baseDistance(c, model) <= commandRadius(c);
    if (!inAura && model.uid !== c.uid) continue;

    if (c.abilities.nonDead) {
      // Aura di Tenebre: bonus PAU = rango del comandante, non oltre il suo PAU
      if (model.abilities.nonDead) {
        const rank = c.profile.rank ?? 1;
        const pau = c.profile.pau ?? 0;
        const capped = Math.min(model.profile.pau + rank, pau);
        pauBonus = Math.max(pauBonus, capped - (model.profile.pau ?? 0));
      }
      continue;
    }

    if (members) {
      staff = true;
      corBonus = Math.max(corBonus, 2);
      disBonus = Math.max(disBonus, 2);
      cor = Math.max(cor, c.profile.cor ?? c.profile.pau ?? 0);
      dis = Math.max(dis, c.profile.dis ?? 0);
      commander = c;
    } else {
      if (c.abilities.musician) disBonus = Math.max(disBonus, 1);
      if (c.abilities.standardBearer) corBonus = Math.max(corBonus, 1);
      if (model.uid === c.uid) {
        cor = Math.max(cor, c.profile.cor ?? c.profile.pau ?? 0);
        dis = Math.max(dis, c.profile.dis ?? 0);
      } else if (c.profile.isCharacter && !commander) {
        commander = c;
        cor = Math.max(cor, c.profile.cor ?? c.profile.pau ?? 0);
        dis = Math.max(dis, c.profile.dis ?? 0);
      }
    }
  }
  return {
    cor, dis,
    pau: (model.profile.pau ?? 0) + Math.max(0, pauBonus),
    corBonus, disBonus, commander, staff,
  };
}
