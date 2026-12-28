import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { BASE_HEIGHT, createProceduralFigure, detectArchetype } from './proceduralModels.js';

const MODELS_DIR = './assets/models/';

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
    this.cache = new Map();     // url -> Promise<THREE.Object3D | null>
    this.probeCache = new Map();// url -> Promise<boolean>
    this.readyPromise = this.reloadManifest();
  }

  async reloadManifest() {
    try {
      const res = await fetch(`${MODELS_DIR}manifest.json?ts=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        this.manifest = { ...this.manifest, ...data };
      }
    } catch {
      // fallback silenzioso ai modelli procedurali
    }
    this.cache.clear();
    this.probeCache.clear();
    return this.manifest;
  }

  resolveSpec(profile) {
    const u = this.manifest.units?.[profile.id];
    if (u && (typeof u === 'string' ? u : u.file)) {
      return typeof u === 'string' ? { file: u } : u;
    }
    const fac = this.manifest.factions?.[profile.faction];
    if (fac && (typeof fac === 'string' ? fac : fac.file)) {
      return typeof fac === 'string' ? { file: fac } : fac;
    }
    const arch = this.manifest.archetypes?.[detectArchetype(profile)];
    if (arch && (typeof arch === 'string' ? arch : arch.file)) {
      return typeof arch === 'string' ? { file: arch } : arch;
    }
    if (this.manifest.autoProbeById) {
      return { file: `${profile.id}.glb`, probed: true };
    }
    return null;
  }

  async exists(url) {
    if (!this.probeCache.has(url)) {
      this.probeCache.set(url, fetch(url, { method: 'HEAD' }).then(r => r.ok).catch(() => false));
    }
    return this.probeCache.get(url);
  }

  loadRaw(url) {
    if (!this.cache.has(url)) {
      const p = (async () => {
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

  // Restituisce sempre subito un Group; se esiste un .glb/.gltf lo sostituisce al caricamento
  async attachFigure(container, profile, side) {
    const procedural = createProceduralFigure(profile, side);
    procedural.position.y = BASE_HEIGHT;
    container.add(procedural);

    await this.readyPromise;
    const spec = this.resolveSpec(profile);
    if (!spec?.file) return { source: 'procedural' };

    const url = spec.file.startsWith('http') || spec.file.startsWith('./')
      ? spec.file
      : `${MODELS_DIR}${spec.file}`;
    const raw = await this.loadRaw(url);
    if (!raw) return { source: 'procedural' };

    const inst = cloneSkinned(raw);
    inst.traverse(obj => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    // Normalizzazione automatica su BoundingBox: centra XZ e poggia sulla basetta
    const box = new THREE.Box3().setFromObject(inst);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    let factor = spec.scale ?? 1;
    if (this.manifest.autoScaleToBase && size.y > 1e-4) {
      const targetH = this.manifest.targetHeightsCm?.[profile.size] ?? 3.8;
      factor *= targetH / size.y;
    }
    inst.scale.multiplyScalar(factor);
    inst.updateMatrixWorld(true);

    const normBox = new THREE.Box3().setFromObject(inst);
    const normCenter = new THREE.Vector3();
    normBox.getCenter(normCenter);
    inst.position.x -= normCenter.x;
    inst.position.z -= normCenter.z;
    inst.position.y += BASE_HEIGHT - normBox.min.y + (spec.yOffset || 0);
    if (spec.rotationY) inst.rotation.y += spec.rotationY;

    container.remove(procedural);
    container.add(inst);
    return { source: 'gltf', url };
  }
}
