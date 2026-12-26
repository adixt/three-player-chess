import { AI_LEVELS } from '../ai/levels.js';
import { formatClock } from '../game/chess-clock.js';
import { renderDrawAndGameActions } from './draw-controls.js';
import { renderMoveHistory } from './history-view.js';
import { renderPlayerCards } from './player-cards.js';
import { renderSeriesBoard } from './series-board.js';
import { renderStatusBanner } from './status-banner.js';

export function createGamePanel({
  statusBanner, spectatorBar, playersList, seriesBoard, moveHistoryEl, moveCountEl,
  drawOfferBar, drawBtn, resignBtn, rematchBtn,
  replayStartBtn, replayPrevBtn, replayNextBtn, replayEndBtn, shareReplayBtn,
  undoBtn, resetBtn, timeControlSelect, variantSelect, aiLevelSlider, aiLevelLabel, pauseBtn,
  onToggleSeat, onSeatAction, onDrawVote, onDeclineDraw, onSelectPly, onResetSeries,
}) {
  function render(rawState) {
    const state = {
      ...rawState,
      displayState: rawState.displayState || rawState.engine,
      replayPly: rawState.replayPly ?? null,
      drawVotes: rawState.drawVotes || [false, false, false],
      actionSeat: rawState.actionSeat ?? -1,
      spectatorMode: !!rawState.spectatorMode,
    };

    if (spectatorBar) {
      spectatorBar.classList.toggle('hidden', !state.spectatorMode);
    }
    renderStatusBanner(statusBanner, state);
    renderPlayerCards(playersList, state, { onToggleSeat, onSeatAction });
    renderDrawAndGameActions(
      { drawOfferBar, drawBtn, resignBtn, rematchBtn },
      state,
      { onDrawVote, onDeclineDraw }
    );
    renderSeriesBoard(seriesBoard, state.series, {
      isHost: state.isHost,
      spectatorMode: state.spectatorMode,
      onReset: onResetSeries,
    });
    renderMoveHistory(
      { moveHistoryEl, moveCountEl, replayStartBtn, replayPrevBtn, replayNextBtn, replayEndBtn },
      state,
      onSelectPly
    );

    const allowHostControls = state.isHost && !state.spectatorMode;
    undoBtn.disabled = !allowHostControls || state.engine.snapshots.length === 0;
    resetBtn.disabled = !state.isHost;
    timeControlSelect.disabled = !allowHostControls;
    aiLevelSlider.disabled = !allowHostControls;
    pauseBtn.disabled = !allowHostControls;
    pauseBtn.textContent = state.paused ? 'Wznów' : 'Pauza';
    pauseBtn.classList.toggle('btn-paused', state.paused);
    aiLevelLabel.textContent = AI_LEVELS[state.aiLevel].label;
    if (variantSelect) {
      variantSelect.value = state.engine.variant || 'classic';
      variantSelect.disabled = !allowHostControls || (state.engine.history.length > 0 && !state.engine.isGameOver);
    }
    if (shareReplayBtn) {
      shareReplayBtn.disabled = state.engine.history.length === 0 && !state.engine.initialFen;
    }
    if (state.spectatorMode && rematchBtn) {
      rematchBtn.classList.add('hidden');
    }
  }

  function updateClock(owner, ms, baseTimeSec) {
    const node = playersList.querySelector(`[data-clock-id="${owner}"]`);
    if (!node) return;
    node.textContent = formatClock(ms, baseTimeSec);
    node.classList.toggle('low', ms < 30000);
  }

  return { render, updateClock };
}
