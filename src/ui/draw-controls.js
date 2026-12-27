import { playerName, t } from '../i18n/i18n.js';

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
    if (canAct && drawVotes[actionSeat]) drawBtn.textContent = t('actions.cancelDraw');
    else if (showDrawBar) drawBtn.textContent = t('actions.acceptDraw');
    else drawBtn.textContent = t('actions.offerDraw');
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
        return `<button type="button" class="btn btn-xs" data-draw-vote="${id}">${t('actions.drawVoteBtn', { player: playerName(id) })}</button>`;
      }
      return `<span class="vote-pill${agreed ? ' agreed' : ''}">${playerName(id)}${agreed ? ' ✓' : ' …'}</span>`;
    })
    .join('');
  const declineHtml = canAct
    ? `<button type="button" class="btn btn-xs btn-danger" data-decline-draw>${t('actions.decline')}</button>`
    : '';
  drawOfferBar.innerHTML = `
    <div class="draw-offer-head">
      <span>${t('actions.drawOfferTitle', { votes: pendingVotes.length, total: aliveHumans.length })}</span>
      ${declineHtml}
    </div>
    <div class="draw-offer-votes">${votesHtml}</div>
  `;
  drawOfferBar.querySelectorAll('[data-draw-vote]').forEach((btn) => {
    btn.addEventListener('click', () => onDrawVote?.(Number(btn.dataset.drawVote)));
  });
  drawOfferBar.querySelector('[data-decline-draw]')?.addEventListener('click', () => onDeclineDraw?.());
}
