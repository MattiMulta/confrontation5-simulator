import * as THREE from 'three';

export const BASE_HEIGHT = 0.42;

const SIDE_COLORS = [0x4c8fe3, 0xd95f52];
const MAT_CACHE = new Map();

function mat(color, { metalness = 0.15, roughness = 0.65, emissive = 0x000000, transparent = false, opacity = 1 } = {}) {
  const key = `${color}|${metalness}|${roughness}|${emissive}|${opacity}`;
  if (!MAT_CACHE.has(key)) {
    MAT_CACHE.set(key, new THREE.MeshStandardMaterial({ color, metalness, roughness, emissive, transparent, opacity }));
  }
  return MAT_CACHE.get(key);
}

export function createBaseMesh(profile, side) {
  const dims = {
    Fanteria: [2.5, 2.5],
    Cavalleria: [2.5, 5.0],
    Creatura: [3.75, 3.75],
    'Creatura Grande': [5.0, 5.0],
  }[profile.base] || [2.5, 2.5];

  const g = new THREE.Group();
  const [bw, bh] = dims;

  // Zoccolo scuro
  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(bw, BASE_HEIGHT, bh),
    mat(0x20242c, { roughness: 0.8 }),
  );
  plinth.position.y = BASE_HEIGHT / 2;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  g.add(plinth);

  // Bordo superiore colorato per fazione/lato
  const rim = new THREE.Mesh(
    new THREE.BoxGeometry(bw - 0.16, 0.08, bh - 0.16),
    mat(SIDE_COLORS[side] || 0x888888, { roughness: 0.55 }),
  );
  rim.position.y = BASE_HEIGHT + 0.01;
  rim.receiveShadow = true;
  g.add(rim);

  // Tacca frontale (+Z) per leggere subito l'orientamento
  const frontPip = new THREE.Mesh(
    new THREE.BoxGeometry(bw * 0.35, 0.09, 0.22),
    mat(0xe8c266, { roughness: 0.4 }),
  );
  frontPip.position.set(0, BASE_HEIGHT + 0.02, bh / 2 - 0.14);
  g.add(frontPip);

  return g;
}

export function detectArchetype(profile) {
  if (profile.base === 'Cavalleria') return 'Cavalleria';
  if (profile.base === 'Creatura Grande') return 'Creatura Grande';
  if (profile.base === 'Creatura') return 'Creatura';
  if (profile.pot != null) return 'Mago';
  if (profile.asp) return 'Fedele';
  if (profile.ranged) return 'Tiratore';
  return 'Fanteria';
}

export function createProceduralFigure(profile, side) {
  const arch = detectArchetype(profile);
  const scaleBySize = { Piccola: 0.82, Media: 1.0, Grande: 1.38, 'Molto Grande': 1.8 }[profile.size] || 1.0;
  const sideTint = side === 0 ? 0x3b699e : 0x9c423b;
  const metal = mat(0xb6c0cc, { metalness: 0.6, roughness: 0.35 });
  const skin = mat(0xd4ad8c, { roughness: 0.7 });
  const dark = mat(0x2d2926, { roughness: 0.8 });
  const armor = mat(sideTint, { metalness: 0.3, roughness: 0.5 });
  const gold = mat(0xe8c266, { metalness: 0.65, roughness: 0.3 });

  const fig = new THREE.Group();
  const s = scaleBySize;

  if (arch === 'Cavalleria') {
    // Destriero
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.0, 2.8), dark);
    body.position.set(0, 1.45, 0);
    body.castShadow = true;
    fig.add(body);
    for (const [lx, lz] of [[-0.4, 1.0], [0.4, 1.0], [-0.4, -1.0], [0.4, -1.0]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 1.0, 6), dark);
      leg.position.set(lx, 0.5, lz);
      leg.castShadow = true;
      fig.add(leg);
    }
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.95, 0.75), dark);
    neck.position.set(0, 2.15, 1.25);
    neck.rotation.x = 0.35;
    fig.add(neck);
    // Cavaliere
    const rider = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 1.35, 8), armor);
    rider.position.set(0, 2.55, -0.1);
    rider.castShadow = true;
    fig.add(rider);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), profile.isCharacter ? gold : metal);
    head.position.set(0, 3.45, -0.1);
    fig.add(head);
    const lance = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 3.6, 6), metal);
    lance.position.set(0.6, 2.75, 0.8);
    lance.rotation.x = Math.PI / 2.6;
    fig.add(lance);
  } else if (arch === 'Creatura' || arch === 'Creatura Grande') {
    const torso = new THREE.Mesh(new THREE.BoxGeometry(1.55 * s, 1.7 * s, 1.0 * s), armor);
    torso.position.y = 1.65 * s;
    torso.castShadow = true;
    fig.add(torso);
    for (const lx of [-0.48 * s, 0.48 * s]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.26 * s, 0.22 * s, 1.05 * s, 7), dark);
      leg.position.set(lx, 0.52 * s, 0);
      leg.castShadow = true;
      fig.add(leg);
    }
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.65 * s, 0.65 * s, 0.78 * s), skin);
    head.position.set(0, 2.72 * s, 0.18 * s);
    head.castShadow = true;
    fig.add(head);
    // Grande arma
    const weapon = new THREE.Mesh(new THREE.BoxGeometry(0.22 * s, 2.4 * s, 0.35 * s), metal);
    weapon.position.set(0.95 * s, 1.9 * s, 0.45 * s);
    weapon.rotation.x = 0.45;
    weapon.castShadow = true;
    fig.add(weapon);
  } else if (arch === 'Mago' || arch === 'Fedele') {
    const robe = new THREE.Mesh(new THREE.ConeGeometry(0.75 * s, 2.4 * s, 10), armor);
    robe.position.y = 1.2 * s;
    robe.castShadow = true;
    fig.add(robe);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32 * s, 10, 8), skin);
    head.position.y = 2.55 * s;
    fig.add(head);
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * s, 0.06 * s, 2.9 * s, 6), dark);
    staff.position.set(0.58 * s, 1.45 * s, 0.3 * s);
    fig.add(staff);
    const orbColor = arch === 'Mago' ? 0x55d8ff : 0xffd35a;
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.2 * s, 10, 8),
      mat(orbColor, { emissive: orbColor, roughness: 0.2 }),
    );
    orb.position.set(0.58 * s, 2.95 * s, 0.3 * s);
    fig.add(orb);
  } else {
    // Fanteria / Tiratore
    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.45 * s, 0.52 * s, 1.0 * s, 8), dark);
    legs.position.y = 0.5 * s;
    legs.castShadow = true;
    fig.add(legs);
    const torso = new THREE.Mesh(new THREE.BoxGeometry(1.0 * s, 1.15 * s, 0.62 * s), armor);
    torso.position.y = 1.52 * s;
    torso.castShadow = true;
    fig.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32 * s, 10, 8), profile.isCharacter ? gold : skin);
    head.position.y = 2.35 * s;
    fig.add(head);
    if (profile.isCharacter) {
      const crest = new THREE.Mesh(new THREE.ConeGeometry(0.18 * s, 0.55 * s, 6), gold);
      crest.position.y = 2.8 * s;
      fig.add(crest);
    }
    if (arch === 'Tiratore') {
      const bow = new THREE.Mesh(new THREE.TorusGeometry(0.65 * s, 0.06 * s, 6, 12, Math.PI), dark);
      bow.position.set(0.35 * s, 1.65 * s, 0.55 * s);
      bow.rotation.y = Math.PI / 2;
      fig.add(bow);
    } else {
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.14 * s, 1.05 * s, 0.72 * s), metal);
      shield.position.set(-0.62 * s, 1.5 * s, 0.25 * s);
      fig.add(shield);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.1 * s, 1.3 * s, 0.16 * s), metal);
      blade.position.set(0.62 * s, 1.8 * s, 0.35 * s);
      blade.rotation.x = 0.4;
      fig.add(blade);
    }
  }

  // Ali per unità con Volo
  if (/Volo/i.test(profile.abilities || '')) {
    for (const sign of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.5 * s, 0.9 * s, 0.08 * s), mat(0xdde4f0, { roughness: 0.5 }));
      wing.position.set(sign * 0.95 * s, 2.0 * s, -0.35 * s);
      wing.rotation.y = sign * -0.45;
      wing.rotation.z = sign * 0.25;
      wing.castShadow = true;
      fig.add(wing);
    }
  }

  return fig;
}
