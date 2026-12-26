import { AI_LEVELS } from '../ai/levels.js';
import { formatClock } from '../game/chess-clock.js';
import { renderDrawAndGameActions } from './draw-controls.js';
import { renderMoveHistory } from './history-view.js';
import { renderPlayerCards } from './player-cards.js';
import { renderStatusBanner } from './status-banner.js';

export function createGamePanel({
  statusBanner, playersList, moveHistoryEl, moveCountEl,
  drawOfferBar, drawBtn, resignBtn, rematchBtn,
  replayStartBtn, replayPrevBtn, replayNextBtn, replayEndBtn,
  undoBtn, resetBtn, timeControlSelect, aiLevelSlider, aiLevelLabel, pauseBtn,
  onToggleSeat, onSeatAction, onDrawVote, onDeclineDraw, onSelectPly,
}) {
  function render(rawState) {
    const state = {
      ...rawState,
      displayState: rawState.displayState || rawState.engine,
      replayPly: rawState.replayPly ?? null,
      drawVotes: rawState.drawVotes || [false, false, false],
      actionSeat: rawState.actionSeat ?? -1,
    };

    renderStatusBanner(statusBanner, state);
    renderPlayerCards(playersList, state, { onToggleSeat, onSeatAction });
    renderDrawAndGameActions(
      { drawOfferBar, drawBtn, resignBtn, rematchBtn },
      state,
      { onDrawVote, onDeclineDraw }
    );
    renderMoveHistory(
      { moveHistoryEl, moveCountEl, replayStartBtn, replayPrevBtn, replayNextBtn, replayEndBtn },
      state,
      onSelectPly
    );

    const allowHostControls = state.isHost;
    undoBtn.disabled = !allowHostControls || state.engine.snapshots.length === 0;
    resetBtn.disabled = !allowHostControls;
    timeControlSelect.disabled = !allowHostControls;
    aiLevelSlider.disabled = !allowHostControls;
    pauseBtn.disabled = !allowHostControls;
    pauseBtn.textContent = state.paused ? 'Wznów' : 'Pauza';
    pauseBtn.classList.toggle('btn-paused', state.paused);
    aiLevelLabel.textContent = AI_LEVELS[state.aiLevel].label;
  }

  function updateClock(owner, ms, baseTimeSec) {
    const node = playersList.querySelector(`[data-clock-id="${owner}"]`);
    if (!node) return;
    node.textContent = formatClock(ms, baseTimeSec);
    node.classList.toggle('low', ms < 30000);
  }

  return { render, updateClock };
}
