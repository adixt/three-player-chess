import { AI_LEVELS } from '../ai/levels.js';
import { PLAYERS } from '../chess/players.js';
import { formatClock } from '../game/chess-clock.js';
import { escapeHtml } from './escape-html.js';
import { PIECE_SVG } from './piece-icons.js';

const PIECE_WEIGHTS = { Q: 9, R: 5, B: 3, N: 3, P: 1, K: 0 };
const CAPTURE_SORT = { Q: 0, R: 1, B: 2, N: 3, P: 4 };

export function createGamePanel({
  statusBanner, playersList, moveHistoryEl, moveCountEl,
  undoBtn, resetBtn, timeControlSelect, aiLevelSlider, aiLevelLabel, pauseBtn,
  onToggleSeat, onSeatAction,
}) {
  function render({ engine, seats, room, isHost, nick, paused, aiThinking, aiLevel, baseTimeSec, clocksMs, clockActive }) {
    // Status banner
    statusBanner.classList.remove('check', 'winner', 'thinking');
    if (engine.winner !== null) {
      statusBanner.textContent = `Zwycięstwo: ${PLAYERS[engine.winner].name}!`;
      statusBanner.classList.add('winner');
    } else if (paused) {
      statusBanner.textContent = `Pauza • Tura: ${PLAYERS[engine.turn].name}`;
    } else if (aiThinking) {
      statusBanner.textContent = `${PLAYERS[engine.turn].name} (Bot AI) myśli...`;
      statusBanner.classList.add('thinking');
    } else {
      const cur = PLAYERS[engine.turn];
      const inCheck = engine.isInCheck(engine.turn);
      const seat = seats[engine.turn];
      const who = seat.kind === 'ai' ? 'Bot AI' : room.online ? seat.nick || 'Wolne miejsce' : 'Człowiek';
      statusBanner.textContent = inCheck
        ? `SZACH! Tura: ${cur.name} (${who})`
        : `Tura: ${cur.name} (${who})`;
      if (inCheck) statusBanner.classList.add('check');
    }
    // Karty graczy, zegary, zbite figury
    const mats = materialTotals(engine.board);
    playersList.innerHTML = '';
    for (const pl of PLAYERS) {
      const id = pl.id;
      const seat = seats[id];
      const isElim = engine.eliminated[id];
      const isActive = engine.winner === null && engine.turn === id;
      const inCheck = !isElim && engine.isInCheck(id);
      const card = document.createElement('div');
      card.className = `player-card${isActive ? ' active' : ''}${isElim ? ' eliminated' : ''}`;
      let stateText = 'Oczekuje';
      if (engine.winner === id) stateText = 'Wygrana';
      else if (isElim) stateText = 'Wyeliminowany';
      else if (inCheck) stateText = 'SZACH';
      else if (isActive && aiThinking) stateText = 'Myśli...';
      else if (isActive) stateText = 'Ruch';
      const displayNick =
        seat.kind === 'ai'
          ? `Bot AI (poz. ${aiLevel})`
          : seat.peerId
            ? seat.peerId === room.selfId && room.online
              ? `${nick} (Ty)`
              : seat.nick || 'Człowiek'
            : 'Wolne miejsce';
      const clockRunning = clockActive && isActive && !paused && engine.winner === null && baseTimeSec > 0;
      const clockLow = baseTimeSec > 0 && !isElim && clocksMs[id] < 30000;
      // Porównanie materiału z najsilniejszym żywym przeciwnikiem
      let bestOther = 0;
      for (let o = 0; o < 3; o++) {
        if (o !== id && !engine.eliminated[o] && mats[o] > bestOther) bestOther = mats[o];
      }
      const diff = mats[id] - bestOther;
      const diffHtml =
        isElim || bestOther === 0
          ? ''
          : diff > 0
            ? ` <span class="plus">(+${diff})</span>`
            : diff < 0
              ? ` <span class="minus">(${diff})</span>`
              : '';
      const caps = [...engine.captured[id]].sort((a, b) => CAPTURE_SORT[a.type] - CAPTURE_SORT[b.type]);
      const capsHtml = caps
        .map(
          (c) =>
            `<svg class="cap-icon" viewBox="-18 -18 36 36"><g class="piece-p${c.fromOwner}">${PIECE_SVG[c.type]}</g></svg>`
        )
        .join('');
      // Przyciski wyboru miejsca (Offline vs Online P2P)
      let controlsHtml = '';
      if (!room.online) {
        controlsHtml = `
          <button type="button" class="btn btn-xs" data-toggle-kind="${id}">
            ${seat.kind === 'ai' ? 'Bot AI' : 'Człowiek'}
          </button>
        `;
      } else {
        const isMine = seat.kind === 'human' && seat.peerId === room.selfId;
        if (isMine) {
          controlsHtml += `<button type="button" class="btn btn-xs btn-danger" data-leave-seat="${id}">Wstań</button>`;
        } else if (seat.kind === 'open' || seat.kind === 'ai') {
          controlsHtml += `<button type="button" class="btn btn-xs btn-primary" data-take-seat="${id}">Usiądź</button>`;
        }
        if (isHost && !(seat.kind === 'human' && seat.peerId)) {
          controlsHtml += `<button type="button" class="btn btn-xs" data-host-bot="${id}">${seat.kind === 'ai' ? 'Otwórz' : 'Dodaj Bota'}</button>`;
        }
      }
      card.innerHTML = `
        <div class="player-top">
          <div class="player-info">
            <span class="swatch p${id}"></span>
            <span class="player-name">${pl.name} • ${escapeHtml(displayNick)}</span>
          </div>
          <div class="clock-box${clockRunning ? ' running' : ''}${clockLow ? ' low' : ''}" data-clock-id="${id}">
            ${formatClock(clocksMs[id], baseTimeSec)}
          </div>
        </div>
        <div class="player-mid">
          <span class="player-state${inCheck ? ' check' : ''}">${stateText}</span>
          <div class="seat-controls">${controlsHtml}</div>
        </div>
        <div class="player-material">
          <div class="captured-strip">${capsHtml}</div>
          <div class="mat-score">${mats[id]} pkt${diffHtml}</div>
        </div>
      `;
      playersList.appendChild(card);
    }
    // Podpięcie zdarzeń przycisków w kartach graczy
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
    // Historia ruchów
    moveHistoryEl.innerHTML = '';
    engine.history.forEach((entry, idx) => {
      const li = document.createElement('li');
      const pl = PLAYERS[entry.owner];
      li.innerHTML = `<span><span class="tag tag-p${entry.owner}">${idx + 1}. ${pl.short}</span> ${escapeHtml(entry.notation)}</span>`;
      moveHistoryEl.appendChild(li);
    });
    moveHistoryEl.scrollTop = moveHistoryEl.scrollHeight;
    moveCountEl.textContent = `${engine.history.length} ruchów`;
    // Kontrolki Hosta / lokalne
    const allowHostControls = isHost;
    undoBtn.disabled = !allowHostControls || engine.snapshots.length === 0;
    resetBtn.disabled = !allowHostControls;
    timeControlSelect.disabled = !allowHostControls;
    aiLevelSlider.disabled = !allowHostControls;
    pauseBtn.disabled = !allowHostControls;
    pauseBtn.textContent = paused ? 'Wznów' : 'Pauza';
    pauseBtn.classList.toggle('btn-paused', paused);
    aiLevelLabel.textContent = AI_LEVELS[aiLevel].label;
  }

  function updateClock(owner, ms, baseTimeSec) {
    const node = playersList.querySelector(`[data-clock-id="${owner}"]`);
    if (!node) return;
    node.textContent = formatClock(ms, baseTimeSec);
    node.classList.toggle('low', ms < 30000);
  }

  return { render, updateClock };
}

function materialTotals(board) {
  const materials = [0, 0, 0];
  for (const piece of board) {
    if (piece) materials[piece.owner] += PIECE_WEIGHTS[piece.type] || 0;
  }
  return materials;
}
