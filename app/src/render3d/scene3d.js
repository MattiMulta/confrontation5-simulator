import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TABLE as T, effectiveStat, effectiveMoveDist } from '../engine/rules.js';
import { findSpell, findMiracle, parseRangeCm, faithAuraRadius } from '../engine/mystic.js';
import { createBaseMesh } from './proceduralModels.js';
import { ModelRegistry } from './modelRegistry.js';
import { createBattlematTextures, createStoneTextures, createWoodTexture, BIOMES } from './textures.js';

export class Scene3D {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.cb = callbacks;
    this.registry = new ModelRegistry();
    this.modelEntries = new Map(); // uid -> { root, figContainer, selRing, stem, shadowDisc, statusRing, hpFill, hpGroup }
    this.terrainKey = '';
    this.objKey = '';
    this.disposed = false;

    const w = container.clientWidth || 520;
    const h = container.clientHeight || 680;

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x353e4a);
    this.scene.fog = new THREE.FogExp2(0x353e4a, 0.0018);

    this.camera = new THREE.PerspectiveCamera(44, w / h, 0.5, 400);
    this.camera.position.set(0, 72, 62);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI / 2.12;
    this.controls.minDistance = 18;
    this.controls.maxDistance = 165;
    this.controls.target.set(0, 0, 0);

    this.biomeId = 'rovine';
    this.stoneTex = createStoneTextures(this.biomeId);
    this.animatedProps = [];
    this.clock = new THREE.Clock();

    this._setupLights();
    this._setupBoard();

    this.terrainGroup = new THREE.Group();
    this.objGroup = new THREE.Group();
    this.modelsGroup = new THREE.Group();
    this.scene.add(this.terrainGroup, this.objGroup, this.modelsGroup);

    this.rangeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.97, 1.0, 64),
      new THREE.MeshBasicMaterial({ color: 0xffe082, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    );
    this.rangeRing.rotation.x = -Math.PI / 2;
    this.rangeRing.position.y = 0.06;
    this.rangeRing.visible = false;
    this.scene.add(this.rangeRing);

    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.dragUid = null;
    this.downPos = null;
    this.lastState = null;

    this._bindEvents();
    this._animate();
  }

  _setupLights() {
    this.hemi = new THREE.HemisphereLight(0xf2ecdf, 0x6b674f, 1.25);
    this.scene.add(this.hemi);

    // Luce solare diurna calda principale con ombre morbide
    this.sun = new THREE.DirectionalLight(0xffeacc, 2.15);
    this.sun.position.set(42, 82, 46);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = -45;
    this.sun.shadow.camera.right = 45;
    this.sun.shadow.camera.top = 72;
    this.sun.shadow.camera.bottom = -72;
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 190;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun);

    // Luce di riempimento dal lato opposto per schiarire le ombre
    const rim = new THREE.DirectionalLight(0xbcd6ff, 0.72);
    rim.position.set(-48, 46, -55);
    this.scene.add(rim);
  }

  _setupBoard() {
    const woodMap = createWoodTexture();
    const woodMat = new THREE.MeshStandardMaterial({ map: woodMap, roughness: 0.7, metalness: 0.08 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xc9a04e, metalness: 0.75, roughness: 0.3 });

    // Cornice tavolo in mogano + bordo interno ribassato
    const frame = new THREE.Mesh(new THREE.BoxGeometry(T.width + 5, 2.2, T.height + 5), woodMat);
    frame.position.y = -1.15;
    frame.receiveShadow = true;
    this.scene.add(frame);

    const innerRim = new THREE.Mesh(
      new THREE.BoxGeometry(T.width + 1.2, 0.3, T.height + 1.2),
      new THREE.MeshStandardMaterial({ color: 0x1b1410, roughness: 0.9 }),
    );
    innerRim.position.y = -0.14;
    this.scene.add(innerRim);

    // Borchie angolari in ottone
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const corner = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.25, 3.2), brassMat);
        corner.position.set(sx * (T.width / 2 + 1.1), 0.02, sz * (T.height / 2 + 1.1));
        this.scene.add(corner);
      }
    }

    // Panno da gioco 60×120 cm con texture procedurale erba/terra + bump map
    const { map, bumpMap } = createBattlematTextures(this.biomeId);
    this.boardMat = new THREE.MeshStandardMaterial({
      map,
      bumpMap,
      bumpScale: 0.22,
      roughness: 0.88,
      metalness: 0.02,
    });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(T.width, T.height), this.boardMat);
    board.rotation.x = -Math.PI / 2;
    board.receiveShadow = true;
    this.scene.add(board);

    // Segnalini d'angolo ai limiti delle zone di schieramento (y=30 -> z=-30, y=90 -> z=+30)
    const stakeA = new THREE.MeshStandardMaterial({ color: 0x4c8fe3, emissive: 0x1a3a66, roughness: 0.4 });
    const stakeB = new THREE.MeshStandardMaterial({ color: 0xd95f52, emissive: 0x5c1f19, roughness: 0.4 });
    for (const sx of [-1, 1]) {
      const mA = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.35, 1.1, 8), stakeA);
      mA.position.set(sx * (T.width / 2 + 0.5), 0.55, -30);
      const mB = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.35, 1.1, 8), stakeB);
      mB.position.set(sx * (T.width / 2 + 0.5), 0.55, 30);
      this.scene.add(mA, mB);
    }
  }

  _worldFromPointer(ev) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((ev.clientX - rect.left) / rect.width) * 2 - 1,
      -((ev.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(this.groundPlane, hit);
    return { ndc, x: hit.x + 30, y: hit.z + 60 };
  }

  _pickModelUid(ndc) {
    this.raycaster.setFromCamera(ndc, this.camera);
    const roots = [];
    for (const entry of this.modelEntries.values()) roots.push(entry.root);
    const hits = this.raycaster.intersectObjects(roots, true);
    if (!hits.length) return null;
    let obj = hits[0].object;
    while (obj && !obj.userData?.uid) obj = obj.parent;
    return obj?.userData?.uid || null;
  }

  _bindEvents() {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', ev => {
      if (ev.button !== 0 || !this.lastState) return;
      const { ndc } = this._worldFromPointer(ev);
      this.downPos = { x: ev.clientX, y: ev.clientY };
      if (this.lastState.phase === 'deploy' && !this.cb.isTargetMode?.()) {
        const uid = this._pickModelUid(ndc);
        if (uid) {
          this.dragUid = uid;
          this.controls.enabled = false;
          this.cb.onSelect?.(uid);
        }
      }
    });

    dom.addEventListener('pointermove', ev => {
      if (!this.dragUid || !this.lastState || this.lastState.phase !== 'deploy') return;
      const { x, y } = this._worldFromPointer(ev);
      this.cb.onDragDeploy?.(this.dragUid, x, y);
    });

    dom.addEventListener('pointerup', ev => {
      if (this.dragUid) {
        this.dragUid = null;
        this.controls.enabled = true;
        this.downPos = null;
        return;
      }
      if (ev.button !== 0 || !this.downPos || !this.lastState) return;
      const distPx = Math.hypot(ev.clientX - this.downPos.x, ev.clientY - this.downPos.y);
      this.downPos = null;
      if (distPx > 6) return; // orbita camera, non click
      const { ndc, x, y } = this._worldFromPointer(ev);
      const uid = this._pickModelUid(ndc);
      this.cb.onClick?.({ uid, x, y });
    });

    this._onResize = () => this.resize();
    this._ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.resize()) : null;
    if (this._ro) this._ro.observe(this.container);
    this._onEndDrag = () => {
      if (this.dragUid) {
        this.dragUid = null;
        this.controls.enabled = true;
        this.downPos = null;
      }
    };
    window.addEventListener('resize', this._onResize);
    window.addEventListener('pointerup', this._onEndDrag);
    window.addEventListener('pointercancel', this._onEndDrag);
  }

  resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  setCameraPreset(preset) {
    if (preset === 'top') {
      this.camera.position.set(0, 125, 8);
      this.controls.target.set(0, 0, 0);
    } else if (preset === 'sideA') {
      this.camera.position.set(0, 56, -78);
      this.controls.target.set(0, 0, -10);
    } else {
      this.camera.position.set(0, 72, 62);
      this.controls.target.set(0, 0, 0);
    }
    this.controls.update();
  }

  async reloadModels() {
    await this.registry.reloadManifest();
    for (const entry of this.modelEntries.values()) this.modelsGroup.remove(entry.root);
    this.modelEntries.clear();
    if (this.lastState) this.sync(this.lastState, this.lastUi || {});
  }

  _syncTerrain(terrain = []) {
    const key = JSON.stringify(terrain);
    if (key === this.terrainKey) return;
    this.terrainKey = key;
    this.terrainGroup.clear();

    const stoneMat = new THREE.MeshStandardMaterial({
      map: this.stoneTex.map,
      bumpMap: this.stoneTex.bumpMap,
      bumpScale: 0.3,
      roughness: 0.8,
    });
    const darkStoneMat = new THREE.MeshStandardMaterial({
      map: this.stoneTex.map,
      bumpMap: this.stoneTex.bumpMap,
      bumpScale: 0.35,
      color: 0xc2c6cf,
      roughness: 0.85,
    });
    const mossMat = new THREE.MeshStandardMaterial({ color: 0x3b6e3f, roughness: 0.92 });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b482e, roughness: 0.9 });
    const leafMat1 = new THREE.MeshStandardMaterial({ color: 0x3a8244, roughness: 0.78 });
    const leafMat2 = new THREE.MeshStandardMaterial({ color: 0x4d9c56, roughness: 0.75 });

    for (const t of terrain) {
      const z = t.y - 60;
      const x3 = t.x - 30;
      if (t.kind === 'forest') {
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(Math.max(t.w, t.h) * 0.52, Math.max(t.w, t.h) * 0.56, 0.28, 16), mossMat);
        pad.scale.set(t.w / Math.max(t.w, t.h), 1, t.h / Math.max(t.w, t.h));
        pad.position.set(x3, 0.14, z);
        pad.receiveShadow = true;
        this.terrainGroup.add(pad);
        const treeCoords = [[-0.25, -0.22, 1.15], [0.24, -0.15, 0.95], [0.02, 0.24, 1.05], [-0.18, 0.22, 0.85]];
        for (const [ox, oz, sc] of treeCoords) {
          const tx = x3 + ox * t.w, tz = z + oz * t.h;
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * sc, 0.32 * sc, 2.0 * sc, 7), trunkMat);
          trunk.position.set(tx, 1.0 * sc, tz);
          trunk.castShadow = true;
          this.terrainGroup.add(trunk);
          for (let tier = 0; tier < 3; tier++) {
            const cone = new THREE.Mesh(
              new THREE.ConeGeometry((1.45 - tier * 0.32) * sc, 1.9 * sc, 8),
              tier % 2 === 0 ? leafMat1 : leafMat2,
            );
            cone.position.set(tx, (2.2 + tier * 1.1) * sc, tz);
            cone.castShadow = true;
            cone.receiveShadow = true;
            this.terrainGroup.add(cone);
          }
        }
      } else if (t.kind === 'pillar' || t.kind === 'cliff') {
        const h = 7.6;
        // Basamento a gradoni
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(t.w, 1.0, t.h), darkStoneMat);
        plinth.position.set(x3, 0.5, z);
        plinth.castShadow = true; plinth.receiveShadow = true;
        // Corpo principale leggermente rastremato
        const body = new THREE.Mesh(new THREE.BoxGeometry(t.w * 0.82, h - 1.6, t.h * 0.82), stoneMat);
        body.position.set(x3, 1.0 + (h - 1.6) / 2, z);
        body.castShadow = true; body.receiveShadow = true;
        // Capitello / cima spezzata
        const cap = new THREE.Mesh(new THREE.BoxGeometry(t.w * 0.9, 0.9, t.h * 0.88), darkStoneMat);
        cap.position.set(x3, h - 0.45, z);
        cap.rotation.z = t.kind === 'pillar' ? 0.05 : -0.04;
        cap.castShadow = true;
        this.terrainGroup.add(plinth, body, cap);
      } else {
        // Muretto / macerie a blocchi sfalsati
        const h = 1.65;
        const base = new THREE.Mesh(new THREE.BoxGeometry(t.w, h * 0.65, t.h), stoneMat);
        base.position.set(x3, h * 0.325, z);
        base.castShadow = true; base.receiveShadow = true;
        this.terrainGroup.add(base);
        const stones = Math.max(2, Math.floor(t.w / 2.6));
        for (let i = 0; i < stones; i++) {
          const sx = x3 - t.w / 2 + ((i + 0.5) / stones) * t.w;
          const bh = (0.4 + ((i * 37) % 5) * 0.14);
          const block = new THREE.Mesh(new THREE.BoxGeometry(t.w / stones - 0.25, bh, t.h * 0.78), darkStoneMat);
          block.position.set(sx, h * 0.65 + bh / 2, z);
          block.rotation.y = ((i % 3) - 1) * 0.08;
          block.castShadow = true;
          this.terrainGroup.add(block);
        }
      }
    }
  }

  _syncObjectives(objectives = [], traps = [], mysticZones = []) {
    const key = JSON.stringify({ objectives, traps, mysticZones });
    if (key === this.objKey) return;
    this.objKey = key;
    this.objGroup.clear();
    this.animatedProps = [];
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xe8c266, side: THREE.DoubleSide, transparent: true, opacity: 0.4 });
    const daisMat = new THREE.MeshStandardMaterial({ map: this.stoneTex.map, color: 0x80796c, roughness: 0.75 });
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0xffd86b,
      emissive: 0xb8861b,
      emissiveIntensity: 0.6,
      roughness: 0.2,
      metalness: 0.3,
    });
    for (const obj of objectives) {
      const z = obj.y - 60;
      const x3 = obj.x - 30;
      const ring = new THREE.Mesh(new THREE.RingGeometry(obj.r - 0.3, obj.r, 48), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x3, 0.05, z);
      const dais = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 0.35, 8), daisMat);
      dais.position.set(x3, 0.18, z);
      dais.receiveShadow = true;
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.68), crystalMat);
      crystal.position.set(x3, 1.65, z);
      crystal.castShadow = true;
      this.objGroup.add(ring, dais, crystal);
      this.animatedProps.push({ mesh: crystal, baseY: 1.65, phase: obj.x * 0.3 });
    }
    const trapMat = new THREE.MeshBasicMaterial({ color: 0xff9800, side: THREE.DoubleSide, transparent: true, opacity: 0.6 });
    for (const tr of traps) {
      const r = tr.r || 2.5;
      const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.25, r, 24), trapMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(tr.x - 30, 0.06, tr.y - 60);
      this.objGroup.add(ring);
    }
    const zoneMat = new THREE.MeshBasicMaterial({ color: 0xc580f0, side: THREE.DoubleSide, transparent: true, opacity: 0.22 });
    for (const mz of mysticZones) {
      const disc = new THREE.Mesh(new THREE.CircleGeometry(mz.r || 5, 32), zoneMat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(mz.x - 30, 0.07, mz.y - 60);
      this.objGroup.add(disc);
    }
  }

  _createModelEntry(m) {
    const root = new THREE.Group();
    root.userData.uid = m.uid;

    const baseMesh = createBaseMesh(m.profile, m.side);
    root.add(baseMesh);

    const figContainer = new THREE.Group();
    root.add(figContainer);
    this.registry.attachFigure(figContainer, m.profile, m.side);

    const r = Math.max(m.w0, m.h0) * 0.68;
    const selRing = new THREE.Mesh(
      new THREE.RingGeometry(r, r + 0.35, 32),
      new THREE.MeshBasicMaterial({ color: 0xffe082, side: THREE.DoubleSide }),
    );
    selRing.rotation.x = -Math.PI / 2;
    selRing.position.y = 0.07;
    selRing.visible = false;
    root.add(selRing);

    const statusRing = new THREE.Mesh(
      new THREE.RingGeometry(r - 0.25, r, 24),
      new THREE.MeshBasicMaterial({ color: 0x8bc34a, side: THREE.DoubleSide }),
    );
    statusRing.rotation.x = -Math.PI / 2;
    statusRing.position.y = 0.08;
    statusRing.visible = false;
    root.add(statusRing);

    // Barra ferite 3D (sopra alla base)
    const hpGroup = new THREE.Group();
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.32), new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.DoubleSide }));
    const hpFill = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.22), new THREE.MeshBasicMaterial({ color: 0xff5a5a, side: THREE.DoubleSide }));
    hpFill.position.z = 0.01;
    hpGroup.add(bg, hpFill);
    hpGroup.position.set(0, 5.2, 0);
    hpGroup.visible = false;
    root.add(hpGroup);

    // Asta e ombra per modelli in volo
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 1, 6),
      new THREE.MeshBasicMaterial({ color: 0x8ad8ff, transparent: true, opacity: 0.55 }),
    );
    stem.visible = false;
    const shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(m.w0 * 0.48, 20),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }),
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.visible = false;
    root.add(stem, shadowDisc);

    root.traverse(o => { o.userData.uid = m.uid; });
    this.modelsGroup.add(root);
    return { root, figContainer, selRing, statusRing, hpGroup, hpFill, stem, shadowDisc, profileId: m.profile.id, side: m.side };
  }

  resetModels() {
    for (const entry of this.modelEntries.values()) this.modelsGroup.remove(entry.root);
    this.modelEntries.clear();
  }

  _syncBiome(terrainId) {
    const id = BIOMES[terrainId] ? terrainId : 'rovine';
    if (id === this.biomeId) return;
    this.biomeId = id;
    const b = BIOMES[id];

    this.scene.background.setHex(b.sky);
    this.scene.fog.color.setHex(b.sky);
    this.hemi.color.setHex(b.hemiSky);
    this.hemi.groundColor.setHex(b.hemiGround);
    this.hemi.intensity = b.hemiIntensity;
    this.sun.color.setHex(b.sunColor);
    this.sun.intensity = b.sunIntensity;

    const { map, bumpMap } = createBattlematTextures(id);
    this.boardMat.map?.dispose();
    this.boardMat.bumpMap?.dispose();
    this.boardMat.map = map;
    this.boardMat.bumpMap = bumpMap;
    this.boardMat.needsUpdate = true;

    this.stoneTex.map?.dispose();
    this.stoneTex.bumpMap?.dispose();
    this.stoneTex = createStoneTextures(id);
    this.terrainKey = ''; // forza rigenerazione materiali scenici con nuova pietra
  }

  sync(state, ui = {}) {
    if (!state || this.disposed) return;
    this.lastState = state;
    this.lastUi = ui;

    this._syncBiome(state.terrainId || 'rovine');
    this._syncTerrain(state.terrain || []);
    this._syncObjectives(state.objectives || [], state.traps || [], state.mysticZones || []);

    const aliveUids = new Set();
    for (const m of state.models) {
      if (!m.alive || m.status === 'fled') continue;
      aliveUids.add(m.uid);
      let entry = this.modelEntries.get(m.uid);
      if (entry && (entry.profileId !== m.profile.id || entry.side !== m.side)) {
        this.modelsGroup.remove(entry.root);
        this.modelEntries.delete(m.uid);
        entry = null;
      }
      if (!entry) {
        entry = this._createModelEntry(m);
        this.modelEntries.set(m.uid, entry);
      }

      const alt = m.altitude || 0;
      const altY = alt * 4.5;
      entry.root.position.set(m.x - 30, altY, m.y - 60);
      entry.root.rotation.y = Math.PI / 2 - (m.facing ?? 0);

      entry.selRing.visible = ui.selectedUid === m.uid;

      if (m.routed) {
        entry.statusRing.visible = true;
        entry.statusRing.material.color.setHex(0xffd34d);
      } else if (m.cover) {
        entry.statusRing.visible = true;
        entry.statusRing.material.color.setHex(0x8bc34a);
      } else if (m.critical) {
        entry.statusRing.visible = true;
        entry.statusRing.material.color.setHex(0xb85ab8);
      } else {
        entry.statusRing.visible = false;
      }

      if (m.wounds > 0) {
        entry.hpGroup.visible = true;
        const frac = Math.max(0.05, 1 - m.wounds / (m.profile.wounds || 4));
        entry.hpFill.scale.x = frac;
        entry.hpFill.position.x = -(1 - frac) * 1.1;
        entry.hpGroup.quaternion.copy(this.camera.quaternion);
        entry.hpGroup.quaternion.premultiply(entry.root.quaternion.clone().invert());
      } else {
        entry.hpGroup.visible = false;
      }

      if (alt > 0) {
        entry.stem.visible = true;
        entry.stem.scale.y = altY;
        entry.stem.position.y = -altY / 2;
        entry.shadowDisc.visible = true;
        entry.shadowDisc.position.y = -altY + 0.04;
      } else {
        entry.stem.visible = false;
        entry.shadowDisc.visible = false;
      }
    }

    for (const [uid, entry] of this.modelEntries.entries()) {
      if (!aliveUids.has(uid)) {
        this.modelsGroup.remove(entry.root);
        this.modelEntries.delete(uid);
      }
    }

    // Cerchio portata azione
    if (ui.targetMode && ui.selectedUid) {
      const m = state.models.find(x => x.uid === ui.selectedUid);
      if (m && m.alive) {
        let rangeCm = effectiveMoveDist(m, 2);
        if (ui.targetMode === 'target-tirare' || ui.targetMode === 'target-tirare-tox') rangeCm = m.profile.ranged?.range[2] || 60;
        else if (ui.targetMode === 'dest-copertura' || ui.targetMode === 'dest-marciare') rangeCm = effectiveMoveDist(m, 1);
        else if (ui.targetMode.startsWith('spell:')) {
          const sp = findSpell(ui.targetMode.slice(6));
          const rc = sp ? parseRangeCm(sp) : 15;
          rangeCm = rc === Infinity ? 120 : (rc === 'aura' ? faithAuraRadius(m) : rc);
        } else if (ui.targetMode.startsWith('miracle:')) {
          const mi = findMiracle(ui.targetMode.slice(8));
          const rc = mi ? parseRangeCm(mi) : 15;
          rangeCm = rc === Infinity ? 120 : (rc === 'aura' ? faithAuraRadius(m) : rc);
        }
        this.rangeRing.scale.set(rangeCm, rangeCm, 1);
        this.rangeRing.position.set(m.x - 30, 0.06, m.y - 60);
        this.rangeRing.visible = true;
      } else this.rangeRing.visible = false;
    } else {
      this.rangeRing.visible = false;
    }
  }

  _animate() {
    if (this.disposed) return;
    requestAnimationFrame(() => this._animate());
    const t = this.clock.getElapsedTime();
    for (const p of this.animatedProps) {
      p.mesh.rotation.y = t * 1.1 + p.phase;
      p.mesh.position.y = p.baseY + Math.sin(t * 2.2 + p.phase) * 0.22;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    window.removeEventListener('resize', this._onResize);
    if (this._ro) this._ro.disconnect();
    window.removeEventListener('pointerup', this._onEndDrag);
    window.removeEventListener('pointercancel', this._onEndDrag);
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
