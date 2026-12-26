import { PLAYERS } from '../chess/players.js';
import { fromId, yaltaLabel } from '../chess/squares.js';

export function renderTakebackControls(
  { takebackOfferBar, undoBtn },
  { engine, seats, room, isHost, spectatorMode, takeback, mySeat },
  { onTakebackVote, onDeclineTakeback }
) {
  const votes = Array.isArray(takeback?.votes) ? takeback.votes : [false, false, false];
  const humans = [0, 1, 2].filter((i) => seats[i]?.kind === 'human' && (engine.isGameOver || !engine.eliminated[i]));
  const pendingVotes = humans.filter((i) => votes[i]);
  const hasUndoableMove = engine.snapshots.length > 0 || (room.online && engine.history.length > 0);
  const showBar = room.online && !spectatorMode && hasUndoableMove && pendingVotes.length > 0;
  const canVoteOnline = room.online && !spectatorMode && hasUndoableMove && mySeat >= 0 && humans.includes(mySeat);

  if (undoBtn) {
    if (!room.online) {
      undoBtn.disabled = !isHost || spectatorMode || engine.snapshots.length === 0;
      undoBtn.textContent = 'Cofnij';
    } else {
      undoBtn.disabled = !canVoteOnline;
      if (canVoteOnline && votes[mySeat]) {
        undoBtn.textContent = takeback?.requester === mySeat ? 'Wycofaj cofnięcie' : 'Cofnij zgodę';
      } else if (showBar) {
        undoBtn.textContent = 'Zgoda na cofnięcie';
      } else {
        undoBtn.textContent = humans.length > 1 ? 'Poproś o cofnięcie' : 'Cofnij';
      }
    }
  }

  if (!takebackOfferBar) return;
  takebackOfferBar.classList.toggle('hidden', !showBar);
  if (!showBar) {
    takebackOfferBar.innerHTML = '';
    return;
  }

  const votesHtml = humans
    .map((id) => {
      const agreed = votes[id];
      return `<span class="vote-pill${agreed ? ' agreed' : ''}">${PLAYERS[id].name}${agreed ? ' ✓' : ' …'}</span>`;
    })
    .join('');

  const actionHtml = canVoteOnline
    ? `${!votes[mySeat] ? '<button type="button" class="btn btn-xs btn-primary" data-accept-takeback>Zgoda</button>' : ''}<button type="button" class="btn btn-xs btn-danger" data-decline-takeback>Odrzuć</button>`
    : '';

  takebackOfferBar.innerHTML = `
    <div class="draw-offer-head">
      <span>Prośba o cofnięcie (${pendingVotes.length}/${humans.length})</span>
      <div class="offer-inline-actions">${actionHtml}</div>
    </div>
    <div class="draw-offer-votes">${votesHtml}</div>
  `;

  takebackOfferBar.querySelector('[data-accept-takeback]')?.addEventListener('click', () => onTakebackVote?.('accept'));
  takebackOfferBar.querySelector('[data-decline-takeback]')?.addEventListener('click', () => onDeclineTakeback?.());
}

export function renderReadyLobbyBar(
  { readyLobbyBar },
  { engine, seats, room, spectatorMode, readyLobby, mySeat },
  { onToggleReady }
) {
  if (!readyLobbyBar) return;
  const active = Boolean(readyLobby?.enabled && engine.history.length === 0 && !engine.isGameOver && !spectatorMode);
  readyLobbyBar.classList.toggle('hidden', !active);
  if (!active) {
    readyLobbyBar.innerHTML = '';
    return;
  }

  const humans = [0, 1, 2].filter((i) => seats[i]?.kind === 'human');
  const readyFlags = Array.isArray(readyLobby.ready) ? readyLobby.ready : [false, false, false];
  const readyCount = humans.filter((i) => readyFlags[i]).length;

  const pillsHtml = humans
    .map((id) => {
      const isReady = readyFlags[id];
      if (!room.online) {
        return `<button type="button" class="btn btn-xs${isReady ? ' btn-ready-done' : ' btn-primary'}" data-ready-seat="${id}">${PLAYERS[id].name}: ${isReady ? 'Gotowy ✓' : 'Gotowy?'}</button>`;
      }
      return `<span class="vote-pill${isReady ? ' agreed' : ''}">${PLAYERS[id].name}${isReady ? ' ✓' : ' …'}</span>`;
    })
    .join('');

  const canClickReady = room.online && mySeat >= 0 && humans.includes(mySeat);
  const myReady = canClickReady && readyFlags[mySeat];
  const btnHtml = canClickReady
    ? `<button type="button" id="readyBtn" class="btn btn-xs${myReady ? ' btn-ready-done' : ' btn-primary'}">${myReady ? 'Gotowy ✓ (cofnij)' : 'Jestem gotowy'}</button>`
    : '';

  readyLobbyBar.innerHTML = `
    <div class="draw-offer-head">
      <span>Lobby gotowości (${readyCount}/${humans.length})</span>
      ${btnHtml}
    </div>
    <div class="draw-offer-votes">${pillsHtml}</div>
  `;

  readyLobbyBar.querySelector('#readyBtn')?.addEventListener('click', () => onToggleReady?.());
  readyLobbyBar.querySelectorAll('[data-ready-seat]').forEach((btn) => {
    btn.addEventListener('click', () => onToggleReady?.(Number(btn.dataset.readySeat)));
  });
}

export function renderPremoveBanner({ premoveBanner }, premoves, { onCancelPremove }) {
  if (!premoveBanner) return;
  const list = Array.isArray(premoves) ? premoves : [];
  premoveBanner.classList.toggle('hidden', list.length === 0);
  if (list.length === 0) {
    premoveBanner.replaceChildren();
    return;
  }

  const labels = list.map((pm) => {
    const a = fromId(pm.from);
    const b = fromId(pm.to);
    return `${PLAYERS[pm.owner].short}: ${yaltaLabel(a.p, a.f, a.r)}→${yaltaLabel(b.p, b.f, b.r)}`;
  });

  const textSpan = document.createElement('span');
  textSpan.textContent = `Premove: ${labels.join(' • ')} (PPM / Esc anuluje)`;
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.id = 'cancelPremoveBtn';
  cancelBtn.className = 'btn btn-xs';
  cancelBtn.textContent = 'Anuluj';
  cancelBtn.addEventListener('click', () => onCancelPremove?.());
  premoveBanner.replaceChildren(textSpan, cancelBtn);
}
