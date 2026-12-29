#!/usr/bin/env node
// Inventario modelli 3D referenziati dal catalogo (solo quelli usati dal gioco).
// Uso:
//   node scripts/model-inventory.mjs
//   node scripts/model-inventory.mjs --optimize --out ./tmp/optimized-models --maxTri 150000

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { downsampleStl } from '../server.mjs';
import { inflateRawSync } from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');
const CATALOG = path.join(APP_ROOT, 'assets/models/stl-catalog.json');
const MODELS_ROOT = path.join(APP_ROOT, 'Modelli');

const args = process.argv.slice(2);
const doOptimize = args.includes('--optimize');
const outIdx = args.indexOf('--out');
const outDir = outIdx >= 0 ? path.resolve(args[outIdx + 1]) : path.join(APP_ROOT, 'tmp/optimized-models');
const maxTriIdx = args.indexOf('--maxTri');
const maxTri = maxTriIdx >= 0 ? Number(args[maxTriIdx + 1]) : 150000;

function readZipEntry(zipPath, entryName) {
  // Minimal ZIP reader (STORE/DEFLATE) to avoid dependencies.
  const buf = fs.readFileSync(zipPath);
  const eocdSig = 0x06054b50;
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === eocdSig) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP EOCD non trovato');
  const cdCount = buf.readUInt16LE(eocd + 10);
  const cdOff = buf.readUInt32LE(eocd + 16);
  let p = cdOff;
  for (let i = 0; i < cdCount; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const uncompSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    if (name === entryName) {
      if (buf.readUInt32LE(localOff) !== 0x04034b50) throw new Error('ZIP local header invalido');
      const lfNameLen = buf.readUInt16LE(localOff + 26);
      const lfExtraLen = buf.readUInt16LE(localOff + 28);
      const dataStart = localOff + 30 + lfNameLen + lfExtraLen;
      const data = buf.subarray(dataStart, dataStart + compSize);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return inflateRawSync(data);
      throw new Error(`Compressione ZIP non supportata: ${method}`);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error(`Voce ZIP non trovata: ${entryName}`);
}


function loadSource(ref) {
  if (ref.includes('!')) {
    const [zipRel, inner] = ref.split('!', 2);
    const zipPath = path.join(MODELS_ROOT, zipRel);
    const raw = readZipEntry(zipPath, inner);
    return { raw, sourcePath: zipPath, inner, kind: 'zip' };
  }
  const abs = path.join(MODELS_ROOT, ref);
  return { raw: fs.readFileSync(abs), sourcePath: abs, inner: null, kind: 'file' };
}

function safeOutPath(ref) {
  const clean = ref.replace(/!/g, '__').replace(/\.[^.]+$/, '') + '.stl';
  return path.join(outDir, clean);
}

const cat = JSON.parse(fs.readFileSync(CATALOG, 'utf8'));
const units = cat.units || {};
const refs = [...new Set(Object.values(units).map((v) => (typeof v === 'string' ? v : v?.file || v?.stl || v?.glb)).filter(Boolean))].sort();

let totalSrc = 0;
let totalOut = 0;
let missing = 0;
const rows = [];

for (const ref of refs) {
  try {
    const { raw, kind } = loadSource(ref);
    const srcSize = raw.length;
    totalSrc += srcSize;
    let outSize = srcSize;
    if (doOptimize) {
      const optimized = downsampleStl(raw, maxTri);
      outSize = optimized.length;
      totalOut += outSize;
      const outPath = safeOutPath(ref);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, optimized);
    }
    rows.push({ ref, kind, srcSize, outSize });
  } catch (err) {
    missing++;
    rows.push({ ref, error: String(err.message || err) });
    console.error('MISS', ref, err.message || err);
  }
}

const mb = (n) => (n / 1024 / 1024).toFixed(2) + ' MB';
const gb = (n) => (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';

console.log('\n=== Inventario modelli referenziati ===');
console.log('File referenziati:', refs.length);
console.log('Mancanti:', missing);
console.log('Dimensione sorgente totale (non compressa):', gb(totalSrc), `(${mb(totalSrc)})`);
if (doOptimize) {
  console.log('Dimensione ottimizzata totale:', gb(totalOut), `(${mb(totalOut)})`);
  console.log('Rapporto:', (totalSrc / Math.max(1, totalOut)).toFixed(2) + 'x');
  console.log('Output:', outDir);
}

const biggest = [...rows].filter(r => r.srcSize).sort((a,b)=>b.srcSize-a.srcSize).slice(0,10);
console.log('\nTop 10 per dimensione sorgente:');
for (const r of biggest) console.log(` - ${mb(r.srcSize).padStart(10)}  ${r.ref}`);
