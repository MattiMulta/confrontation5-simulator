# Modelli 3D per Confrontation 5

Il renderer 3D usa automaticamente i modelli STL della libreria `Modelli/` per le pedine del gioco.

## Come funziona
1. `stl-catalog.json` associa ogni unità (`id`) a un file STL in `Modelli/` (il simbolo `!` indica una voce dentro uno ZIP), con fallback per fazione + archetipo e per archetipo. È generato da `node scripts/build-model-catalog.mjs`.
2. Avviando con `npm start` (`node server.mjs`), il percorso `/models/<file>` legge l'STL direttamente da `Modelli/` o dallo ZIP, senza estrarre i ~6,6 GB di archivi su disco, e decima tramite *vertex clustering* solo i mesh oltre 150.000 triangoli evitando buchi nella superficie.
3. `src/render3d/stlParser.js` converte l'STL in `BufferGeometry` Three.js; `modelRegistry.js` ruota l'asse Z → Y (i file di stampa 3D sono Z-up), scala automaticamente l'altezza alla taglia regolamentare e appoggia la pedina sulla basetta.
4. Finché il modello non è caricato viene mostrata la figuretta procedurale, usata anche come fallback se un file non è disponibile.

## Override con .glb / .gltf
In `manifest.json` puoi sempre sovrascrivere l'associazione di una singola unità, di una fazione o di un archetipo con un file `.glb`/`.gltf` messo in questa cartella:

```json
{
  "units": {
    "wolfen_kaeliss_il_silenzioso_urlante": { "file": "kaeliss.glb", "scale": 1, "rotationY": 0, "yOffset": 0 }
  },
  "factions": {},
  "archetypes": {}
}
```

Le voci di `manifest.json` hanno sempre priorità sul catalogo STL. Il pulsante **↻ Modelli** nella barra vista 3D ricarica entrambi i file e riporta nel suggerimento il conteggio di STL, GLB e figure procedurali caricate.

## Scala automatica
I modelli STL sono in millimetri e vengono normalizzati in base al `Box3` sull'altezza target per taglia: Piccola `3.0 cm`, Media `3.8 cm`, Grande `5.6 cm`, Molto Grande `7.8 cm`. Con `scale`, `rotationY` e `yOffset` nel manifest puoi correggere singoli modelli.
