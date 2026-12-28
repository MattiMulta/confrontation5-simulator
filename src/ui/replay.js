import { serializeState, deserializeState } from '../engine/state.js';

export function createReplayController({ el, onRestore }) {
  const MAX_SNAPSHOTS = 350;
  let snapshots = [];
  let cursor = -1;
  let playTimer = null;

  function stopPlay() {
    if (playTimer) { clearInterval(playTimer); playTimer = null; }
    const btn = el('replayPlayBtn');
    if (btn) btn.textContent = '▶ Replay';
  }

  function updateControls() {
    const slider = el('replaySlider');
    const counter = el('replayCounter');
    if (!slider || !counter) return;
    slider.min = '0';
    slider.max = String(Math.max(0, snapshots.length - 1));
    slider.value = String(Math.max(0, cursor));
    slider.disabled = snapshots.length <= 1;
    counter.textContent = snapshots.length
      ? `Passo ${cursor + 1}/${snapshots.length} (T${snapshots[cursor]?.turn ?? 1})`
      : 'Nessuno storico';
  }

  function reset(initialState) {
    stopPlay();
    snapshots = initialState ? [{ turn: initialState.turn, json: serializeState(initialState) }] : [];
    cursor = snapshots.length - 1;
    updateControls();
  }

  function record(state) {
    if (!state) return;
    // Se si è tornati indietro nella timeline e si agisce di nuovo, tronca il ramo futuro
    if (cursor >= 0 && cursor < snapshots.length - 1) {
      snapshots = snapshots.slice(0, cursor + 1);
    }
    const json = serializeState(state);
    if (snapshots.length && snapshots[snapshots.length - 1].json === json) return;
    snapshots.push({ turn: state.turn, json });
    if (snapshots.length > MAX_SNAPSHOTS) snapshots.shift();
    cursor = snapshots.length - 1;
    updateControls();
  }

  function jumpTo(index) {
    if (!snapshots.length) return;
    const idx = Math.max(0, Math.min(snapshots.length - 1, index));
    cursor = idx;
    const restored = deserializeState(snapshots[idx].json);
    updateControls();
    onRestore(restored);
  }

  function stepBy(delta) {
    jumpTo(cursor + delta);
  }

  function jumpTurn(dir) {
    if (!snapshots.length) return;
    const curTurn = snapshots[cursor]?.turn ?? 1;
    if (dir < 0) {
      let i = cursor - 1;
      while (i > 0 && snapshots[i].turn === curTurn) i--;
      const targetTurn = snapshots[i].turn;
      while (i > 0 && snapshots[i - 1].turn === targetTurn) i--;
      jumpTo(i);
    } else {
      let i = cursor + 1;
      while (i < snapshots.length - 1 && snapshots[i].turn === curTurn) i++;
      jumpTo(i);
    }
  }

  function togglePlay() {
    if (playTimer) { stopPlay(); return; }
    if (snapshots.length <= 1) return;
    if (cursor >= snapshots.length - 1) jumpTo(0);
    const ms = Number(el('replaySpeedSelect')?.value || 420);
    el('replayPlayBtn').textContent = '⏸ Pausa';
    playTimer = setInterval(() => {
      if (cursor >= snapshots.length - 1) { stopPlay(); return; }
      stepBy(1);
    }, ms);
  }

  function bind() {
    if (el('replayTurnPrevBtn')) el('replayTurnPrevBtn').onclick = () => { stopPlay(); jumpTurn(-1); };
    if (el('replayPrevBtn')) el('replayPrevBtn').onclick = () => { stopPlay(); stepBy(-1); };
    if (el('replayPlayBtn')) el('replayPlayBtn').onclick = togglePlay;
    if (el('replayNextBtn')) el('replayNextBtn').onclick = () => { stopPlay(); stepBy(1); };
    if (el('replayTurnNextBtn')) el('replayTurnNextBtn').onclick = () => { stopPlay(); jumpTurn(1); };
    if (el('replaySlider')) el('replaySlider').oninput = e => { stopPlay(); jumpTo(Number(e.target.value)); };
  }

  return { bind, reset, record, jumpTo, stopPlay };
}
