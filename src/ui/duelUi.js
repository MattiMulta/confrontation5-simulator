import { UNITS } from '../data/units.js';
import { artifactsForUnit } from '../engine/artifacts.js';
import { DuelPolicy, createDuelState, stepDuel, trainAndVerifyDuels } from '../engine/duel.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

export function initDuelUi({ el, getUnits, stopAuto, refreshStartScreen }) {
  let duel = null;
  let timer = null;
  let policyA = new DuelPolicy();
  let policyB = new DuelPolicy();
  let sel = {
    facA: 'Wolfen',
    idA: 'wolfen_kaeliss_il_silenzioso_urlante',
    artA: [],
    facB: 'Sessair',
    idB: 'sessair_gwenlaen_l_orgogliosa',
    artB: [],
    distance: 0,
    firstCharge: 'none',
    trainCount: 2000,
    verifyCount: 1000,
  };

  function unitsByFaction(fac) {
    return getUnits().filter(u => u.faction === fac);
  }

  function currentProfile(side) {
    const id = side === 'A' ? sel.idA : sel.idB;
    return getUnits().find(u => u.id === id) || getUnits()[0];
  }

  function stopTimer() {
    if (timer) { clearInterval(timer); timer = null; }
    const b = el('duelAutoBtn');
    if (b) b.textContent = '▶ Riproduci';
  }

  function drawCanvas() {
    const cv = el('duelCanvas');
    if (!cv || !duel) return;
    const ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    ctx.fillStyle = '#1b2c25';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(236,228,210,0.08)';
    for (let x = 0; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    const [mA, mB] = duel.models;
    const cy = H / 2 + 12;
    const mapX = wy => W / 2 + (wy - 60) * 6.5;

    for (const [m, color, labelX] of [[mA, '#66a6f0', 140], [mB, '#e56f60', W - 140]]) {
      const px = Math.max(44, Math.min(W - 44, mapX(m.y)));
      const sz = m.profile.base === 'Creatura Grande' ? 54 : m.profile.base === 'Creatura' ? 44 : 34;
      ctx.save();
      ctx.globalAlpha = m.alive ? 1 : 0.35;
      ctx.fillStyle = '#101318';
      ctx.fillRect(px - sz / 2, cy - sz / 2, sz, sz);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.strokeRect(px - sz / 2, cy - sz / 2, sz, sz);
      ctx.fillStyle = color;
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(m.profile.name.slice(0, 2).toUpperCase(), px, cy);
      ctx.restore();

      // Barra ferite e stato in alto
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#ece6d8';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText(m.profile.name, labelX, 26);
      const maxW = m.profile.wounds || 4;
      const bw = 18, gap = 4, total = maxW * bw + (maxW - 1) * gap;
      for (let i = 0; i < maxW; i++) {
        ctx.fillStyle = i < m.wounds ? '#e5534b' : '#d8cfb8';
        ctx.fillRect(labelX - total / 2 + i * (bw + gap), 34, bw, 8);
      }
      ctx.fillStyle = m.alive ? '#b8b2a4' : '#ff7a7a';
      ctx.font = '12px sans-serif';
      const st = !m.alive ? 'UCCISO' : m.stordito ? 'Stordito' : m.chargePenalty ? 'Caricato -1' : `${m.wounds}/${maxW} ferite`;
      ctx.fillText(st, labelX, 58);
    }

    ctx.fillStyle = '#e5bc63';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`TURNO ${duel.turn}`, W / 2, 26);
    if (duel.winner !== null) {
      ctx.font = 'bold 18px serif';
      ctx.fillText(duel.winner === -1 ? 'PAREGGIO' : `VINCE: ${duel.armies[duel.winner].name}`, W / 2, H - 14);
    }
  }

  function renderLog() {
    const box = el('duelLog');
    if (!box || !duel) return;
    box.innerHTML = duel.log.slice(-40).map(e => `<div class="log-line"><span class="meta">[T${e.turn}]</span> ${esc(e.text)}</div>`).join('');
    box.scrollTop = box.scrollHeight;
  }

  function newDuel() {
    stopTimer();
    const pA = currentProfile('A');
    const pB = currentProfile('B');
    duel = createDuelState({
      profileA: pA,
      profileB: pB,
      artifactsA: sel.artA,
      artifactsB: sel.artB,
      distance: Number(sel.distance) || 0,
      firstCharge: sel.firstCharge,
    });
    drawCanvas();
    renderLog();
  }

  function renderPickers() {
    const box = el('duelConfig');
    if (!box) return;
    const factions = [...new Set(getUnits().map(u => u.faction))].sort();
    const renderSide = (side) => {
      const fac = side === 'A' ? sel.facA : sel.facB;
      const pid = side === 'A' ? sel.idA : sel.idB;
      const arts = side === 'A' ? sel.artA : sel.artB;
      const list = unitsByFaction(fac);
      const prof = list.find(u => u.id === pid) || list[0] || getUnits()[0];
      if (side === 'A') sel.idA = prof.id; else sel.idB = prof.id;
      const availArt = artifactsForUnit(prof, prof.faction);
      const allArt = [...availArt.faction, ...availArt.common.slice(0, 25)];
      return `
        <div class="builder-side">
          <strong>Combattente ${side}</strong>
          <div class="menu-split">
            <select data-duel-fac="${side}">${factions.map(f => `<option value="${esc(f)}" ${f === fac ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select>
            <select data-duel-prof="${side}">${list.map(u => `<option value="${esc(u.id)}" ${u.id === prof.id ? 'selected' : ''}>${esc(u.name)} (${u.cost} PA)</option>`).join('')}</select>
          </div>
          <div class="arena-note">MOV ${prof.mov} · INI ${prof.ini} · ATT ${prof.att} · FOR ${prof.for} · DIF ${prof.dif} · RES ${prof.res} · ${prof.wounds}F<br>${esc(prof.abilities || 'Nessuna abilità')}</div>
          <div class="menu-split">
            <select data-duel-art="${side}">
              <option value="">+ Aggiungi artefatto...</option>
              ${allArt.map(a => `<option value="${esc(a.n)}">${esc(a.n)} (${a.c} PA)</option>`).join('')}
            </select>
            <button type="button" data-duel-clear-art="${side}" class="secondary">Pulisci artefatti (${arts.length})</button>
          </div>
          ${arts.length ? `<div class="ref-tags">${arts.map(a => `<span class="tag gold">${esc(a)}</span>`).join('')}</div>` : ''}
        </div>
      `;
    };

    box.innerHTML = `
      <div class="builder-body">
        ${renderSide('A')}
        ${renderSide('B')}
      </div>
      <div class="arena-config-grid" style="margin-top:10px;">
        <label class="field"><span>Distanza iniziale</span>
          <select id="duelDistSelect">
            ${[0, 20, 40, 60, 90].map(d => `<option value="${d}" ${Number(sel.distance) === d ? 'selected' : ''}>${d === 0 ? 'A contatto' : d + ' cm'}</option>`).join('')}
          </select>
        </label>
        <label class="field"><span>Carica primo turno</span>
          <select id="duelChargeSelect">
            <option value="none" ${sel.firstCharge === 'none' ? 'selected' : ''}>Nessuna carica</option>
            <option value="A" ${sel.firstCharge === 'A' ? 'selected' : ''}>Carica A</option>
            <option value="B" ${sel.firstCharge === 'B' ? 'selected' : ''}>Carica B</option>
          </select>
        </label>
        <label class="field"><span>Duelli addestramento IA</span>
          <input id="duelTrainInput" type="number" min="100" max="20000" step="100" value="${sel.trainCount}" />
        </label>
        <label class="field"><span>Duelli verifica</span>
          <input id="duelVerifyInput" type="number" min="100" max="10000" step="100" value="${sel.verifyCount}" />
        </label>
      </div>
    `;

    for (const s of box.querySelectorAll('[data-duel-fac]')) {
      s.onchange = () => {
        const side = s.dataset.duelFac;
        const first = unitsByFaction(s.value)[0];
        if (side === 'A') { sel.facA = s.value; if (first) sel.idA = first.id; sel.artA = []; }
        else { sel.facB = s.value; if (first) sel.idB = first.id; sel.artB = []; }
        renderPickers();
        newDuel();
      };
    }
    for (const s of box.querySelectorAll('[data-duel-prof]')) {
      s.onchange = () => {
        if (s.dataset.duelProf === 'A') sel.idA = s.value; else sel.idB = s.value;
        renderPickers();
        newDuel();
      };
    }
    for (const s of box.querySelectorAll('[data-duel-art]')) {
      s.onchange = () => {
        if (!s.value) return;
        const arr = s.dataset.duelArt === 'A' ? sel.artA : sel.artB;
        if (!arr.includes(s.value)) arr.push(s.value);
        renderPickers();
        newDuel();
      };
    }
    for (const b of box.querySelectorAll('[data-duel-clear-art]')) {
      b.onclick = () => {
        if (b.dataset.duelClearArt === 'A') sel.artA = []; else sel.artB = [];
        renderPickers();
        newDuel();
      };
    }
    el('duelDistSelect').onchange = e => { sel.distance = Number(e.target.value); newDuel(); };
    el('duelChargeSelect').onchange = e => { sel.firstCharge = e.target.value; newDuel(); };
    el('duelTrainInput').onchange = e => { sel.trainCount = Math.max(100, Number(e.target.value) || 2000); };
    el('duelVerifyInput').onchange = e => { sel.verifyCount = Math.max(100, Number(e.target.value) || 1000); };
  }

  function open() {
    stopAuto();
    el('startScreen').classList.add('hidden');
    el('gameShell').classList.add('hidden');
    el('arenaScreen').classList.add('hidden');
    el('duelScreen').classList.remove('hidden');
    renderPickers();
    newDuel();
  }

  function close() {
    stopTimer();
    el('duelScreen').classList.add('hidden');
    el('startScreen').classList.remove('hidden');
    refreshStartScreen();
  }

  el('duelHomeBtn').onclick = close;
  el('duelNewBtn').onclick = newDuel;
  el('duelStepBtn').onclick = () => {
    if (!duel || duel.winner !== null) newDuel();
    stepDuel(duel, policyA, policyB);
    drawCanvas();
    renderLog();
  };
  el('duelAutoBtn').onclick = () => {
    if (timer) { stopTimer(); return; }
    if (!duel || duel.winner !== null) newDuel();
    el('duelAutoBtn').textContent = '⏸ Pausa';
    timer = setInterval(() => {
      stepDuel(duel, policyA, policyB);
      drawCanvas();
      renderLog();
      if (duel.winner !== null) stopTimer();
    }, 360);
  };
  el('duelLabBtn').onclick = () => {
    const pA = currentProfile('A');
    const pB = currentProfile('B');
    const res = trainAndVerifyDuels({
      profileA: pA,
      profileB: pB,
      artifactsA: sel.artA,
      artifactsB: sel.artB,
      distance: Number(sel.distance) || 0,
      firstCharge: sel.firstCharge,
      trainCount: sel.trainCount,
      verifyCount: sel.verifyCount,
      policyA,
      policyB,
      seed: Date.now() % 100000,
    });
    const wA = res.winRateA.toFixed(1), wB = res.winRateB.toFixed(1), wD = res.drawRate.toFixed(1);
    el('duelLabResult').innerHTML = `
      <div class="duel-bar">
        <div style="width:${wA}%;background:#4c8fe3;">${esc(pA.name)} ${wA}%</div>
        <div style="width:${wD}%;background:#59645d;">${wD}%</div>
        <div style="width:${wB}%;background:#d95f52;">${esc(pB.name)} ${wB}%</div>
      </div>
      <div class="arena-kpis" style="margin-top:10px;">
        <div class="kpi"><span>Vittorie A</span><b>${res.winsA}/${res.verifyCount}</b></div>
        <div class="kpi"><span>Vittorie B</span><b>${res.winsB}/${res.verifyCount}</b></div>
        <div class="kpi"><span>Pareggi</span><b>${res.draws}</b></div>
        <div class="kpi"><span>Turni medi</span><b>${res.avgTurns.toFixed(1)}</b></div>
        <div class="kpi"><span>Stati Q-appresi</span><b>${policyA.q.size}</b></div>
      </div>
    `;
  };

  return { open, close };
}
