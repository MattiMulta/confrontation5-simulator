// Genera assets/models/stl-catalog.json associando le unità del gioco ai modelli STL in Modelli/.
// Esecuzione: node scripts/build-model-catalog.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { UNITS } from '../src/data/units.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODELS_ROOT = path.join(ROOT, 'Modelli');
const OUT = path.join(ROOT, 'assets', 'models', 'stl-catalog.json');

// Archivio / cartella → fazioni di gioco
const ARCHIVE_FACTIONS = {
  'limbo of acheron': ['Acheron'],
  'kelt sessairs': ['Sessair', 'Druni'],
  'lions of alahan': ['Leoni', 'Grifoni'],
  'cadwallon': ['Cadwallon', 'Grifoni'],
  'cynwall elves': ['Cynwall'],
  'daikinee elves': ['Daikinee'],
  'dwarves of mid-nor': ['MidNor'],
  'dwarves of tir-na-bor': ['Tir-Na-Bor'],
  'elementals familiars': ['Elementali', 'Concordato'],
  'ophidians': ['Ofidiani'],
  'thallion rider': ['Leoni', 'Concordato'],
  'acheron': ['Acheron'],
  'cadwallon custom': ['Cadwallon'],
  'concordato dell aquila': ['Concordato'],
  'druni': ['Druni', 'Sessair'],
  'grifoni': ['Grifoni', 'Cadwallon'],
  'leoni': ['Leoni'],
  'mid-nor': ['MidNor'],
  'tir-na-bor': ['Tir-Na-Bor'],
  'da sistemare': ['Cadwallon', 'Grifoni', 'Ofidiani', 'Sessair'],
  'basi': [],
};

// Ruoli / concetti IT → EN
const ROLES = {
  arciere: ['archer', 'hunter'], arcieri: ['archer'],
  balestriere: ['crossbowman'], spingardiere: ['blunderbuss'], fuciliere: ['blunderbuss', 'crossbowman'],
  bombardiere: ['bombardier'], cannoniere: ['cannon'], servente: ['servant'],
  guerriero: ['warrior', 'fighter', 'soldier'], guerriera: ['warrior'], soldato: ['warrior', 'soldier'],
  veterano: ['veteran'], miliziano: ['militia'], coscritto: ['conscript'], legionario: ['legionary'],
  cavaliere: ['knight', 'rider'], lanciere: ['lancer'], picchiatore: ['spearman', 'halberdier'],
  alabardiere: ['halberdier'], guardia: ['guard'], guardiano: ['guardian'], guardaspalle: ['guardian'],
  sentinella: ['sentry', 'sentinel'], musico: ['musician', 'bard'], bardo: ['bard'],
  portastendardo: ['standard', 'bearer'], portatotem: ['standard', 'bearer'],
  portaicona: ['standard', 'bearer'], portafeticci: ['standard', 'bearer'], stendardiere: ['standard', 'bearer'],
  portatore: ['bearer'], addestratore: ['handler'],
  assassino: ['assassin'], esecutore: ['executioner'], agitatore: ['agitator'],
  ingegnere: ['engineer'], sabotatore: ['saboteur'], artificiere: ['carrache'],
  becchino: ['undertaker'], predatore: ['undertaker', 'prowler'], spaccaingranaggi: ['wrecker'],
  gladiatore: ['gladiator'], maestro: ['master'], fabbro: ['armorer'], armaiolo: ['armorer'],
  mago: ['mage', 'wizard'], sciamano: ['shaman', 'druid'], sciamana: ['shaman', 'druid'],
  druido: ['druid'], oracolo: ['oracle'], incantatore: ['lithomancer', 'mage'],
  sacerdote: ['priest'], prete: ['priest'], diacono: ['deacon'],
  inquisitore: ['inquisitor'], esorcista: ['executioner'], templare: ['templar'], paladino: ['paladin'],
  valkiria: ['valkyrie'], feditore: ['fury'], furia: ['fury'], angelo: ['angel'],
  elementale: ['elemental'], famiglio: ['familiar'], anima: ['source', 'spirit'],
  zombie: ['zombie'], scheletro: ['skeleton'], banshee: ['banshee'], gargoile: ['gargoyle'],
  ghoul: ['ghoul'], spettro: ['spectre'], cerbero: ['cerberus'], centauro: ['centaur'],
  minotauro: ['minotaur'], lupo: ['wolf'], molosso: ['molosser'], orco: ['orc', 'ogre'],
  ogre: ['ogre'], troll: ['troll'], goblin: ['goblin'], nano: ['dwarf'], drago: ['dragon'],
  draconia: ['dragon'], ciclope: ['cyclops'], satiro: ['satyr'], larva: ['larvae'], torre: ['tower'],
  scarabeo: ['scarab'], coleottero: ['scarab'], fuco: ['scarab'], silfide: ['sylph'],
  zefiro: ['zephyr'], aspide: ['asp'], ofidiano: ['ophidian'], apostata: ['apostate'],
  schiavo: ['slave'], clone: ['clone'], automa: ['automa', 'construct'], costrutto: ['construct'],
  golem: ['golem'], leone: ['lion'], leonessa: ['lioness'], falconiere: ['falconer'],
  barbaro: ['barbarian'], gigante: ['giant'], mietitore: ['reaper'], scorticatore: ['skinner'],
  incubo: ['incubus'], perduto: ['reaper'], vagabondo: ['prowler'], razziatore: ['raider'],
  cacciatore: ['hunter', 'prowler'], sentinella2: ['sentry'], battitore: ['beater'],
  spada: ['sword'], ascia: ['axe'], mazza: ['hammer', 'mace'], lancia: ['lance', 'spear'],
  picca: ['spear', 'halberd'], scimitarra: ['sword'], macete: ['axe'], martello: ['hammer'],
  fuoco: ['fire'], acqua: ['water'], aria: ['air'], terra: ['earth'],
  luce: ['light'], tenebre: ['darkness'], ombra: ['shadow'], sangue: ['blood'],
  destriero: ['horse'], cavallo: ['horse'], razorback: ['razorback'], carro: ['chariot'],
  ballista: ['ballista'], balestra: ['crossbow'], cannone: ['cannon'],
  spettro2: ['spectre'], anima2: ['soul'], pellegrino: ['pilgrim'],
};

// Nomi propri / soprannomi IT → radice inglese nei file STL
const PROPER = {
  chagall: 'chagall', melmoth: 'elmoth', alderan: 'alderan', llyr: 'lyr',
  sephiroth: 'sephiroth', azael: 'azael', lonua: 'lo nua', janos: 'janos',
  corifeo: 'coryphaeus', gorgone: 'gorgon', sophet: 'sophet', drahas: 'drahas',
  ehjin: 'ehjin', kain: 'kain', quaestor: 'quaestor', asura: 'asura',
  scathar: 'scathar', baal: 'baal', kelen: 'kelen', fianna: 'fianna',
  ogmios: 'ogmios', cron: 'cron', tanath: 'tanath', hogarth: 'hogarth',
  hogart: 'hogarth', gwenlaen: 'gwynlaen', virae: 'virae', sinshera: 'sinshera',
  orhain: 'orhain', enoch: 'enoch', malek: 'malek', bragh: 'bragh',
  vladar: 'vladar', nurbald: 'nurbald', arlecchino: 'harlequin', lyiet: 'lyet',
  izhar: 'izhar', morzath: 'morzath', kassalis: 'kassalis', sylarenn: 'sylarenn',
  arakan: 'arakan', cyanhur: 'khaurik', gorsna: 'gorsna', khaurik: 'khaurik',
  grilletto: 'trigger', isabeau: 'isabeau', syth: 'syth', ruyar: 'ruyer',
  ormer: 'ormer', spaventapasseri: 'scarecrow', albert: 'albert',
  kaeliss: 'kaeliss', lykai: 'lykai', agyar: 'kael', saphyr: 'kaeliss',
  carrache: 'carrache', iraem: 'iraem', sidiamie: 'sidiamie', orfanella: 'orphan',
  pallida: 'orphan', folletto: 'pixie', buffone: 'jester',
  alahel: 'alahel', aldenys: 'aldenyss', danil: 'danil', dragan: 'dragan',
  sardar: 'tillius', migail: 'migail', meliador: 'meliador', mirvilis: 'mirvilis',
  misan: 'misan', valdenar: 'valdenar', pythia: 'pythia',
  leonessa: 'red lioness', galhyan: 'galhyan', maelyn: 'maelyn', soim: 'soim',
  syd: 'syd', lens: 'lens', mendekenn: 'mendkenn', selsym: 'selsym',
  akhamial: 'akhamial', khidarym: 'khidarym', asadar: 'asadar', varsym: 'varsym',
  echahim: 'ecahim', nova: 'nova', pulsar: 'pulsar', sincronimo: 'synchronime',
  irul: 'irul', numae: 'numae', kurujai: 'kurujai', onental: 'onental',
  ehryl: 'ehryl', maneos: 'maneos', shaenre: 'shaenrae', meari: 'meari',
  mandigorn: 'mandigorn', akaranseth: 'akaranseth', azahir: 'azahir',
  kanizhar: 'kanizhar', yhkaras: 'yh karas', yhibenseth: 'yh ibenseth',
  ezalyth: 'ezalyth', mahal: 'mahal', neran: 'neran', ysilthan: 'ysilthan',
  kelzaral: 'kelzaral', akkadhalet: 'akkhadalet', nilrakh: 'nilrakh',
  vanghgor: 'yh khtan', pilzenbhir: 'pilzenbhir', brognir: 'brognir',
  nerak: 'nerak', pilgrim: 'pilgrim', lorarkhon: 'lor arkhon',
  aegher: 'aeger', aeger: 'aeger', kahinir: 'kahinir', tankair: 'tan kairn',
  fulgur: 'fulgor', kael: 'kael', hirhkarn: 'hirh karn', baltorg: 'bal torg',
  fengar: 'fenggar', fenggar: 'fenggar', khor: 'khor', lothan: 'lothan',
  mirane: 'mirane', thermo: 'thermo', gylfa: 'figlio di gylfa', uren: 'uren',
  vegdrasil: 'vegdrasil', ayane: 'ayane', bregan: 'bregan', sereum: 'serum',
  sygma: 'sygma', vortiran: 'vortiran', psy: 'psiche',
  'lupo nero': 'black wolf', 'uomo nero': 'black paladin', 'leonessa rossa': 'red lioness',
  bardo: 'bard', celeas: 'mundi', arconte: 'arconte',
};

// Override curati (sottostringa del nome unità → file esatto nel catalogo)
const OVERRIDES = [
  [/lo.nua/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/Lo_Nua.stl'],
  [/llyr/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/Skeleton_Warrior_1.stl'],
  [/lanciere scheletro/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/Skeleton_Spearman_1.stl'],
  [/marionetta d.ossa/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/Morbid_Puppet_1.stl'],
  [/guerriero zombie con spada/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/Zombie_in_Armor_1.stl'],
  [/guerriero zombie con lancia/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/Zombie_in_Armor_2.stl'],
  [/ghoul d.acheron/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/Ghoul_1.stl'],
  [/zombie cerberide/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/Dislocated_Zombie_1.stl'],
  [/sophet drahas/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/Sophet_Drahas_Throne.stl'],
  [/il boia/i, 'CADWALLON.ZIP!CADWALLON/Executioner.stl'],
  [/sylarenn/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Sylarenn.stl'],
  [/tessitrice della sofferenza/i, 'CADWALLON.ZIP!CADWALLON/Souffre-Toille.stl'],
  [/ballista del Leone/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Ballista.stl'],
  [/colubrina del grifone/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Ballista.stl'],
  [/bombarda del grifone/i, 'DWARVES OF TIR-NA-BOR.ZIP!DWARVES OF TIR-NA-BOR/Bombardier_1.stl'],
  [/lanciere d.alahan/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Lancer_1.stl'],
  [/guardia d.alahan con spada/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Swordsman_1.stl'],
  [/guardia d.alahan con mazza/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Royal_Guard_1.stl'],
  [/guardia d.alahan con picca/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Royal_Guard_2.stl'],
  [/musico d.alahan/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Bard_1.stl'],
  [/porta stendardo d.alahan/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Royal_Standard_Bearer.stl'],
  [/porta stendardo del leone/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Urland_Standard_Bearer.stl'],
  [/valkiria d.alahan/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Valkyrie_1.stl'],
  [/feditore d.alahan/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Falconer_1.stl'],
  [/paladino d.alahan/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Paladin_1.stl'],
  [/paladino di doriman/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Paladin_2.stl'],
  [/guardia reale/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Royal_Guard_3.stl'],
  [/cavaliere d.alahan su destriero/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Lion_Knight_1.stl'],
  [/cavaliere errante/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Lion_Knight_2.stl'],
  [/maestro di spada/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Swordsman_2.stl'],
  [/veterano di kaiber/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Royal_Guard_4.stl'],
  [/vendicatore d.alahan/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Valkyrie_2.stl'],
  [/bardo d.alahan/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Bard_2.stl'],
  [/selsym cynwall/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Selsym_Kestral_1.stl'],
  [/musico selsym/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Selsym_Kestral_2b.stl'],
  [/veterano selsym/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Selsym_Kestral_3.stl'],
  [/porta stendardo selsym/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Selsym_Kestral_2.stl'],
  [/cacciatrici di azzurro/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Azure_hunter_1.stl'],
  [/sparsieri cynwall|sparvieri cynwall/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Azure_hunter_2.stl'],
  [/drago delle vette|drago minore cynwall/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Dragon_body.stl'],
  [/guerriero equanime/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Equanimous_warrior_1.stl'],
  [/guerrieri della verit/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Equanimous_warrior_2.stl'],
  [/quasar cynwall/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Nova_1.stl'],
  [/nova cynwall/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Nova_2.stl'],
  [/sylann, campione khidarym|khidarym cynwall/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Khidarym_1.stl'],
  [/assassino varsym/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Varsym_1.stl'],
  [/varsym cynwall/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Varsym_2.stl'],
  [/sincronimo cynwall/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Synchronime.stl'],
  [/maelyn/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Maelyn_with_wings.stl'],
  [/galhyan/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Galhyan_with_sword.stl'],
  [/soim/i, 'CYNWALL ELVES.ZIP!CYNWALL ELVES/Soim.stl'],
  [/irul/i, 'DAIKINEE ELVES.ZIP!DAIKINEE ELVES/Irul.stl'],
  [/onental/i, 'DAIKINEE ELVES.ZIP!DAIKINEE ELVES/Onental.stl'],
  [/ehryl/i, 'DAIKINEE ELVES.ZIP!DAIKINEE ELVES/Ehryl.stl'],
  [/guerriero daikinee/i, 'DAIKINEE ELVES.ZIP!DAIKINEE ELVES/Daikinee_Guardian_2.stl'],
  [/arciere veteran|arciere daikinee/i, 'DAIKINEE ELVES.ZIP!DAIKINEE ELVES/Daikinee_archer_2.stl'],
  [/silfide/i, 'DAIKINEE ELVES.ZIP!DAIKINEE ELVES/Sylph_1.stl'],
  [/zefiro/i, 'DAIKINEE ELVES.ZIP!DAIKINEE ELVES/Zephyr_1.stl'],
  [/fuco daikinee|coleottero|esploratore daikinee/i, 'DAIKINEE ELVES.ZIP!DAIKINEE ELVES/Scarab.stl'],
  [/guerriero mandigorn/i, 'DAIKINEE ELVES.ZIP!DAIKINEE ELVES/Mandigorn.stl'],
  [/cavalieri su cervo volante/i, 'DAIKINEE ELVES.ZIP!DAIKINEE ELVES/Scarab.stl'],
  [/solana|guerriera dei sogni|prescelta di earth/i, 'DAIKINEE ELVES.ZIP!DAIKINEE ELVES/Dream_Warrior.stl'],
  [/kishdan/i, 'DAIKINEE ELVES.ZIP!DAIKINEE ELVES/Sylph_2.stl'],
  [/elementale del fuoco|elementale dell.acqua|elementale dell.aria|elementale della terra|elementale della luce|elementale delle tenebre/i,
    (u) => `ELEMENTALS & FAMILIARS.ZIP!ELEMENTALS & FAMILIARS/${{
      fuoco: 'Fire_Elemental', acqua: 'Water_Elemental', aria: 'Air_Elemental',
      terra: 'Earth_Elemental', luce: 'Light_Elemental', tenebre: 'Elemental_of_Darkness',
    }[u.name.toLowerCase().match(/fuoco|acqua|aria|terra|luce|tenebre/)[0]]}.stl`],
  [/famiglio del (fuoco|acqua|aria|terra|luce|tenebre)/i,
    (u) => `ELEMENTALS & FAMILIARS.ZIP!ELEMENTALS & FAMILIARS/Familiar_of_${
      { fuoco: 'Fire', acqua: 'Water', aria: 'Air', terra: 'Earth', luce: 'Light', tenebre: 'Darkness' }[
        u.name.toLowerCase().match(/fuoco|acqua|aria|terra|luce|tenebre/)[0]]}_1.stl`],
  [/anima silvestre/i, 'ELEMENTALS & FAMILIARS.ZIP!ELEMENTALS & FAMILIARS/Source_of_Earth.stl'],
  [/liocorno/i, 'ELEMENTALS & FAMILIARS.ZIP!ELEMENTALS & FAMILIARS/Unicorn.stl'],
  [/emissario della luce/i, 'ELEMENTALS & FAMILIARS.ZIP!ELEMENTALS & FAMILIARS/Emissary_of_Light.stl'],
  [/succube/i, 'DWARVES OF MID-NOR.ZIP!DWARVES OF MID-NOR/Incubus_1.stl'],
  [/sfavillanti/i, 'ELEMENTALS & FAMILIARS.ZIP!ELEMENTALS & FAMILIARS/Angel_of_Light_1.stl'],
  [/baal il conquistatore/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/Baal_1st_Incarnation.stl'],
  [/kelen/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/Kelen_the_13th_Voice.stl'],
  [/enoch/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/Enoch.stl'],
  [/fianna incantata|fianna keltois/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/Fianna_1.stl'],
  [/figlio d.ogmios/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/Son_of_Ogmios_1.stl'],
  [/cron l.indomito/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/Cron.stl'],
  [/gorge|gorgone/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/The_Gorgon.stl'],
  [/ariel|koren l.eletto/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/Kelt_Druid_1.stl'],
  [/musico sessair/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/Kelt_Musician.stl'],
  [/porta stendardo sessair/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/Kelt_Standard_Bearer.stl'],
  [/arciere sessair|arciere keltois/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/Kelt_archer_1.stl'],
  [/guerriero sessair|guerriero keltois/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/Kelt_Warrior_1-1.stl'],
  [/guerriero furioso/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/Fury_Warrior_1.stl'],
  [/veterano sessair/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/Kelt_Warrior_2-2.stl'],
  [/musico keltois/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/Kelt_Musician.stl'],
  [/stendardo keltois/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/Kelt_Standard_Bearer.stl'],
  [/cacciatore keltois|cacciatore cornuto/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/BAEL01 Kelt_Hunter_1.stl'],
  [/centauro keltois|centauro sessair/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/BACV03A Kelt_Centaur_1.stl'],
  [/arciere centauro/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/BACV02A Kelt_Centaur_2.stl'],
  [/sciamana keltois/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/Kelt_Shaman.stl'],
  [/gigante barbaro/i, 'KELT SESSAIRS.ZIP!KELT SESSAIRS/BASP02A Giant_Barbarian_1.stl'],
  [/yh.vangghor/i, 'Custom/Mid-Nor/Yh-Khtan.zip!Yh-Kthan.stl'],
  [/ayane/i, 'OPHIDIANS.ZIP!OPHIDIANS/Ayane.stl'],
  [/s.erum/i, 'OPHIDIANS.ZIP!OPHIDIANS/SErum.stl'],
  [/s.ygma/i, 'OPHIDIANS.ZIP!OPHIDIANS/SYgma.stl'],
  [/bregan/i, 'OPHIDIANS.ZIP!OPHIDIANS/Bregan.stl'],
  [/aspide ofidiano|infiltrato aspide/i, 'OPHIDIANS.ZIP!OPHIDIANS/Asp_1.stl'],
  [/fuciliere ofidiano|corrotto dalla luce/i, 'OPHIDIANS.ZIP!OPHIDIANS/Ophidian_Slave_Spear_2.stl'],
  [/apostata/i, 'OPHIDIANS.ZIP!OPHIDIANS/Apostate_1.stl'],
  [/sih/i, 'OPHIDIANS.ZIP!OPHIDIANS/Ophidian_Syhe_1.stl'],
  [/draconia|costrittore/i, 'OPHIDIANS.ZIP!OPHIDIANS/Ophidian_Warrior_2.stl'],
  [/discepolo di enskem|prete del lazarium|convertito di vortiris|decaduto/i, 'OPHIDIANS.ZIP!OPHIDIANS/Ophidian_Vortiran.stl'],
  [/organista di mid.nor/i, 'DWARVES OF MID-NOR.ZIP!DWARVES OF MID-NOR/Musician_Of_The_Abyss.stl'],
  [/sputa.fuoco di mid.nor/i, 'DWARVES OF MID-NOR.ZIP!DWARVES OF MID-NOR/Fire_Spitter_1.stl'],
  [/guerriero di mid.nor|guerriero delle gole/i, 'DWARVES OF MID-NOR.ZIP!DWARVES OF MID-NOR/WarriorOfTheChasm_1_Sword.stl'],
  [/veterano delle gole/i, 'DWARVES OF MID-NOR.ZIP!DWARVES OF MID-NOR/WarriorOfTheChasm_2_Axe.stl'],
  [/vagabondo degli abissi/i, 'DWARVES OF MID-NOR.ZIP!DWARVES OF MID-NOR/Mid_Nor_Prowler_1.stl'],
  [/porta.feticci|porta.stendardo delle gole|portatore di flagello/i, 'DWARVES OF MID-NOR.ZIP!DWARVES OF MID-NOR/Abyss_Standard_Bearer.stl'],
  [/guardia.forgia/i, 'DWARVES OF TIR-NA-BOR.ZIP!DWARVES OF TIR-NA-BOR/Forge_Guardian_1.stl'],
  [/musico nano|musico delle pianure/i, 'DWARVES OF TIR-NA-BOR.ZIP!DWARVES OF TIR-NA-BOR/Khor_Musician_on_Razorback.stl'],
  [/portastendardo nano|portastendardo delle pianure/i, 'DWARVES OF TIR-NA-BOR.ZIP!DWARVES OF TIR-NA-BOR/Khor_Standard_Bearer_on_Razorback.stl'],
  [/bougre su razorback/i, 'DWARVES OF TIR-NA-BOR.ZIP!DWARVES OF TIR-NA-BOR/Young_dwarf_on_Razorback_1.stl'],
  [/bougre con picca/i, 'DWARVES OF TIR-NA-BOR.ZIP!DWARVES OF TIR-NA-BOR/Knight_of_Uren_1_lance.stl'],
  [/soldato delle pianure con spada/i, 'DWARVES OF TIR-NA-BOR.ZIP!DWARVES OF TIR-NA-BOR/Khor_1.stl'],
  [/bhor.hok/i, 'DWARVES OF TIR-NA-BOR.ZIP!DWARVES OF TIR-NA-BOR/Provost_of_Uren.stl'],
  [/termo.guerriero/i, 'DWARVES OF TIR-NA-BOR.ZIP!DWARVES OF TIR-NA-BOR/Thermo_Warrior_1.stl'],
  [/termo.prete/i, 'Custom/Tir-Na-Bor/ThermoPrete.zip!Thermo_prete.stl'],
  [/figlio d.uren/i, 'DWARVES OF TIR-NA-BOR.ZIP!DWARVES OF TIR-NA-BOR/Urens_Son.stl'],
  [/guerriero khor/i, 'Custom/Tir-Na-Bor/Guerriere_Khor.zip!Khor_1.stl'],
  [/coscritto del grifone/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Swordsman_3.stl'],
  [/veterano delle crociate/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Paladin_3.stl'],
  [/musico del grifone|musico coscritto/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Bard_1.stl'],
  [/lanciere del grifone/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Lancer_2.stl'],
  [/fuciliere del grifone|fuciliere veteran/i, 'DWARVES OF TIR-NA-BOR.ZIP!DWARVES OF TIR-NA-BOR/Blunderbuss_1.stl'],
  [/servente del cannone del grifone/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Ballista_Servant_1.stl'],
  [/ufficiale artigliere/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Ballista_Servant_2.stl'],
  [/porta stendardo templare/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Urland_Standard_Bearer.stl'],
  [/porta icona del grifone|porta stendardo coscritto/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Royal_Standard_Bearer.stl'],
  [/esorcista del grifone/i, 'CADWALLON.ZIP!CADWALLON/Executioner.stl'],
  [/artificiere del grifone/i, 'CADWALLON.ZIP!CADWALLON/CDCH04A Carrache.stl'],
  [/zombie d.acheron(?! guerriero)/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/Zombie_of_Acheron_1.stl'],
  [/scheletro in armatura/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/Skeleton_in_Armour_1.stl'],
  [/angelo maligno/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/Morbid_Angel_1.stl'],
  [/zombie in armatura/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/Zombie_in_Armor_1.stl'],
  [/emissario d.acheron/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/Emissary_of_Acheron.stl'],
  [/paladino nero/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/Black_Paladin_1.stl'],
  [/nano degenerato/i, 'LIMBO OF ACHERON.ZIP!LIMBO OF ACHERON/Dwarf_Zombie_1.stl'],
  [/arakan il giustiziere/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Arakan_the_Just.stl'],
  [/arakan il duellista/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Arakan_the_Duelist.stl'],
  [/satiro demoniaco/i, 'DWARVES OF MID-NOR.ZIP!DWARVES OF MID-NOR/Demonic_Satyr_1.stl'],
  [/guerriero scarabeo/i, 'DAIKINEE ELVES.ZIP!DAIKINEE ELVES/Scarab.stl'],
  [/arciere d.alahan/i, 'LIONS OF ALAHAN.ZIP!LIONS OF ALAHAN/Alahan_archer_1.stl'],
  [/celeas mundi/i, 'Custom/Grifoni/mundi.stl'],
  [/karnagh/i, 'Custom/Druni/karnagh base 1.stl'],
];

const PARTS_RE = /(^|_)(body|heads?|shield|shaft|wheel|wings?|horse|bit|parts?|weapon|legs|torso|helm_piece|shoulder|pads|puppet|backpiece|bobs?|no_|mini|vpc|balls|stones|scales|crown|with_mask|without)/i;
// Pezzi che sono componenti, non figure intere
const EXCLUDE_RE = /(chariot_(body|shaft|wheel)|dragon_(body|left_wing|right_wing)|mountain_giant_(helm|legs|torso)|flesh_golem|chest_piece|sack_of_stones|^balls$|^giant_shield$|^giant_sword$|^weapon_|^head_|^paladin_heads$|^lancer_shield$|^swordsman_shield$|^khor_on_razorback_shield$|^sophet_drahas_body$|^iraem_weapon_bearer$|^syth_weapon_bearer$|^vladar_weapon_bearer$|^morbid_angel_\d_wings$|^maelyn_no_wings$|^galhyan_no_sword$|^pythia_without_cape$|^cyclops_of_mid.nor_puppet$|^master_of_puppets_1_puppet$|^fire_spitter_\d_puppets$)/i;

const norm = s => String(s || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();
const normCompact = s => norm(s).replace(/ /g, '');
const STOP = new Set('il la lo l i gli le di del della dei delle da dal e ed a al ai con in su per un una uno che o e il tredicesima voce dei senza con sul sulla nel nella'.split(' '));
const GENERIC = new Set(['stl', 'glb', 'zip', 'complete', 'bit', 'bits', 'parts', 'part', 'with', 'without', 'no', 'standard', 'vpc', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'a', 'b']);

function factionsOfParts(parts, rel) {
  const raw = parts[1] === 'Custom' ? parts[2] : parts[1];
  const archive = norm((raw || '').split('!')[0]).replace(/\bzip\b/g, '').trim();
  const key = parts[1] === 'Custom' ? `${archive} custom` : archive;
  if (ARCHIVE_FACTIONS[key]) return ARCHIVE_FACTIONS[key];
  if (ARCHIVE_FACTIONS[archive]) return ARCHIVE_FACTIONS[archive];
  if (/acheron/i.test(rel)) return ['Acheron'];
  if (/cadwallon/i.test(rel)) return ['Cadwallon', 'Grifoni'];
  if (/tir.na.bor/i.test(rel)) return ['Tir-Na-Bor'];
  if (/mid.nor/i.test(rel)) return ['MidNor'];
  return [];
}

function expandRoles(text) {
  const base = norm(text).split(' ').filter(t => t && !GENERIC.has(t) && !STOP.has(t));
  const out = new Set();
  for (const t of base) {
    for (const [it, ens] of Object.entries(ROLES)) {
      if (t === it) for (const e of ens) out.add(e);
    }
  }
  return [...out];
}

// Parole che compaiono nei nomi ma non sono nomi propri distintivi (fazioni, sottogruppi, luoghi)
const NON_PROPER = new Set('acheron cadwallon alahan mid nor tir na bor sessair cynwall daikinee ofidiano ofidiani grifone grifoni leone leoni goblin wolfen orco orchi nano nani druni faathi architetti usurai cartomanti nocchieri ladri orefici milizia confraternita ephorat dominante urlante devoti tempio inquisizione hod uraken pirati battitori scaith dun www'.split(' '));

function unitAnalysis(u) {
  const combined = `${u.name} ${u.id.split('_').slice(1).join(' ')}`;
  const n = norm(combined);
  const proper = new Set();
  for (const [it, en] of Object.entries(PROPER)) {
    if (n.includes(norm(it))) for (const tok of norm(en).split(' ')) if (tok.length >= 3) proper.add(tok);
  }
  // Nomi propri evidenti dal nome originale (parole capitalizzate non ruolo)
  for (const w of u.name.split(/[^A-Za-zÀ-ÿ0-9]+/)) {
    const lw = norm(w);
    if (lw.length >= 4 && !STOP.has(lw) && !NON_PROPER.has(lw) && !Object.keys(ROLES).includes(lw)) proper.add(lw);
  }
  for (const p of [...proper]) if (NON_PROPER.has(p)) proper.delete(p);
  return {
    proper: [...proper],
    roles: expandRoles(combined),
    compact: normCompact(u.name),
  };
}

function modelAnalysis(label) {
  const toks = norm(label).split(' ').filter(t => t.length > 1 && !GENERIC.has(t));
  return { toks, set: new Set(toks), compact: normCompact(label) };
}

function similarity(a, b) {
  if (a === b) return 1;
  const m = Math.min(a.length, b.length);
  if (m < 5) return 0;
  if (a.startsWith(b.slice(0, m)) || b.startsWith(a.slice(0, m))) return 0.85;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return Math.max(0, 1 - prev[b.length] / Math.max(a.length, b.length));
}

function score(ua, ma, u, m) {
  if (EXCLUDE_RE.test(m.label)) return 0;
  let s = 0;
  let properHits = 0;
  for (const t of ua.proper) {
    if (ma.set.has(t)) { s += 24; properHits++; }
    else if (ma.compact.includes(t) && t.length >= 4) { s += 18; properHits++; }
    else {
      let best = 0;
      for (const mt of ma.toks) if (mt.length >= 5) best = Math.max(best, similarity(t, mt));
      if (best >= 0.82) { s += 14; properHits++; }
    }
  }
  // Se l'unità ha nomi propri e nessuno corrisponde, penalizza fortemente
  if (ua.proper.length && !properHits) s -= 16;

  let roleHits = 0;
  for (const t of ua.roles) {
    if (ma.set.has(t)) { s += 9; roleHits++; }
  }
  if (ua.roles.length && !roleHits) s -= 6;

  if (ua.compact.length >= 7 && ma.compact.includes(ua.compact)) s += 18;
  if (m.factions.includes(u.faction)) s += 10;
  else s -= 6;
  if (PARTS_RE.test(m.label)) s -= 22;
  return s;
}

// --- Enumerazione modelli (file sciolti + voci degli ZIP) ---
const zipJson = execFileSync('python3', ['-c', `
import os, zipfile, json
root = 'Modelli'
out = []
for dp, dn, fn in os.walk(root):
    for f in fn:
        if f.lower().endswith('.zip'):
            p = os.path.join(dp, f)
            try:
                with zipfile.ZipFile(p) as z:
                    for i in z.infolist():
                        if i.filename.lower().endswith('.stl'):
                            out.append([p.replace(os.sep, '/'), i.filename, i.file_size])
            except Exception as e:
                print('WARN', p, e)
print(json.dumps(out))
`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });

const models = [];
for (const [zip, entry, size] of JSON.parse(zipJson)) {
  const rel = `${zip}!${entry}`.replace(/^Modelli\//, '');
  if (rel.includes('Bases for Confrontation')) continue;
  models.push({
    label: path.basename(entry, '.stl'), file: rel,
    factions: factionsOfParts(rel.split('/'), rel), size,
  });
}
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (!e.name.toLowerCase().endsWith('.stl')) continue;
    const rel = path.relative(MODELS_ROOT, p).split(path.sep).join('/');
    models.push({
      label: path.basename(e.name, '.stl'), file: rel,
      factions: factionsOfParts(rel.split('/'), rel), size: fs.statSync(p).size,
    });
  }
}
walk(MODELS_ROOT);
const byFile = new Map(models.map(m => [m.file, m]));
for (const m of models) Object.assign(m, modelAnalysis(m.label));

// --- Assegnazione ---
const MIN_SCORE = 19;
const units = {};
const overrideHits = [];
for (const u of UNITS) {
  const ua = unitAnalysis(u);
  // 1. Override curati
  let chosen = null;
  for (const [re, target] of OVERRIDES) {
    if (re.test(u.name)) {
      const file = typeof target === 'function' ? target(u) : target;
      const m = byFile.get(file) || models.find(x => x.file.endsWith('/' + file) || x.label + '.stl' === file.split('!').pop());
      if (m) {
        chosen = { m, score: 99 };
        overrideHits.push(`${u.name} → ${m.file}`);
        break;
      }
    }
  }
  // 2. Miglior punteggio automatico
  if (!chosen) {
    let best = null, bestS = 0;
    const top = [];
    for (const m of models) {
      const s = score(ua, m, u, m);
      if (s > bestS) { bestS = s; best = m; }
      top.push([s, m.label]);
    }
    if (process.env.DEBUG_UNIT && u.name.toLowerCase().includes(process.env.DEBUG_UNIT.toLowerCase())) {
      console.log('DEBUG', u.name, u.faction, 'ua=', ua, 'top=', top.sort((a, b) => b[0] - a[0]).slice(0, 8));
    }
    if (best && bestS >= MIN_SCORE) chosen = { m: best, score: bestS };
  }
  if (chosen) units[u.id] = { file: chosen.m.file, label: chosen.m.label, score: chosen.score };
}

// Distribuisce varianti (_1, _2, _3) tra unità che condividono la stessa famiglia
const variantGroups = new Map();
for (const u of UNITS) {
  const hit = units[u.id];
  if (!hit || hit.score >= 99) continue;
  const fam = hit.label.replace(/[_-]?\d+[a-z]?$/i, '');
  const variants = models.filter(m => m.factions.includes(u.faction) &&
    m.label.replace(/[_-]?\d+[a-z]?$/i, '') === fam).map(m => m.file).sort();
  if (variants.length < 2) continue;
  const key = `${u.faction}|${fam}`;
  if (!variantGroups.has(key)) variantGroups.set(key, { variants, ids: [] });
  variantGroups.get(key).ids.push(u.id);
}
for (const { variants, ids } of variantGroups.values()) {
  ids.forEach((id, i) => { units[id].file = variants[i % variants.length]; });
}

const covered = UNITS.filter(u => units[u.id]).length;
const byFaction = {};
for (const u of UNITS) {
  const k = u.faction;
  byFaction[k] ||= { total: 0, matched: 0 };
  byFaction[k].total++;
  if (units[u.id]) byFaction[k].matched++;
}

// Fallback per fazione (modello più usato dalla fazione)
const facCount = {};
for (const u of UNITS) {
  const f = units[u.id]?.file;
  if (f) facCount[f] = (facCount[f] || 0) + 1;
}
const factions = {};
for (const fac of Object.keys(byFaction)) {
  const own = UNITS.filter(u => u.faction === fac && units[u.id]);
  if (own.length) {
    const candidates = Object.entries(facCount)
      .filter(([f]) => byFile.get(f).factions.includes(fac) && !PARTS_RE.test(byFile.get(f).label) && !EXCLUDE_RE.test(byFile.get(f).label));
    const inf = candidates.filter(([f]) => /\b(warrior|soldier|guard|swordsman|kelt_warrior|khor|assassin)\b/i.test(byFile.get(f).label));
    const bestFile = (inf.length ? inf : candidates).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (bestFile) factions[fac] = bestFile;
  }
}
const ARCH_KEYWORDS = {
  Fanteria: ['warrior', 'soldier', 'fighter', 'guard'],
  Tiratore: ['archer', 'crossbowman', 'blunderbuss', 'hunter'],
  Cavalleria: ['knight', 'rider', 'razorback', 'horse', 'centaur'],
  Mago: ['mage', 'druid', 'priest', 'shaman', 'lithomancer', 'oracle'],
  Creatura: ['minotaur', 'golem', 'gargoyle', 'wolf', 'scarab', 'centaur', 'troll'],
  'Creatura Grande': ['dragon', 'giant', 'tower', 'colossus', 'cerberus'],
  Fedele: ['angel', 'fury', 'valkyrie', 'paladin'],
};
const archetypes = {};
for (const [arch, words] of Object.entries(ARCH_KEYWORDS)) {
  const hit = models.find(m => words.some(w => m.set.has(w)) && !PARTS_RE.test(m.label) && !EXCLUDE_RE.test(m.label));
  if (hit) archetypes[arch] = hit.file;
}
// Fallback per fazione + archetipo: modello tematico dell'archivio della fazione
const fallbacks = {};
for (const fac of Object.keys(byFaction)) {
  const own = models.filter(m => m.factions.includes(fac) && !PARTS_RE.test(m.label) && !EXCLUDE_RE.test(m.label));
  if (!own.length) continue;
  fallbacks[fac] = {};
  for (const [arch, words] of Object.entries(ARCH_KEYWORDS)) {
    const hit = own.find(m => words.some(w => m.set.has(w)));
    if (hit) fallbacks[fac][arch] = hit.file;
  }
}

const catalog = {
  version: 1,
  source: 'Modelli/',
  note: 'Catalogo generato da scripts/build-model-catalog.mjs. I percorsi sono relativi a Modelli/; "!" indica una voce dentro uno ZIP.',
  stlOptions: { upAxis: 'Z', maxTriangles: 150000, targetHeightsCm: { Piccola: 3.0, Media: 3.8, Grande: 5.6, 'Molto Grande': 7.8 } },
  models: models.map(m => ({ file: m.file, label: m.label, factions: m.factions })),
  units,
  factions,
  fallbacks,
  archetypes,
  stats: { models: models.length, units: UNITS.length, matched: covered, byFaction },
};
fs.writeFileSync(OUT, JSON.stringify(catalog, null, 2) + '\n');
console.log(`Catalogo scritto: ${OUT}`);
console.log(`Modelli: ${models.length} | Unità: ${UNITS.length} | Associate: ${covered} (${Math.round(covered / UNITS.length * 100)}%) | Override: ${overrideHits.length}`);
for (const [f, c] of Object.entries(byFaction)) console.log(`  ${f.padEnd(14)} ${String(c.matched).padStart(3)}/${c.total}`);
