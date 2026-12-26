import { getSquareAttackers } from './chess/board-helpers.js';
import { Chess3Engine } from './chess/engine.js';
import { buildMoveGraph } from './chess/move-graph.js';
import { PLAYERS } from './chess/players.js';
import { fromId, yaltaLabel } from './chess/squares.js';
import { createGameController } from './game/controller.js';
import { createGameStorage } from './game/storage.js';
import { createGameConnection } from './online/game-connection.js';
import { connectTrystero } from './online/trystero.js';
import { createBoardView } from './ui/board-view.js';
import { createChatPanel } from './ui/chat-panel.js';
import { createGamePanel } from './ui/game-panel.js';
import { createGameSounds } from './ui/game-sounds.js';
import { bindReplayShortcuts } from './ui/keyboard-shortcuts.js';
import { createMobileTabs } from './ui/mobile-tabs.js';
import { createNotationDialog } from './ui/notation-dialog.js';
import { createPromotionDialog } from './ui/promotion-dialog.js';
import { createResumeDialog } from './ui/resume-dialog.js';
import { createRoomPanel } from './ui/room-panel.js';

const byId = (id) => document.getElementById(id);
const elements = (...ids) => Object.fromEntries(ids.map((id) => [id, byId(id)]));
const engine = new Chess3Engine(buildMoveGraph());
const sounds = createGameSounds();
const storage = createGameStorage();
const controls = elements('autoRotateToggle', 'timeControlSelect', 'variantSelect', 'aiLevelSlider', 'soundBtn', 'pauseBtn', 'undoBtn', 'resetBtn');

const promotion = createPromotionDialog({
  modal: byId('promoModal'),
  choices: byId('promoChoices'),
  cancelButton: byId('promoCancelBtn'),
  onConfirm: (move, type) => game.executeMove(move, type, true),
});
const helperInfo = byId('boardHelperInfo');
function formatAttackersInfo(sq) {
  if (!helperInfo) return;
  if (sq === null || sq === undefined) {
    helperInfo.textContent = 'Najedź lub stuknij pole, aby sprawdzić atakujących.';
    return;
  }
  const { p, f, r } = fromId(sq);
  const label = yaltaLabel(p, f, r);
  const state = game.getDisplayState();
  const attackers = getSquareAttackers(state.board, engine.graph, state.eliminated, sq);
  if (!attackers.length) {
    helperInfo.textContent = `${label} — brak ataków`;
    return;
  }
  const desc = attackers.map((a) => `${PLAYERS[a.owner].name} (${a.type})`).join(', ');
  helperInfo.textContent = `${label} — atakują: ${desc}`;
}

const board = createBoardView({
  svg: byId('boardSvg'),
  viewButtons: [...document.querySelectorAll('[data-rotate]')],
  engine,
  getDisplayState: () => game.getDisplayState(),
  canMove: (owner) => game.canMove(owner),
  onMove: (move) => game.playLocalMove(move),
  isPromotionOpen: () => promotion.isOpen() || notationDialog.isOpen() || resumeDialog.isOpen(),
  onInspectSquare: formatAttackersInfo,
});
const roomPanel = createRoomPanel({
  ...elements('nickInput', 'roomCodeInput', 'relaySelect', 'createRoomBtn', 'joinRoomBtn', 'copyLinkBtn', 'leaveRoomBtn'),
  ...elements('p2pNotice', 'netPill', 'roomRoleTag', 'peerCountLabel', 'activeRoomCode', 'relayBadge', 'pingBadge', 'p2pDisconnected', 'p2pConnected'),
  onJoin: (code, relay) => online.join(code, relay),
  onLeave: () => online.leave(),
  onNickChange: (nick) => online.changeNick(nick),
});
createMobileTabs({ nav: byId('mobileTabs'), sidebar: byId('sidebar') });
const chat = createChatPanel({
  messages: byId('chatMessages'),
  form: byId('chatForm'),
  input: byId('chatInput'),
  quickButtons: [...document.querySelectorAll('[data-quick]')],
  onSend: (text) => online.sendChat(text),
});
const gamePanel = createGamePanel({
  ...controls,
  ...elements(
    'statusBanner', 'spectatorBar', 'playersList', 'aiLevelLabel', 'drawOfferBar', 'drawBtn', 'resignBtn', 'rematchBtn',
    'replayStartBtn', 'replayPrevBtn', 'replayNextBtn', 'replayEndBtn', 'shareReplayBtn',
  ),
  moveHistoryEl: byId('moveHistory'),
  moveCountEl: byId('moveCount'),
  onToggleSeat: (id) => game.toggleSeat(id, roomPanel.getNick()),
  onSeatAction: (id, action) => online.requestSeatChange(id, action),
  onDrawVote: (id) => online.requestDraw('accept', id),
  onDeclineDraw: () => online.requestDraw('decline'),
  onSelectPly: (ply) => game.setReplayPly(ply),
});

const game = createGameController({
  engine, board, promotion, storage,
  view: {
    renderStatus(state) {
      const room = online.status();
      const isHost = online.isHost();
      const isSeated = !room.online || state.seats.some((s) => s.kind === 'human' && s.peerId === room.selfId);
      gamePanel.render({ ...state, room, isHost, nick: roomPanel.getNick() });
      roomPanel.render(room, isHost, { isSeated, spectatorMode: state.spectatorMode });
    },
    updateClock: gamePanel.updateClock,
    isAutoRotateEnabled: () => controls.autoRotateToggle.checked,
    playTone: sounds.play,
    onSystemMessage: chat.system,
    onTimeout: (owner) => chat.system(`${PLAYERS[owner].name} przekroczyli czas i odpadają z gry!`),
    onResign: (owner) => chat.system(`${PLAYERS[owner].name} poddali partię i odpadają z gry.`),
    onExitSpectator() {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('replay');
        window.history.replaceState({}, '', url.toString());
      } catch {
        // Ignoruj ograniczenia przeglądarki
      }
    },
    syncControls(level, timeControl, variant) {
      controls.aiLevelSlider.value = String(level);
      controls.timeControlSelect.value = timeControl;
      if (variant) controls.variantSelect.value = variant;
    },
  },
  network: {
    status: () => online.status(),
    isHost: () => online.isHost(),
    broadcast: () => online.broadcast(),
    onMove: (...args) => online.onMove(...args),
  },
});
const online = createGameConnection({
  connect: connectTrystero, game, board, panel: roomPanel, chat, playTone: sounds.play,
});
const notationDialog = createNotationDialog({
  modal: byId('importModal'),
  textarea: byId('notationInput'),
  noticeEl: byId('importNotice'),
  showFenBtn: byId('showFenBtn'),
  showPgnBtn: byId('showPgnBtn'),
  applyBtn: byId('importApplyBtn'),
  copyBtn: byId('importCopyBtn'),
  closeBtn: byId('importCloseBtn'),
  getFen: () => game.exportFen(),
  getPgn: () => game.exportPgn(),
  onImport: (text) => game.importNotation(text),
  canImport: () => online.isHost(),
});
const resumeDialog = createResumeDialog({
  modal: byId('resumeModal'),
  summaryEl: byId('resumeSummary'),
  resumeBtn: byId('resumeGameBtn'),
  discardBtn: byId('discardSaveBtn'),
  onResume: (data) => game.restoreSaved(data),
  onDiscard: () => {
    game.discardSaved();
    game.changeTimeControl(controls.timeControlSelect.value);
    game.maybeTriggerBot();
  },
});

async function copyNotation(kind) {
  const text = kind === 'fen3' ? game.exportFen() : game.exportPgn();
  const label = kind === 'fen3' ? 'FEN3' : 'PGN3';
  try {
    await navigator.clipboard.writeText(text);
    chat.system(`Skopiowano zapis ${label} do schowka.`);
  } catch {
    notationDialog.open(text, `Schowek niedostępny — skopiuj zapis ${label} ręcznie.`);
  }
}

controls.timeControlSelect.addEventListener('change', () => game.changeTimeControl(controls.timeControlSelect.value));
controls.variantSelect.addEventListener('change', () => game.changeVariant(controls.variantSelect.value));
controls.aiLevelSlider.addEventListener('input', () => game.changeAILevel(Number(controls.aiLevelSlider.value)));
controls.soundBtn.addEventListener('click', () => {
  controls.soundBtn.textContent = `Dźwięk: ${sounds.toggle() ? 'Wł' : 'Wył'}`;
});
controls.pauseBtn.addEventListener('click', game.togglePause);
controls.undoBtn.addEventListener('click', game.undo);
controls.resetBtn.addEventListener('click', game.reset);
byId('drawBtn').addEventListener('click', () => online.requestDraw('toggle'));
byId('resignBtn').addEventListener('click', () => online.requestResign());
byId('rematchBtn').addEventListener('click', game.rematch);

byId('replayStartBtn').addEventListener('click', () => game.setReplayPly(0));
byId('replayPrevBtn').addEventListener('click', () => game.stepReplay(-1));
byId('replayNextBtn').addEventListener('click', () => game.stepReplay(1));
byId('replayEndBtn').addEventListener('click', () => game.exitReplay());

byId('copyFenBtn').addEventListener('click', () => copyNotation('fen3'));
byId('copyPgnBtn').addEventListener('click', () => copyNotation('pgn3'));
byId('importBtn').addEventListener('click', () => notationDialog.open(game.exportPgn()));
byId('exitSpectatorBtn').addEventListener('click', () => game.exitSpectatorMode());
byId('shareReplayBtn').addEventListener('click', async () => {
  const url = game.buildShareReplayUrl(window.location.href);
  try {
    await navigator.clipboard.writeText(url);
    chat.system('Skopiowano link do powtórki do schowka.');
  } catch {
    notationDialog.open(url, 'Schowek niedostępny — skopiuj link do powtórki ręcznie.');
  }
});

const rosetteBtn = byId('rosetteBtn');
const attackersBtn = byId('attackersBtn');
const arrowModeBtn = byId('arrowModeBtn');
const arrowPalette = byId('arrowPalette');

rosetteBtn.addEventListener('click', () => {
  const next = !board.getHelpers().rosette;
  rosetteBtn.classList.toggle('active', next);
  rosetteBtn.setAttribute('aria-pressed', String(next));
  board.setHelpers({ rosette: next });
});
attackersBtn.addEventListener('click', () => {
  const next = !board.getHelpers().attackers;
  attackersBtn.classList.toggle('active', next);
  attackersBtn.setAttribute('aria-pressed', String(next));
  helperInfo.classList.toggle('hidden', !next);
  board.setHelpers({ attackers: next });
});
arrowModeBtn.addEventListener('click', () => {
  const next = !board.isArrowMode();
  arrowModeBtn.classList.toggle('active', next);
  arrowModeBtn.setAttribute('aria-pressed', String(next));
  arrowPalette.classList.toggle('hidden', !next);
  board.setArrowMode(next);
});
arrowPalette.querySelectorAll('[data-arrow-color]').forEach((btn) => {
  btn.addEventListener('click', () => {
    board.setArrowColor(btn.dataset.arrowColor);
    arrowPalette.querySelectorAll('[data-arrow-color]').forEach((other) => {
      other.classList.toggle('active', other === btn);
    });
  });
});
byId('clearArrowsBtn').addEventListener('click', () => board.clearAnnotations());

bindReplayShortcuts({
  isBlocked: () => promotion.isOpen() || notationDialog.isOpen() || resumeDialog.isOpen(),
  onStep: (delta) => game.stepReplay(delta),
  onStart: () => game.setReplayPly(0),
  onEnd: () => game.exitReplay(),
});

const initialSaved = storage.load();
const replayParam = new URLSearchParams(window.location.search).get('replay');
board.rotate(0);
game.render();
chat.system('Witaj w Szachach 3-osobowych! Możesz grać z Botami AI lub utworzyć pokój P2P.');
if (replayParam) {
  try {
    game.loadReplayLink(replayParam);
  } catch (error) {
    chat.system(`Nie udało się otworzyć powtórki: ${error.message}`);
    game.maybeTriggerBot();
  }
} else if (!roomPanel.joinFromLink()) {
  if (initialSaved && !initialSaved.roomCode && (initialSaved.state.history?.length > 0 || initialSaved.state.initialFen)) {
    resumeDialog.open(initialSaved);
  } else {
    game.changeTimeControl(controls.timeControlSelect.value);
    game.maybeTriggerBot();
  }
}
setInterval(game.tick, 100);
