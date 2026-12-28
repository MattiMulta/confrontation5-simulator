// Elementi scenici / terreno sul tavolo 60×120 cm
export const TERRAIN_PRESETS = [
  {
    id: 'vuoto',
    name: 'Campo aperto',
    items: [],
  },
  {
    id: 'rovine',
    name: 'Rovine centrali',
    items: [
      { id: 't1', label: 'Pilastro antico', kind: 'pillar', shape: 'rect', x: -14, y: 56, w: 6, h: 6, height: 'high', blocksMove: true },
      { id: 't2', label: 'Pilastro crollato', kind: 'pillar', shape: 'rect', x: 14, y: 64, w: 6, h: 6, height: 'high', blocksMove: true },
      { id: 't3', label: 'Muretto diroccato', kind: 'wall', shape: 'rect', x: 0, y: 47, w: 12, h: 2.5, height: 'low', blocksMove: false },
      { id: 't4', label: 'Muretto nord', kind: 'wall', shape: 'rect', x: 0, y: 73, w: 12, h: 2.5, height: 'low', blocksMove: false },
      { id: 't5', label: 'Macerie ovest', kind: 'rubble', shape: 'rect', x: -18, y: 80, w: 7, h: 4, height: 'low', blocksMove: false },
      { id: 't6', label: 'Macerie est', kind: 'rubble', shape: 'rect', x: 18, y: 40, w: 7, h: 4, height: 'low', blocksMove: false },
    ],
  },
  {
    id: 'passo',
    name: 'Passo montano',
    items: [
      { id: 'p1', label: 'Rupe ovest', kind: 'cliff', shape: 'rect', x: -22, y: 60, w: 12, h: 18, height: 'high', blocksMove: true },
      { id: 'p2', label: 'Rupe est', kind: 'cliff', shape: 'rect', x: 22, y: 60, w: 12, h: 18, height: 'high', blocksMove: true },
      { id: 'p3', label: 'Masso sud', kind: 'rubble', shape: 'rect', x: -5, y: 48, w: 5, h: 4, height: 'low', blocksMove: false },
      { id: 'p4', label: 'Masso nord', kind: 'rubble', shape: 'rect', x: 5, y: 72, w: 5, h: 4, height: 'low', blocksMove: false },
    ],
  },
  {
    id: 'bosco',
    name: 'Bosco sacro',
    items: [
      { id: 'b1', label: 'Monolite', kind: 'pillar', shape: 'rect', x: 0, y: 60, w: 5, h: 5, height: 'high', blocksMove: true },
      { id: 'b2', label: 'Boschetto ovest', kind: 'forest', shape: 'rect', x: -15, y: 55, w: 10, h: 10, height: 'low', blocksMove: false, difficult: true },
      { id: 'b3', label: 'Boschetto est', kind: 'forest', shape: 'rect', x: 15, y: 65, w: 10, h: 10, height: 'low', blocksMove: false, difficult: true },
      { id: 'b4', label: 'Siepe centrale', kind: 'wall', shape: 'rect', x: -4, y: 42, w: 9, h: 2.5, height: 'low', blocksMove: false },
      { id: 'b5', label: 'Siepe nord', kind: 'wall', shape: 'rect', x: 4, y: 78, w: 9, h: 2.5, height: 'low', blocksMove: false },
    ],
  },
  {
    id: 'palude',
    name: 'Acquitrini & Rovi (Terreno Difficile)',
    items: [
      { id: 'sw1', label: 'Acquitrino centrale', kind: 'forest', shape: 'rect', x: 0, y: 60, w: 16, h: 12, height: 'low', blocksMove: false, difficult: true },
      { id: 'sw2', label: 'Rovi ovest', kind: 'rubble', shape: 'rect', x: -18, y: 50, w: 9, h: 8, height: 'low', blocksMove: false, difficult: true },
      { id: 'sw3', label: 'Rovi est', kind: 'rubble', shape: 'rect', x: 18, y: 70, w: 9, h: 8, height: 'low', blocksMove: false, difficult: true },
      { id: 'sw4', label: 'Megalite nord', kind: 'pillar', shape: 'rect', x: -10, y: 76, w: 4, h: 4, height: 'high', blocksMove: true },
      { id: 'sw5', label: 'Megalite sud', kind: 'pillar', shape: 'rect', x: 10, y: 44, w: 4, h: 4, height: 'high', blocksMove: true },
    ],
  },
];

export function resolveTerrain(terrainSpec) {
  if (Array.isArray(terrainSpec)) return terrainSpec.map(t => ({ ...t }));
  const found = TERRAIN_PRESETS.find(p => p.id === terrainSpec);
  return found ? found.items.map(t => ({ ...t })) : [];
}
