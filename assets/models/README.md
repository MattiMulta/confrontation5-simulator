# Modelli 3D per Confrontation 5

Inserisci in questa cartella i tuoi file `.glb` o `.gltf` quando li avrai pronti.

## Come funziona il caricamento automatico
Quando il renderer 3D crea una miniatura sul campo cerca nell'ordine:
1. **`units[profile.id]`** in `manifest.json` (es. `"wolfen_kaeliss_il_silenzioso_urlante": { "file": "kaeliss.glb", "scale": 1, "rotationY": 0, "yOffset": 0 }`).
2. **Auto-rilevamento per ID** (opzionale): imposta `"autoProbeById": true` in `manifest.json` per caricare automaticamente `./assets/models/<profile.id>.glb` senza elencare ogni singolo file.
3. **`factions[faction]`** o **`archetypes[tipo]`** in `manifest.json` (per riusare uno stesso modello su più truppe simili).
4. **Fallback procedurale**: finché non c'è un file `.glb`, viene generata una miniatura 3D geometrica sulla basetta regolamentare (`2.5×2.5`, `2.5×5`, `3.75×3.75`, `5×5` cm).

## Scala automatica
Se `autoScaleToBase: true`, ogni `.glb` caricato viene normalizzato automaticamente in base al suo `Box3` per appoggiarsi esattamente sopra la basetta (altezza target per taglia: Piccola `3.0 cm`, Media `3.8 cm`, Grande `5.6 cm`, Molto Grande `7.8 cm`). Puoi sempre correggere con `scale`, `rotationY` (in radianti) e `yOffset` (in cm) nel `manifest.json`.
