// Server locale per il simulatore: serve i file statici e i modelli STL in Modelli/
// (inclusi quelli dentro gli ZIP) con downsampling opzionale per tenere leggero il browser.
// Uso: node server.mjs   (PORT=8080 di default)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MODELS_ROOT = path.resolve(process.env.MODELS_ROOT || path.join(ROOT, 'Modelli'));
const PORT = Number(process.env.PORT || 8080);
const DEFAULT_MAX_TRI = 30000;
const MAX_STL_BYTES = 400 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.stl': 'application/octet-stream',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

// Piccola cache LRU dei buffer STL già campionati
const stlCache = new Map();
const CACHE_LIMIT = 64;
function cacheGet(key) {
  if (!stlCache.has(key)) return null;
  const val = stlCache.get(key);
  stlCache.delete(key);
  stlCache.set(key, val);
  return val;
}
function cacheSet(key, val) {
  if (stlCache.has(key)) stlCache.delete(key);
  stlCache.set(key, val);
  while (stlCache.size > CACHE_LIMIT) stlCache.delete(stlCache.keys().next().value);
}

// --- Lettura voci ZIP (central directory) ---
const zipIndexCache = new Map();
function zipIndex(zipPath) {
  if (zipIndexCache.has(zipPath)) return zipIndexCache.get(zipPath);
  const fd = fs.openSync(zipPath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    const tailLen = Math.min(65557, stat.size);
    const tail = Buffer.alloc(tailLen);
    fs.readSync(fd, tail, 0, tailLen, stat.size - tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Fine ZIP non trovata');
    const count = tail.readUInt16LE(eocd + 10);
    let cdOffset = tail.readUInt32LE(eocd + 16);
    const cdSize = tail.readUInt32LE(eocd + 12);
    if (cdOffset === 0xffffffff) cdOffset = Number(tail.readBigUInt64LE(eocd + 48));
    const cd = Buffer.alloc(cdSize);
    fs.readSync(fd, cd, 0, cdSize, cdOffset);
    const entries = new Map();
    let p = 0;
    for (let i = 0; i < count; i++) {
      if (cd.readUInt32LE(p) !== 0x02014b50) break;
      const method = cd.readUInt16LE(p + 10);
      const compSize = cd.readUInt32LE(p + 20);
      const uncompSize = cd.readUInt32LE(p + 24);
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      const localOffset = cd.readUInt32LE(p + 42);
      const name = cd.toString('utf8', p + 46, p + 46 + nameLen);
      entries.set(name, { method, compSize, uncompSize, localOffset });
      p += 46 + nameLen + extraLen + commentLen;
    }
    zipIndexCache.set(zipPath, entries);
    return entries;
  } finally {
    fs.closeSync(fd);
  }
}

function readZipEntry(zipPath, entryName) {
  const entry = zipIndex(zipPath)?.get(entryName);
  if (!entry) return null;
  if (entry.uncompSize > MAX_STL_BYTES) return null;
  const fd = fs.openSync(zipPath, 'r');
  try {
    const head = Buffer.alloc(30);
    fs.readSync(fd, head, 0, 30, entry.localOffset);
    if (head.readUInt32LE(0) !== 0x04034b50) return null;
    const start = entry.localOffset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
    const raw = Buffer.alloc(entry.compSize);
    fs.readSync(fd, raw, 0, entry.compSize, start);
    return entry.method === 0 ? raw : entry.method === 8 ? zlib.inflateRawSync(raw) : null;
  } finally {
    fs.closeSync(fd);
  }
}

// --- Downsampling deterministico di STL (campionamento uniforme sparso) ---
function isAsciiStl(buf) {
  return buf.length >= 84 && buf.toString('ascii', 0, 16).toLowerCase().startsWith('solid')
    && buf.indexOf('facet normal', 0, 'ascii') >= 0 && buf.indexOf('facet normal', 0, 'ascii') < 4096;
}

function downsampleAsciiStl(buf, maxTri) {
  const NEEDLE = Buffer.from('facet normal');
  let count = 0;
  for (let p = buf.indexOf(NEEDLE); p >= 0; p = buf.indexOf(NEEDLE, p + 12)) count++;
  if (count <= maxTri) return buf;
  const step = Math.max(1, Math.floor(count / maxTri));
  const out = Buffer.alloc(84 + maxTri * 50);
  Buffer.from('Confrontation5 downsampled').copy(out, 0);
  let n = 0, idx = 0;
  for (let p = buf.indexOf(NEEDLE); p >= 0; p = buf.indexOf(NEEDLE, p + 12), idx++) {
    const h = Math.imul(idx + 1, 2654435761) >>> 0;
    if (h % step !== 0 || n >= maxTri) continue;
    const nums = [];
    let q = p;
    for (let k = 0; k < 4 && q >= 0; k++) {
      const v = buf.indexOf('vertex', q, 'ascii');
      if (v < 0 || v - p > 600) break;
      const end = buf.indexOf('\n', v, 'ascii');
      const lineEnd = end < 0 ? v + 80 : end;
      const parts = buf.toString('ascii', v + 6, lineEnd).trim().split(/\s+/);
      if (parts.length >= 3) nums.push(+parts[0], +parts[1], +parts[2]);
      q = lineEnd + 1;
    }
    if (nums.length < 12 || nums.some(x => !Number.isFinite(x))) continue;
    const o = 84 + n * 50;
    for (let k = 0; k < 12; k++) out.writeFloatLE(nums[k], o + k * 4);
    n++;
  }
  out.writeUInt32LE(n, 80);
  return out.subarray(0, 84 + n * 50);
}

function downsampleStl(buf, maxTri) {
  if (buf.length < 84) return buf;
  if (isAsciiStl(buf)) return downsampleAsciiStl(buf, maxTri);
  const count = buf.readUInt32LE(80);
  if (84 + count * 50 > buf.length || count <= maxTri) return buf;
  const step = Math.max(1, Math.floor(count / maxTri));
  // Permutazione moltiplicativa: distribuisce i campioni su tutto il file anche se i triangoli sono ordinati
  const out = Buffer.alloc(84 + Math.min(count, maxTri) * 50);
  buf.copy(out, 0, 0, 84);
  let n = 0;
  for (let i = 0; i < count && n < maxTri; i++) {
    const h = Math.imul(i + 1, 2654435761) >>> 0;
    if (h % step !== 0) continue;
    buf.copy(out, 84 + n * 50, 84 + i * 50, 84 + (i + 1) * 50);
    n++;
  }
  out.writeUInt32LE(n, 80);
  return out.subarray(0, 84 + n * 50);
}

function loadStl(rel) {
  const bang = rel.indexOf('!');
  if (bang >= 0) {
    const zipRel = rel.slice(0, bang);
    const entry = rel.slice(bang + 1);
    const zipPath = path.resolve(MODELS_ROOT, zipRel);
    if (!zipPath.startsWith(MODELS_ROOT + path.sep) || !fs.existsSync(zipPath)) return null;
    return readZipEntry(zipPath, entry);
  }
  const abs = path.resolve(MODELS_ROOT, rel);
  if (!abs.startsWith(MODELS_ROOT + path.sep) || !fs.existsSync(abs)) return null;
  return fs.readFileSync(abs);
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Cache-Control': 'public, max-age=3600',
    ...headers,
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, `http://${req.headers.host || 'localhost'}`); }
  catch { return send(res, 400, 'Bad request'); }

  // Modelli 3D: /models/<percorso-relativo-a-Modelli/>?maxTri=N
  if (url.pathname.startsWith('/models/')) {
    let rel;
    try { rel = decodeURIComponent(url.pathname.slice('/models/'.length)); }
    catch { return send(res, 400, 'Bad request'); }
    if (!rel) return send(res, 404, 'Not found');
    const maxTri = Math.min(80000, Math.max(1000, Number(url.searchParams.get('maxTri')) || DEFAULT_MAX_TRI));
    const key = `${rel}|${maxTri}`;
    try {
      let buf = cacheGet(key);
      if (!buf) {
        const raw = loadStl(rel);
        if (!raw) return send(res, 404, `Modello non trovato: ${rel}`);
        buf = downsampleStl(raw, maxTri);
        cacheSet(key, buf);
      }
      send(res, 200, buf, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': buf.length,
        'Cache-Control': 'public, max-age=86400',
      });
    } catch (err) {
      console.error('Errore modello', rel, err);
      send(res, 500, 'Errore caricamento modello');
    }
    return;
  }

  // File statici del progetto
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
  const abs = path.resolve(ROOT, rel);
  if (!abs.startsWith(ROOT + path.sep) || abs.startsWith(MODELS_ROOT + path.sep)) {
    return send(res, 403, 'Forbidden');
  }
  fs.stat(abs, (err, stat) => {
    if (err || !stat.isFile()) return send(res, 404, 'Not found');
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(abs).pipe(res);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Confrontation 5 → http://127.0.0.1:${PORT}`);
  console.log(`Modelli 3D serviti da ${MODELS_ROOT}`);
});
