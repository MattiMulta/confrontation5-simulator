import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { BASE_HEIGHT, createProceduralFigure, detectArchetype } from './proceduralModels.js';
import { BASE_DIMS } from '../engine/rules.js';
import { parseStl } from './stlParser.js';

const MODELS_DIR = './assets/models/';
const STL_BASE = '/models/';

export class ModelRegistry {
  constructor() {
    this.loader = new GLTFLoader();
    this.manifest = {
      autoProbeById: false,
      autoScaleToBase: true,
      targetHeightsCm: { Piccola: 3.0, Media: 3.8, Grande: 5.6, 'Molto Grande': 7.8 },
      units: {},
      archetypes: {},
      factions: {},
    };
    this.catalog = { units: {}, factions: {}, fallbacks: {}, archetypes: {}, models: [] };
    this.cache = new Map();      // url -> Promise<THREE.Object3D | THREE.BufferGeometry | null>
    this.probeCache = new Map(); // url -> Promise<boolean>
    this.stats = { stl: 0, gltf: 0, procedural: 0, failed: 0 };
    this.stlMaterials = [
      new THREE.MeshStandardMaterial({ color: 0xbfd0e2, metalness: 0.24, roughness: 0.58, side: THREE.DoubleSide }),
      new THREE.MeshStandardMaterial({ color: 0xe2bdb4, metalness: 0.24, roughness: 0.58, side: THREE.DoubleSide }),
    ];
    this.readyPromise = this.reloadManifest();
  }

  reloadManifest() {
    this.readyPromise = (async () => {
      const [manifest, catalog] = await Promise.all([
        fetch(`${MODELS_DIR}manifest.json?ts=${Date.now()}`).then(r => r.ok ? r.json() : null).catch(() => null),
        fetch(`${MODELS_DIR}stl-catalog.json?ts=${Date.now()}`).then(r => r.ok ? r.json() : null).catch(() => null),
      ]);
      if (manifest) this.manifest = { ...this.manifest, ...manifest };
      if (catalog) this.catalog = catalog;
      this.cache.clear();
      this.probeCache.clear();
      this.stats = { stl: 0, gltf: 0, procedural: 0, failed: 0 };
      return { manifest: this.manifest, catalog: this.catalog };
    })();
    return this.readyPromise;
  }

  // Priorità: override .glb per unità → STL specifico → fallback fazione/archetipo → procedurale
  resolveSpec(profile) {
    const arch = detectArchetype(profile);
    const check = entry => entry && (typeof entry === 'string' ? entry : entry.file)
      ? (typeof entry === 'string' ? { file: entry } : entry)
      : null;

    let spec = check(this.manifest.units?.[profile.id]);
    let kind = spec ? 'gltf' : null;
    if (!spec) {
      const hit = this.catalog.units?.[profile.id];
      if (hit?.file) { spec = { file: hit.file, upAxis: 'Z', label: hit.label }; kind = 'stl'; }
    }
    if (!spec) {
      spec = check(this.catalog.fallbacks?.[profile.faction]?.[arch])
        || check(this.manifest.factions?.[profile.faction])
        || check(this.catalog.factions?.[profile.faction]);
      if (spec) kind = spec.file.startsWith('Modelli/') || spec.file.includes('!') ? 'stl' : 'gltf';
    }
    if (!spec) {
      spec = check(this.manifest.archetypes?.[arch]) || check(this.catalog.archetypes?.[arch]);
      if (spec) kind = spec.file.startsWith('Modelli/') || spec.file.includes('!') ? 'stl' : 'gltf';
    }
    if (!spec && this.manifest.autoProbeById) {
      spec = { file: `${profile.id}.glb`, probed: true };
      kind = 'gltf';
    }
    if (!spec) return null;

    const file = spec.file;
    const isStl = kind === 'stl' || /\.stl(\?|$)/i.test(file);
    let url;
    if (file.startsWith('http') || file.startsWith('./')) url = file;
    else if (isStl || file.startsWith('Modelli/')) {
      const rel = file.replace(/^Modelli\//, '');
      url = `${STL_BASE}${rel.split('/').map(encodeURIComponent).join('/')}?maxTri=${this.catalog.stlOptions?.maxTriangles || 150000}`;
    } else url = `${MODELS_DIR}${file}`;

    return {
      ...spec,
      url,
      source: isStl ? 'stl' : 'gltf',
      upAxis: spec.upAxis || (isStl ? (this.catalog.stlOptions?.upAxis || 'Z') : null),
    };
  }

  async exists(url) {
    if (!this.probeCache.has(url)) {
      this.probeCache.set(url, fetch(url, { method: 'HEAD' }).then(r => r.ok).catch(() => false));
    }
    return this.probeCache.get(url);
  }

  loadGeometryStl(url) {
    if (!this.cache.has(url)) {
      const p = (async () => {
        const res = await fetch(url);
        if (!res.ok) return null;
        const buf = await res.arrayBuffer();
        const { positions, normals, triangleCount } = parseStl(buf, 500000);
        if (!triangleCount) return null;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
        geo.computeVertexNormals();
        geo.computeBoundingBox();
        return geo;
      })().catch(() => null);
      this.cache.set(url, p);
    }
    return this.cache.get(url);
  }

  loadRaw(url, source) {
    if (!this.cache.has(url)) {
      const p = source === 'stl'
        ? this.loadGeometryStl(url)
        : (async () => {
          if (!(await this.exists(url))) return null;
          return new Promise((resolve) => {
            this.loader.load(
              url,
              gltf => resolve(gltf.scene || gltf.scenes?.[0] || null),
              undefined,
              () => resolve(null),
            );
          });
        })();
      this.cache.set(url, p);
    }
    return this.cache.get(url);
  }

  // Restituisce subito una figura procedurale; la sostituisce con il modello 3D non appena caricato
  async attachFigure(container, profile, side) {
    const procedural = createProceduralFigure(profile, side);
    procedural.position.y = BASE_HEIGHT;
    container.add(procedural);

    await this.readyPromise;
    const spec = this.resolveSpec(profile);
    if (!spec?.file) { this.stats.procedural++; return { source: 'procedural' }; }

    const raw = await this.loadRaw(spec.url, spec.source);
    if (!procedural.parent) return { source: 'cancelled' };
    if (!raw) { this.stats.failed++; return { source: 'procedural' }; }

    let inst;
    if (spec.source === 'stl') {
      const mesh = new THREE.Mesh(raw, this.stlMaterials[side] || this.stlMaterials[0]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const b = raw.boundingBox;
      const rawSize = b ? new THREE.Vector3().subVectors(b.max, b.min) : null;
      const looksYUp = rawSize && Math.max(rawSize.x, rawSize.y, rawSize.z) <= 2.5 && rawSize.y > rawSize.z * 1.2;
      const upAxis = looksYUp ? 'Y' : spec.upAxis;
      const outer = new THREE.Group();
      if (upAxis === 'Z') {
        const inner = new THREE.Group();
        inner.rotation.x = -Math.PI / 2;
        inner.add(mesh);
        outer.add(inner);
      } else {
        outer.add(mesh);
      }
      inst = outer;
    } else {
      inst = cloneSkinned(raw);
      inst.traverse(obj => {
        if (obj.isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });
    }

    // Normalizzazione su BoundingBox: allinea cavalleria alla basetta lunga, scala e poggia sulla basetta
    if (spec.rotationY) inst.rotation.y += spec.rotationY;
    inst.updateMatrixWorld(true);
    let box = new THREE.Box3().setFromObject(inst);
    const size = new THREE.Vector3();
    box.getSize(size);

    if (profile.base === 'Cavalleria' && spec.rotationY == null && size.x > size.z * 1.25) {
      inst.rotation.y += Math.PI / 2;
      inst.updateMatrixWorld(true);
      box = new THREE.Box3().setFromObject(inst);
      box.getSize(size);
    }

    let factor = spec.scale ?? 1;
    const targetHeights = this.manifest.autoScaleToBase
      ? (this.catalog.stlOptions?.targetHeightsCm || this.manifest.targetHeightsCm)
      : null;
    if (targetHeights && size.y > 1e-4) {
      const targetH = targetHeights[profile.size] ?? 3.8;
      factor *= targetH / size.y;
    }
    const baseDims = BASE_DIMS[profile.base];
    if (baseDims) {
      const horizSpan = Math.max(size.x, size.z) * factor;
      const horizCap = Math.max(baseDims.w, baseDims.h) * 1.45;
      if (horizSpan > horizCap && horizSpan > 1e-4) factor *= horizCap / horizSpan;
    }
    inst.scale.multiplyScalar(factor);
    inst.updateMatrixWorld(true);

    const normBox = new THREE.Box3().setFromObject(inst);
    const normCenter = new THREE.Vector3();
    normBox.getCenter(normCenter);
    inst.position.x -= normCenter.x;
    inst.position.z -= normCenter.z;
    inst.position.y += BASE_HEIGHT - normBox.min.y + (spec.yOffset || 0);

    container.remove(procedural);
    container.add(inst);
    this.stats[spec.source]++;
    return { source: spec.source, url: spec.url, label: spec.label || null };
  }
}
