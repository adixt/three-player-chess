import { expect, test } from '@playwright/test';
import { routeNostrRelay } from './nostr-relay.js';

async function squareCenter(page, square) {
  return page.locator(`[data-sq="${square}"]`).evaluate((polygon) => {
    const points = Array.from(polygon.points);
    const center = new DOMPoint(
      points.reduce((sum, point) => sum + point.x, 0) / points.length,
      points.reduce((sum, point) => sum + point.y, 0) / points.length,
    );
    const { x, y } = center.matrixTransform(polygon.getScreenCTM());
    return { x, y };
  });
}

async function clickSquare(page, square) {
  await page.locator(`[data-sq="${square}"]`).scrollIntoViewIfNeeded();
  const { x, y } = await squareCenter(page, square);
  await page.mouse.click(x, y);
}

async function dragBetween(page, from, to, button = 'left') {
  const start = await squareCenter(page, from);
  const end = await squareCenter(page, to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down({ button });
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up({ button });
}

async function useHumanSeats(page) {
  await page.locator('[data-toggle-kind="1"]').click();
  await page.locator('[data-toggle-kind="2"]').click();
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  await page.addStyleTag({ content: '#boardRotator { transition: none !important; }' });
  await expect(page.locator('.square-poly')).toHaveCount(96);
});

test('local moves update the turn, history, automatic rotation and undo', async ({ page }) => {
  await useHumanSeats(page);
  await expect(page.locator('.piece-group')).toHaveCount(48);
  await expect(page.locator('#undoBtn')).toBeDisabled();
  await clickSquare(page, 12);
  await expect(page.locator('.move-dot')).toHaveCount(2);
  await clickSquare(page, 28);
  await expect(page.locator('#statusBanner')).toContainText('Tura: Czarne');
  await expect(page.locator('#moveHistory li')).toHaveText('1. B e2-e4');
  await expect(page.locator('[data-rotate="240"]')).toHaveClass(/active/);

  await page.locator('#undoBtn').click();
  await expect(page.locator('#moveCount')).toHaveText('0 ruchów');
  await expect(page.locator('[data-rotate="0"]')).toHaveClass(/active/);
  await clickSquare(page, 12);
  await expect(page.locator('.move-dot')).toHaveCount(2);
});

test('manual rotation, tactical annotations and drag and drop work together', async ({ page }) => {
  await useHumanSeats(page);
  await page.locator('#autoRotateToggle').uncheck();
  await page.locator('[data-rotate="120"]').click();
  await expect(page.locator('#boardRotator')).toHaveCSS('transform', /matrix\(-0.5,/);

  await dragBetween(page, 8, 24, 'right');
  await expect(page.locator('.annotation-layer line')).toHaveCount(1);
  await dragBetween(page, 8, 24, 'right');
  await expect(page.locator('.annotation-layer line')).toHaveCount(0);
  await dragBetween(page, 8, 24);
  await expect(page.locator('#moveHistory li')).toHaveText('1. B a2-a4');
  await expect(page.locator('[data-rotate="120"]')).toHaveClass(/active/);

  await page.locator('#resetBtn').click();
  await expect(page.locator('#moveCount')).toHaveText('0 ruchów');
  await expect(page.locator('[data-rotate="0"]')).toHaveClass(/active/);
});

test('the AI responds from a Web Worker and undo returns to the human', async ({ page }) => {
  await page.locator('[data-toggle-kind="2"]').click();
  await page.locator('#aiLevelSlider').fill('1');
  await expect(page.locator('#aiLevelLabel')).toContainText('Nowicjusz');
  expect(page.workers()).toHaveLength(1);

  await clickSquare(page, 12);
  await clickSquare(page, 20);
  await expect(page.locator('#moveCount')).toHaveText('2 ruchów');
  await expect(page.locator('#statusBanner')).toContainText('Tura: Czerwone');
  await page.locator('#undoBtn').click();
  await expect(page.locator('#moveCount')).toHaveText('0 ruchów');
  await expect(page.locator('#statusBanner')).toContainText('Tura: Białe');
});

test('the clock starts after the first move and pause prevents timeout', async ({ page }) => {
  await page.clock.install();
  await useHumanSeats(page);
  await page.locator('#timeControlSelect').selectOption('180|2');
  await expect(page.locator('[data-clock-id="1"]')).toHaveText('3:00');
  await clickSquare(page, 12);
  await clickSquare(page, 20);
  await page.locator('#pauseBtn').click();
  await page.clock.fastForward(181_000);
  await expect(page.locator('#moveCount')).toHaveText('1 ruchów');
  await expect(page.locator('#statusBanner')).toContainText('Pauza');

  await page.locator('#pauseBtn').click();
  await page.clock.fastForward(181_000);
  await expect(page.locator('#moveHistory li').last()).toContainText('czas (eliminacja)');
  await expect(page.locator('.piece-group.piece-p1')).toHaveCount(0);
  await expect(page.locator('#statusBanner')).toContainText('Tura: Czerwone');
});

test('local chat treats messages as text and saves the nickname', async ({ page }) => {
  await page.locator('#nickInput').fill('Ada');
  await page.locator('#nickInput').press('Tab');
  await page.locator('[data-quick="Sojusz?"]').click();
  await expect(page.locator('.chat-msg').last()).toHaveText('Ada:Sojusz?');
  await page.locator('#chatInput').fill(' <b>Dobry ruch!</b> ');
  await page.locator('#chatInput').press('Enter');
  await expect(page.locator('.chat-msg').last()).toHaveText('Ada:<b>Dobry ruch!</b>');
  await expect(page.locator('.chat-msg b')).toHaveCount(0);
  await page.locator('#soundBtn').click();
  await expect(page.locator('#soundBtn')).toHaveText('Dźwięk: Wył');
  await page.reload();
  await expect(page.locator('#nickInput')).toHaveValue('Ada');
});

test('a pawn can cancel promotion and then deliberately underpromote', async ({ page }) => {
  await page.clock.install();
  await useHumanSeats(page);
  await page.locator('#autoRotateToggle').uncheck();
  await page.locator('#timeControlSelect').selectOption('0|0');
  const turns = [
    [[1, 18], [33, 50], [75, 91]],
    [[18, 1], [50, 33], [91, 28]],
    [[1, 18], [33, 50], [28, 20]],
    [[18, 1], [50, 33], [20, 11]],
    [[3, 11], [33, 50], [74, 82]],
    [[12, 28], [50, 33], [67, 74]],
    [[28, 91], [33, 50], [76, 84]],
    [[91, 83], [50, 33], [65, 80]],
    [[83, 75], [33, 50], [68, 76]],
  ];
  for (const [index, [from, to]] of turns.flat().entries()) {
    await clickSquare(page, from);
    await expect(page.locator('.overlay-selected')).toHaveCount(1);
    await clickSquare(page, to);
    await expect(page.locator('#moveHistory li'), `Move ${index + 1}: ${from} → ${to}`).toHaveCount(index + 1);
  }
  await expect(page.locator('#moveCount')).toHaveText('27 ruchów');

  await clickSquare(page, 75);
  await clickSquare(page, 67);
  const promotion = page.getByRole('dialog', { name: 'Wybierz figurę promocji' });
  await expect(promotion).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(promotion).toBeHidden();
  await expect(page.locator('#moveCount')).toHaveText('27 ruchów');

  await clickSquare(page, 67);
  await expect(promotion).toBeVisible();
  await page.clock.runFor(250);
  await promotion.getByRole('button', { name: 'Skoczek' }).press('Enter');
  await expect(promotion).toBeHidden();
  await expect(page.locator('#moveHistory li').last()).toContainText('e11-e12=N');
});

test('two browsers join by link, exchange moves and chat, then transfer hosting', async ({ page, context }) => {
  test.setTimeout(60_000);
  if (!process.env.CHESS_PUBLIC_RELAYS) await routeNostrRelay(context);
  const second = await context.newPage();
  await page.locator('#createRoomBtn').click();
  await expect(page.locator('#netPill')).toContainText('Online', { timeout: 15_000 });
  const link = page.url();
  expect(new URL(link).searchParams.get('room')).toMatch(/^SZACHY-/);
  await second.goto(link);

  await expect(page.locator('#netPill')).toContainText('2 os.', { timeout: 30_000 });
  await expect(second.locator('#netPill')).toContainText('2 os.');
  const firstIsHost = (await page.locator('#roomRoleTag').textContent())?.includes('Host');
  const [host, guest] = firstIsHost ? [page, second] : [second, page];
  await expect(guest.locator('#roomRoleTag')).toContainText('Gość');
  await expect(guest.locator('#resetBtn')).toBeDisabled();
  await guest.locator('[data-take-seat="1"]').click();
  await expect(guest.locator('[data-leave-seat="1"]')).toBeVisible();
  await expect(guest.locator('#roomRoleTag')).toHaveText('Gość');
  await guest.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'));

  await clickSquare(host, 12);
  await clickSquare(host, 20);
  await expect(guest.locator('#moveHistory li')).toHaveText('1. B e2-e3');
  await clickSquare(guest, 44);
  await clickSquare(guest, 52);
  await expect(host.locator('#moveHistory li').last()).toHaveText('2. Cz d7-d6');

  await guest.locator('[data-quick="Dobry ruch!"]').click();
  await expect(host.locator('.chat-msg').last()).toContainText('Dobry ruch!');
  await host.locator('#leaveRoomBtn').click();
  await expect(host.locator('#netPill')).toHaveText('Offline');
  expect(new URL(host.url()).searchParams.has('room')).toBe(false);
  await expect(guest.locator('#roomRoleTag')).toHaveText('Jesteś Hostem');
  await expect(guest.locator('#resetBtn')).toBeEnabled();
  await expect(guest.locator('#moveCount')).toHaveText('2 ruchów');
});

test('local players can resign and agree on a draw', async ({ page }) => {
  await useHumanSeats(page);
  await page.locator('#resignBtn').click();
  await expect(page.locator('.piece-group.piece-p0')).toHaveCount(0);
  await expect(page.locator('#moveHistory li').last()).toContainText('poddanie');
  await expect(page.locator('#statusBanner')).toContainText('Tura: Czarne');

  await page.locator('#drawBtn').click();
  await expect(page.locator('#drawOfferBar')).toBeVisible();
  await expect(page.locator('#drawOfferBar')).toContainText('Propozycja remisu (1/2)');
  await page.locator('[data-draw-vote="2"]').click();
  await expect(page.locator('#statusBanner')).toContainText('Remis — porozumienie graczy');
  await expect(page.locator('#statusBanner')).toHaveClass(/draw/);
  await expect(page.locator('#drawBtn')).toBeDisabled();
  await expect(page.locator('#resignBtn')).toBeDisabled();
});

test('two browsers negotiate a draw and resign over P2P', async ({ page, context }) => {
  test.setTimeout(60_000);
  if (!process.env.CHESS_PUBLIC_RELAYS) await routeNostrRelay(context);
  const second = await context.newPage();
  await page.locator('#createRoomBtn').click();
  await expect(page.locator('#netPill')).toContainText('Online', { timeout: 15_000 });
  const link = page.url();
  await second.goto(link);

  await expect(page.locator('#netPill')).toContainText('2 os.', { timeout: 30_000 });
  await expect(second.locator('#netPill')).toContainText('2 os.');
  const firstIsHost = (await page.locator('#roomRoleTag').textContent())?.includes('Host');
  const [host, guest] = firstIsHost ? [page, second] : [second, page];
  await guest.locator('[data-take-seat="1"]').click();
  await expect(guest.locator('[data-leave-seat="1"]')).toBeVisible();

  await host.locator('#drawBtn').click();
  await expect(guest.locator('#drawOfferBar')).toBeVisible();
  await guest.locator('[data-decline-draw]').click();
  await expect(host.locator('#drawOfferBar')).toBeHidden();

  await host.locator('#drawBtn').click();
  await expect(guest.locator('#drawBtn')).toHaveText('Zaakceptuj remis');
  await guest.locator('#drawBtn').click();
  await expect(host.locator('#statusBanner')).toContainText('Remis — porozumienie graczy');
  await expect(guest.locator('#statusBanner')).toContainText('Remis — porozumienie graczy');

  await host.locator('#resetBtn').click();
  await expect(guest.locator('#resignBtn')).toBeEnabled();
  await guest.locator('#resignBtn').click();
  await expect(host.locator('.piece-group.piece-p1')).toHaveCount(0);
  await expect(guest.locator('.piece-group.piece-p1')).toHaveCount(0);
  await expect(host.locator('#moveHistory li').last()).toContainText('poddanie');
  await expect(guest.locator('#moveHistory li').last()).toContainText('poddanie');
});

test('autosave prompts to resume after reload and clears after reset', async ({ page }) => {
  await useHumanSeats(page);
  await clickSquare(page, 12);
  await clickSquare(page, 28);
  await expect(page.locator('#moveCount')).toHaveText('1 ruchów');

  await page.reload();
  const resumeDialog = page.getByRole('dialog', { name: 'Wznów ostatnią grę' });
  await expect(resumeDialog).toBeVisible();
  await page.locator('#resumeGameBtn').click();
  await expect(resumeDialog).toBeHidden();
  await expect(page.locator('#moveCount')).toHaveText('1 ruchów');
  await expect(page.locator('#moveHistory li')).toHaveText('1. B e2-e4');

  await page.locator('#resetBtn').click();
  await expect(page.locator('#moveCount')).toHaveText('0 ruchów');
  await page.reload();
  await expect(resumeDialog).toBeHidden();
});

test('interactive replay navigates history via clicks, buttons and keyboard', async ({ page }) => {
  await useHumanSeats(page);
  await page.locator('#autoRotateToggle').uncheck();
  await clickSquare(page, 12);
  await clickSquare(page, 28);
  await clickSquare(page, 44);
  await clickSquare(page, 52);
  await clickSquare(page, 76);
  await clickSquare(page, 92);
  await expect(page.locator('#moveCount')).toHaveText('3 ruchów');

  await page.locator('#moveHistory li[data-ply="1"]').click();
  await expect(page.locator('#statusBanner')).toHaveClass(/replay/);
  await expect(page.locator('#statusBanner')).toContainText('ruch 1/3');
  await expect(page.locator('#moveHistory li[data-ply="1"]')).toHaveClass(/active-ply/);

  await page.keyboard.press('Home');
  await expect(page.locator('#statusBanner')).toContainText('pozycja startowa');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#statusBanner')).toContainText('ruch 1/3');
  await page.locator('#replayNextBtn').click();
  await expect(page.locator('#statusBanner')).toContainText('ruch 2/3');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#statusBanner')).toContainText('ruch 1/3');
  await page.keyboard.press('End');
  await expect(page.locator('#statusBanner')).not.toHaveClass(/replay/);
  await expect(page.locator('#statusBanner')).toContainText('Tura: Białe');
});

test('rematch rotates colors after a finished game', async ({ page }) => {
  await page.locator('[data-toggle-kind="2"]').click(); // Białe=Człowiek, Czarne=Bot AI, Czerwone=Człowiek
  await page.locator('#nickInput').fill('Ada');
  await page.locator('#nickInput').press('Tab');

  await expect(page.locator('.player-card').nth(1)).toContainText('Bot AI');
  await page.locator('#drawBtn').click();
  await page.locator('[data-draw-vote="2"]').click();
  await expect(page.locator('#statusBanner')).toContainText('Remis — porozumienie graczy');

  await expect(page.locator('#rematchBtn')).toBeVisible();
  await page.locator('#rematchBtn').click();
  await expect(page.locator('#moveCount')).toHaveText('0 ruchów');
  await expect(page.locator('.player-card').nth(2)).toContainText('Bot AI');
  await expect(page.locator('#rematchBtn')).toBeHidden();
});

test('export and import dialog restores PGN3, loads FEN3 and reports invalid input', async ({ page }) => {
  await useHumanSeats(page);
  await page.locator('#autoRotateToggle').uncheck();
  await clickSquare(page, 12);
  await clickSquare(page, 28);
  await clickSquare(page, 44);
  await clickSquare(page, 52);

  await page.locator('#importBtn').click();
  const dialog = page.getByRole('dialog', { name: 'Import / Eksport (FEN3 / PGN3)' });
  await expect(dialog).toBeVisible();
  const pgn = await page.locator('#notationInput').inputValue();
  expect(pgn).toContain('W:e2-e4');
  await page.locator('#showFenBtn').click();
  const fen = await page.locator('#notationInput').inputValue();
  expect(fen).toContain(';');

  // Błędny zapis pokazuje komunikat i zostawia dialog otwarty
  await page.locator('#notationInput').fill('1. W:e2-e9');
  await page.locator('#importApplyBtn').click();
  await expect(page.locator('#importNotice')).toHaveClass(/error/);
  await expect(dialog).toBeVisible();
  await page.locator('#importCloseBtn').click();

  // Reset i import PGN3
  await page.locator('#resetBtn').click();
  await expect(page.locator('#moveCount')).toHaveText('0 ruchów');
  await page.locator('#importBtn').click();
  await page.locator('#notationInput').fill(pgn);
  await page.locator('#importApplyBtn').click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#moveCount')).toHaveText('2 ruchów');
  await expect(page.locator('#moveHistory li').last()).toHaveText('2. Cz d7-d6');

  // Import FEN3
  await page.locator('#importBtn').click();
  await page.locator('#notationInput').fill(fen);
  await page.locator('#importApplyBtn').click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#moveCount')).toHaveText('0 ruchów');
  await expect(page.locator('#statusBanner')).toContainText('Tura: Czerwone');
});

test('rosette helper and attacker preview highlight lines and threatening pieces', async ({ page }) => {
  await useHumanSeats(page);
  await page.locator('#rosetteBtn').click();
  await expect(page.locator('#rosetteBtn')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.rosette-line')).toHaveCount(12);

  await page.locator('#attackersBtn').click();
  await expect(page.locator('#boardHelperInfo')).toBeVisible();
  expect(await page.locator('.attacker-dot').count()).toBeGreaterThan(0);

  await clickSquare(page, 20); // pole e3 atakowane przez białe piony
  await expect(page.locator('#boardHelperInfo')).toContainText('Białe');
  await expect(page.locator('.attacker-source-ring').first()).toBeVisible();
});

test('touch arrow mode draws and clears arrows without moving pieces', async ({ page }) => {
  await useHumanSeats(page);
  await page.locator('#arrowModeBtn').click();
  await expect(page.locator('#arrowPalette')).toBeVisible();
  await page.locator('[data-arrow-color="red"]').click();

  await dragBetween(page, 12, 28, 'left');
  await expect(page.locator('.annotation-layer line')).toHaveCount(1);
  await expect(page.locator('#moveCount')).toHaveText('0 ruchów');

  await page.locator('#clearArrowsBtn').click();
  await expect(page.locator('.annotation-layer line')).toHaveCount(0);

  await page.locator('#arrowModeBtn').click();
  await expect(page.locator('#arrowPalette')).toBeHidden();
  await dragBetween(page, 12, 28, 'left');
  await expect(page.locator('#moveCount')).toHaveText('1 ruchów');
});

test('mobile tabs switch sidebar panels on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#mobileTabs')).toBeVisible();
  await expect(page.locator('[data-tab-panel="players"]')).toBeVisible();
  await expect(page.locator('[data-tab-panel="p2p"]')).toBeHidden();

  await page.locator('#mobileTabs [data-tab="p2p"]').click();
  await expect(page.locator('[data-tab-panel="p2p"]')).toBeVisible();
  await expect(page.locator('[data-tab-panel="players"]')).toBeHidden();

  await page.locator('#mobileTabs [data-tab="chat"]').click();
  await expect(page.locator('[data-tab-panel="chat"]')).toBeVisible();

  await page.locator('#mobileTabs [data-tab="history"]').click();
  await expect(page.locator('[data-tab-panel="history"]')).toBeVisible();

  await page.locator('#mobileTabs [data-tab="ai"]').click();
  await expect(page.locator('.ai-panel')).toBeVisible();
  await expect(page.locator('.rules-note')).toBeVisible();
});

test('P2P connection displays active relay and measures live ping', async ({ page, context }) => {
  test.setTimeout(60_000);
  if (!process.env.CHESS_PUBLIC_RELAYS) await routeNostrRelay(context);
  const second = await context.newPage();
  await page.locator('#createRoomBtn').click();
  await expect(page.locator('#netPill')).toContainText('Online', { timeout: 15_000 });
  const link = page.url();
  await second.goto(link);

  await expect(page.locator('#netPill')).toContainText('2 os.', { timeout: 30_000 });
  await expect(page.locator('#relayBadge')).toHaveText('Nostr');
  await expect(second.locator('#relayBadge')).toHaveText('Nostr');
  await expect(page.locator('#pingBadge')).toContainText('ms', { timeout: 15_000 });
  await expect(second.locator('#pingBadge')).toContainText('ms', { timeout: 15_000 });
});

test('rule variants turn eliminated pieces into dead obstacles and lock mid-game', async ({ page }) => {
  await useHumanSeats(page);
  await page.locator('#variantSelect').selectOption('dead-obstacles');
  await expect(page.locator('#variantSelect')).toHaveValue('dead-obstacles');

  await clickSquare(page, 12);
  await clickSquare(page, 28);
  await expect(page.locator('#variantSelect')).toBeDisabled();

  await page.locator('#resignBtn').click();
  await expect(page.locator('.piece-group.piece-p1')).toHaveCount(0);
  await expect(page.locator('.piece-group.piece-p3')).toHaveCount(16);

  await page.locator('#resetBtn').click();
  await expect(page.locator('#variantSelect')).toBeEnabled();
  await page.locator('#variantSelect').selectOption('sudden-death');
  await expect(page.locator('#variantSelect')).toHaveValue('sudden-death');
});

test('shared replay link opens read-only spectator mode and exits cleanly', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await useHumanSeats(page);
  await clickSquare(page, 12);
  await clickSquare(page, 28);
  await clickSquare(page, 44);
  await clickSquare(page, 52);
  await expect(page.locator('#moveCount')).toHaveText('2 ruchów');

  await page.locator('#shareReplayBtn').click();
  const importDialog = page.getByRole('dialog', { name: 'Import / Eksport (FEN3 / PGN3)' });
  const copiedMsg = page.locator('#chatMessages').getByText('Skopiowano link do powtórki do schowka.');
  await expect(copiedMsg.or(importDialog)).toBeVisible();
  const shareUrl = (await importDialog.isVisible())
    ? await page.locator('#notationInput').inputValue()
    : await page.evaluate(() => navigator.clipboard.readText());
  expect(shareUrl).toContain('replay=');

  const viewer = await context.newPage();
  await viewer.goto(shareUrl);
  await expect(viewer.locator('#spectatorBar')).toBeVisible();
  await expect(viewer.locator('#netPill')).toHaveText('Powtórka (Obserwator)');
  await expect(viewer.locator('#moveCount')).toHaveText('2 ruchów');
  await expect(viewer.locator('#resignBtn')).toBeDisabled();

  await viewer.keyboard.press('Home');
  await expect(viewer.locator('#statusBanner')).toContainText('pozycja startowa');
  await viewer.keyboard.press('ArrowRight');
  await expect(viewer.locator('#statusBanner')).toContainText('ruch 1/2');
  await viewer.keyboard.press('End');
  await expect(viewer.locator('#statusBanner')).not.toHaveClass(/replay/);

  await viewer.locator('#exitSpectatorBtn').click();
  await expect(viewer.locator('#spectatorBar')).toBeHidden();
  await expect(viewer).not.toHaveURL(/replay=/);
  await expect(viewer.locator('#moveCount')).toHaveText('0 ruchów');
});

test('replay shows 3-player eval bar, engine hint arrow and interactive evaluation chart', async ({ page }) => {
  await useHumanSeats(page);
  await page.locator('#autoRotateToggle').uncheck();
  await clickSquare(page, 12);
  await clickSquare(page, 28);
  await clickSquare(page, 44);
  await clickSquare(page, 52);
  await expect(page.locator('#moveCount')).toHaveText('2 ruchów');
  await expect(page.locator('#evalBar')).toBeHidden();

  // Wejście w Replay uruchamia leniwie analizator w Web Workerze
  await page.locator('#replayPrevBtn').click();
  await expect(page.locator('#evalBar')).toBeVisible();
  await expect(page.locator('#evalChartPanel')).toBeVisible();
  await expect(page.locator('#evalHintText')).toContainText('Najlepszy ruch', { timeout: 10_000 });
  await expect(page.locator('.engine-hint-layer line.engine-hint-arrow')).toHaveCount(1);
  // Warstwa podpowiedzi silnika jest oddzielona od strzałek użytkownika
  await expect(page.locator('.annotation-layer line')).toHaveCount(0);

  // Przełącznik strzałki ukrywa i pokazuje linię silnika
  await page.locator('#evalHintToggleBtn').click();
  await expect(page.locator('#evalHintToggleBtn')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.engine-hint-layer line.engine-hint-arrow')).toHaveCount(0);
  await page.locator('#evalHintToggleBtn').click();
  await expect(page.locator('.engine-hint-layer line.engine-hint-arrow')).toHaveCount(1);

  // Kliknięcie kolumny na wykresie przenosi do wybranego półruchu
  await page.locator('#evalChartSvg [data-chart-ply="0"]').click();
  await expect(page.locator('#statusBanner')).toContainText('pozycja startowa');
  await page.locator('#replayEndBtn').click();
  await expect(page.locator('#evalBar')).toBeHidden();
  await expect(page.locator('#evalChartPanel')).toBeHidden();
});

test('series scoreboard updates across rematches and archive reopens finished games', async ({ page }) => {
  await useHumanSeats(page);
  await page.locator('#nickInput').fill('Ada');
  await page.locator('#nickInput').press('Tab');

  await clickSquare(page, 12);
  await clickSquare(page, 28);
  // Pierwsza partia: po ruchu Białych jest tura Czarnych (1), więc #drawBtn głosuje za 1
  await page.locator('#drawBtn').click();
  await page.locator('[data-draw-vote="0"]').click();
  await page.locator('[data-draw-vote="2"]').click();
  await expect(page.locator('#statusBanner')).toContainText('Remis — porozumienie graczy');

  await expect(page.locator('#seriesBoard')).toBeVisible();
  await expect(page.locator('#seriesBoard')).toContainText('Bilans serii (1 partia)');
  await expect(page.locator('#archiveCount')).toHaveText('1 partia');
  await expect(page.locator('#postGameSummary')).toContainText('Remis');

  // Rewanż i druga partia
  await page.locator('#rematchBtn').click();
  await clickSquare(page, 12);
  await clickSquare(page, 28);
  await page.locator('#resignBtn').click();
  await page.locator('#resignBtn').click();
  await expect(page.locator('#seriesBoard')).toContainText('Bilans serii (2 partii)');
  await expect(page.locator('#archiveCount')).toHaveText('2 partie');

  // Otwarcie zapisanej partii z archiwum w trybie obserwatora
  await page.locator('#archiveList [data-archive-open]').first().click();
  await expect(page.locator('#spectatorBar')).toBeVisible();
  await expect(page.locator('#netPill')).toHaveText('Powtórka (Obserwator)');
  await page.locator('#exitSpectatorBtn').click();
  await expect(page.locator('#spectatorBar')).toBeHidden();

  await page.locator('#clearArchiveBtn').click();
  await expect(page.locator('#archiveCount')).toHaveText('0 partii');
});

test('UI preferences persist across reload and host room recovery restores session', async ({ page, context }) => {
  test.setTimeout(60_000);
  if (!process.env.CHESS_PUBLIC_RELAYS) await routeNostrRelay(context);

  // Utrwalanie preferencji UI
  await page.locator('#soundBtn').click();
  await page.locator('#autoRotateToggle').uncheck();
  await page.locator('#relaySelect').selectOption('nostr');
  await page.locator('#variantSelect').selectOption('dead-obstacles');
  await page.reload();

  await expect(page.locator('#soundBtn')).toHaveText('Dźwięk: Wył');
  await expect(page.locator('#autoRotateToggle')).not.toBeChecked();
  await expect(page.locator('#relaySelect')).toHaveValue('nostr');
  await expect(page.locator('#variantSelect')).toHaveValue('dead-obstacles');

  // Odzyskiwanie pokoju Hosta po odświeżeniu (F5)
  await page.locator('#createRoomBtn').click();
  await expect(page.locator('#netPill')).toContainText('Online', { timeout: 15_000 });
  const roomCode = (await page.locator('#activeRoomCode').textContent())?.trim();
  expect(roomCode).toMatch(/^SZACHY-/);
  await clickSquare(page, 12);
  await clickSquare(page, 28);
  await expect(page.locator('#moveCount')).toHaveText('1 ruchów');

  await page.reload();
  const resumeDialog = page.getByRole('dialog', { name: 'Wznów ostatnią grę' });
  await expect(resumeDialog).toBeVisible();
  await expect(page.locator('#resumeRoomBtn')).toBeVisible();
  await expect(page.locator('#resumeRoomBtn')).toContainText(roomCode);
  await page.locator('#resumeRoomBtn').click();
  await expect(resumeDialog).toBeHidden();
  await expect(page.locator('#moveCount')).toHaveText('1 ruchów');
  await expect(page.locator('#netPill')).toContainText('Online', { timeout: 15_000 });
  await expect(page.locator('#activeRoomCode')).toHaveText(roomCode);
});

test('SVG piece animations respect prefers-reduced-motion and run when motion is enabled', async ({ page }) => {
  await useHumanSeats(page);
  await page.locator('#autoRotateToggle').uncheck();

  // Z reducedMotion: 'reduce' (ustawione w beforeEach) ruch nie uruchamia klasy piece-animating
  await page.evaluate(() => {
    window.__animSeen = false;
    const obs = new MutationObserver(() => {
      if (document.querySelector('.piece-animating')) window.__animSeen = true;
    });
    obs.observe(document.getElementById('boardSvg'), { subtree: true, childList: true, attributes: true });
    window.__animObs = obs;
  });
  await clickSquare(page, 12);
  await clickSquare(page, 20);
  await expect(page.locator('#moveCount')).toHaveText('1 ruchów');
  expect(await page.evaluate(() => window.__animSeen)).toBe(false);

  // Po włączeniu normalnych animacji ruch płynnie animuje figurę SVG i kończy bez wiszącej klasy
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await clickSquare(page, 44);
  await clickSquare(page, 52);
  await expect(page.locator('#moveCount')).toHaveText('2 ruchów');
  expect(await page.evaluate(() => window.__animSeen)).toBe(true);
  await expect(page.locator('.piece-animating')).toHaveCount(0);
  await page.evaluate(() => window.__animObs?.disconnect());
});

test('premove queues before turn, cancels on Escape and executes automatically when turn arrives', async ({ page }) => {
  await useHumanSeats(page);
  await page.locator('#autoRotateToggle').uncheck();

  // W turze Białych Czarne kolejkują premove d7-d6, a potem anulują klawiszem Esc
  await clickSquare(page, 44);
  await expect(page.locator('.premove-dot')).not.toHaveCount(0);
  await clickSquare(page, 52);
  await expect(page.locator('#premoveBanner')).toBeVisible();
  await expect(page.locator('.overlay-premove')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(page.locator('#premoveBanner')).toBeHidden();
  await expect(page.locator('.overlay-premove')).toHaveCount(0);

  // Ponowne zakolejkowanie premove d7-d6 przez Czarne -> po ruchu Białych e2-e4 wykonuje się automatycznie
  await clickSquare(page, 44);
  await clickSquare(page, 52);
  await expect(page.locator('#premoveBanner')).toBeVisible();

  await clickSquare(page, 12);
  await clickSquare(page, 28);
  await expect(page.locator('#moveCount')).toHaveText('2 ruchów');
  await expect(page.locator('#moveHistory li').nth(0)).toHaveText('1. B e2-e4');
  await expect(page.locator('#moveHistory li').nth(1)).toHaveText('2. Cz d7-d6');
  await expect(page.locator('#statusBanner')).toContainText('Tura: Czerwone');
  await expect(page.locator('#premoveBanner')).toBeHidden();
});

test('custom time control creator sets custom clock and awards elimination bonus', async ({ page }) => {
  await useHumanSeats(page);
  await page.locator('#customTimeBtn').click();
  const dialog = page.getByRole('dialog', { name: 'Własna kontrola czasu' });
  await expect(dialog).toBeVisible();

  await page.locator('#customMinutesInput').fill('2');
  await page.locator('#customSecondsInput').fill('30');
  await page.locator('#customIncrementInput').fill('4');
  await page.locator('#customElimBonusInput').fill('20');
  await expect(page.locator('#customTimePreview')).toHaveText('Podgląd: 2:30 + 4 (+20s/elim)');
  await page.locator('#customTimeApplyBtn').click();
  await expect(dialog).toBeHidden();

  await expect(page.locator('#timeControlSelect')).toHaveValue('150|4|20');
  await expect(page.locator('[data-clock-id="1"]')).toHaveText('2:30');

  // Poddanie Białych przyznaje +20s bonusu pozostałym graczom (2:30 -> 2:50)
  await page.locator('#resignBtn').click();
  await expect(page.locator('[data-clock-id="1"]')).toHaveText('2:50');
  await expect(page.locator('[data-clock-id="2"]')).toHaveText('2:50');
  await expect(page.locator('.chat-msg').last()).toContainText('+20s bonusu za eliminację');
});

test('P2P room shows invite QR code, gates start with ready lobby and supports voted takeback', async ({ page, context }) => {
  test.setTimeout(60_000);
  if (!process.env.CHESS_PUBLIC_RELAYS) await routeNostrRelay(context);
  const second = await context.newPage();
  await second.emulateMedia({ reducedMotion: 'reduce' });

  await page.locator('#createRoomBtn').click();
  await expect(page.locator('#netPill')).toContainText('Online', { timeout: 15_000 });
  const link = page.url();

  // Kod QR do zaproszenia w pokoju
  await page.locator('#showQrBtn').click();
  await expect(page.locator('#roomQrBox')).toBeVisible();
  await expect(page.locator('#roomQrCanvas svg.qr-svg path')).toHaveCount(1);

  await second.goto(link);
  await expect(page.locator('#netPill')).toContainText('2 os.', { timeout: 30_000 });
  await expect(second.locator('#netPill')).toContainText('2 os.');
  const firstIsHost = (await page.locator('#roomRoleTag').textContent())?.includes('Host');
  const [host, guest] = firstIsHost ? [page, second] : [second, page];
  await guest.locator('[data-take-seat="1"]').click();
  await expect(guest.locator('[data-leave-seat="1"]')).toBeVisible();
  await guest.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'));

  // Lobby gotowości blokuje ruch do czasu potwierdzenia przez obu graczy
  await host.locator('#readyLobbyToggle').check();
  await expect(host.locator('#readyLobbyBar')).toContainText('Lobby gotowości (0/2)');
  await expect(guest.locator('#readyLobbyBar')).toContainText('Lobby gotowości (0/2)');
  await expect(host.locator('#statusBanner')).toContainText('Lobby gotowości');

  await clickSquare(host, 12);
  await expect(host.locator('.move-dot')).toHaveCount(0);

  await host.locator('#readyBtn').click();
  await expect(guest.locator('#readyLobbyBar')).toContainText('Lobby gotowości (1/2)');
  await guest.locator('#readyBtn').click();
  await expect(host.locator('#statusBanner')).toContainText('Tura: Białe');
  await expect(guest.locator('#statusBanner')).toContainText('Tura: Białe');

  // Ruch Hosta, następnie prośba Gościa o cofnięcie (takeback) i zgoda Hosta
  await clickSquare(host, 12);
  await clickSquare(host, 20);
  await expect(guest.locator('#moveCount')).toHaveText('1 ruchów');

  await expect(guest.locator('#undoBtn')).toBeEnabled();
  await guest.locator('#undoBtn').click();
  await expect(host.locator('#takebackOfferBar')).toBeVisible();
  await expect(host.locator('#takebackOfferBar')).toContainText('Prośba o cofnięcie (1/2)');
  await host.locator('[data-accept-takeback]').click();

  await expect(host.locator('#moveCount')).toHaveText('0 ruchów');
  await expect(guest.locator('#moveCount')).toHaveText('0 ruchów');
  await expect(host.locator('#takebackOfferBar')).toBeHidden();
});

test('AI strategy selector switches to BRS and Anti-Leader and bot responds cleanly from single worker', async ({ page }) => {
  await page.locator('[data-toggle-kind="2"]').click();
  await page.locator('#aiLevelSlider').fill('2');
  await page.locator('#aiStrategySelect').selectOption('brs');
  await expect(page.locator('#aiStrategySelect')).toHaveValue('brs');
  expect(page.workers()).toHaveLength(1);

  await clickSquare(page, 12);
  await clickSquare(page, 20);
  await expect(page.locator('#moveCount')).toHaveText('2 ruchów');
  await expect(page.locator('#statusBanner')).toContainText('Tura: Czerwone');

  await page.locator('#aiStrategySelect').selectOption('anti-leader');
  await expect(page.locator('#aiStrategySelect')).toHaveValue('anti-leader');
});

test('Rosette Trainer loads puzzles, shows hints, validates moves, persists progress and restores live game', async ({ page }) => {
  await useHumanSeats(page);
  await clickSquare(page, 12);
  await clickSquare(page, 28);
  await expect(page.locator('#moveCount')).toHaveText('1 ruchów');

  await page.locator('#openTrainerBtn').click();
  await expect(page.locator('#trainerBar')).toBeVisible();
  await expect(page.locator('#statusBanner')).toBeHidden();
  await expect(page.locator('#rosetteBtn')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#trainerProgressBadge')).toHaveText('0/6');

  // Podpowiedź poziom 1 (tekst), następnie poziom 2 (strzałka na planszy)
  await page.locator('#trainerHintBtn').click();
  await expect(page.locator('#trainerFeedback')).toContainText('Podpowiedź:');
  await page.locator('#trainerHintBtn').click();
  await expect(page.locator('#trainerFeedback')).toContainText('c3 → k7');
  await expect(page.locator('.engine-hint-layer line')).toHaveCount(1);

  // Błędny ruch (c3 -> c4) zostaje cofnięty
  await clickSquare(page, 18);
  await clickSquare(page, 26);
  await expect(page.locator('#trainerFeedback')).toHaveClass(/wrong/);

  // Poprawne rozwiązanie (c3 -> k7#) zalicza zadanie i zwiększa licznik postępu
  await clickSquare(page, 18);
  await clickSquare(page, 41);
  await expect(page.locator('#trainerFeedback')).toHaveClass(/solved/);
  await expect(page.locator('#trainerProgressBadge')).toHaveText('1/6');

  // Wyjście z treningu przywraca bieżącą partię bez utraty ruchu
  await page.locator('#exitTrainerBtn').click();
  await expect(page.locator('#trainerBar')).toBeHidden();
  await expect(page.locator('#statusBanner')).toBeVisible();
  await expect(page.locator('#moveCount')).toHaveText('1 ruchów');
  await expect(page.locator('#rosetteBtn')).toHaveAttribute('aria-pressed', 'false');

  // Postęp treningu utrzymuje się po odświeżeniu strony
  await page.reload();
  await expect(page.locator('#trainerProgressBadge')).toHaveText('1/6');
});

test('i18n auto-detects English browser locale, switches PL/EN live, persists and localizes Rosette Trainer', async ({ browser }) => {
  const enContext = await browser.newContext({ locale: 'en-US', reducedMotion: 'reduce' });
  const page = await enContext.newPage();
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#langSelect')).toHaveValue('en');
  await expect(page.locator('#resetBtn')).toHaveText('New game');
  await expect(page.locator('#statusBanner')).toContainText('Turn: White');

  // Rosette Trainer renders English copy
  await page.locator('#openTrainerBtn').click();
  await expect(page.locator('#trainerBar')).toBeVisible();
  await expect(page.locator('#trainerPrompt')).toContainText('White to move');
  await page.locator('#exitTrainerBtn').click();

  // Switching to Polish updates UI immediately and persists across reload
  await page.locator('#langSelect').selectOption('pl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
  await expect(page.locator('#resetBtn')).toHaveText('Nowa gra');
  await expect(page.locator('#statusBanner')).toContainText('Tura: Białe');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
  await expect(page.locator('#langSelect')).toHaveValue('pl');
  await expect(page.locator('#resetBtn')).toHaveText('Nowa gra');
  await enContext.close();
});

test('board themes, high-contrast mode persist and full keyboard play works with aria-live announcements', async ({ page }) => {
  await useHumanSeats(page);
  await page.locator('#autoRotateToggle').uncheck();

  // Theme and high-contrast persistence
  await page.locator('#themeSelect').selectOption('emerald');
  await expect(page.locator('html')).toHaveAttribute('data-board-theme', 'emerald');
  await page.locator('#contrastBtn').click();
  await expect(page.locator('html')).toHaveAttribute('data-contrast', 'high');
  await expect(page.locator('#contrastBtn')).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-board-theme', 'emerald');
  await expect(page.locator('html')).toHaveAttribute('data-contrast', 'high');
  await expect(page.locator('#themeSelect')).toHaveValue('emerald');
  await expect(page.locator('#contrastBtn')).toHaveAttribute('aria-pressed', 'true');

  // Play e2-e4 purely via keyboard on #boardSvg (starts focused on White King e1 = sq 4)
  await useHumanSeats(page);
  await page.locator('#autoRotateToggle').uncheck();
  const boardSvg = page.locator('#boardSvg');
  await boardSvg.focus();
  await expect(boardSvg).toHaveAttribute('data-focused-sq', '4');
  await expect(page.locator('#a11yLivePolite')).toContainText('e1');

  await page.keyboard.press('ArrowUp');
  await expect(boardSvg).toHaveAttribute('data-focused-sq', '12'); // e2
  await page.keyboard.press('Enter');
  await expect(page.locator('.overlay-selected')).toHaveCount(1);
  await expect(page.locator('.move-dot')).toHaveCount(2);

  await page.keyboard.press('ArrowUp'); // e3 (20)
  await page.keyboard.press('ArrowUp'); // e4 (28)
  await expect(boardSvg).toHaveAttribute('data-focused-sq', '28');
  await page.keyboard.press('Enter');

  await expect(page.locator('#moveHistory li')).toHaveText('1. B e2-e4');
  await expect(page.locator('#statusBanner')).toContainText('Tura: Czarne');
  await expect(page.locator('#a11yLivePolite')).toContainText('e2-e4');
});

test('PWA manifest and icons load, Service Worker caches app shell, and offline play with AI works', async ({ page, context }) => {
  test.setTimeout(60_000);
  const manifestRes = await page.request.get('./manifest.webmanifest');
  expect(manifestRes.ok()).toBe(true);
  const manifest = await manifestRes.json();
  expect(manifest.display).toBe('standalone');
  for (const icon of manifest.icons) {
    const res = await page.request.get(icon.src);
    expect(res.ok(), `Icon ${icon.src} should return 200`).toBe(true);
  }

  // Wait for Service Worker registration & activation controlling this page
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
      });
    }
  });

  // Go offline, reload from cache, and play a move against AI
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.square-poly')).toHaveCount(96);
  await page.locator('[data-toggle-kind="2"]').click();
  await page.locator('#aiLevelSlider').fill('1');
  await clickSquare(page, 12);
  await clickSquare(page, 20);
  await expect(page.locator('#moveCount')).toHaveText('2 ruchów');
  await expect(page.locator('#statusBanner')).toContainText('Tura: Czerwone');
  await context.setOffline(false);
});

test('settings drawer, Zen mode, 3-step tutorial and mobile compact clocks work across desktop and mobile', async ({ page }) => {
  // Desktop settings drawer toggles and persists
  await expect(page.locator('#settingsBar')).toBeVisible();
  await page.locator('#settingsBtn').click();
  await expect(page.locator('#settingsBar')).toBeHidden();
  await page.reload();
  await expect(page.locator('#settingsBar')).toBeHidden();
  await page.locator('#settingsBtn').click();
  await expect(page.locator('#settingsBar')).toBeVisible();

  // Zen mode hides chrome and Escape exits cleanly
  await page.locator('#zenBtn').click();
  await expect(page.locator('html')).toHaveAttribute('data-zen', 'true');
  await expect(page.locator('.topbar')).toBeHidden();
  await expect(page.locator('#exitZenBtn')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).toHaveAttribute('data-zen', 'false');
  await expect(page.locator('.topbar')).toBeVisible();

  // 3-step tutorial opens, steps through, and launches Rosette Trainer
  await page.locator('#tutorialBtn').click();
  const modal = page.getByRole('dialog', { name: 'Szybki samouczek — Yalta 96' });
  await expect(modal).toBeVisible();
  await expect(page.locator('#tutorialStepBadge')).toHaveText('Krok 1/3');
  await page.locator('#tutorialNextBtn').click();
  await expect(page.locator('#tutorialStepBadge')).toHaveText('Krok 2/3');
  await page.locator('#tutorialNextBtn').click();
  await expect(page.locator('#tutorialStepBadge')).toHaveText('Krok 3/3');
  await page.locator('#tutorialOpenTrainerBtn').click();
  await expect(modal).toBeHidden();
  await expect(page.locator('#trainerBar')).toBeVisible();
  await page.locator('#exitTrainerBtn').click();

  // Mobile: settings collapsed by default, compact clock bar stays visible on Chat tab
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#settingsBar')).toBeHidden();
  await page.locator('#settingsBtn').click();
  await expect(page.locator('#settingsBar')).toBeVisible();
  await page.locator('#settingsBtn').click();
  await expect(page.locator('#settingsBar')).toBeHidden();

  await page.locator('#mobileTabs [data-tab="chat"]').click();
  await expect(page.locator('#mobileClockBar')).toBeVisible();
  await expect(page.locator('[data-mobile-clock-id="0"]')).toBeVisible();
  await expect(page.locator('[data-mobile-clock-id="1"]')).toBeVisible();
  await expect(page.locator('[data-mobile-clock-id="2"]')).toBeVisible();
});

test('visual check lines render across the rosette and confirm-move guards moves before executing', async ({ page }) => {
  await useHumanSeats(page);
  await page.locator('#autoRotateToggle').uncheck();

  // Confirm-move workflow: cancel keeps move unplayed, confirm executes e2-e4
  await page.locator('#confirmMoveToggle').check();
  await clickSquare(page, 12);
  await clickSquare(page, 28);
  await expect(page.locator('#confirmMoveBar')).toBeVisible();
  await expect(page.locator('#confirmMoveBar')).toContainText('e2 → e4');
  await expect(page.locator('.confirm-preview-line')).toHaveCount(1);
  await expect(page.locator('#moveCount')).toHaveText('0 ruchów');

  await page.locator('#confirmMoveNoBtn').click();
  await expect(page.locator('#confirmMoveBar')).toBeHidden();
  await expect(page.locator('#moveCount')).toHaveText('0 ruchów');

  await clickSquare(page, 12);
  await clickSquare(page, 28);
  await page.locator('#confirmMoveYesBtn').click();
  await expect(page.locator('#confirmMoveBar')).toBeHidden();
  await expect(page.locator('#moveHistory li')).toHaveText('1. B e2-e4');
  await page.locator('#confirmMoveToggle').uncheck();

  // Rosette Trainer puzzle #3 (double-check-both): f2 -> d4 gives double check through rosette
  await page.locator('#openTrainerBtn').click();
  await page.locator('#trainerSelect').selectOption('double-check-both');
  await clickSquare(page, 13); // f2 bishop
  await clickSquare(page, 27); // d4 rosette center
  await expect(page.locator('.check-line')).toHaveCount(2);
  await expect(page.locator('.check-source-ring')).toHaveCount(2);

  // Toggling #checkLinesToggle off hides check lines immediately
  await page.locator('#checkLinesToggle').uncheck();
  await expect(page.locator('.check-line')).toHaveCount(0);
  await page.locator('#checkLinesToggle').check();
  await expect(page.locator('.check-line')).toHaveCount(2);
});

test('English locale translates all domain messages, history notations, voting and rematch notices', async ({ browser }) => {
  const enContext = await browser.newContext({ locale: 'en-US', reducedMotion: 'reduce' });
  const page = await enContext.newPage();
  await page.goto('./');
  await useHumanSeats(page);

  await page.locator('#customTimeBtn').click();
  await page.locator('#customElimBonusInput').fill('15');
  await page.locator('#customTimeApplyBtn').click();

  await page.locator('#resignBtn').click();
  await expect(page.locator('#moveHistory li').last()).toContainText('resigned');
  await expect(page.locator('#chatMessages')).toContainText('White resigned and are eliminated.');
  await expect(page.locator('#chatMessages')).toContainText('Remaining players receive +15s elimination bonus!');

  await page.locator('#drawBtn').click();
  await expect(page.locator('#chatMessages')).toContainText('Black offer a draw (1/2).');
  await page.locator('[data-draw-vote="2"]').click();
  await expect(page.locator('#statusBanner')).toContainText('Draw — agreement');
  await expect(page.locator('#chatMessages')).toContainText('Game drawn by mutual agreement.');

  await page.locator('#rematchBtn').click();
  await expect(page.locator('#chatMessages')).toContainText('Rematch started with rotated colors');
  await enContext.close();
});

test('tournament series scoring selector switches to podium and bounty modes and localizes in EN', async ({ browser }) => {
  const enContext = await browser.newContext({ locale: 'en-US', reducedMotion: 'reduce' });
  const page = await enContext.newPage();
  await page.goto('./');
  await useHumanSeats(page);

  await page.locator('#seriesScoringSelect').selectOption('podium');
  await expect(page.locator('#chatMessages')).toContainText('Series scoring mode set to: Podium (3 / 1 / 0).');

  // Finish game by resigning White then Black -> Red wins (3 pts), Black 2nd (1 pt), White 3rd (0 pts)
  await page.locator('#resignBtn').click();
  await page.locator('#resignBtn').click();
  await expect(page.locator('#seriesBoard')).toBeVisible();
  await expect(page.locator('.series-mode-badge')).toHaveText('Podium (3 / 1 / 0)');
  await expect(page.locator('[data-series-slot="2"] .series-pts')).toContainText('3');
  await expect(page.locator('[data-series-slot="1"] .series-pts')).toContainText('1');
  await expect(page.locator('[data-series-slot="0"] .series-pts')).toContainText('0');

  await page.locator('#seriesScoringSelect').selectOption('bounty');
  await page.locator('#rematchBtn').click();
  await page.locator('#resignBtn').click();
  await page.locator('#resignBtn').click();
  await expect(page.locator('.series-mode-badge')).toHaveText('Bounty (+0.5 per elimination)');
  await expect(page.locator('.series-bounty')).toHaveCount(3);
  await enContext.close();
});

test('capture-king variant and freezeStalemate toggle lock mid-game and unlock after reset', async ({ page }) => {
  await useHumanSeats(page);
  await expect(page.locator('#freezeStalemateToggle')).toBeEnabled();
  await page.locator('#freezeStalemateToggle').check();
  await expect(page.locator('#freezeStalemateToggle')).toBeChecked();
  await page.locator('#variantSelect').selectOption('capture-king');
  await expect(page.locator('#variantSelect')).toHaveValue('capture-king');
  await expect(page.locator('#chatMessages')).toContainText('Polowanie na króla');

  // Making a move locks both variantSelect and freezeStalemateToggle mid-game
  await clickSquare(page, 12);
  await clickSquare(page, 28);
  await expect(page.locator('#variantSelect')).toBeDisabled();
  await expect(page.locator('#freezeStalemateToggle')).toBeDisabled();

  // Resetting unlocks them
  await page.locator('#resetBtn').click();
  await expect(page.locator('#variantSelect')).toBeEnabled();
  await expect(page.locator('#freezeStalemateToggle')).toBeEnabled();
  await page.locator('#freezeStalemateToggle').uncheck();
  await expect(page.locator('#freezeStalemateToggle')).not.toBeChecked();
});

test('per-seat AI selectors configure bots independently, survive move and reload, and localize in EN', async ({ browser }) => {
  const enContext = await browser.newContext({ locale: 'en-US', reducedMotion: 'reduce' });
  const page = await enContext.newPage();
  await page.goto('./');

  const lvl1 = page.locator('[data-seat-ai-level="1"]');
  const str1 = page.locator('[data-seat-ai-strategy="1"]');
  const lvl2 = page.locator('[data-seat-ai-level="2"]');
  const str2 = page.locator('[data-seat-ai-strategy="2"]');

  await expect(lvl1).toBeVisible();
  await expect(str1).toHaveAttribute('aria-label', 'Bot strategy for Black');
  await lvl1.selectOption('3');
  await str1.selectOption('brs');
  await lvl2.selectOption('2');
  await str2.selectOption('anti-leader');

  await expect(lvl1).toHaveValue('3');
  await expect(str1).toHaveValue('brs');
  await expect(lvl2).toHaveValue('2');
  await expect(str2).toHaveValue('anti-leader');
  await expect(page.locator('.player-card').nth(1)).toContainText('lvl 3');
  await expect(page.locator('.player-card').nth(2)).toContainText('lvl 2');

  // Play a move (saves state), pause immediately, reload and resume to confirm per-seat AI persists
  await page.locator('#autoRotateToggle').uncheck();
  await clickSquare(page, 12);
  await clickSquare(page, 20);
  await expect(page.locator('#moveCount')).toHaveText('3 moves', { timeout: 15_000 });
  await expect(page.locator('#statusBanner')).toContainText('Turn: White');

  await page.reload();
  await expect(page.locator('#resumeModal')).toBeVisible();
  await page.locator('#resumeGameBtn').click();
  await expect(page.locator('[data-seat-ai-level="1"]')).toHaveValue('3');
  await expect(page.locator('[data-seat-ai-strategy="1"]')).toHaveValue('brs');
  await expect(page.locator('[data-seat-ai-level="2"]')).toHaveValue('2');
  await expect(page.locator('[data-seat-ai-strategy="2"]')).toHaveValue('anti-leader');
  await enContext.close();
});

test('finished game replay displays move quality tags in history and per-player error grid in summary', async ({ page }) => {
  await useHumanSeats(page);
  await clickSquare(page, 12); // e2
  await clickSquare(page, 28); // e4
  await expect(page.locator('#moveHistory li').first()).toHaveText('1. B e2-e4');
  // Live play must NOT render move quality badges
  await expect(page.locator('#moveHistory .move-quality')).toHaveCount(0);

  await page.locator('#resignBtn').click();
  await page.locator('#resignBtn').click();

  await expect(page.locator('#evalChartPanel')).toBeVisible();
  await expect(page.locator('#postGameSummary .summary-quality-grid')).toBeVisible();
  await expect(page.locator('#postGameSummary .sq-row')).toHaveCount(3);
  await expect(page.locator('#postGameSummary [data-quality-player="0"]')).toBeVisible();
});
