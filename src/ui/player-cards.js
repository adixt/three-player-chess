import { isValidAIStrategy, VALID_AI_STRATEGIES } from '../ai/evaluate.js';
import { PLAYERS } from '../chess/players.js';
import { formatClock } from '../game/chess-clock.js';
import { resolveSeatAILevel, resolveSeatAIStrategy } from '../game/seats.js';
import { playerName, t } from '../i18n/i18n.js';
import { escapeHtml } from './escape-html.js';
import { PIECE_SVG } from './piece-icons.js';

const PIECE_WEIGHTS = { Q: 9, R: 5, B: 3, N: 3, P: 1, K: 0 };
const CAPTURE_SORT = { Q: 0, R: 1, B: 2, N: 3, P: 4 };

export function materialTotals(board) {
  const materials = [0, 0, 0];
  for (const piece of board) {
    if (piece && piece.owner < 3) materials[piece.owner] += PIECE_WEIGHTS[piece.type] || 0;
  }
  return materials;
}

function formatSeatControls(id, seat, room, isHost) {
  if (!room.online) {
    return `
      <button type="button" class="btn btn-xs" data-toggle-kind="${id}">
        ${seat.kind === 'ai' ? t('ai.bot') : t('status.human')}
      </button>
    `;
  }
  let html = '';
  const isMine = seat.kind === 'human' && seat.peerId === room.selfId;
  if (isMine) {
    html += `<button type="button" class="btn btn-xs btn-danger" data-leave-seat="${id}">${t('players.stand')}</button>`;
  } else if (seat.kind === 'open' || seat.kind === 'ai') {
    html += `<button type="button" class="btn btn-xs btn-primary" data-take-seat="${id}">${t('players.sit')}</button>`;
  }
  if (isHost && !(seat.kind === 'human' && seat.peerId)) {
    html += `<button type="button" class="btn btn-xs" data-host-bot="${id}">${seat.kind === 'ai' ? t('players.open') : t('players.addBot')}</button>`;
  }
  return html;
}

function formatSeatAIConfig(id, seat, aiLevel, aiStrategy, canEdit) {
  if (seat.kind !== 'ai') return '';
  const level = resolveSeatAILevel(seat, aiLevel);
  const strategy = resolveSeatAIStrategy(seat, aiStrategy, isValidAIStrategy);
  const stratLabel = t(`ai.strategyShort.${strategy}`);

  if (!canEdit) {
    return `<div class="seat-ai-badge" data-seat-ai-badge="${id}">${escapeHtml(t('ai.botShort', { level }))} • ${escapeHtml(stratLabel)}</div>`;
  }

  const levelOptions = [1, 2, 3, 4, 5, 6, 7, 8]
    .map((lv) => `<option value="${lv}"${lv === level ? ' selected' : ''}>${lv}</option>`)
    .join('');
  const stratOptions = [...VALID_AI_STRATEGIES]
    .map((st) => `<option value="${st}"${st === strategy ? ' selected' : ''}>${escapeHtml(t(`ai.strategyShort.${st}`))}</option>`)
    .join('');

  return `
    <div class="seat-ai-config">
      <select class="seat-ai-level" data-seat-ai-level="${id}" aria-label="${escapeHtml(t('ai.seatLevelAria', { player: playerName(id) }))}">
        ${levelOptions}
      </select>
      <select class="seat-ai-strategy" data-seat-ai-strategy="${id}" aria-label="${escapeHtml(t('ai.seatStrategyAria', { player: playerName(id) }))}">
        ${stratOptions}
      </select>
    </div>
  `;
}

function formatMaterialDiff(id, view, mats) {
  if (view.eliminated[id]) return '';
  let bestOther = 0;
  for (let o = 0; o < 3; o++) {
    if (o !== id && !view.eliminated[o] && mats[o] > bestOther) bestOther = mats[o];
  }
  if (bestOther === 0) return '';
  const diff = mats[id] - bestOther;
  if (diff > 0) return ` <span class="plus">(+${diff})</span>`;
  if (diff < 0) return ` <span class="minus">(${diff})</span>`;
  return '';
}

function resolveStateLabel(id, view, isActive, inCheck, isFrozen, replayPly, aiThinking, seat, readyLobby) {
  if (view.winner === id) return t('players.stateWon');
  if (view.eliminated[id]) return t('players.stateElim');
  if (view.drawReason !== null) return t('players.stateDraw');
  if (readyLobby?.waiting && replayPly === null) {
    if (seat.kind === 'ai') return t('players.stateBotReady');
    if (seat.kind === 'open') return t('players.stateOpen');
    return readyLobby.ready?.[id] ? t('players.stateReady') : t('players.stateWaitingReady');
  }
  if (isFrozen) return t('players.stateFrozen');
  if (inCheck) return t('players.stateCheck');
  if (isActive && replayPly === null && aiThinking) return t('players.stateThinking');
  if (isActive) return t('players.stateMove');
  return t('players.stateWait');
}

export function renderPlayerCards(playersList, state, { onToggleSeat, onSeatAction, onSeatAIChange }) {
  const {
    engine, displayState: view, replayPly, seats, room, isHost, nick, spectatorMode,
    paused, aiThinking, aiLevel, aiStrategy = 'paranoid', baseTimeSec, clocksMs, clockActive, readyLobby,
  } = state;
  const mats = materialTotals(view.board);
  const canEditAI = Boolean(isHost && !spectatorMode);
  playersList.innerHTML = '';

  for (const pl of PLAYERS) {
    const id = pl.id;
    const seat = seats[id];
    const isElim = view.eliminated[id];
    const isFrozen = !isElim && Boolean(view.frozen?.[id]);
    const isActive = !view.isGameOver && view.turn === id;
    const inCheck = !isElim && view.isInCheck(id);
    const card = document.createElement('div');
    card.className = `player-card${isActive ? ' active' : ''}${isElim ? ' eliminated' : ''}${isFrozen ? ' frozen' : ''}`;

    const effectiveLevel = resolveSeatAILevel(seat, aiLevel);
    const displayNick = seat.kind === 'ai'
      ? t('ai.botShort', { level: effectiveLevel })
      : seat.peerId
        ? seat.peerId === room.selfId && room.online
          ? t('players.you', { nick })
          : seat.nick || t('status.human')
        : t('status.openSeat');
    const clockRunning = clockActive && replayPly === null && isActive && !paused && !readyLobby?.waiting && !engine.isGameOver && baseTimeSec > 0;
    const clockLow = baseTimeSec > 0 && !engine.eliminated[id] && clocksMs[id] < 30000;
    const caps = [...view.captured[id]].sort((a, b) => CAPTURE_SORT[a.type] - CAPTURE_SORT[b.type]);
    const capsHtml = caps
      .map((c) => `<svg class="cap-icon" viewBox="-18 -18 36 36"><g class="piece-p${c.fromOwner}">${PIECE_SVG[c.type]}</g></svg>`)
      .join('');

    card.innerHTML = `
      <div class="player-top">
        <div class="player-info">
          <span class="swatch p${id}"></span>
          <span class="player-name">${playerName(id)} • ${escapeHtml(displayNick)}</span>
        </div>
        <div class="clock-box${clockRunning ? ' running' : ''}${clockLow ? ' low' : ''}" data-clock-id="${id}">
          ${formatClock(clocksMs[id], baseTimeSec)}
        </div>
      </div>
      <div class="player-mid">
        <span class="player-state${inCheck ? ' check' : ''}${isFrozen ? ' frozen' : ''}">${resolveStateLabel(id, view, isActive, inCheck, isFrozen, replayPly, aiThinking, seat, readyLobby)}</span>
        <div class="seat-controls">${formatSeatControls(id, seat, room, isHost)}</div>
      </div>
      ${formatSeatAIConfig(id, seat, aiLevel, aiStrategy, canEditAI)}
      <div class="player-material">
        <div class="captured-strip">${capsHtml}</div>
        <div class="mat-score">${t('players.points', { count: mats[id] })}${formatMaterialDiff(id, view, mats)}</div>
      </div>
    `;
    playersList.appendChild(card);
  }

  playersList.querySelectorAll('[data-toggle-kind]').forEach((btn) => {
    btn.addEventListener('click', () => onToggleSeat(Number(btn.dataset.toggleKind)));
  });
  playersList.querySelectorAll('[data-take-seat]').forEach((btn) => {
    btn.addEventListener('click', () => onSeatAction(Number(btn.dataset.takeSeat), 'take'));
  });
  playersList.querySelectorAll('[data-leave-seat]').forEach((btn) => {
    btn.addEventListener('click', () => onSeatAction(Number(btn.dataset.leaveSeat), 'leave'));
  });
  playersList.querySelectorAll('[data-host-bot]').forEach((btn) => {
    btn.addEventListener('click', () => onSeatAction(Number(btn.dataset.hostBot), 'toggleBot'));
  });
  playersList.querySelectorAll('[data-seat-ai-level]').forEach((sel) => {
    sel.addEventListener('change', () => onSeatAIChange?.(Number(sel.dataset.seatAiLevel), { level: Number(sel.value) }));
  });
  playersList.querySelectorAll('[data-seat-ai-strategy]').forEach((sel) => {
    sel.addEventListener('change', () => onSeatAIChange?.(Number(sel.dataset.seatAiStrategy), { strategy: sel.value }));
  });
}
