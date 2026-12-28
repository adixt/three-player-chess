import { formatClock } from '../game/chess-clock.js';
import { aiLevelLabel as getAiLevelLabel, playerShort, t } from '../i18n/i18n.js';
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

function renderMobileClocks(container, state) {
  if (!container) return;
  const view = state.displayState;
  container.innerHTML = [0, 1, 2]
    .map((id) => {
      const isElim = view.eliminated[id];
      const isActive = !view.isGameOver && view.turn === id;
      const inCheck = !isElim && view.isInCheck(id);
      const low = state.baseTimeSec > 0 && !state.engine.eliminated[id] && state.clocksMs[id] < 30000;
      const cls = `mobile-clock-chip${isActive ? ' active' : ''}${inCheck ? ' check' : ''}${isElim ? ' eliminated' : ''}`;
      return `
        <div class="${cls}" data-mobile-seat="${id}">
          <span class="mobile-clock-left"><span class="swatch p${id}"></span>${playerShort(id)}</span>
          <span class="mobile-clock-val${low ? ' low' : ''}" data-mobile-clock-id="${id}">${formatClock(state.clocksMs[id], state.baseTimeSec)}</span>
        </div>
      `;
    })
    .join('');
}

export function createGamePanel({
  statusBanner, spectatorBar, premoveBanner, mobileClockBar, playersList, seriesBoard, moveHistoryEl, moveCountEl,
  readyLobbyBar, takebackOfferBar, drawOfferBar, drawBtn, resignBtn, rematchBtn,
  replayStartBtn, replayPrevBtn, replayNextBtn, replayEndBtn, shareReplayBtn,
  undoBtn, resetBtn, timeControlSelect, customTimeBtn, variantSelect, freezeStalemateToggle, seriesScoringSelect,
  aiLevelSlider, aiLevelLabel, aiStrategySelect, pauseBtn,
  onToggleSeat, onSeatAction, onSeatAIChange, onDrawVote, onDeclineDraw,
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
      moveQualities: rawState.moveQualities || null,
    };

    if (spectatorBar) {
      spectatorBar.classList.toggle('hidden', !state.spectatorMode);
    }
    renderStatusBanner(statusBanner, state);
    renderMobileClocks(mobileClockBar, state);
    renderPremoveBanner({ premoveBanner }, state.premoves, { onCancelPremove });
    renderPlayerCards(playersList, state, { onToggleSeat, onSeatAction, onSeatAIChange });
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
    const pregameLocked = state.engine.history.length > 0 && !state.engine.isGameOver;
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
      variantSelect.disabled = !allowHostControls || pregameLocked;
    }
    if (freezeStalemateToggle) {
      freezeStalemateToggle.checked = Boolean(state.engine.freezeStalemate);
      freezeStalemateToggle.disabled = !allowHostControls || pregameLocked;
    }
    if (seriesScoringSelect) {
      seriesScoringSelect.value = state.series?.scoringMode || state.seriesScoringMode || 'classic';
      seriesScoringSelect.disabled = !allowHostControls;
    }
    if (shareReplayBtn) {
      shareReplayBtn.disabled = state.engine.history.length === 0 && !state.engine.initialFen;
    }
    if (state.spectatorMode && rematchBtn) {
      rematchBtn.classList.add('hidden');
    }
  }

  function updateClock(owner, ms, baseTimeSec) {
    const formatted = formatClock(ms, baseTimeSec);
    const isLow = ms < 30000;
    const node = playersList.querySelector(`[data-clock-id="${owner}"]`);
    if (node) {
      node.textContent = formatted;
      node.classList.toggle('low', isLow);
    }
    const mobileNode = mobileClockBar?.querySelector(`[data-mobile-clock-id="${owner}"]`);
    if (mobileNode) {
      mobileNode.textContent = formatted;
      mobileNode.classList.toggle('low', isLow);
    }
  }

  return { render, updateClock };
}
