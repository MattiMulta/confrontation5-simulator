// Server locale per il simulatore: serve i file statici e i modelli STL in Modelli/
// (inclusi quelli dentro gli ZIP) con downsampling opzionale per tenere leggero il browser.
// Uso: node server.mjs   (PORT=8080 di default)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
let MODELS_ROOT = path.resolve(process.env.MODELS_ROOT || path.join(ROOT, 'Modelli'));
const PORT = Number(process.env.PORT || 8080);
const DEFAULT_MAX_TRI = 150000;
const MAX_STL_BYTES = 400 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.stl': 'application/octet-stream',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.webp': 'image/webp',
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

// --- Decimazione STL senza buchi (Vertex Clustering su griglia 3D) ---
function isAsciiStl(buf) {
  return buf.length >= 84 && buf.toString('ascii', 0, 16).toLowerCase().startsWith('solid')
    && buf.indexOf('facet normal', 0, 'ascii') >= 0 && buf.indexOf('facet normal', 0, 'ascii') < 4096;
}

function asciiToBinaryStl(buf) {
  const NEEDLE = Buffer.from('facet normal');
  let count = 0;
  for (let p = buf.indexOf(NEEDLE); p >= 0; p = buf.indexOf(NEEDLE, p + 12)) count++;
  const out = Buffer.alloc(84 + count * 50);
  Buffer.from('Confrontation5 binary').copy(out, 0);
  let n = 0;
  for (let p = buf.indexOf(NEEDLE); p >= 0; p = buf.indexOf(NEEDLE, p + 12)) {
    const nums = [];
    let q = p;
    for (let k = 0; k < 4 && q >= 0; k++) {
      const v = buf.indexOf(k === 0 ? 'facet normal' : 'vertex', q, 'ascii');
      if (v < 0 || v - p > 600) break;
      const end = buf.indexOf('\n', v, 'ascii');
      const lineEnd = end < 0 ? v + 80 : end;
      const skip = k === 0 ? 12 : 6;
      const parts = buf.toString('ascii', v + skip, lineEnd).trim().split(/\s+/);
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

function clusterBinaryStl(buf, targetTri) {
  const total = buf.readUInt32LE(80);
  if (84 + total * 50 > buf.length || total <= targetTri) return buf;

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < total; i++) {
    let o = 84 + i * 50 + 12;
    for (let v = 0; v < 3; v++) {
      const x = buf.readFloatLE(o), y = buf.readFloatLE(o + 4), z = buf.readFloatLE(o + 8);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      o += 12;
    }
  }
  const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-6);

  const runCluster = (G) => {
    const inv = G / span;
    const cellMap = new Map();
    const sumX = [], sumY = [], sumZ = [], cnt = [];
    const getCell = (x, y, z) => {
      const ix = Math.min(G, Math.max(0, ((x - minX) * inv) | 0));
      const iy = Math.min(G, Math.max(0, ((y - minY) * inv) | 0));
      const iz = Math.min(G, Math.max(0, ((z - minZ) * inv) | 0));
      const key = ix + (iy << 10) + (iz << 20);
      let id = cellMap.get(key);
      if (id === undefined) {
        id = sumX.length;
        cellMap.set(key, id);
        sumX.push(x); sumY.push(y); sumZ.push(z); cnt.push(1);
      } else {
        sumX[id] += x; sumY[id] += y; sumZ[id] += z; cnt[id]++;
      }
      return id;
    };

    const triA = [], triB = [], triC = [];
    const seen = new Set();
    for (let i = 0; i < total; i++) {
      const o = 84 + i * 50 + 12;
      const c0 = getCell(buf.readFloatLE(o), buf.readFloatLE(o + 4), buf.readFloatLE(o + 8));
      const c1 = getCell(buf.readFloatLE(o + 12), buf.readFloatLE(o + 16), buf.readFloatLE(o + 20));
      const c2 = getCell(buf.readFloatLE(o + 24), buf.readFloatLE(o + 28), buf.readFloatLE(o + 32));
      if (c0 === c1 || c1 === c2 || c2 === c0) continue;
      // Chiave canonica ordinata (evita doppie facce sovrapposte preservando la topologia chiusa)
      let a = c0, b = c1, c = c2;
      if (a > b) { const t = a; a = b; b = t; }
      if (b > c) { const t = b; b = c; c = t; }
      if (a > b) { const t = a; a = b; b = t; }
      const tKey = sumX.length < 131072 ? (a * 131072 + b) * 131072 + c : `${a},${b},${c}`;
      if (seen.has(tKey)) continue;
      seen.add(tKey);
      triA.push(c0); triB.push(c1); triC.push(c2);
    }
    return { sumX, sumY, sumZ, cnt, triA, triB, triC };
  };

  let G = Math.max(20, Math.min(320, Math.round(Math.sqrt(targetTri * 0.16))));
  let res = runCluster(G);
  if (res.triA.length > targetTri * 1.35) {
    G = Math.max(16, Math.round(G * Math.sqrt(targetTri / res.triA.length)));
    res = runCluster(G);
  }

  const { sumX, sumY, sumZ, cnt, triA, triB, triC } = res;
  const nCells = sumX.length;
  const cx = new Float32Array(nCells), cy = new Float32Array(nCells), cz = new Float32Array(nCells);
  for (let i = 0; i < nCells; i++) {
    const k = 1 / cnt[i];
    cx[i] = sumX[i] * k; cy[i] = sumY[i] * k; cz[i] = sumZ[i] * k;
  }

  const outN = triA.length;
  const out = Buffer.alloc(84 + outN * 50);
  Buffer.from('Confrontation5 clustered').copy(out, 0);
  out.writeUInt32LE(outN, 80);
  for (let i = 0; i < outN; i++) {
    const a = triA[i], b = triB[i], c = triC[i];
    const ax = cx[a], ay = cy[a], az = cz[a];
    const bx = cx[b], by = cy[b], bz = cz[b];
    const dx1 = bx - ax, dy1 = by - ay, dz1 = bz - az;
    const dx2 = cx[c] - ax, dy2 = cy[c] - ay, dz2 = cz[c] - az;
    let nx = dy1 * dz2 - dz1 * dy2;
    let ny = dz1 * dx2 - dx1 * dz2;
    let nz = dx1 * dy2 - dy1 * dx2;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const o = 84 + i * 50;
    out.writeFloatLE(nx, o); out.writeFloatLE(ny, o + 4); out.writeFloatLE(nz, o + 8);
    out.writeFloatLE(ax, o + 12); out.writeFloatLE(ay, o + 16); out.writeFloatLE(az, o + 20);
    out.writeFloatLE(bx, o + 24); out.writeFloatLE(by, o + 28); out.writeFloatLE(bz, o + 32);
    out.writeFloatLE(cx[c], o + 36); out.writeFloatLE(cy[c], o + 40); out.writeFloatLE(cz[c], o + 44);
  }
  return out;
}

function downsampleStl(buf, maxTri) {
  if (buf.length < 84) return buf;
  const bin = isAsciiStl(buf) ? asciiToBinaryStl(buf) : buf;
  return clusterBinaryStl(bin, maxTri);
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

function createRequestHandler({ root = ROOT } = {}) {
  return (req, res) => {
    let url;
    try { url = new URL(req.url, `http://${req.headers.host || 'localhost'}`); }
    catch { return send(res, 400, 'Bad request'); }

    // Modelli 3D: /models/<percorso-relativo-a-Modelli/>?maxTri=N
    if (url.pathname.startsWith('/models/')) {
      let rel;
      try { rel = decodeURIComponent(url.pathname.slice('/models/'.length)); }
      catch { return send(res, 400, 'Bad request'); }
      if (!rel) return send(res, 404, 'Not found');
      const maxTri = Math.min(500000, Math.max(1000, Number(url.searchParams.get('maxTri')) || DEFAULT_MAX_TRI));
      const key = `${MODELS_ROOT}|${rel}|${maxTri}`;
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
    const abs = path.resolve(root, rel);
    if (!abs.startsWith(root + path.sep) || abs.startsWith(MODELS_ROOT + path.sep)) {
      return send(res, 403, 'Forbidden');
    }
    fs.stat(abs, (err, stat) => {
      if (err || !stat.isFile()) return send(res, 404, 'Not found');
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream',
        'Content-Length': stat.size,
        'Cache-Control': 'no-store',
      });
      fs.createReadStream(abs).pipe(res);
    });
  };
}

export function setModelsRoot(dir) {
  if (!dir) return MODELS_ROOT;
  MODELS_ROOT = path.resolve(dir);
  stlCache.clear();
  return MODELS_ROOT;
}

export function getModelsRoot() {
  return MODELS_ROOT;
}

export function createAppServer(opts = {}) {
  if (opts.modelsRoot) setModelsRoot(opts.modelsRoot);
  return http.createServer(createRequestHandler(opts));
}

export { downsampleStl };

export function startServer({ port = PORT, host = '127.0.0.1', root = ROOT, modelsRoot = null } = {}) {
  const srv = createAppServer({ root, modelsRoot });
  return new Promise((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(port, host, () => {
      srv.off('error', reject);
      const addr = srv.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve({
        server: srv,
        port: actualPort,
        url: `http://${host}:${actualPort}`,
        getModelsRoot,
        setModelsRoot,
        close: () => new Promise((res) => srv.close(() => res())),
      });
    });
  });
}

// Avvio diretto da riga di comando: node server.mjs
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  startServer({ port: PORT }).then(({ url }) => {
    console.log(`Confrontation 5 → ${url}`);
    console.log(`Modelli 3D serviti da ${MODELS_ROOT}`);
  });
}
