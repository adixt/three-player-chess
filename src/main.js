import { Chess3Engine } from './chess/engine.js';
import { buildMoveGraph } from './chess/move-graph.js';
import { PLAYERS } from './chess/players.js';
import { createGameController } from './game/controller.js';
import { createGameConnection } from './online/game-connection.js';
import { connectTrystero } from './online/trystero.js';
import { createBoardView } from './ui/board-view.js';
import { createChatPanel } from './ui/chat-panel.js';
import { createGamePanel } from './ui/game-panel.js';
import { createGameSounds } from './ui/game-sounds.js';
import { createPromotionDialog } from './ui/promotion-dialog.js';
import { createRoomPanel } from './ui/room-panel.js';

const byId = (id) => document.getElementById(id);
const elements = (...ids) => Object.fromEntries(ids.map((id) => [id, byId(id)]));
const engine = new Chess3Engine(buildMoveGraph());
const sounds = createGameSounds();
const controls = elements('autoRotateToggle', 'timeControlSelect', 'aiLevelSlider', 'soundBtn', 'pauseBtn', 'undoBtn', 'resetBtn');

const promotion = createPromotionDialog({
  modal: byId('promoModal'),
  choices: byId('promoChoices'),
  cancelButton: byId('promoCancelBtn'),
  onConfirm: (move, type) => game.executeMove(move, type, true),
});
const board = createBoardView({
  svg: byId('boardSvg'),
  viewButtons: [...document.querySelectorAll('[data-rotate]')],
  engine,
  canMove: (owner) => game.canMove(owner),
  onMove: (move) => game.playLocalMove(move),
  isPromotionOpen: promotion.isOpen,
});
const roomPanel = createRoomPanel({
  ...elements('nickInput', 'roomCodeInput', 'createRoomBtn', 'joinRoomBtn', 'copyLinkBtn', 'leaveRoomBtn'),
  ...elements('p2pNotice', 'netPill', 'roomRoleTag', 'peerCountLabel', 'activeRoomCode', 'p2pDisconnected', 'p2pConnected'),
  onJoin: (code) => online.join(code),
  onLeave: () => online.leave(),
  onNickChange: (nick) => online.changeNick(nick),
});
const chat = createChatPanel({
  messages: byId('chatMessages'),
  form: byId('chatForm'),
  input: byId('chatInput'),
  quickButtons: [...document.querySelectorAll('[data-quick]')],
  onSend: (text) => online.sendChat(text),
});
const gamePanel = createGamePanel({
  ...controls,
  ...elements('statusBanner', 'playersList', 'aiLevelLabel', 'drawOfferBar', 'drawBtn', 'resignBtn'),
  moveHistoryEl: byId('moveHistory'),
  moveCountEl: byId('moveCount'),
  onToggleSeat: (id) => game.toggleSeat(id, roomPanel.getNick()),
  onSeatAction: (id, action) => online.requestSeatChange(id, action),
  onDrawVote: (id) => online.requestDraw('accept', id),
  onDeclineDraw: () => online.requestDraw('decline'),
});

const game = createGameController({
  engine, board, promotion,
  view: {
    renderStatus(state) {
      const room = online.status();
      const isHost = online.isHost();
      gamePanel.render({ ...state, room, isHost, nick: roomPanel.getNick() });
      roomPanel.render(room, isHost);
    },
    updateClock: gamePanel.updateClock,
    isAutoRotateEnabled: () => controls.autoRotateToggle.checked,
    playTone: sounds.play,
    onSystemMessage: chat.system,
    onTimeout: (owner) => chat.system(`${PLAYERS[owner].name} przekroczyli czas i odpadają z gry!`),
    onResign: (owner) => chat.system(`${PLAYERS[owner].name} poddali partię i odpadają z gry.`),
    syncControls(level, timeControl) {
      controls.aiLevelSlider.value = String(level);
      controls.timeControlSelect.value = timeControl;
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

controls.timeControlSelect.addEventListener('change', () => game.changeTimeControl(controls.timeControlSelect.value));
controls.aiLevelSlider.addEventListener('input', () => game.changeAILevel(Number(controls.aiLevelSlider.value)));
controls.soundBtn.addEventListener('click', () => {
  controls.soundBtn.textContent = `Dźwięk: ${sounds.toggle() ? 'Wł' : 'Wył'}`;
});
controls.pauseBtn.addEventListener('click', game.togglePause);
controls.undoBtn.addEventListener('click', game.undo);
controls.resetBtn.addEventListener('click', game.reset);
byId('drawBtn').addEventListener('click', () => online.requestDraw('toggle'));
byId('resignBtn').addEventListener('click', () => online.requestResign());

board.rotate(0);
game.changeTimeControl(controls.timeControlSelect.value);
game.render();
chat.system('Witaj w Szachach 3-osobowych! Możesz grać z Botami AI lub utworzyć pokój P2P.');
if (!roomPanel.joinFromLink()) game.maybeTriggerBot();
setInterval(game.tick, 100);
