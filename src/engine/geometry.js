import { TABLE, SIZE_ORDER } from './rules.js';

export function rectOf(m, pad = 0) {
  return {
    x0: m.x - m.w / 2 - pad,
    x1: m.x + m.w / 2 + pad,
    y0: m.y - m.h / 2 - pad,
    y1: m.y + m.h / 2 + pad,
  };
}

export function rectsOverlap(a, b, tol = 0) {
  return a.x0 < b.x1 - tol && b.x0 < a.x1 - tol && a.y0 < b.y1 - tol && b.y0 < a.y1 - tol;
}

export function rectDistance(a, b) {
  const dx = Math.max(a.x0 - b.x1, b.x0 - a.x1, 0);
  const dy = Math.max(a.y0 - b.y1, b.y0 - a.y1, 0);
  return Math.hypot(dx, dy);
}

export function baseDistance(a, b) {
  return rectDistance(rectOf(a), rectOf(b));
}

export function centerDistance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// Contatto di base: più di metà di un bordo tocca l'altra base (solo allo stesso livello d'altitudine)
export function inContact(a, b, tol = 0.2) {
  if ((a.altitude || 0) !== (b.altitude || 0)) return false;
  const ra = rectOf(a), rb = rectOf(b);
  const dx = Math.max(ra.x0 - rb.x1, rb.x0 - ra.x1, 0);
  const dy = Math.max(ra.y0 - rb.y1, rb.y0 - ra.y1, 0);
  if (dx > tol || dy > tol) return false;
  const overlapX = Math.min(ra.x1, rb.x1) - Math.max(ra.x0, rb.x0);
  const overlapY = Math.min(ra.y1, rb.y1) - Math.max(ra.y0, rb.y0);
  if (dx <= tol && overlapY >= 0.5 * Math.min(a.h, b.h) - tol) return true;
  if (dy <= tol && overlapX >= 0.5 * Math.min(a.w, b.w) - tol) return true;
  return overlapX > tol && overlapY > tol;
}

export function sizeLevel(size) {
  const i = SIZE_ORDER.indexOf(size);
  return i < 0 ? 1 : i;
}

// Intersezione segmento-rettangolo (Liang-Barsky)
export function segmentIntersectsRect(p, q, r) {
  let t0 = 0, t1 = 1;
  const dx = q[0] - p[0], dy = q[1] - p[1];
  const checks = [
    [-dx, p[0] - r.x0],
    [dx, r.x1 - p[0]],
    [-dy, p[1] - r.y0],
    [dy, r.y1 - p[1]],
  ];
  for (const [pp, qq] of checks) {
    if (Math.abs(pp) < 1e-9) {
      if (qq < 0) return false;
    } else {
      const t = qq / pp;
      if (pp < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
      else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
  }
  return t0 <= t1;
}

// Linea di vista: dal centro dell'osservatore ai due punti più esterni del bersaglio
export function lineOfSight(observer, target, allModels = [], terrain = []) {
  const ox = observer.x, oy = observer.y;
  const ang = Math.atan2(target.y - oy, target.x - ox);
  const nx = -Math.sin(ang), ny = Math.cos(ang);
  const perp = Math.hypot(target.w, target.h) / 2;
  const rays = [
    [ox, oy],
    [target.x + nx * perp, target.y + ny * perp],
    [target.x - nx * perp, target.y - ny * perp],
  ];
  let fullBlock = false, partial = false;
  let blocker = null;
  const oLevel = sizeLevel(observer.profile.size);
  const tLevel = sizeLevel(target.profile.size);
  const maxLevel = Math.max(oLevel, tLevel);
  const oAlt = observer.altitude || 0;
  const tAlt = target.altitude || 0;
  const inAir = oAlt > 0 || tAlt > 0;
  for (const m of allModels) {
    if (m.uid === observer.uid || m.uid === target.uid || !m.alive) continue;
    const mAlt = m.altitude || 0;
    if (inAir && mAlt === 0) continue; // un combattente al suolo non copre rispetto a un volante
    if (!inAir && mAlt > 0) continue;
    const r = rectOf(m);
    const bLevel = sizeLevel(m.profile.size);
    const gap = maxLevel - bLevel;
    if (gap >= 2) continue; // di due livelli inferiore -> visuale libera
    const hit = rays.some(pt => segmentIntersectsRect([ox, oy], pt, r))
      || segmentIntersectsRect([ox, oy], [target.x, target.y], r);
    if (!hit) continue;
    if (gap <= 0) { fullBlock = true; blocker = m; }
    else { partial = true; blocker = blocker || m; }
  }
  if (oAlt < 2 && tAlt < 2) {
    for (const t of terrain) {
      if (inAir && t.height === 'low') continue;
      const r = { x0: t.x - t.w / 2, x1: t.x + t.w / 2, y0: t.y - t.h / 2, y1: t.y + t.h / 2 };
      const hit = rays.some(pt => segmentIntersectsRect([ox, oy], pt, r))
        || segmentIntersectsRect([ox, oy], [target.x, target.y], r);
      if (!hit) continue;
      if (t.height === 'high') { fullBlock = true; blocker = t; }
      else { partial = true; blocker = blocker || t; }
    }
  }
  if (fullBlock) return { state: 'none', partialCover: false, blocker };
  return { state: partial ? 'partial' : 'full', partialCover: partial, blocker };
}

export function insideTable(x, y, m, margin = 0.05) {
  return x - m.w / 2 >= -TABLE.width / 2 + margin
    && x + m.w / 2 <= TABLE.width / 2 - margin
    && y - m.h / 2 >= margin
    && y + m.h / 2 <= TABLE.height - margin;
}

function positionFree(x, y, m, obstacles, margin = 0.05, terrain = []) {
  const probe = { ...m, x, y };
  if (!insideTable(x, y, probe, margin)) return false;
  for (const o of obstacles) {
    if (o.uid === m.uid || !o.alive) continue;
    if (rectsOverlap(rectOf(probe, -0.02), rectOf(o, 0.02))) return false;
  }
  for (const t of terrain) {
    if (!t.blocksMove) continue;
    const tr = { x0: t.x - t.w / 2, x1: t.x + t.w / 2, y0: t.y - t.h / 2, y1: t.y + t.h / 2 };
    if (rectsOverlap(rectOf(probe, -0.02), tr)) return false;
  }
  return true;
}

// Movimento con aggiramento degli ostacoli a passi discreti
export function moveToward(model, dest, maxDist, obstacles = [], {
  avoidEnemyContact = false,
  enemies = [],
  terrain = [],
  step = 0.35,
} = {}) {
  const alt = model.altitude || 0;
  const effObstacles = alt >= 1 ? obstacles.filter(o => (o.altitude || 0) === alt) : obstacles;
  const effTerrain = alt >= 2 ? [] : terrain;
  let x = model.x, y = model.y, traveled = 0;
  const blocked = () => {
    const probe = { ...model, x, y };
    if (avoidEnemyContact) {
      for (const e of enemies) {
        if (e.alive && inContact(probe, e, 0.3)) return true;
      }
    }
    return false;
  };
  if (blocked()) return { x, y, traveled: 0, reached: false, blocked: true };

  let guard = 0;
  while (traveled < maxDist - 1e-6 && Math.hypot(dest.x - x, dest.y - y) > 0.15 && guard++ < 1500) {
    const dx = dest.x - x, dy = dest.y - y;
    const dist = Math.hypot(dx, dy);
    const baseAng = Math.atan2(dy, dx);
    const len = Math.min(step, maxDist - traveled, dist);
    let moved = false;
    const angles = [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.15, -1.15, 1.5, -1.5, 1.9, -1.9, 2.3, -2.3];
    for (const off of angles) {
      const nx = x + Math.cos(baseAng + off) * len;
      const ny = y + Math.sin(baseAng + off) * len;
      if (!positionFree(nx, ny, model, effObstacles, 0.05, effTerrain)) continue;
      const oldX = x, oldY = y;
      x = nx; y = ny;
      if (avoidEnemyContact && blocked()) { x = oldX; y = oldY; continue; }
      moved = true;
      traveled += len;
      break;
    }
    if (!moved) break;
  }
  const reached = Math.hypot(dest.x - x, dest.y - y) <= 0.3;
  return { x, y, traveled, reached, blocked: !reached };
}

// Trova una posizione di contatto valida attorno al bersaglio, entro maxDist
export function findContactPosition(attacker, target, maxDist, obstacles = [], {
  preferNearestSide = true,
  terrain = [],
} = {}) {
  const tAlt = target.altitude || 0;
  const effObstacles = tAlt >= 1 ? obstacles.filter(o => (o.altitude || 0) === tAlt) : obstacles;
  const effTerrain = tAlt >= 2 ? [] : terrain;
  const gap = 0.08;
  const candidates = [];
  const halfA = { w: attacker.w / 2, h: attacker.h / 2 };
  const halfT = { w: target.w / 2, h: target.h / 2 };
  const sideOffsets = [
    { axis: 'x', sign: -1, baseX: target.x - halfT.w - halfA.w - gap },
    { axis: 'x', sign: 1,  baseX: target.x + halfT.w + halfA.w + gap },
    { axis: 'y', sign: -1, baseY: target.y - halfT.h - halfA.h - gap },
    { axis: 'y', sign: 1,  baseY: target.y + halfT.h + halfA.h + gap },
  ];
  for (const s of sideOffsets) {
    if (s.axis === 'x') {
      const span = halfT.h * 1.6;
      for (let k = -6; k <= 6; k++) {
        const y = target.y + (k / 6) * span;
        candidates.push({ x: s.baseX, y, side: s.sign < 0 ? 'left' : 'right' });
      }
    } else {
      const span = halfT.w * 1.6;
      for (let k = -6; k <= 6; k++) {
        const x = target.x + (k / 6) * span;
        candidates.push({ x, y: s.baseY, side: s.sign < 0 ? 'bottom' : 'top' });
      }
    }
  }
  const dirAng = Math.atan2(attacker.y - target.y, attacker.x - target.x);
  candidates.sort((a, b) => {
    const da = Math.hypot(a.x - attacker.x, a.y - attacker.y);
    const db = Math.hypot(b.x - attacker.x, b.y - attacker.y);
    const sa = preferNearestSide ? Math.abs(Math.atan2(a.y - target.y, a.x - target.x) - dirAng) : 0;
    const sb = preferNearestSide ? Math.abs(Math.atan2(b.y - target.y, b.x - target.x) - dirAng) : 0;
    return (da + sa * 5) - (db + sb * 5);
  });
  let fallback = null;
  for (const c of candidates) {
    const d = Math.hypot(c.x - attacker.x, c.y - attacker.y);
    if (d > maxDist + 0.15) continue;
    const probe = { ...attacker, x: c.x, y: c.y, altitude: tAlt };
    if (!inContact(probe, target, 0.25)) continue;
    if (!positionFree(c.x, c.y, probe, effObstacles, 0.05, effTerrain)) continue;
    return { x: c.x, y: c.y, side: c.side, distance: d };
  }
  // Se non si trova contatto libero, avvicinarsi il più possibile
  const ang = Math.atan2(target.y - attacker.y, target.x - attacker.x);
  const d = Math.max(0, maxDist - halfA.w);
  const x = target.x - Math.cos(ang) * (halfT.w + halfA.w + gap + d * 0.15);
  const y = target.y - Math.sin(ang) * (halfT.h + halfA.h + gap + d * 0.15);
  const probe = { ...attacker, altitude: tAlt };
  if (positionFree(x, y, probe, effObstacles, 0.05, effTerrain)) fallback = { x, y, side: null, distance: Math.hypot(x - attacker.x, y - attacker.y) };
  return fallback;
}

export function setFacing(model, angleRad) {
  model.facing = angleRad;
  if (model.profile.base === 'Cavalleria') {
    const rotated = Math.abs(Math.round(angleRad / (Math.PI / 2)) % 2) === 1;
    model.w = rotated ? model.h0 : model.w0;
    model.h = rotated ? model.w0 : model.h0;
  }
}
