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
- `src/render3d/`: renderer Three.js (`scene3d.js`, `textures.js`, `modelRegistry.js`, `stlParser.js`, `proceduralModels.js`).
- `assets/models/`: `stl-catalog.json` (associazione unità ↔ modelli in `Modelli/`) e `manifest.json` per eventuali override `.glb`/`.gltf`.
- `Modelli/`: libreria locale di modelli STL per stampa 3D (anche in archivi ZIP), servita al renderer da `server.mjs` senza estrazione su disco.
- `server.mjs`: server HTTP locale che serve i file del gioco e i modelli STL in `Modelli/`, leggendo al volo le voci degli ZIP e campionando i mesh più pesanti.
- `index.html`, `style.css`, `app.js`: menu iniziale, interfaccia dark-fantasy e controlli interattivi.
- `test/`: suite di test (`node --test`).

## Torneo IA e Statistiche
Dal menu iniziale sono disponibili due modalità laboratory per più IA evolutive:

- **🏆 Torneo IA**: 4–16 cervelli con personalità diverse (Aggressivo, Difensivo, Cacciatore, Mistico, Tattico, Veloce, Caotico, più la tua IA Evolutiva) si sfidano a eliminazione diretta o in girone all'italiana, con serie best-of da 1 fino a 1001 partite. Mostra tabellone, campione, classifica, scontri diretti e andamento Elo.
- **📊 Statistiche IA**: round-robin con **numero esatto di partite** (preset 20 / 100 / 250 / 500 / **1000** oppure valore personalizzato fino a 10.000), distribuito in modo bilanciato tra tutte le coppie con terreni e scenari a rotazione. La modalità **Armate per IA** permette di scegliere tra *Rotazione casuale* (ogni IA prova armate diverse dal pool) e *Armata fissa per IA* (ogni cervello conserva la stessa armata per tutta la sessione). Riepilogo di vittorie/sconfitte/pareggi, win rate, rating Elo, PV medi, turni, uccisioni, **scheda «IA & Armate»** con l'elenco di ogni armata usata da ciascuna IA (fazione, formato, partite, vittorie, PV) oltre a una colonna riepilogativa in classifica, matrice scontri diretti, statistiche per fazione/armata/scenario, grafico Elo e confronto prima/seconda metà per misurare l'apprendimento.

Ogni partita è giocata da **due IA che apprendono contemporaneamente** (`src/engine/arena.js` + modalità dual di `learningStep`), con seme riproducibile, avanzamento in diretta, interruzione ed export JSON del report. I cervelli allenati vengono salvati nel browser (`c5_arena_brains_v1`) e possono essere riutilizzati per sessioni successive; se inclusa, la tua IA Evolutiva eredita l'esperienza accumulata.
