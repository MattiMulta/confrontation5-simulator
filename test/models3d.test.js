import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseStl, parseBinaryStl, parseAsciiStl } from '../src/render3d/stlParser.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG_PATH = path.join(ROOT, 'assets', 'models', 'stl-catalog.json');
const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
const HAS_MODELLI = fs.existsSync(path.join(ROOT, 'Modelli'));

function makeBinaryStl(triangles) {
  const buf = Buffer.alloc(84 + triangles * 50);
  buf.write('test stl', 0, 'ascii');
  buf.writeUInt32LE(triangles, 80);
  const cols = Math.max(10, Math.ceil(Math.sqrt(triangles)));
  for (let i = 0; i < triangles; i++) {
    const o = 84 + i * 50;
    const x = i % cols;
    const y = Math.floor(i / cols);
    const z = ((x + y) % 5) * 0.2;
    buf.writeFloatLE(0, o); buf.writeFloatLE(0, o + 4); buf.writeFloatLE(1, o + 8);
    buf.writeFloatLE(x, o + 12); buf.writeFloatLE(y, o + 16); buf.writeFloatLE(z, o + 20);
    buf.writeFloatLE(x + 0.8, o + 24); buf.writeFloatLE(y, o + 28); buf.writeFloatLE(z, o + 32);
    buf.writeFloatLE(x, o + 36); buf.writeFloatLE(y + 0.8, o + 40); buf.writeFloatLE(z + 0.1, o + 44);
  }
  return buf;
}

// Crea uno ZIP minimo con compressione DEFLATE per test portabili anche senza Modelli/ (es. in CI)
function makeSingleEntryZip(entryName, data) {
  const nameBuf = Buffer.from(entryName, 'utf8');
  const comp = zlib.deflateRawSync(data);
  const local = Buffer.alloc(30 + nameBuf.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(comp.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(local, 30);

  const cd = Buffer.alloc(46 + nameBuf.length);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt16LE(8, 10);
  cd.writeUInt32LE(comp.length, 20);
  cd.writeUInt32LE(data.length, 24);
  cd.writeUInt16LE(nameBuf.length, 28);
  cd.writeUInt32LE(0, 42);
  nameBuf.copy(cd, 46);

  const cdOffset = local.length + comp.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  return Buffer.concat([local, comp, cd, eocd]);
}

test('catalogo STL: riferimenti coerenti e copertura valida', () => {
  const known = new Set(catalog.models.map(m => m.file));
  assert.ok(catalog.models.length > 700);
  assert.ok(Object.keys(catalog.units).length > 400);
  const refs = [
    ...Object.values(catalog.units).map(u => u.file),
    ...Object.values(catalog.factions),
    ...Object.values(catalog.archetypes),
    ...Object.values(catalog.fallbacks).flatMap(o => Object.values(o)),
  ];
  for (const file of refs) assert.ok(known.has(file), `Riferimento mancante: ${file}`);
  if (HAS_MODELLI) {
    for (const file of [
      catalog.units['acheron_chagall_l_affamato'].file,
      'Custom/Cadwallon/jester 1.stl',
    ]) {
      const [zip, entry] = file.includes('!') ? file.split('!') : [file, null];
      const abs = path.join(ROOT, 'Modelli', zip);
      assert.ok(fs.existsSync(abs), `File assente: ${abs}`);
      if (entry) {
        const head = Buffer.alloc(4);
        const fd = fs.openSync(abs, 'r');
        fs.readSync(fd, head, 0, 4, 0);
        fs.closeSync(fd);
        assert.equal(head.toString('ascii'), 'PK\x03\x04');
      }
    }
  }
});

test('parseStl legge uno STL binario reale da Modelli/', { skip: !HAS_MODELLI }, () => {
  const buf = fs.readFileSync(path.join(ROOT, 'Modelli/Custom/Cadwallon/jester 1.stl'));
  const res = parseStl(buf);
  assert.ok(res.triangleCount > 10000);
  assert.equal(res.positions.length, res.triangleCount * 9);
  assert.equal(res.normals.length, res.triangleCount * 9);
  let min = Infinity, max = -Infinity;
  for (const v of res.positions) { if (v < min) min = v; if (v > max) max = v; }
  assert.ok(Number.isFinite(min) && Number.isFinite(max) && max > min);
});

test('parseBinaryStl campiona in modo deterministico', () => {
  const buf = makeBinaryStl(1000);
  const a = parseBinaryStl(buf, 100);
  const b = parseBinaryStl(buf, 100);
  assert.equal(a.triangleCount, 100);
  assert.equal(a.totalTriangles, 1000);
  assert.deepEqual([...a.positions], [...b.positions]);
  assert.equal(a.positions[9], 10);
});

test('parseStl legge STL ASCII', () => {
  const ascii = `solid prova
  facet normal 0 0 1
    outer loop
      vertex 0 0 0
      vertex 1 0 0
      vertex 0 1 0
    endloop
  endfacet
endsolid prova
`;
  const res = parseStl(Buffer.from(ascii, 'ascii'));
  assert.equal(res.triangleCount, 1);
  assert.deepEqual([...res.normals], [0, 0, 1, 0, 0, 1, 0, 0, 1]);
  assert.equal(parseAsciiStl(ascii).triangleCount, 1);
});

test('server.mjs serve catalogo, STL sciolti e voci ZIP con downsampling', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c5-stl-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(tmpDir, 'Pack'), { recursive: true });
  fs.writeFileSync(path.join(tmpDir, 'Pack', 'loose model.stl'), makeBinaryStl(4500));
  fs.writeFileSync(path.join(tmpDir, 'Pack', 'MINI.ZIP'), makeSingleEntryZip('MINI/hero 1.stl', makeBinaryStl(6000)));

  const port = 18765;
  const proc = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), MODELS_ROOT: tmpDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => proc.kill('SIGTERM'));
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 30 && !ready; i++) {
    try { ready = (await fetch(`${base}/assets/models/stl-catalog.json`)).ok; }
    catch { await new Promise(r => setTimeout(r, 60)); }
  }
  assert.ok(ready, 'server non avviato');

  const cat = await (await fetch(`${base}/assets/models/stl-catalog.json`)).json();
  assert.equal(cat.stats.units, 1024);

  const zipUrl = `${base}/models/Pack/MINI.ZIP!MINI/hero%201.stl?maxTri=2000`;
  const zipRes = await fetch(zipUrl);
  assert.equal(zipRes.status, 200);
  const zipBuf = await zipRes.arrayBuffer();
  const zipTri = parseStl(zipBuf).triangleCount;
  assert.ok(zipTri > 100 && zipTri <= 2700, `tri=${zipTri}`);
  assert.equal(new DataView(zipBuf).getUint32(80, true), zipTri);

  const looseUrl = `${base}/models/Pack/loose%20model.stl?maxTri=1200`;
  const r1 = await fetch(looseUrl);
  const r2 = await fetch(looseUrl);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  const t1 = parseStl(await r1.arrayBuffer()).triangleCount;
  const t2 = parseStl(await r2.arrayBuffer()).triangleCount;
  assert.ok(t1 > 100 && t1 <= 1600, `tri=${t1}`);
  assert.equal(t1, t2);

  assert.equal((await fetch(`${base}/models/non_esiste.stl`)).status, 404);
  assert.equal((await fetch(`${base}/models/Pack/..%2f..%2fpackage.json`)).status, 404);
});

test('server.mjs serve STL reali da Modelli/', { skip: !HAS_MODELLI }, async (t) => {
  const port = 18766;
  const proc = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => proc.kill('SIGTERM'));
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 30 && !ready; i++) {
    try { ready = (await fetch(`${base}/assets/models/stl-catalog.json`)).ok; }
    catch { await new Promise(r => setTimeout(r, 60)); }
  }
  assert.ok(ready, 'server non avviato');

  const rel = catalog.units['acheron_chagall_l_affamato'].file.replace(/^Modelli\//, '');
  const res = await fetch(`${base}/models/${rel.split('/').map(encodeURIComponent).join('/')}?maxTri=150000`);
  assert.equal(res.status, 200);
  const buf = await res.arrayBuffer();
  assert.equal(parseStl(buf).triangleCount, 43698);

  // Centauro (110.420 triangoli): servito integro senza buchi
  const centRel = catalog.units['sessair_centauro_keltois_1'].file.replace(/^Modelli\//, '');
  const centRes = await fetch(`${base}/models/${centRel.split('/').map(encodeURIComponent).join('/')}?maxTri=150000`);
  assert.equal(centRes.status, 200);
  assert.equal(parseStl(await centRes.arrayBuffer()).triangleCount, 110420);

  // Modello pesante (5M triangoli): decimato con vertex clustering sotto 150k triangoli senza buchi
  const heavyRes = await fetch(`${base}/models/Custom/Cadwallon/jester%201.stl?maxTri=80000`);
  assert.equal(heavyRes.status, 200);
  const heavyTris = parseStl(await heavyRes.arrayBuffer()).triangleCount;
  assert.ok(heavyTris > 30000 && heavyTris <= 110000, `heavyTris=${heavyTris}`);
});
