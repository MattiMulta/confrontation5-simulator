# Confrontation 5 — Simulatore 2D / 3D

Simulatore tattico per **Confrontation 5 (regolamento italiano C2015.2016)** con motore di regole puro in JavaScript ES Modules, vista **3D (Three.js)** con fallback **2D**, costruttore/generatore guidato di armate e IA multi-livello (inclusa un'IA locale ad apprendimento progressivo).

> Il codice dell'app è nella cartella `app/`. I comandi sotto vanno eseguiti da lì.

## Avvio rapido (browser)
```bash
cd app
npm install
npm start
```
Apri `http://127.0.0.1:8080` nel browser.

La stessa versione web è utilizzabile da desktop, tablet e smartphone (layout responsive) e può essere installata come **PWA** dal browser (“Installa app” / “Aggiungi alla schermata Home”).

## App desktop (Electron, consigliata da sorgente)
```bash
cd app
npm install
npm run app
```
Avvia l'app desktop direttamente dal codice locale (senza installare un pacchetto). Dopo un `git pull` basta rilanciare `npm run app` per usare subito la versione aggiornata.

## Installer desktop (Windows / Linux / macOS)
Gli installer vengono generati con `electron-builder` (GitHub Actions: workflow **Build Electron App**).

- **Windows**: installer NSIS `.exe` + versione portable `.exe`
- **Linux**: `.AppImage` + pacchetto `.deb`
- **macOS**: `.dmg` + `.zip`

Build locale (dalla cartella `app/`, preferibilmente sul sistema operativo di destinazione):
```bash
npm run dist:win    # Windows
npm run dist:linux  # Linux
npm run dist:mac    # macOS
```

Gli artefatti vengono creati in `app/dist/`. Su GitHub, il workflow può essere avviato manualmente (Actions) oppure tramite push di un tag `v*` (che pubblica anche la Release con gli installer).

### Aggiornamenti (app desktop)
- Nel menu iniziale dell'app: pulsante **«Controlla aggiornamenti»** (verifica l'ultima release GitHub e, se disponibile, propone il download).
- Da terminale (dalla cartella `app/`): `npm run check-update`
- Da terminale (app installata su macOS): `"/Applications/Confrontation 5.app/Contents/MacOS/Confrontation 5" --check-update`

## Test
```bash
cd app
npm test
```

## Struttura del progetto
- `app/`: applicazione (web + Electron).
- `app/src/engine/`: motore regole C5 (`dice.js`, `wound.js`, `rules.js`, `geometry.js`, `command.js`, `actions.js`, `combat.js`, `mystic.js`, `phases.js`, `terrain.js`, `scenarios.js`, `armyBuilder.js`, `armyGenerator.js`, `bot.js`, `learningAi.js`).
- `app/src/data/`: database unità (`units.json`/`units.js`, 1024 profili su 19 fazioni), magie e miracoli (`mystic.json`/`mystic.js`, 598 magie e 243 miracoli) e preset (`presets.js`).
- `app/src/render3d/`: renderer Three.js (`scene3d.js`, `textures.js`, `modelRegistry.js`, `stlParser.js`, `proceduralModels.js`).
- `app/assets/models/`: `stl-catalog.json` (associazione unità ↔ modelli in `Modelli/`) e `manifest.json` per eventuali override `.glb`/`.gltf`.
- `app/Modelli/`: libreria locale di modelli STL per stampa 3D (anche in archivi ZIP), servita al renderer da `server.mjs` senza estrazione su disco.
- `app/server.mjs`: server HTTP locale che serve i file del gioco e i modelli STL in `Modelli/`, leggendo al volo le voci degli ZIP e campionando i mesh più pesanti.
- `app/electron/`: entrypoint desktop Electron (`main.cjs`, `preload.cjs`).
- `app/index.html`, `app/style.css`, `app/app.js`: menu iniziale, interfaccia dark-fantasy e controlli interattivi.
- `app/test/`: suite di test (`node --test`).
- `.github/workflows/build-electron.yml`: CI per buildare gli installer desktop (macOS/Windows/Linux).

## Torneo IA e Statistiche
Dal menu iniziale sono disponibili due modalità laboratory per più IA evolutive:

- **🏆 Torneo IA**: 4–16 cervelli con personalità diverse (Aggressivo, Difensivo, Cacciatore, Mistico, Tattico, Veloce, Caotico, più la tua IA Evolutiva) si sfidano a eliminazione diretta o in girone all'italiana, con serie best-of da 1 fino a 1001 partite. Mostra tabellone, campione, classifica, scontri diretti e andamento Elo.
- **📊 Statistiche IA**: round-robin con **numero esatto di partite** (preset 20 / 100 / 250 / 500 / **1000** oppure valore personalizzato fino a 10.000), distribuito in modo bilanciato tra tutte le coppie con terreni e scenari a rotazione. La modalità **Armate per IA** permette di scegliere tra *Rotazione casuale* (ogni IA prova armate diverse dal pool) e *Armata fissa per IA* (ogni cervello conserva la stessa armata per tutta la sessione). Riepilogo di vittorie/sconfitte/pareggi, win rate, rating Elo, PV medi, turni, uccisioni, **scheda «IA & Armate»** con l'elenco di ogni armata usata da ciascuna IA (fazione, formato, partite, vittorie, PV) oltre a una colonna riepilogativa in classifica, matrice scontri diretti, statistiche per fazione/armata/scenario, grafico Elo e confronto prima/seconda metà per misurare l'apprendimento.

Ogni partita è giocata da **due IA che apprendono contemporaneamente** (`src/engine/arena.js` + modalità dual di `learningStep`), con seme riproducibile, avanzamento in diretta, interruzione ed export JSON del report. I cervelli allenati vengono salvati nel browser (`c5_arena_brains_v1`) e possono essere riutilizzati per sessioni successive; se inclusa, la tua IA Evolutiva eredita l'esperienza accumulata.
