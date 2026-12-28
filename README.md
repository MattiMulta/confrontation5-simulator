# Confrontation 5 — Simulatore 2D / 3D

Simulatore tattico per **Confrontation 5 (regolamento italiano C2015.2016)** con motore di regole puro in JavaScript ES Modules, vista **3D (Three.js)** con fallback **2D**, costruttore/generatore guidato di armate e IA multi-livello (inclusa un'IA locale ad apprendimento progressivo).

## Avvio rapido
```bash
npm start
```
Apri `http://127.0.0.1:8080` nel browser.

## Test
```bash
npm test
```

## Struttura del progetto
- `src/engine/`: motore regole C5 (`dice.js`, `wound.js`, `rules.js`, `geometry.js`, `command.js`, `actions.js`, `combat.js`, `mystic.js`, `phases.js`, `terrain.js`, `scenarios.js`, `armyBuilder.js`, `armyGenerator.js`, `bot.js`, `learningAi.js`).
- `src/data/`: database unità (`units.json`/`units.js`, 1024 profili su 19 fazioni), magie e miracoli (`mystic.json`/`mystic.js`, 598 magie e 243 miracoli) e preset (`presets.js`).
- `src/render3d/`: renderer Three.js (`scene3d.js`, `textures.js`, `modelRegistry.js`, `proceduralModels.js`).
- `assets/models/`: cartella drop-in per i modelli 3D `.glb`/`.gltf` e configurazione `manifest.json`.
- `index.html`, `style.css`, `app.js`: menu iniziale, interfaccia dark-fantasy e controlli interattivi.
- `test/`: suite di test (`node --test`).
