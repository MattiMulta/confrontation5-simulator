// Parser STL (binario e ASCII) senza dipendenze: restituisce array tipizzati per Three.js.
// I modelli STL di stampa 3D sono in millimetri con asse verticale Z.

export function parseAsciiStl(text, maxTriangles = 500000) {
  const positions = [];
  const normals = [];
  const lines = text.split(/\r?\n/);
  let curNormal = [0, 0, 1];
  let curVerts = [];
  const commit = () => {
    if (curVerts.length !== 3 || positions.length / 9 >= maxTriangles) return;
    for (const v of curVerts) {
      normals.push(...curNormal);
      positions.push(...v);
    }
  };
  for (const line of lines) {
    const t = line.trim();
    if (t.startsWith('facet normal')) {
      curNormal = t.split(/\s+/).slice(2, 5).map(Number);
      curVerts = [];
    } else if (t.startsWith('vertex')) {
      curVerts.push(t.split(/\s+/).slice(1, 4).map(Number));
      if (curVerts.length === 3) { commit(); curVerts = []; }
    } else if (t.startsWith('endfacet')) {
      commit();
      curVerts = [];
    }
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    triangleCount: positions.length / 9,
  };
}

export function parseBinaryStl(buffer, maxTriangles = 500000) {
  const dv = new DataView(buffer instanceof ArrayBuffer ? buffer : buffer.buffer, buffer.byteOffset ?? 0, buffer.byteLength ?? undefined);
  if (dv.byteLength < 84) throw new Error('STL binario troppo corto');
  const total = dv.getUint32(80, true);
  if (84 + total * 50 > dv.byteLength) throw new Error('STL binario troncato');
  const stride = total > maxTriangles ? Math.ceil(total / maxTriangles) : 1;
  const count = Math.min(total, Math.ceil(total / stride));
  const positions = new Float32Array(count * 9);
  const normals = new Float32Array(count * 9);
  let out = 0;
  for (let i = 0; i < total; i += stride) {
    let o = 84 + i * 50;
    const nx = dv.getFloat32(o, true), ny = dv.getFloat32(o + 4, true), nz = dv.getFloat32(o + 8, true);
    for (let k = 0; k < 3; k++) normals[out + k] = nx;
    for (let k = 0; k < 3; k++) normals[out + 3 + k] = ny;
    for (let k = 0; k < 3; k++) normals[out + 6 + k] = nz;
    o += 12;
    for (let v = 0; v < 3; v++) {
      for (let k = 0; k < 3; k++) positions[out + v * 3 + k] = dv.getFloat32(o + v * 12 + k * 4, true);
    }
    out += 9;
  }
  return { positions, normals, triangleCount: count, totalTriangles: total };
}

export function parseStl(buffer, maxTriangles = 500000) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  // Un STL binario ha 80 byte di header + uint32 contatore coerente con la lunghezza
  if (bytes.byteLength >= 84) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const total = dv.getUint32(80, true);
    const asciiHeader = /^\s*solid\b/i.test(new TextDecoder('utf-8').decode(bytes.subarray(0, 40)));
    if (84 + total * 50 === bytes.byteLength || (!asciiHeader && total > 0 && 84 + total * 50 <= bytes.byteLength)) {
      return parseBinaryStl(bytes, maxTriangles);
    }
  }
  return parseAsciiStl(new TextDecoder('utf-8').decode(bytes), maxTriangles);
}
