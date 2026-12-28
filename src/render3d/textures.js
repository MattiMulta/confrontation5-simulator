import * as THREE from 'three';

function makeRNG(seed = 1337) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const BIOMES = {
  vuoto: {
    base: '#5c8747',
    patches: ['rgba(120,162,78,0.28)', 'rgba(72,110,56,0.24)', 'rgba(154,138,94,0.20)'],
    road: 'rgba(166,144,102,0.28)',
    flockLight: 'rgba(165,204,116,0.24)',
    flockDark: 'rgba(46,74,38,0.18)',
    stoneBase: '#8f949e',
    stoneShade: [120, 42],
    moss: 'rgba(74,118,64,0.24)',
    sky: 0x2c3c4f,
    sunColor: 0xfff4df,
    sunIntensity: 2.05,
    hemiSky: 0xe6f0ff,
    hemiGround: 0x526b48,
    hemiIntensity: 1.2,
    canvas2d: '#496e3b',
  },
  rovine: {
    base: '#7c8256',
    patches: ['rgba(152,144,98,0.30)', 'rgba(98,108,68,0.26)', 'rgba(182,166,128,0.24)'],
    road: 'rgba(186,170,132,0.32)',
    flockLight: 'rgba(196,184,142,0.24)',
    flockDark: 'rgba(74,78,52,0.18)',
    stoneBase: '#a89f8e',
    stoneShade: [148, 44],
    moss: 'rgba(92,116,66,0.25)',
    sky: 0x353e4a,
    sunColor: 0xffeacc,
    sunIntensity: 2.15,
    hemiSky: 0xf2ecdf,
    hemiGround: 0x6b674f,
    hemiIntensity: 1.25,
    canvas2d: '#636946',
  },
  passo: {
    base: '#7f868d',
    patches: ['rgba(168,176,184,0.32)', 'rgba(96,104,114,0.28)', 'rgba(218,226,236,0.26)'],
    road: 'rgba(195,200,208,0.28)',
    flockLight: 'rgba(222,228,236,0.24)',
    flockDark: 'rgba(68,74,82,0.20)',
    stoneBase: '#9aa2ad',
    stoneShade: [135, 45],
    moss: 'rgba(180,196,210,0.24)',
    sky: 0x33475e,
    sunColor: 0xf2f7ff,
    sunIntensity: 2.1,
    hemiSky: 0xe6f2ff,
    hemiGround: 0x5c6670,
    hemiIntensity: 1.3,
    canvas2d: '#646b73',
  },
  bosco: {
    base: '#4d7a49',
    patches: ['rgba(104,148,74,0.30)', 'rgba(56,92,52,0.26)', 'rgba(132,106,68,0.24)'],
    road: 'rgba(136,112,74,0.30)',
    flockLight: 'rgba(146,188,96,0.24)',
    flockDark: 'rgba(34,62,36,0.20)',
    stoneBase: '#7c8478',
    stoneShade: [112, 38],
    moss: 'rgba(64,118,58,0.36)',
    sky: 0x263833,
    sunColor: 0xf7f5d7,
    sunIntensity: 1.95,
    hemiSky: 0xdff2e2,
    hemiGround: 0x456343,
    hemiIntensity: 1.25,
    canvas2d: '#3e633b',
  },
};

export function createBattlematTextures(biomeId = 'rovine') {
  const b = BIOMES[biomeId] || BIOMES.rovine;
  const W = 512, H = 1024;
  const rng = makeRNG(4201);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = W; colorCanvas.height = H;
  const ctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = W; bumpCanvas.height = H;
  const bctx = bumpCanvas.getContext('2d');

  ctx.fillStyle = b.base;
  ctx.fillRect(0, 0, W, H);
  bctx.fillStyle = '#787878';
  bctx.fillRect(0, 0, W, H);

  for (let i = 0; i < 440; i++) {
    const x = rng() * W, y = rng() * H;
    const r = 12 + rng() * 48;
    const kind = rng();
    ctx.fillStyle = kind < 0.45 ? b.patches[0] : kind < 0.8 ? b.patches[1] : b.patches[2];
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }

  const roadGrad = ctx.createLinearGradient(0, 0, W, 0);
  roadGrad.addColorStop(0, 'rgba(0,0,0,0)');
  roadGrad.addColorStop(0.42, b.road);
  roadGrad.addColorStop(0.58, b.road);
  roadGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = roadGrad;
  ctx.fillRect(0, 0, W, H);

  for (let i = 0; i < 12000; i++) {
    const x = rng() * W, y = rng() * H;
    const s = 1 + rng() * 2.2;
    const bright = rng();
    ctx.fillStyle = bright > 0.52 ? b.flockLight : b.flockDark;
    ctx.fillRect(x, y, s, s);
    const v = Math.floor(95 + bright * 110);
    bctx.fillStyle = `rgb(${v},${v},${v})`;
    bctx.fillRect(x, y, s, s);
  }

  // Zone di schieramento sfumate
  const zA = ctx.createLinearGradient(0, 0, 0, H * 0.26);
  zA.addColorStop(0, 'rgba(76, 143, 227, 0.22)');
  zA.addColorStop(0.92, 'rgba(76, 143, 227, 0.06)');
  zA.addColorStop(1, 'rgba(76, 143, 227, 0)');
  ctx.fillStyle = zA;
  ctx.fillRect(0, 0, W, H * 0.26);

  const zB = ctx.createLinearGradient(0, H, 0, H * 0.74);
  zB.addColorStop(0, 'rgba(217, 95, 82, 0.22)');
  zB.addColorStop(0.92, 'rgba(217, 95, 82, 0.06)');
  zB.addColorStop(1, 'rgba(217, 95, 82, 0)');
  ctx.fillStyle = zB;
  ctx.fillRect(0, H * 0.74, W, H * 0.26);

  // Griglia tattica
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  for (let c = 1; c < 6; c++) {
    const x = (c / 6) * W;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let r = 1; r < 12; r++) {
    const y = (r / 12) * H;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = 'rgba(130, 190, 255, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(0, H * 0.25); ctx.lineTo(W, H * 0.25); ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 130, 115, 0.45)';
  ctx.beginPath(); ctx.moveTo(0, H * 0.75); ctx.lineTo(W, H * 0.75); ctx.stroke();
  ctx.strokeStyle = 'rgba(245, 210, 115, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, H * 0.5); ctx.lineTo(W, H * 0.5); ctx.stroke();
  ctx.setLineDash([]);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  return { map, bumpMap };
}

export function createStoneTextures(biomeId = 'rovine') {
  const bi = BIOMES[biomeId] || BIOMES.rovine;
  const S = 256;
  const rng = makeRNG(9012);
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const ctx = c.getContext('2d');
  const b = document.createElement('canvas'); b.width = S; b.height = S;
  const bctx = b.getContext('2d');

  ctx.fillStyle = bi.stoneBase;
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#888888';
  bctx.fillRect(0, 0, S, S);

  const [baseShade, rangeShade] = bi.stoneShade;
  const rows = 6, cols = 4;
  const rh = S / rows, cw = S / cols;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const x = col * cw + offset, y = r * rh;
      const shade = Math.floor(baseShade + rng() * rangeShade);
      ctx.fillStyle = biomeId === 'rovine'
        ? `rgb(${shade + 10},${shade + 4},${shade - 10})`
        : `rgb(${shade},${shade + 3},${shade + 7})`;
      ctx.fillRect(x + 2, y + 2, cw - 4, rh - 4);
      const bv = Math.floor(130 + rng() * 60);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x + 2, y + 2, cw - 4, rh - 4);
      ctx.strokeStyle = 'rgba(35,34,32,0.45)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, cw - 2, rh - 2);
    }
  }
  for (let i = 0; i < 65; i++) {
    const x = rng() * S, y = rng() * S;
    ctx.fillStyle = rng() < 0.45 ? bi.moss : 'rgba(40, 42, 46, 0.18)';
    ctx.beginPath(); ctx.arc(x, y, 4 + rng() * 14, 0, Math.PI * 2); ctx.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  return { map, bumpMap };
}

export function createWoodTexture() {
  const S = 256;
  const rng = makeRNG(771);
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#523624';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 140; i++) {
    const y = rng() * S;
    ctx.strokeStyle = rng() > 0.5 ? 'rgba(105,70,46,0.38)' : 'rgba(34,20,12,0.35)';
    ctx.lineWidth = 1 + rng() * 3;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(S * 0.3, y + (rng() - 0.5) * 8, S * 0.7, y + (rng() - 0.5) * 8, S, y);
    ctx.stroke();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}
