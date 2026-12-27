import { formatClock } from '../game/chess-clock.js';
import { aiLevelLabel as getAiLevelLabel, t } from '../i18n/i18n.js';
import { renderDrawAndGameActions } from './draw-controls.js';
import { renderMoveHistory } from './history-view.js';
import {
  renderPremoveBanner,
  renderReadyLobbyBar,
  renderTakebackControls,
} from './lobby-and-takeback-controls.js';
import { renderPlayerCards } from './player-cards.js';
import { renderSeriesBoard } from './series-board.js';
import { renderStatusBanner } from './status-banner.js';
import { syncTimeControlSelect } from './time-control-dialog.js';

export function createGamePanel({
  statusBanner, spectatorBar, premoveBanner, playersList, seriesBoard, moveHistoryEl, moveCountEl,
  readyLobbyBar, takebackOfferBar, drawOfferBar, drawBtn, resignBtn, rematchBtn,
  replayStartBtn, replayPrevBtn, replayNextBtn, replayEndBtn, shareReplayBtn,
  undoBtn, resetBtn, timeControlSelect, customTimeBtn, variantSelect, aiLevelSlider, aiLevelLabel, aiStrategySelect, pauseBtn,
  onToggleSeat, onSeatAction, onDrawVote, onDeclineDraw,
  onTakebackVote, onDeclineTakeback, onToggleReady, onCancelPremove,
  onSelectPly, onResetSeries,
}) {
  function render(rawState) {
    const state = {
      ...rawState,
      displayState: rawState.displayState || rawState.engine,
      replayPly: rawState.replayPly ?? null,
      drawVotes: rawState.drawVotes || [false, false, false],
      actionSeat: rawState.actionSeat ?? -1,
      mySeat: rawState.mySeat ?? -1,
      spectatorMode: !!rawState.spectatorMode,
    };

    if (spectatorBar) {
      spectatorBar.classList.toggle('hidden', !state.spectatorMode);
    }
    renderStatusBanner(statusBanner, state);
    renderPremoveBanner({ premoveBanner }, state.premoves, { onCancelPremove });
    renderPlayerCards(playersList, state, { onToggleSeat, onSeatAction });
    renderReadyLobbyBar({ readyLobbyBar }, state, { onToggleReady });
    renderTakebackControls(
      { takebackOfferBar, undoBtn },
      state,
      { onTakebackVote, onDeclineTakeback }
    );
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
    resetBtn.disabled = !state.isHost;
    timeControlSelect.disabled = !allowHostControls;
    if (state.timeControl) syncTimeControlSelect(timeControlSelect, state.timeControl);
    if (customTimeBtn) customTimeBtn.disabled = !allowHostControls;
    aiLevelSlider.disabled = !allowHostControls;
    if (aiStrategySelect) {
      aiStrategySelect.value = state.aiStrategy || 'paranoid';
      aiStrategySelect.disabled = !allowHostControls;
    }
    pauseBtn.disabled = !allowHostControls;
    pauseBtn.textContent = state.paused ? t('topbar.resume') : t('topbar.pause');
    pauseBtn.classList.toggle('btn-paused', state.paused);
    aiLevelLabel.textContent = getAiLevelLabel(state.aiLevel);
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
