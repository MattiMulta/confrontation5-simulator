// Dadi C5: 6 si apre in positivo (ricorsivo), 1 si apre in negativo una sola volta;
// se l'apertura in negativo dà 5 o 6 -> fallimento automatico con risultato 0.

export function d6(rng = Math.random) {
  return Math.floor(rng() * 6) + 1;
}

// Ritorna il valore della singola faccia aperta (senza statistica)
export function openDie(rng = Math.random, { positive = true, negative = true, openOnFive = false, noFailOne = false } = {}) {
  const natural = d6(rng);
  const chain = [natural];
  let total = natural;
  let autoFail = false;
  const neg = negative && !noFailOne;
  const isPos = v => positive && (v === 6 || (openOnFive && v === 5));

  if (isPos(natural)) {
    let cur = natural;
    while (isPos(cur) && chain.length < 30) {
      cur = d6(rng);
      chain.push(cur);
      if (cur === 1 && neg) {
        // l'1 ottenuto dopo un'apertura positiva va aperto in negativo una volta:
        // il risultato è stat - apertura (il 6 iniziale non si somma)
        const pen = d6(rng);
        chain.push(-pen);
        if (pen >= 5) autoFail = true;
        total = -pen;
        break;
      }
      total += cur;
      if (cur === 1 && noFailOne) break;
    }
  } else if (natural === 1 && neg) {
    const pen = d6(rng);
    chain.push(-pen);
    if (pen >= 5) autoFail = true;
    total = -pen; // la statistica non si somma: 1 - apertura
  }

  return { natural, total: autoFail ? 0 : total, chain, autoFail };
}

// Test di caratteristica: stat + somma del miglior dado aperto + modificatori
export function statTest({
  stat = 0,
  difficulty = null,
  dice = 1,
  modifier = 0,
  openOnFive = false,
  noFailOne = false,
  noPositiveOpen = false,
  keepWorst = false,
  rng = Math.random,
  label = '',
}) {
  const results = [];
  for (let i = 0; i < dice; i++) results.push(openDie(rng, { positive: !noPositiveOpen, openOnFive, noFailOne }));
  const chosen = results.reduce(
    (a, b) => (keepWorst ? (b.total < a.total ? b : a) : (b.total > a.total ? b : a)),
    results[0],
  );
  const final = chosen.autoFail ? 0 : stat + chosen.total + modifier;
  return {
    label,
    stat,
    modifier,
    dice: results.map(r => r.chain),
    natural: chosen.natural,
    dieTotal: chosen.total,
    autoFail: chosen.autoFail,
    final,
    difficulty,
    success: difficulty === null ? null : final >= difficulty,
  };
}

// Test contrapposto tra due combattenti (INI, FOR, ecc.)
export function opposedTest({ left, right, rng = Math.random }) {
  let a = statTest({ ...left, difficulty: null, rng });
  let b = statTest({ ...right, difficulty: null, rng });
  let guard = 0;
  while (a.final === b.final && guard++ < 30) {
    a = statTest({ ...left, difficulty: null, rng });
    b = statTest({ ...right, difficulty: null, rng });
  }
  return { left: a, right: b, winner: a.final > b.final ? 'left' : 'right', tieRerolls: guard };
}

export function roll2d6(rng = Math.random) {
  return [d6(rng), d6(rng)];
}
