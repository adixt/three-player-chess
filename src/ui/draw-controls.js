import { PLAYERS } from '../chess/players.js';

export function renderDrawAndGameActions(
  { drawOfferBar, drawBtn, resignBtn, rematchBtn },
  { engine, seats, room, isHost, drawVotes, actionSeat },
  { onDrawVote, onDeclineDraw }
) {
  const canAct = !engine.isGameOver && actionSeat >= 0;
  const aliveHumans = [0, 1, 2].filter((i) => !engine.eliminated[i] && seats[i].kind === 'human');
  const pendingVotes = aliveHumans.filter((i) => drawVotes[i]);
  const showDrawBar = !engine.isGameOver && pendingVotes.length > 0;

  if (drawBtn) {
    drawBtn.disabled = !canAct;
    if (canAct && drawVotes[actionSeat]) drawBtn.textContent = 'Cofnij remis';
    else if (showDrawBar) drawBtn.textContent = 'Zaakceptuj remis';
    else drawBtn.textContent = 'Zaproponuj remis';
  }
  if (resignBtn) resignBtn.disabled = !canAct;
  if (rematchBtn) {
    rematchBtn.classList.toggle('hidden', !engine.isGameOver);
    rematchBtn.disabled = !isHost || !engine.isGameOver;
  }

  if (!drawOfferBar) return;
  drawOfferBar.classList.toggle('hidden', !showDrawBar);
  if (!showDrawBar) {
    drawOfferBar.innerHTML = '';
    return;
  }

  const votesHtml = aliveHumans
    .map((id) => {
      const agreed = drawVotes[id];
      if (!agreed && !room.online) {
        return `<button type="button" class="btn btn-xs" data-draw-vote="${id}">Zgoda: ${PLAYERS[id].name}</button>`;
      }
      return `<span class="vote-pill${agreed ? ' agreed' : ''}">${PLAYERS[id].name}${agreed ? ' ✓' : ' …'}</span>`;
    })
    .join('');
  const declineHtml = canAct
    ? '<button type="button" class="btn btn-xs btn-danger" data-decline-draw>Odrzuć</button>'
    : '';
  drawOfferBar.innerHTML = `
    <div class="draw-offer-head">
      <span>Propozycja remisu (${pendingVotes.length}/${aliveHumans.length})</span>
      ${declineHtml}
    </div>
    <div class="draw-offer-votes">${votesHtml}</div>
  `;
  drawOfferBar.querySelectorAll('[data-draw-vote]').forEach((btn) => {
    btn.addEventListener('click', () => onDrawVote?.(Number(btn.dataset.drawVote)));
  });
  drawOfferBar.querySelector('[data-decline-draw]')?.addEventListener('click', () => onDeclineDraw?.());
}
