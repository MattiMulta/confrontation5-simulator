// Armate dimostrative da 200 PA (formato C5: ≥1 Personaggio, modelli ≤100 PA, personaggi 30–100 PA)
export const PRESETS = [
  {
    id: 'wolfen_vs_sessair_200',
    name: 'Wolfen vs Sessair — 200 PA',
    armies: [
      {
        name: 'Wolfen di Vile-Tis',
        faction: 'Wolfen',
        entries: [
          { profileId: 'wolfen_kaeliss_il_silenzioso_urlante', count: 1 },
          { profileId: 'wolfen_syriak_l_intrepido_zeloti', count: 1 },
          { profileId: 'wolfen_pentito_wolfen_devozione', count: 5 },
        ],
      },
      {
        name: 'Clan Sessair',
        faction: 'Sessair',
        entries: [
          { profileId: 'sessair_gwenlaen_l_orgogliosa', count: 1 },
          { profileId: 'sessair_orhain_l_erudito', count: 1 },
          { profileId: 'sessair_centauro_keltois_1', count: 5 },
        ],
      },
    ],
  },
  {
    id: 'cadwallon_vs_goblin_200',
    name: 'Cadwallon vs Goblin — 100 PA',
    armies: [
      {
        name: 'Cadwallon',
        faction: 'Cadwallon',
        entries: [
          { profileId: 'cadwallon_viress_bardo_del_fato', count: 1 },
          { profileId: 'cadwallon_gladiatore_cadwe', count: 1 },
          { profileId: 'cadwallon_feditore_d_alahan', count: 2 },
          { profileId: 'cadwallon_fuciliere_del_grifone', count: 1 },
          { profileId: 'cadwallon_guerriero_zombie_con_spada', count: 1 },
        ],
      },
      {
        name: 'Goblin',
        faction: 'Goblin',
        entries: [
          { profileId: 'goblin_azzot_il_furbo', count: 1 },
          { profileId: 'goblin_kobalt_l_acerbo', count: 1 },
          { profileId: 'goblin_porta_stendardo_goblin', count: 1 },
          { profileId: 'goblin_musico_goblin_con_figli', count: 1 },
          { profileId: 'goblin_ashigaru_goblin_spada_uraken', count: 4 },
        ],
      },
    ],
  },
  {
    id: 'alahan_vs_acheron_100',
    name: 'Leoni vs Acheron (Magia) — 100 PA',
    armies: [
      {
        name: "Leoni d'Alahan",
        faction: 'Leoni',
        entries: [
          { profileId: 'leoni_sardar_il_puro', count: 1, spells: ['Freccia di Mana', 'Guarigione Minore', 'Galvanizzazione Mistica'] },
          { profileId: 'leoni_arciere_d_alahan', count: 3 },
          { profileId: 'leoni_guardia_d_alahan_con_spada', count: 2 },
          { profileId: 'leoni_lanciere_d_alahan', count: 1 },
        ],
      },
      {
        name: "Limbo d'Acheron",
        faction: 'Acheron',
        entries: [
          { profileId: 'acheron_lo_nua', count: 1, spells: ['Freccia di Mana', 'Catene Elementali', 'Galvanizzazione Mistica'] },
          { profileId: 'acheron_lanciere_scheletro', count: 4 },
          { profileId: 'acheron_marionetta_d_ossa_2', count: 3 },
          { profileId: 'acheron_zombie_dislocato_marionetta_d_ossa_1', count: 2 },
        ],
      },
    ],
  },
];
