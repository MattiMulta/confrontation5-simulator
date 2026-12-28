// Interfaccia per Torneo IA e Statistiche multi-IA
import {
  ARENA_COLORS, PERSONALITIES, createContenders, buildArmyPool,
  runStatistics, runTournament, runSeriesTrial, aggregateStats,
} from '../engine/arena.js';
import { createBrain } from '../engine/learningAi.js';
import { TERRAIN_PRESETS } from '../engine/terrain.js';
import { SCENARIOS } from '../engine/scenarios.js';
import { PRESETS } from '../data/presets.js';
import { importExternalArmyJson } from '../engine/armyBuilder.js';
import { UNITS } from '../data/units.js';

const SAVED_KEY = 'c5_arena_brains_v1';
const clone = o => JSON.parse(JSON.stringify(o));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const fmtMs = ms => ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
const pct = n => `${n.toFixed(1).replace(/\.0$/, '')}%`;

export function initArenaUi({
  el, getLearningBrain, setLearningBrain, saveBrain, stopAuto, refreshStartScreen,
}) {
  let savedBrains = loadSaved();
  let mode = 'tournament';
  let running = false;
  let controller = null;
  let result = null;
  let activeTab = 'tabellone';
  let cfg = {
    contenders: '6',
    tournamentFormat: 'elimination',
    bestOf: '3',
    totalMatches: '100',
    includeLocal: true,
    continueSaved: true,
    formatPA: '200',
    armyMode: 'pool',
    presetsOnly: false,
    terrain: 'rotazione',
    scenario: 'rotazione',
    seed: '',
    seriesPresetA: PRESETS[0].id,
    seriesMatchesPerCell: '6',
    seriesScenarios: ['annientamento', 'obiettivi', 'nexus'],
    seriesOpponents: PRESETS.map((p, i) => ({ id: p.id + '_b', name: p.armies[1].name, army: p.armies[1], on: i < 2 })),
  };

  function loadSaved() {
    try {
      const raw = localStorage.getItem(SAVED_KEY);
      const list = raw ? JSON.parse(raw) : null;
      return Array.isArray(list) && list.length ? list.map(b => createBrain(b)) : null;
    } catch { return null; }
  }
  function persistBrains(brains) {
    savedBrains = brains.map(b => clone(b));
    try { localStorage.setItem(SAVED_KEY, JSON.stringify(savedBrains)); } catch { /* quota */ }
  }
  function clearSaved() {
    savedBrains = null;
    try { localStorage.removeItem(SAVED_KEY); } catch { /* ignore */ }
  }

  function open(nextMode) {
    mode = nextMode === 'statistics' ? 'statistics' : nextMode === 'series' ? 'series' : 'tournament';
    activeTab = mode === 'tournament' ? 'tabellone' : mode === 'series' ? 'matrice' : 'classifica';
    result = null;
    el('startScreen').classList.add('hidden');
    el('gameShell').classList.add('hidden');
    if (el('duelScreen')) el('duelScreen').classList.add('hidden');
    el('arenaScreen').classList.remove('hidden');
    el('arenaTitle').textContent = mode === 'tournament' ? '🏆 Torneo IA'
      : mode === 'series' ? '🧪 Prova in Serie' : '📊 Statistiche IA';
    el('arenaSubtitle').textContent = mode === 'tournament'
      ? 'Più cervelli evolutivi si affrontano per il titolo, imparando a ogni partita.'
      : mode === 'series'
      ? 'Metti alla prova un’armata contro più avversari e scenari ufficiali, ottenendo matrice e statistiche per profilo.'
      : 'Round-robin tra IA che apprendono con armate diverse: vittorie, rating, scontri diretti e andamento.';
    el('arenaProgress').classList.add('hidden');
    renderConfig();
    renderResults();
  }

  function close() {
    if (running) controller?.abort();
    el('arenaScreen').classList.add('hidden');
    el('startScreen').classList.remove('hidden');
    refreshStartScreen();
  }

  function getContenders(seed) {
    const count = Number(cfg.contenders);
    const local = getLearningBrain();
    let pool = null;
    if (cfg.continueSaved && savedBrains?.length) {
      pool = savedBrains.map(b => createBrain(clone(b)));
      if (cfg.includeLocal) {
        const mine = createBrain(clone(local));
        Object.assign(mine, {
          id: 'locale', name: 'La mia IA', icon: '🧠', personality: 'locale', color: '#e5bc63',
        });
        const idx = pool.findIndex(b => b.id === 'locale');
        if (idx >= 0) pool[idx] = mine; else pool.unshift(mine);
      } else {
        pool = pool.filter(b => b.id !== 'locale');
      }
    }
    if (!pool || pool.length < count) {
      return createContenders({ count, includeLocal: cfg.includeLocal, localBrain: local, seed });
    }
    return pool.slice(0, count).map((b, i) => ({
      ...b, color: b.color || ARENA_COLORS[i % ARENA_COLORS.length],
    }));
  }

  const sel = (key, opts, current) => `<select data-cfg="${key}">${opts
    .map(([v, lbl]) => `<option value="${v}" ${String(current) === String(v) ? 'selected' : ''}>${lbl}</option>`)
    .join('')}</select>`;

  function pairEstimate() {
    const pairs = Number(cfg.contenders) * (Number(cfg.contenders) - 1) / 2;
    const total = Math.max(0, Math.floor(Number(cfg.totalMatches) || 0));
    return `${pairs} coppie · circa ${pairs ? (total / pairs).toFixed(1).replace(/\.0$/, '') : 0} partite per coppia`;
  }

  function renderConfig() {
    const box = el('arenaConfig');
    const contenderOpts = [['4', '4 IA'], ['6', '6 IA'], ['8', '8 IA'], ['10', '10 IA'], ['12', '12 IA'], ['16', '16 IA']];
    const terrainOpts = [['rotazione', 'Rotazione casuale'], ...TERRAIN_PRESETS.map(t => [t.id, t.name])];
    const scenarioOpts = [['rotazione', 'Rotazione casuale'], ...SCENARIOS.map(s => [s.id, s.name])];

    if (mode === 'series') {
      const presetOpts = PRESETS.map(p => [p.id, `${p.name} (${p.armies[0].name})`]);
      box.innerHTML = `
        <div class="arena-config-grid">
          <label class="field"><span>Lista da testare (Lato A)</span>${sel('seriesPresetA', presetOpts, cfg.seriesPresetA)}</label>
          <label class="field"><span>Partite per cella</span>
            <input data-cfg="seriesMatchesPerCell" type="number" min="1" max="100" value="${esc(cfg.seriesMatchesPerCell)}" />
          </label>
          <label class="field"><span>Terreno</span>${sel('terrain', terrainOpts, cfg.terrain)}</label>
          <label class="field"><span>Seme (opzionale)</span>
            <input data-cfg="seed" type="number" placeholder="casuale" value="${esc(cfg.seed)}" />
          </label>
        </div>
        <div class="arena-presets-row">
          <span class="arena-legend-title">Scenari:</span>
          ${SCENARIOS.map(s => `<label class="check" style="margin-right:8px;"><input type="checkbox" data-ser-scen="${s.id}" ${cfg.seriesScenarios.includes(s.id) ? 'checked' : ''} /> ${esc(s.name)}</label>`).join('')}
        </div>
        <div class="arena-presets-row">
          <span class="arena-legend-title">Avversari:</span>
          ${cfg.seriesOpponents.map((o, i) => `<label class="check" style="margin-right:8px;"><input type="checkbox" data-ser-opp="${i}" ${o.on ? 'checked' : ''} /> ${esc(o.name)}</label>`).join('')}
          <button type="button" id="serImportBtn" class="secondary">⬆ Aggiungi JSON (Costruttore v275)</button>
        </div>
        <div class="arena-config-actions">
          <button id="arRunBtn" class="primary arena-run">🧪 Avvia Prova in Serie</button>
        </div>
      `;
      for (const inp of box.querySelectorAll('[data-cfg]')) {
        inp.onchange = () => { cfg[inp.dataset.cfg] = inp.value; };
      }
      for (const cb of box.querySelectorAll('[data-ser-scen]')) {
        cb.onchange = () => {
          const id = cb.dataset.serScen;
          if (cb.checked && !cfg.seriesScenarios.includes(id)) cfg.seriesScenarios.push(id);
          else if (!cb.checked) cfg.seriesScenarios = cfg.seriesScenarios.filter(x => x !== id);
        };
      }
      for (const cb of box.querySelectorAll('[data-ser-opp]')) {
        cb.onchange = () => { cfg.seriesOpponents[Number(cb.dataset.serOpp)].on = cb.checked; };
      }
      el('serImportBtn').onclick = () => {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = '.json'; inp.multiple = true;
        inp.onchange = async () => {
          for (const f of [...inp.files]) {
            try {
              const parsed = importExternalArmyJson(JSON.parse(await f.text()), UNITS);
              for (const a of parsed?.armies || []) {
                cfg.seriesOpponents.push({ id: `imp_${Date.now()}_${cfg.seriesOpponents.length}`, name: a.name, army: a, on: true });
              }
            } catch { /* ignore */ }
          }
          renderConfig();
        };
        inp.click();
      };
      el('arRunBtn').onclick = () => startRun();
      return;
    }

    box.innerHTML = `
      <div class="arena-config-grid">
        <label class="field"><span>Partecipanti</span>${sel('contenders', contenderOpts, cfg.contenders)}</label>
        ${mode === 'tournament' ? `
          <label class="field"><span>Formula</span>${sel('tournamentFormat', [
            ['elimination', 'Eliminazione diretta'], ['round-robin', 'Girone all’italiana'],
          ], cfg.tournamentFormat)}</label>
          <label class="field"><span>Serie (best of)</span>${sel('bestOf', [
            ['1', '1 partita'], ['3', '3 partite (2 vittorie)'], ['5', '5 partite (3 vittorie)'],
            ['11', '11 partite (6 vittorie)'], ['51', '51 partite'], ['101', '101 partite'],
            ['501', '501 partite'], ['1001', '1001 partite'],
          ], cfg.bestOf)}</label>
        ` : `
          <label class="field"><span>Partite totali</span>
            <input data-cfg="totalMatches" type="number" min="1" max="10000" step="1" value="${esc(cfg.totalMatches)}" />
          </label>
        `}
        <label class="field"><span>Formato armate</span>${sel('formatPA', [
          ['100', '100 PA'], ['200', '200 PA'], ['400', '400 PA'], ['misto', 'Misto 100/200/400'],
        ], cfg.formatPA)}</label>
        <label class="field"><span>Armate per IA</span>${sel('armyMode', [
          ['pool', 'Rotazione casuale'], ['fixed', 'Armata fissa per IA'],
        ], cfg.armyMode)}</label>
        <label class="field"><span>Terreno</span>${sel('terrain', terrainOpts, cfg.terrain)}</label>
        <label class="field"><span>Scenario</span>${sel('scenario', scenarioOpts, cfg.scenario)}</label>
        <label class="field"><span>Seme (opzionale)</span>
          <input data-cfg="seed" type="number" placeholder="casuale" value="${esc(cfg.seed)}" />
        </label>
      </div>
      <div class="arena-config-actions">
        <label class="check"><input type="checkbox" data-cfg="includeLocal" ${cfg.includeLocal ? 'checked' : ''} /> Includi la mia IA Evolutiva</label>
        ${savedBrains?.length ? `<label class="check"><input type="checkbox" data-cfg="continueSaved" ${cfg.continueSaved ? 'checked' : ''} /> Continua dai cervelli salvati (${savedBrains.length})</label>` : ''}
        <label class="check"><input type="checkbox" data-cfg="presetsOnly" ${cfg.presetsOnly ? 'checked' : ''} /> Solo armate preset</label>
        <button id="arRunBtn" class="primary arena-run">${mode === 'tournament' ? '🏆 Avvia torneo' : '📊 Avvia simulazione'}</button>
      </div>
      ${mode === 'statistics' ? `
        <div class="arena-presets-row">
          <span class="arena-legend-title">Preset partite:</span>
          ${[20, 100, 250, 500, 1000].map(n => `<button type="button" class="arena-chip ${Number(cfg.totalMatches) === n ? 'active' : ''}" data-preset="${n}">${n}</button>`).join('')}
          <span id="arPairInfo" class="arena-pair-info">${pairEstimate()}</span>
        </div>
      ` : ''}
      <div class="arena-personalities">
        <span class="arena-legend-title">Personalità iniziali:</span>
        ${PERSONALITIES.map(p => `<span class="tag" title="${esc(p.desc)}">${p.icon} ${esc(p.name)}</span>`).join('')}
      </div>
    `;

    for (const inp of box.querySelectorAll('[data-cfg]')) {
      inp.onchange = () => {
        const k = inp.dataset.cfg;
        cfg[k] = inp.type === 'checkbox' ? inp.checked : inp.value;
        if (k === 'totalMatches') {
          const info = el('arPairInfo');
          if (info) info.textContent = pairEstimate();
          for (const chip of box.querySelectorAll('[data-preset]')) {
            chip.classList.toggle('active', Number(chip.dataset.preset) === Number(cfg.totalMatches));
          }
        }
        if (k === 'tournamentFormat' || k === 'contenders') renderConfig();
      };
    }
    for (const chip of box.querySelectorAll('[data-preset]')) {
      chip.onclick = () => {
        cfg.totalMatches = chip.dataset.preset;
        const inp = box.querySelector('[data-cfg="totalMatches"]');
        if (inp) inp.value = cfg.totalMatches;
        for (const c of box.querySelectorAll('[data-preset]')) c.classList.toggle('active', c === chip);
        const info = el('arPairInfo');
        if (info) info.textContent = pairEstimate();
      };
    }
    el('arRunBtn').onclick = () => startRun();
  }

  function setProgress(done, total, text, elapsedMs = null) {
    el('arenaProgress').classList.remove('hidden');
    let extra = '';
    if (elapsedMs != null && done >= 3 && done < total) {
      const rate = done / Math.max(0.001, elapsedMs / 1000);
      const etaSec = (total - done) / rate;
      extra = ` · ${fmtMs(elapsedMs)} · ~${etaSec >= 60 ? `${Math.ceil(etaSec / 60)} min` : `${Math.ceil(etaSec)} s`} rimanenti`;
    }
    el('arenaProgressText').textContent = text + extra;
    el('arenaProgressBar').style.width = `${total ? Math.min(100, Math.round((done / total) * 100)) : 0}%`;
  }

  function renderLive(contenders, records, initialRatings) {
    const step = records.length >= 100 ? 25 : 5;
    if (!records.length || records.length % step !== 0) return;
    const stats = aggregateStats(contenders, records, initialRatings);
    el('arenaLive').innerHTML = `
      <div class="arena-live-title">Classifica in diretta (${records.length} partite)</div>
      ${standingsTable(stats.contenders.slice(0, 5), true)}
    `;
  }

  function syncLocalBrain(contenders) {
    const mine = contenders.find(c => c.id === 'locale');
    if (!mine) return;
    const brain = getLearningBrain();
    for (const k of ['games', 'wins', 'losses', 'draws', 'rating', 'lr', 'exploration', 'weights', 'momentum', 'history', 'lastDelta']) {
      brain[k] = clone(mine[k]);
    }
    setLearningBrain(brain);
    saveBrain(brain);
  }

  async function startRun() {
    if (running) return;
    stopAuto();
    const seed = cfg.seed !== '' && cfg.seed != null && !Number.isNaN(Number(cfg.seed))
      ? Number(cfg.seed) : (Date.now() % 100000);
    const contenders = getContenders(seed);
    const armyPool = buildArmyPool({
      count: 32,
      formatPA: cfg.formatPA,
      seed: seed + 7,
      presetsOnly: cfg.presetsOnly,
    });
    controller = new AbortController();
    const shared = {
      contenders,
      armyPool,
      terrain: cfg.terrain,
      scenario: cfg.scenario,
      armyMode: cfg.armyMode,
      seed,
      signal: controller.signal,
    };
    running = true;
    result = null;
    activeTab = mode === 'tournament' ? 'tabellone' : 'classifica';
    el('arenaResults').innerHTML = '';
    el('arenaLive').innerHTML = '';
    el('arRunBtn').disabled = true;
    el('arenaStopBtn').disabled = false;
    const initialRatings = Object.fromEntries(contenders.map(c => [c.id, c.rating]));
    const records = [];

    const onProgress = ({ done, total, elapsedMs, record }) => {
      records.push(record);
      setProgress(done, total,
        `Partita ${done}/${total} · ${record.names[0]} vs ${record.names[1]} · PV ${record.vp[0]}–${record.vp[1]} · ${fmtMs(record.durationMs)}`,
        elapsedMs);
      renderLive(contenders, records, initialRatings);
    };

    try {
      if (mode === 'series') {
        const preset = PRESETS.find(p => p.id === cfg.seriesPresetA) || PRESETS[0];
        const opponents = cfg.seriesOpponents.filter(o => o.on).map(o => ({ ...o.army, id: o.id }));
        const scenarios = cfg.seriesScenarios.length ? cfg.seriesScenarios : ['annientamento'];
        if (!opponents.length) throw new Error('Seleziona almeno un avversario');
        activeTab = 'matrice';
        result = await runSeriesTrial({
          armyA: preset.armies[0],
          opponents,
          scenarios,
          matchesPerCell: Math.max(1, Math.min(100, Number(cfg.seriesMatchesPerCell) || 6)),
          terrain: cfg.terrain,
          seed,
          signal: controller.signal,
          onProgress: ({ done, total, elapsedMs, record }) => {
            records.push(record);
            setProgress(done, total, `Prova ${done}/${total} · ${record.armies[0]} vs ${record.armies[1]} (${record.scenario})`, elapsedMs);
          },
        });
      } else if (mode === 'tournament') {
        result = await runTournament({
          ...shared,
          format: cfg.tournamentFormat,
          bestOf: Math.max(1, Math.min(1001, Number(cfg.bestOf) || 1)),
          onProgress,
        });
      } else {
        const totalMatches = Math.max(1, Math.min(10000, Math.floor(Number(cfg.totalMatches) || 1)));
        result = await runStatistics({
          ...shared,
          totalMatches,
          onProgress,
        });
      }
      if (mode !== 'series') {
        persistBrains(contenders);
        syncLocalBrain(contenders);
      }
    } catch (err) {
      console.error('Errore simulazione arena:', err);
      el('arenaLive').innerHTML = `<div class="val-err">Errore: ${esc(err.message)}</div>`;
    } finally {
      running = false;
      el('arRunBtn').disabled = false;
      el('arenaStopBtn').disabled = true;
      const total = result?.stats?.totals?.matches ?? records.length;
      const label = result?.aborted ? 'Interrotta' : 'Completata';
      const durationMs = result?.stats?.totals?.durationMs ?? result?.totals?.durationMs ?? 0;
      setProgress(total, total, `${label} · ${total} partite simulate · ${fmtMs(durationMs)} totali`);
      renderConfig();
      renderResults();
      refreshStartScreen();
    }
  }

  // ---------- Tabelle e grafici ----------
  function formBadges(form) {
    return (form || []).map(c => `<span class="form-badge ${c === 'V' ? 'win' : c === 'S' ? 'loss' : 'draw'}">${c}</span>`).join('');
  }

  function armyCell(r) {
    const list = r.armiesUsed || [];
    if (!list.length) return '<td class="army-cell">—</td>';
    const label = a => `${a.faction} · ${a.name}`;
    const tip = list.map(a => `${label(a)}: ${a.games}P, ${a.wins}V (${pct(a.winRate)})`).join('\n');
    if (list.length === 1) {
      const a = list[0];
      return `<td class="army-cell" title="${esc(tip)}"><b>${esc(label(a))}</b></td>`;
    }
    const shown = list.slice(0, 2).map(a => `${esc(label(a))} <small>×${a.games}</small>`).join('<br>');
    return `<td class="army-cell" title="${esc(tip)}">${shown}${list.length > 2 ? `<br><small>+${list.length - 2} altre</small>` : ''}</td>`;
  }

  function standingsTable(rows, compact = false, { points = false } = {}) {
    return `
      <table class="arena-table">
        <thead><tr>
          <th>#</th><th>IA</th>${compact ? '' : '<th>Armata/i</th>'}<th>Ptg</th><th>V</th><th>S</th><th>P</th>
          <th>Vittorie</th>${points ? '<th>Punti</th>' : ''}<th>Rating</th>
          ${compact ? '' : '<th>PV medi</th><th>Turni</th><th>Uccisioni</th><th>Ultime 10</th>'}
        </tr></thead>
        <tbody>
          ${rows.map((r, i) => `<tr>
            <td class="pos">${i + 1}</td>
            <td><span class="dot" style="background:${r.color}"></span>${esc(r.icon)} ${esc(r.name)}</td>
            ${compact ? '' : armyCell(r)}
            <td>${r.games}</td><td class="val-ok">${r.wins}</td><td class="val-err">${r.losses}</td><td>${r.draws}</td>
            <td><b>${pct(r.winRate)}</b></td>
            ${points ? `<td>${r.points}</td>` : ''}
            <td><b>${r.rating}</b> ${r.ratingDelta ? `<small class="${r.ratingDelta > 0 ? 'val-ok' : 'val-err'}">(${r.ratingDelta > 0 ? '+' : ''}${r.ratingDelta})</small>` : ''}</td>
            ${compact ? '' : `<td>${r.avgVp} <small>(${r.avgVpDiff >= 0 ? '+' : ''}${r.avgVpDiff})</small></td>
            <td>${r.avgTurns}</td><td>${r.avgKills}</td><td>${formBadges(r.form)}</td>`}
          </tr>`).join('')}
        </tbody>
      </table>`;
  }

  function bracketView(res) {
    const champ = res.champion;
    const banner = champ
      ? `<div class="champion-banner">🏆 <b>Campione: ${esc(champ.icon)} ${esc(champ.name)}</b> · Rating ${champ.rating} · ${champ.wins}V / ${champ.games}P</div>`
      : '';
    const tieCard = tie => {
      const a = res.roster[tie.a];
      const b = res.roster[tie.b];
      const side = (c, idx) => `<div class="bracket-side ${tie.winner === idx ? 'winner' : ''}">
        <span>${esc(c.icon)} ${esc(c.name)}</span><b>${tie.wins[idx]}</b></div>`;
      return `<div class="bracket-tie">
        <div class="bracket-tie-head">Incontro ${tie.tie}${tie.tieBreak ? ' · spareggio PV' : ''}</div>
        ${side(a, tie.a)}${side(b, tie.b)}
        <div class="bracket-tie-foot">${tie.matches.length} partite · PV ${tie.matches.map(m => `${m.vp[0]}–${m.vp[1]}`).join(', ')}</div>
      </div>`;
    };
    return `${banner}${res.rounds.map(round => `
      <div class="bracket-round">
        <h3>${esc(round.name)}</h3>
        <div class="bracket-grid">${round.ties.map(tieCard).join('')}</div>
      </div>`).join('')}`;
  }

  function h2hView(stats) {
    const rows = stats.contenders;
    return `
      <p class="arena-note">Ogni cella indica <b>vittorie–sconfitte</b> della riga contro la colonna (pareggi esclusi).</p>
      <div class="table-scroll"><table class="arena-table h2h">
        <thead><tr><th>IA</th>${rows.map(r => `<th title="${esc(r.name)}">${esc(r.icon)}</th>`).join('')}<th>Tot.</th></tr></thead>
        <tbody>${rows.map(r => `<tr>
          <td><span class="dot" style="background:${r.color}"></span>${esc(r.name)}</td>
          ${rows.map(o => {
            if (o.id === r.id) return '<td class="diag">—</td>';
            const c = stats.h2h[r.id]?.[o.id] || { wins: 0, losses: 0, draws: 0, games: 0 };
            const cls = c.wins > c.losses ? 'val-ok' : c.losses > c.wins ? 'val-err' : '';
            return `<td class="${cls}">${c.wins}–${c.losses}${c.draws ? ` <small>(${c.draws}P)</small>` : ''}</td>`;
          }).join('')}
          <td><b>${pct(r.winRate)}</b></td>
        </tr>`).join('')}</tbody>
      </table></div>`;
  }

  function statMiniTable(title, rows, labelKey = 'key') {
    if (!rows.length) return '';
    return `<div class="arena-subtable"><h3>${esc(title)}</h3>
      <table class="arena-table"><thead><tr><th>${esc(labelKey === 'key' ? 'Nome' : labelKey)}</th><th>Partite</th><th>Vittorie</th><th>Vittorie %</th><th>PV medi</th><th>Diff. PV</th></tr></thead>
      <tbody>${rows.map(r => `<tr>
        <td>${esc(r.key)}</td><td>${r.games}</td><td>${r.wins}</td><td><b>${pct(r.winRate)}</b></td>
        <td>${r.avgVp}</td><td class="${r.avgVpDiff >= 0 ? 'val-ok' : 'val-err'}">${r.avgVpDiff >= 0 ? '+' : ''}${r.avgVpDiff}</td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  function armyStatsView(stats) {
    const pairs = stats.factionPairs.slice(0, 20).map(p => ({
      ...p,
      key: p.key,
      winRate: p.games ? Math.round((p.w0 / p.games) * 1000) / 10 : 0,
      avgVp: 0, avgVpDiff: 0,
    }));
    return `
      <div class="arena-two-col">
        ${statMiniTable('Fazioni', stats.factions.slice(0, 24))}
        ${statMiniTable('Armate', stats.armies.slice(0, 24))}
      </div>
      <div class="arena-two-col">
        ${statMiniTable('Terreni', stats.terrains)}
        ${statMiniTable('Scenari', stats.scenarios)}
      </div>`;
  }

  function trendView(stats) {
    const rows = stats.contenders;
    const maxLen = Math.max(1, ...rows.map(r => r.timeline.length));
    const ratings = rows.flatMap(r => r.timeline.map(p => p.rating));
    const minR = Math.min(850, ...ratings) - 25;
    const maxR = Math.max(1250, ...ratings) + 25;
    const W = 820, H = 260, P = 46;
    const x = i => P + (i / Math.max(1, maxLen - 1)) * (W - P - 18);
    const y = r => H - P - ((r - minR) / (maxR - minR || 1)) * (H - 2 * P);
    const grid = [0, 0.25, 0.5, 0.75, 1].map(f => {
      const val = Math.round(minR + f * (maxR - minR));
      const yy = y(val);
      return `<line x1="${P}" y1="${yy.toFixed(1)}" x2="${W - 18}" y2="${yy.toFixed(1)}" stroke="#ffffff14" />
        <text x="${P - 8}" y="${(yy + 3).toFixed(1)}" text-anchor="end" fill="#9f9a8e" font-size="10">${val}</text>`;
    }).join('');
    const lines = rows.map(r => r.timeline.length > 1
      ? `<polyline fill="none" stroke="${r.color}" stroke-width="2.2" stroke-linejoin="round" points="${r.timeline
        .map((p, i) => `${x(i).toFixed(1)},${y(p.rating).toFixed(1)}`).join(' ')}" />`
      : '').join('');
    const legend = rows.map(r => `<span class="legend-item"><i style="background:${r.color}"></i>${esc(r.name)}</span>`).join('');

    const learningRows = rows.map(r => {
      const half = Math.floor(r.timeline.length / 2);
      const early = r.timeline.slice(0, half);
      const late = r.timeline.slice(half);
      const wr = arr => arr.length ? Math.round((arr.filter(p => p.won).length / arr.length) * 100) : 0;
      const e = wr(early), l = wr(late);
      const delta = l - e;
      return `<tr>
        <td><span class="dot" style="background:${r.color}"></span>${esc(r.name)}</td>
        <td>${e}% <small>(${early.length})</small></td>
        <td>${l}% <small>(${late.length})</small></td>
        <td class="${delta >= 0 ? 'val-ok' : 'val-err'}">${delta >= 0 ? '+' : ''}${delta} pp</td>
        <td><b>${r.rating}</b> <small class="${r.ratingDelta >= 0 ? 'val-ok' : 'val-err'}">(${r.ratingDelta >= 0 ? '+' : ''}${r.ratingDelta})</small></td>
      </tr>`;
    }).join('');

    return `
      <h3>Andamento Elo durante la sessione</h3>
      <div class="chart-wrap">
        <svg viewBox="0 0 ${W} ${H}" class="rating-chart" role="img" aria-label="Andamento rating IA">
          ${grid}${lines}
          <line x1="${P}" y1="${H - P}" x2="${W - 18}" y2="${H - P}" stroke="#b58d4755" />
          <text x="${W - 18}" y="${H - 12}" text-anchor="end" fill="#9f9a8e" font-size="10">Partite giocate →</text>
        </svg>
      </div>
      <div class="chart-legend">${legend}</div>
      <h3 style="margin-top:14px;">Apprendimento: prima vs seconda metà</h3>
      <table class="arena-table">
        <thead><tr><th>IA</th><th>Prima metà</th><th>Seconda metà</th><th>Variazione</th><th>Rating finale</th></tr></thead>
        <tbody>${learningRows}</tbody>
      </table>`;
  }

  function aiArmiesView(stats) {
    const fixed = Boolean(stats.assignedArmies);
    const rows = stats.contenders.flatMap(c => (c.armiesUsed || []).map(a => ({ c, a })));
    return `
      <p class="arena-note">${fixed
        ? 'Ogni IA ha giocato con la propria armata dedicata per tutta la sessione.'
        : 'Con la rotazione casuale ogni IA prova armate diverse dal pool: sotto trovi ogni armata usata da ciascuna IA, con partite e vittorie.'}</p>
      <div class="table-scroll"><table class="arena-table">
        <thead><tr><th>IA</th><th>Fazione</th><th>Armata</th><th>Formato</th><th>Partite</th><th>V</th><th>S</th><th>P</th><th>Vittorie %</th><th>PV medi</th><th>Diff. PV</th></tr></thead>
        <tbody>${rows.map(({ c, a }) => `<tr>
          <td><span class="dot" style="background:${c.color}"></span>${esc(c.icon)} ${esc(c.name)}</td>
          <td>${esc(a.faction)}</td><td><b>${esc(a.name)}</b></td>
          <td>${a.formatPA ? `${a.formatPA} PA` : 'Preset'}</td>
          <td>${a.games}</td><td class="val-ok">${a.wins}</td><td class="val-err">${a.losses}</td><td>${a.draws}</td>
          <td><b>${pct(a.winRate)}</b></td><td>${a.avgVp}</td>
          <td class="${a.avgVpDiff >= 0 ? 'val-ok' : 'val-err'}">${a.avgVpDiff >= 0 ? '+' : ''}${a.avgVpDiff}</td>
        </tr>`).join('')}</tbody>
      </table></div>`;
  }

  function matchesView(records) {
    if (!records.length) return '<p class="arena-note">Nessuna partita simulata.</p>';
    const icon = w => w === 0 ? 'A' : w === 1 ? 'B' : '=';
    return `<div class="table-scroll"><table class="arena-table matches">
      <thead><tr><th>#</th><th>Vincitore</th><th>Scontro (A vs B)</th><th>PV</th><th>Armata A / Armata B</th><th>Terreno / Scenario</th><th>Turni</th><th>Tempo</th></tr></thead>
      <tbody>${records.slice().reverse().slice(0, 120).map((r, i) => `<tr>
        <td>${records.length - i}</td>
        <td class="${r.winner === 0 ? 'side-a' : r.winner === 1 ? 'side-b' : ''}"><b>${icon(r.winner)}</b> ${r.winner === null ? 'Pareggio' : esc(r.names[r.winner])}</td>
        <td>${esc(r.names[0])} vs ${esc(r.names[1])}</td>
        <td><b>${r.vp[0]}–${r.vp[1]}</b></td>
        <td><small><span class="side-a">A:</span> ${esc(r.armies[0])} <i>(${esc(r.factions[0])})</i><br>
          <span class="side-b">B:</span> ${esc(r.armies[1])} <i>(${esc(r.factions[1])})</i></small></td>
        <td><small>${esc(r.terrain)} · ${esc(r.scenario)}</small></td>
        <td>${r.turns}</td><td>${fmtMs(r.durationMs)}</td>
      </tr>`).join('')}</tbody>
    </table></div>`;
  }

  function exportReport() {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `c5-${mode}-${Date.now()}.json`;
    a.click();
  }

  function exportBrains() {
    if (!savedBrains?.length) return;
    const blob = new Blob([JSON.stringify(savedBrains, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'c5-cervelli-ia.json';
    a.click();
  }

  function profilesView(stats) {
    const list = stats.profiles || [];
    if (!list.length) return '<p class="arena-note">Nessun dato profilo registrato.</p>';
    return `<div class="table-scroll"><table class="arena-table">
      <thead><tr><th>Profilo</th><th>Fazione</th><th>PA</th><th>Presenze</th><th>Sopravvivenza %</th><th>Vittorie lista %</th></tr></thead>
      <tbody>${list.slice(0, 80).map(p => `<tr>
        <td><b>${esc(p.name)}</b></td><td>${esc(p.faction)}</td><td>${p.cost}</td>
        <td>${p.games}</td><td>${pct(p.survivalRate)}</td><td><b>${pct(p.listWinRate)}</b></td>
      </tr>`).join('')}</tbody>
    </table></div>`;
  }

  function seriesMatrixView(res) {
    const scLabels = Object.fromEntries(SCENARIOS.map(s => [s.id, s.name.replace(/\s*\(.*\)$/, '')]));
    return `
      <h3>Matrice Prova in Serie: ${esc(res.armyA)}</h3>
      <div class="table-scroll"><table class="arena-table">
        <thead><tr><th>Avversario</th>${res.scenarios.map(s => `<th>${esc(scLabels[s] || s)}</th>`).join('')}<th>Media</th></tr></thead>
        <tbody>${res.matrix.map(r => {
          const vals = res.scenarios.map(s => r.byScenario[s]?.winRateA ?? 0);
          const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
          return `<tr><td><b>${esc(r.opponent)}</b> <small>(${esc(r.faction)})</small></td>${res.scenarios.map(s => {
            const c = r.byScenario[s];
            return `<td>${c ? `<b>${pct(c.winRateA)}</b> <small>(${c.winsA}/${c.played})</small>` : '—'}</td>`;
          }).join('')}<td><b>${pct(avg)}</b></td></tr>`;
        }).join('')}</tbody>
      </table></div>
    `;
  }

  function renderResults() {
    const box = el('arenaResults');
    if (!result) {
      box.innerHTML = mode === 'tournament'
        ? `<div class="arena-empty">🏆 Configura i partecipanti e premi <b>«Avvia torneo»</b>. Le IA apprendono a ogni partita e i loro cervelli vengono salvati nel browser per i tornei successivi.</div>`
        : mode === 'series'
        ? `<div class="arena-empty">🧪 Scegli la lista da testare, gli scenari e gli avversari, quindi premi <b>«Avvia Prova in Serie»</b>.</div>`
        : `<div class="arena-empty">📊 Configura le IA e premi <b>«Avvia simulazione»</b>. Ogni coppia giocherà più partite con armate diverse; al termine vedrai vittorie, rating, scontri diretti, fazioni e andamento dell’apprendimento.</div>`;
      return;
    }

    const stats = result.stats || result;
    const tabs = mode === 'tournament'
      ? [['tabellone', '🏆 Tabellone'], ['classifica', '📋 Classifica']]
      : mode === 'series'
      ? [['matrice', '🧪 Matrice Serie'], ['profili', '🧬 Profili'], ['partite', '📜 Partite']]
      : [['classifica', '📋 Classifica']];
    if (mode !== 'series') {
      tabs.push(['ia-armate', '🎯 IA & Armate'], ['profili', '🧬 Profili'], ['scontri', '⚔ Scontri diretti'], ['armate', '🛡 Armate & Fazioni'], ['andamento', '📈 Andamento'], ['partite', '📜 Partite']);
    }
    if (!tabs.some(t => t[0] === activeTab)) activeTab = tabs[0][0];

    const content = {
      tabellone: () => bracketView(result),
      matrice: () => seriesMatrixView(result),
      classifica: () => standingsTable(stats.contenders, false, { points: mode === 'tournament' }),
      'ia-armate': () => aiArmiesView(stats),
      profili: () => profilesView(stats),
      scontri: () => h2hView(stats),
      armate: () => armyStatsView(stats),
      andamento: () => trendView(stats),
      partite: () => matchesView(stats.records),
    }[activeTab]();

    const totals = stats.totals;
    box.innerHTML = `
      <div class="arena-kpis">
        <div class="kpi"><span>Partite</span><b>${totals.matches}</b></div>
        <div class="kpi"><span>Pareggi</span><b>${totals.draws} (${pct(totals.drawRate)})</b></div>
        <div class="kpi"><span>Turni medi</span><b>${totals.avgTurns}</b></div>
        <div class="kpi"><span>Tempo totale</span><b>${fmtMs(totals.durationMs)}</b></div>
        <div class="kpi"><span>Media / partita</span><b>${fmtMs(totals.avgDurationMs)}</b></div>
      </div>
      <div class="arena-tabs">${tabs.map(([k, lbl]) => `<button class="arena-tab ${k === activeTab ? 'active' : ''}" data-tab="${k}">${lbl}</button>`).join('')}</div>
      <div class="arena-tab-body">${content}</div>
      <div class="arena-export-bar">
        <button id="arExportBtn" class="secondary">⬇ Esporta report JSON</button>
        <button id="arExportBrainsBtn" class="secondary">🧠 Esporta cervelli IA</button>
        <span class="arena-note">${result.aborted ? 'Simulazione interrotta · ' : ''}Cervelli salvati: ${savedBrains?.length || 0}</span>
      </div>
    `;
    for (const b of box.querySelectorAll('[data-tab]')) {
      b.onclick = () => { activeTab = b.dataset.tab; renderResults(); };
    }
    el('arExportBtn').onclick = exportReport;
    el('arExportBrainsBtn').onclick = exportBrains;
  }

  el('arenaHomeBtn').onclick = close;
  el('arenaResetBtn').onclick = () => {
    clearSaved();
    cfg.continueSaved = false;
    result = null;
    el('arenaLive').innerHTML = '';
    renderConfig();
    renderResults();
  };
  el('arenaStopBtn').onclick = () => { if (running) controller?.abort(); };

  return { open, close, isRunning: () => running };
}
