import { createAnalyzer } from './ai/analyzer.js';
import { getSquareAttackers } from './chess/board-helpers.js';
import { Chess3Engine } from './chess/engine.js';
import { buildMoveGraph } from './chess/move-graph.js';
import { fromId, yaltaLabel } from './chess/squares.js';
import { createGameArchive } from './game/archive.js';
import { createGameController } from './game/controller.js';
import { createPreferencesStorage } from './game/preferences.js';
import { createPuzzleProgressStorage, createPuzzleSession } from './game/puzzles.js';
import { createGameStorage } from './game/storage.js';
import { applyDomTranslations, initLocale, pieceName, playerName, setLocale, t } from './i18n/i18n.js';
import { createGameConnection, HOST_ROOM_SESSION_KEY } from './online/game-connection.js';
import { normalizeRoomCode } from './online/room.js';
import { connectTrystero } from './online/trystero.js';
import { createA11yAnnouncer } from './ui/a11y-announcer.js';
import { renderArchiveList } from './ui/archive-view.js';
import { createBoardView } from './ui/board-view.js';
import { createChatPanel } from './ui/chat-panel.js';
import { createEvalBar } from './ui/eval-bar.js';
import { createEvalChart } from './ui/eval-chart.js';
import { createGamePanel } from './ui/game-panel.js';
import { createGameSounds } from './ui/game-sounds.js';
import { bindReplayShortcuts } from './ui/keyboard-shortcuts.js';
import { createMobileTabs } from './ui/mobile-tabs.js';
import { createNotationDialog } from './ui/notation-dialog.js';
import { createPromotionDialog } from './ui/promotion-dialog.js';
import { createPuzzleTrainer } from './ui/puzzle-trainer.js';
import { registerPwa } from './ui/pwa.js';
import { createResumeDialog } from './ui/resume-dialog.js';
import { createRoomPanel } from './ui/room-panel.js';
import { createThemeManager } from './ui/themes.js';
import { createTimeControlDialog, syncTimeControlSelect } from './ui/time-control-dialog.js';
import { createTutorialDialog } from './ui/tutorial-dialog.js';
import { createUiSettings } from './ui/ui-settings.js';

const byId = (id) => document.getElementById(id);
const elements = (...ids) => Object.fromEntries(ids.map((id) => [id, byId(id)]));

function readSessionKey(key) {
  try {
    return globalThis.sessionStorage?.getItem(key) || '';
  } catch {
    return '';
  }
}

function clearSessionKey(key) {
  try {
    globalThis.sessionStorage?.removeItem(key);
  } catch {
    // Ignoruj ograniczenia sessionStorage
  }
}

function stripRoomParam() {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('room')) return;
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignoruj ograniczenia przeglądarki
  }
}

function squareLabelById(sq) {
  const { p, f, r } = fromId(sq);
  return yaltaLabel(p, f, r);
}

const activeLocale = initLocale();
const themeManager = createThemeManager();
const uiSettings = createUiSettings();
const announcer = createA11yAnnouncer({
  politeEl: byId('a11yLivePolite'),
  assertiveEl: byId('a11yLiveAssertive'),
});

const graph = buildMoveGraph();
const preferences = createPreferencesStorage();
const prefs = preferences.load();
const controls = elements(
  'autoRotateToggle', 'timeControlSelect', 'customTimeBtn', 'variantSelect', 'freezeStalemateToggle', 'seriesScoringSelect',
  'aiLevelSlider', 'aiStrategySelect', 'soundBtn', 'pauseBtn', 'undoBtn', 'resetBtn'
);
const relaySelect = byId('relaySelect');
const themeSelect = byId('themeSelect');
const contrastBtn = byId('contrastBtn');
const langSelect = byId('langSelect');
const settingsBtn = byId('settingsBtn');
const settingsBar = byId('settingsBar');
const zenBtn = byId('zenBtn');
const exitZenBtn = byId('exitZenBtn');
const tutorialBtn = byId('tutorialBtn');
const checkLinesToggle = byId('checkLinesToggle');
const confirmMoveToggle = byId('confirmMoveToggle');
const confirmMoveBar = byId('confirmMoveBar');

let mobileSettingsOpen = false;
let pendingConfirmMove = null;

function isMobileViewport() {
  return window.innerWidth < 980;
}

function syncSettingsDrawer() {
  if (!settingsBar || !settingsBtn) return;
  const desktopOpen = uiSettings.getState().settingsOpenDesktop;
  settingsBar.dataset.open = String(desktopOpen);
  settingsBar.dataset.mobileOpen = String(mobileSettingsOpen);
  const expanded = isMobileViewport() ? mobileSettingsOpen : desktopOpen;
  settingsBtn.setAttribute('aria-expanded', String(expanded));
  settingsBtn.classList.toggle('settings-open', expanded);
}

function syncZenButtons() {
  const active = uiSettings.isZenMode();
  zenBtn?.setAttribute('aria-pressed', String(active));
  zenBtn?.classList.toggle('zen-active', active);
}

function syncSoundButton(enabled) {
  controls.soundBtn.textContent = enabled ? t('topbar.soundOn') : t('topbar.soundOff');
}

function syncContrastButton() {
  if (!contrastBtn) return;
  const high = themeManager.getState().highContrast;
  contrastBtn.textContent = high ? t('topbar.contrastOn') : t('topbar.contrastOff');
  contrastBtn.setAttribute('aria-pressed', String(high));
  contrastBtn.classList.toggle('btn-contrast-active', high);
}

function renderConfirmMoveBar() {
  if (!confirmMoveBar) return;
  if (!pendingConfirmMove) {
    confirmMoveBar.classList.add('hidden');
    confirmMoveBar.replaceChildren();
    return;
  }
  const fromLbl = squareLabelById(pendingConfirmMove.from);
  const toLbl = squareLabelById(pendingConfirmMove.to);
  const prompt = document.createElement('span');
  prompt.textContent = t('confirm.prompt', { from: fromLbl, to: toLbl });

  const actions = document.createElement('div');
  actions.className = 'confirm-move-actions';

  const yesBtn = document.createElement('button');
  yesBtn.type = 'button';
  yesBtn.id = 'confirmMoveYesBtn';
  yesBtn.className = 'btn btn-xs btn-primary';
  yesBtn.textContent = t('confirm.yes');
  yesBtn.addEventListener('click', () => {
    const move = pendingConfirmMove;
    clearPendingConfirm();
    if (move && !puzzleSession.isActive()) {
      game.playLocalMove(move);
    }
  });

  const noBtn = document.createElement('button');
  noBtn.type = 'button';
  noBtn.id = 'confirmMoveNoBtn';
  noBtn.className = 'btn btn-xs';
  noBtn.textContent = t('confirm.no');
  noBtn.addEventListener('click', () => {
    clearPendingConfirm();
  });

  actions.append(yesBtn, noBtn);
  confirmMoveBar.replaceChildren(prompt, actions);
  confirmMoveBar.classList.remove('hidden');
}

function clearPendingConfirm() {
  if (!pendingConfirmMove) return;
  pendingConfirmMove = null;
  board.setPendingMove(null);
  renderConfirmMoveBar();
}

function requestConfirmMove(move) {
  pendingConfirmMove = move;
  board.clearSelection();
  board.setPendingMove(move);
  renderConfirmMoveBar();
}

applyDomTranslations(document);
if (langSelect) langSelect.value = activeLocale;
if (themeSelect) themeSelect.value = themeManager.getState().theme;
if (checkLinesToggle) checkLinesToggle.checked = uiSettings.getState().showCheckLines;
if (confirmMoveToggle) confirmMoveToggle.checked = uiSettings.getState().confirmMove;
syncSettingsDrawer();
syncZenButtons();
syncContrastButton();

controls.autoRotateToggle.checked = prefs.autoRotate;
if (relaySelect) relaySelect.value = prefs.relay;
controls.variantSelect.value = prefs.variant;
syncSoundButton(prefs.soundEnabled);

registerPwa({ installBtn: byId('installPwaBtn') });

const engine = new Chess3Engine(graph, { variant: prefs.variant });
const sounds = createGameSounds(prefs.soundEnabled);
const storage = createGameStorage();
const archive = createGameArchive();
const puzzleProgress = createPuzzleProgressStorage();
const puzzleSession = createPuzzleSession({ graph, progressStorage: puzzleProgress });

let showEngineHint = true;
let lastPosKey = '';
let lastGameKey = '';
let lastPosAnalysis = null;
let lastGameAnalysis = null;
let lastChartPly = 0;
let lastInspectedSq = null;

function updateEngineHintArrow() {
  const showArrow = showEngineHint && lastPosAnalysis?.bestMove && (game.isReplaying() || game.isSpectator() || engine.isGameOver);
  board.setEngineHint(showArrow ? lastPosAnalysis.bestMove : null);
}

const evalBar = createEvalBar({
  container: byId('evalBar'),
  barEl: byId('evalBarTrack'),
  labelsEl: byId('evalScores'),
  hintLabelEl: byId('evalHintText'),
  hintToggleBtn: byId('evalHintToggleBtn'),
  onToggleHint() {
    showEngineHint = !showEngineHint;
    evalBar.syncToggle(showEngineHint);
    updateEngineHintArrow();
  },
});

const evalChart = createEvalChart({
  container: byId('evalChartPanel'),
  svg: byId('evalChartSvg'),
  summaryEl: byId('postGameSummary'),
  onSelectPly: (ply) => game.setReplayPly(ply),
});

const analyzer = createAnalyzer({
  graph,
  onPositionResult({ result }) {
    lastPosAnalysis = result;
    evalBar.render(result, { showHint: showEngineHint });
    updateEngineHintArrow();
  },
  onGameResult({ result }) {
    lastGameAnalysis = result;
    evalChart.render({
      points: result.points,
      summary: result.summary,
      curPly: lastChartPly,
      engine,
    });
    game.render();
  },
});

function syncAnalysis(state) {
  const analysisActive = state.replayPly !== null || state.engine.isGameOver || state.spectatorMode;
  if (!analysisActive) {
    analyzer.cancel();
    lastPosKey = '';
    lastGameKey = '';
    lastPosAnalysis = null;
    lastGameAnalysis = null;
    evalBar.setVisible(false);
    evalChart.setVisible(false);
    board.setEngineHint(null);
    return;
  }

  evalBar.setVisible(true);
  const curPly = state.replayPly === null ? state.engine.history.length : state.replayPly;
  lastChartPly = curPly;
  const frame = game.getReplayFrame(curPly);
  const posKey = frame
    ? `${curPly}|${frame.b}|${frame.turn}|${frame.winner ?? ''}|${frame.drawReason ?? ''}|${frame.variant || 'classic'}`
    : '';
  if (frame && posKey !== lastPosKey) {
    lastPosKey = posKey;
    evalBar.setLoading(true);
    analyzer.analyzePosition(curPly, frame, { depth: 2, timeMs: 220, qDepth: 2 });
  }

  const totalMoves = state.engine.history.length;
  if (totalMoves > 0) {
    evalChart.setVisible(true);
    const lastFrame = game.getReplayFrame(totalMoves);
    const gameKey = `${totalMoves}|${state.engine.variant}|${state.engine.winner ?? ''}|${state.engine.drawReason ?? ''}|${lastFrame?.b || ''}`;
    if (gameKey !== lastGameKey) {
      lastGameKey = gameKey;
      analyzer.analyzeGame(gameKey, state.engine.timeline, state.engine.history);
    } else if (lastGameAnalysis) {
      evalChart.render({
        points: lastGameAnalysis.points,
        summary: lastGameAnalysis.summary,
        curPly,
        engine: state.engine,
      });
    }
  } else {
    lastGameKey = '';
    lastGameAnalysis = null;
    evalChart.setVisible(false);
  }
}

const promotion = createPromotionDialog({
  modal: byId('promoModal'),
  choices: byId('promoChoices'),
  cancelButton: byId('promoCancelBtn'),
  onConfirm: (move, type) => game.executeMove(move, type, true),
});
const helperInfo = byId('boardHelperInfo');
function formatAttackersInfo(sq) {
  lastInspectedSq = sq;
  if (!helperInfo) return;
  if (sq === null || sq === undefined) {
    helperInfo.textContent = t('board.helperEmpty');
    return;
  }
  const label = squareLabelById(sq);
  const state = puzzleSession.isActive() ? puzzleSession.getEngine() : game.getDisplayState();
  const attackers = getSquareAttackers(state.board, engine.graph, state.eliminated, sq);
  if (!attackers.length) {
    helperInfo.textContent = t('board.helperNoAttacks', { label });
    return;
  }
  const list = attackers.map((a) => `${playerName(a.owner)} (${pieceName(a.type)})`).join(', ');
  helperInfo.textContent = t('board.helperAttackers', { label, list });
}

function isAnyModalOpen() {
  return (
    promotion.isOpen()
    || notationDialog.isOpen()
    || resumeDialog.isOpen()
    || timeControlDialog.isOpen()
    || tutorialDialog.isOpen()
  );
}

const board = createBoardView({
  svg: byId('boardSvg'),
  viewButtons: [...document.querySelectorAll('[data-rotate]')],
  engine,
  getDisplayState: () => (puzzleSession.isActive() ? puzzleSession.getEngine() : game.getDisplayState()),
  getInteractiveEngine: () => (puzzleSession.isActive() ? puzzleSession.getEngine() : engine),
  canMove: (owner) => (puzzleSession.isActive() ? owner === 0 && puzzleSession.canMove() : game.canMove(owner)),
  canPremove: (owner) => (puzzleSession.isActive() ? false : game.canPremove(owner)),
  getPremoves: () => (puzzleSession.isActive() ? [] : game.getVisiblePremoves()),
  onMove(move) {
    if (puzzleSession.isActive()) {
      puzzleTrainer.handleMove(move);
      return;
    }
    if (uiSettings.getState().confirmMove) {
      requestConfirmMove(move);
      return;
    }
    clearPendingConfirm();
    game.playLocalMove(move);
  },
  onPremove: (move) => {
    clearPendingConfirm();
    if (!puzzleSession.isActive()) game.queuePremove(move);
  },
  onCancelPremove: () => {
    clearPendingConfirm();
    if (!puzzleSession.isActive()) game.cancelPremoves();
  },
  isPromotionOpen: isAnyModalOpen,
  onInspectSquare: formatAttackersInfo,
  onFocusSquare: (sq, ctx) => announcer.announceSquare(sq, ctx.displayState, ctx),
});

const roomPanel = createRoomPanel({
  ...elements('nickInput', 'roomCodeInput', 'relaySelect', 'createRoomBtn', 'joinRoomBtn', 'copyLinkBtn', 'showQrBtn', 'leaveRoomBtn'),
  ...elements('roomQrBox', 'roomQrCanvas', 'roomQrCaption', 'readyLobbyToggle'),
  ...elements('p2pNotice', 'netPill', 'roomRoleTag', 'peerCountLabel', 'activeRoomCode', 'relayBadge', 'pingBadge', 'p2pDisconnected', 'p2pConnected'),
  onJoin: (code, relay) => online.join(code, relay),
  onLeave: () => online.leave(),
  onNickChange: (nick) => online.changeNick(nick),
  onToggleReadyLobby: (enabled) => game.setReadyLobbyEnabled(enabled),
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
    'statusBanner', 'spectatorBar', 'premoveBanner', 'mobileClockBar', 'playersList', 'seriesBoard', 'aiLevelLabel',
    'readyLobbyBar', 'takebackOfferBar', 'drawOfferBar', 'drawBtn', 'resignBtn', 'rematchBtn',
    'replayStartBtn', 'replayPrevBtn', 'replayNextBtn', 'replayEndBtn', 'shareReplayBtn',
  ),
  moveHistoryEl: byId('moveHistory'),
  moveCountEl: byId('moveCount'),
  onToggleSeat: (id) => game.toggleSeat(id, roomPanel.getNick()),
  onSeatAction: (id, action) => online.requestSeatChange(id, action),
  onSeatAIChange: (id, cfg) => game.changeSeatAI(id, cfg),
  onDrawVote: (id) => online.requestDraw('accept', id),
  onDeclineDraw: () => online.requestDraw('decline'),
  onTakebackVote: (action) => online.requestTakeback(action),
  onDeclineTakeback: () => online.requestTakeback('decline'),
  onToggleReady: (seatId) => online.requestReady(seatId),
  onCancelPremove: () => game.cancelPremoves(),
  onSelectPly: (ply) => game.setReplayPly(ply),
  onResetSeries: () => game.resetSeries(),
});

async function copyText(text, okMsg, fallbackMsg) {
  try {
    await navigator.clipboard.writeText(text);
    chat.system(okMsg);
  } catch {
    notationDialog.open(text, fallbackMsg);
  }
}

function renderArchive() {
  renderArchiveList(
    {
      listEl: byId('archiveList'),
      countEl: byId('archiveCount'),
      clearBtn: byId('clearArchiveBtn'),
    },
    archive.list(),
    {
      onOpen(entry) {
        try {
          game.openArchivedGame(entry);
        } catch (error) {
          chat.system(t('chat.archiveError', { message: error.message }));
        }
      },
      onExportPgn(entry) {
        copyText(
          entry.pgn,
          t('chat.archivePgnCopied'),
          t('chat.archivePgnManual')
        );
      },
      onDelete(id) {
        archive.remove(id);
        renderArchive();
      },
      onClear() {
        archive.clear();
        renderArchive();
      },
    }
  );
}

const game = createGameController({
  engine, board, promotion, storage, archive,
  view: {
    renderStatus(state) {
      if (
        pendingConfirmMove
        && (
          state.replayPly !== null
          || state.engine.isGameOver
          || state.paused
          || state.spectatorMode
          || !state.engine.getLegalMoves(pendingConfirmMove.from).some((m) => m.to === pendingConfirmMove.to)
        )
      ) {
        clearPendingConfirm();
      }
      const room = online.status();
      const isHost = online.isHost();
      const isSeated = !room.online || state.seats.some((s) => s.kind === 'human' && s.peerId === room.selfId);
      const analysisActive = state.replayPly !== null || state.engine.isGameOver || state.spectatorMode;
      const moveQualities = analysisActive ? (lastGameAnalysis?.moveQualities || null) : null;
      gamePanel.render({ ...state, room, isHost, nick: roomPanel.getNick(), moveQualities });
      roomPanel.render(room, isHost, {
        isSeated,
        spectatorMode: state.spectatorMode,
        readyLobby: state.readyLobby,
        canToggleReadyLobby: state.engine.history.length === 0 && !state.engine.isGameOver && !state.spectatorMode,
      });
      puzzleTrainer.syncOpenButton({ online: room.online });
      if (!puzzleSession.isActive()) {
        syncAnalysis(state);
        announcer.announceGameState(state);
      }
    },
    updateClock: gamePanel.updateClock,
    isAutoRotateEnabled: () => controls.autoRotateToggle.checked,
    playTone: sounds.play,
    onSystemMessage: chat.system,
    onArchiveChange: renderArchive,
    onTimeout: (owner) => chat.system(t('chat.timeout', { player: playerName(owner) })),
    onResign: (owner) => chat.system(t('chat.resign', { player: playerName(owner) })),
    onExitSpectator() {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('replay');
        window.history.replaceState({}, '', url.toString());
      } catch {
        // Ignoruj ograniczenia przeglądarki
      }
    },
    syncControls(level, timeControl, variant, strategy, freezeStalemate, seriesScoringMode) {
      controls.aiLevelSlider.value = String(level);
      syncTimeControlSelect(controls.timeControlSelect, timeControl);
      if (variant) controls.variantSelect.value = variant;
      if (strategy && controls.aiStrategySelect) controls.aiStrategySelect.value = strategy;
      if (typeof freezeStalemate === 'boolean' && controls.freezeStalemateToggle) {
        controls.freezeStalemateToggle.checked = freezeStalemate;
      }
      if (seriesScoringMode && controls.seriesScoringSelect) {
        controls.seriesScoringSelect.value = seriesScoringMode;
      }
    },
  },
  network: {
    status: () => online.status(),
    isHost: () => online.isHost(),
    broadcast: () => online.broadcast(),
    onMove: (...args) => online.onMove(...args),
  },
});
const puzzleTrainer = createPuzzleTrainer({
  barEl: byId('trainerBar'),
  selectEl: byId('trainerSelect'),
  metaEl: byId('trainerMeta'),
  promptEl: byId('trainerPrompt'),
  feedbackEl: byId('trainerFeedback'),
  hintBtn: byId('trainerHintBtn'),
  retryBtn: byId('trainerRetryBtn'),
  nextBtn: byId('trainerNextBtn'),
  exitBtn: byId('exitTrainerBtn'),
  openBtn: byId('openTrainerBtn'),
  progressBadgeEl: byId('trainerProgressBadge'),
  session: puzzleSession,
  board,
  playTone: sounds.play,
  onRosetteSync(enabled) {
    const btn = byId('rosetteBtn');
    btn?.classList.toggle('active', enabled);
    btn?.setAttribute('aria-pressed', String(enabled));
  },
  onEnter() {
    clearPendingConfirm();
    analyzer.cancel();
    evalBar.setVisible(false);
    evalChart.setVisible(false);
    byId('statusBanner')?.classList.add('hidden');
    byId('premoveBanner')?.classList.add('hidden');
    puzzleTrainer.syncOpenButton({ online: online.status().online });
  },
  onExit() {
    byId('statusBanner')?.classList.remove('hidden');
    puzzleTrainer.syncOpenButton({ online: online.status().online });
    game.render();
  },
});
const tutorialDialog = createTutorialDialog({
  modal: byId('tutorialModal'),
  titleEl: byId('tutorialStepTitle'),
  stepBadgeEl: byId('tutorialStepBadge'),
  diagramEl: byId('tutorialDiagram'),
  bodyEl: byId('tutorialBody'),
  dotsEl: byId('tutorialDots'),
  prevBtn: byId('tutorialPrevBtn'),
  nextBtn: byId('tutorialNextBtn'),
  finishBtn: byId('tutorialFinishBtn'),
  openTrainerBtn: byId('tutorialOpenTrainerBtn'),
  closeBtn: byId('tutorialCloseBtn'),
  onOpenTrainer() {
    if (!online.status().online) puzzleTrainer.open();
  },
});
const online = createGameConnection({
  connect: connectTrystero, game, board, panel: roomPanel, chat, playTone: sounds.play,
});
const timeControlDialog = createTimeControlDialog({
  modal: byId('timeControlModal'),
  minutesInput: byId('customMinutesInput'),
  secondsInput: byId('customSecondsInput'),
  incrementInput: byId('customIncrementInput'),
  elimBonusInput: byId('customElimBonusInput'),
  previewEl: byId('customTimePreview'),
  presetButtons: [...document.querySelectorAll('[data-tc-preset]')],
  applyBtn: byId('customTimeApplyBtn'),
  cancelBtn: byId('customTimeCancelBtn'),
  onApply: (value) => game.changeTimeControl(value),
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
  resumeRoomBtn: byId('resumeRoomBtn'),
  resumeBtn: byId('resumeGameBtn'),
  discardBtn: byId('discardSaveBtn'),
  onResumeRoom(data) {
    game.restoreSaved(data);
    online.join(data.roomCode, data.roomRelay || roomPanel.getRelay(), {
      restoreHostState: true,
      savedSeats: data.seats,
    });
  },
  onResume(data) {
    stripRoomParam();
    clearSessionKey(HOST_ROOM_SESSION_KEY);
    game.restoreSaved(data);
  },
  onDiscard() {
    stripRoomParam();
    clearSessionKey(HOST_ROOM_SESSION_KEY);
    game.discardSaved();
    game.changeTimeControl(controls.timeControlSelect.value);
    game.maybeTriggerBot();
  },
});

function copyNotation(kind) {
  const text = kind === 'fen3' ? game.exportFen() : game.exportPgn();
  const label = kind === 'fen3' ? 'FEN3' : 'PGN3';
  copyText(
    text,
    t('chat.notationCopied', { label }),
    t('chat.notationManual', { label })
  );
}

function rerenderLocaleDependentUi() {
  applyDomTranslations(document);
  syncSoundButton(sounds.isEnabled());
  syncContrastButton();
  renderConfirmMoveBar();
  tutorialDialog.render();
  evalBar.syncToggle(showEngineHint);
  game.render();
  renderArchive();
  puzzleTrainer.render();
  puzzleTrainer.syncOpenButton({ online: online.status().online });
  if (lastPosAnalysis) evalBar.render(lastPosAnalysis, { showHint: showEngineHint });
  if (lastGameAnalysis) {
    evalChart.render({
      points: lastGameAnalysis.points,
      summary: lastGameAnalysis.summary,
      curPly: lastChartPly,
      engine,
    });
  }
  formatAttackersInfo(lastInspectedSq);
}

settingsBtn?.addEventListener('click', () => {
  if (isMobileViewport()) {
    mobileSettingsOpen = !mobileSettingsOpen;
  } else {
    uiSettings.setSettingsOpenDesktop(!uiSettings.getState().settingsOpenDesktop);
  }
  syncSettingsDrawer();
});
window.addEventListener('resize', syncSettingsDrawer);

zenBtn?.addEventListener('click', () => {
  uiSettings.toggleZenMode();
  syncZenButtons();
});
exitZenBtn?.addEventListener('click', () => {
  uiSettings.setZenMode(false);
  syncZenButtons();
});

tutorialBtn?.addEventListener('click', () => tutorialDialog.open(0));

checkLinesToggle?.addEventListener('change', () => {
  const enabled = checkLinesToggle.checked;
  uiSettings.setShowCheckLines(enabled);
  board.setCheckLines(enabled);
});
confirmMoveToggle?.addEventListener('change', () => {
  const enabled = confirmMoveToggle.checked;
  uiSettings.setConfirmMove(enabled);
  if (!enabled) clearPendingConfirm();
});

themeSelect?.addEventListener('change', () => {
  themeManager.setTheme(themeSelect.value);
});
contrastBtn?.addEventListener('click', () => {
  themeManager.toggleHighContrast();
  syncContrastButton();
});
langSelect?.addEventListener('change', () => {
  setLocale(langSelect.value);
  rerenderLocaleDependentUi();
});

controls.timeControlSelect.addEventListener('change', () => game.changeTimeControl(controls.timeControlSelect.value));
controls.customTimeBtn?.addEventListener('click', () => timeControlDialog.open(game.timeControl));
controls.variantSelect.addEventListener('change', () => {
  const variant = controls.variantSelect.value;
  preferences.save({ variant });
  game.changeVariant(variant);
});
controls.freezeStalemateToggle?.addEventListener('change', () => {
  game.changeFreezeStalemate(controls.freezeStalemateToggle.checked);
});
controls.seriesScoringSelect?.addEventListener('change', () => {
  game.changeSeriesScoringMode(controls.seriesScoringSelect.value);
});
controls.aiLevelSlider.addEventListener('input', () => game.changeAILevel(Number(controls.aiLevelSlider.value)));
controls.aiStrategySelect?.addEventListener('change', () => game.changeAIStrategy(controls.aiStrategySelect.value));
controls.autoRotateToggle.addEventListener('change', () => {
  preferences.save({ autoRotate: controls.autoRotateToggle.checked });
});
relaySelect?.addEventListener('change', () => {
  preferences.save({ relay: relaySelect.value });
});
controls.soundBtn.addEventListener('click', () => {
  const enabled = sounds.toggle();
  preferences.save({ soundEnabled: enabled });
  syncSoundButton(enabled);
});
controls.pauseBtn.addEventListener('click', game.togglePause);
controls.undoBtn.addEventListener('click', () => online.requestTakeback('toggle'));
controls.resetBtn.addEventListener('click', () => {
  clearPendingConfirm();
  game.reset();
});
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
byId('shareReplayBtn').addEventListener('click', () => {
  const url = game.buildShareReplayUrl(window.location.href);
  copyText(
    url,
    t('chat.replayCopied'),
    t('chat.replayManual')
  );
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
  isBlocked: isAnyModalOpen,
  onStep: (delta) => game.stepReplay(delta),
  onStart: () => game.setReplayPly(0),
  onEnd: () => game.exitReplay(),
  onEscape() {
    if (pendingConfirmMove) {
      clearPendingConfirm();
      return;
    }
    if (uiSettings.isZenMode()) {
      uiSettings.setZenMode(false);
      syncZenButtons();
      return;
    }
    game.cancelPremoves();
  },
});

const hasSavedProgress = (saved) => saved && (saved.state?.history?.length > 0 || saved.state?.initialFen);
const initialSaved = storage.load();
const params = new URLSearchParams(window.location.search);
const replayParam = params.get('replay');
const urlRoomCode = normalizeRoomCode(params.get('room') || '');
const hostSessionRoom = normalizeRoomCode(readSessionKey(HOST_ROOM_SESSION_KEY));

board.setCheckLines(uiSettings.getState().showCheckLines);
board.rotate(0);
game.render();
renderArchive();
chat.system(t('chat.welcome'));

if (replayParam) {
  try {
    game.loadReplayLink(replayParam);
  } catch (error) {
    chat.system(t('chat.replayError', { message: error.message }));
    game.maybeTriggerBot();
  }
} else if (hasSavedProgress(initialSaved)) {
  const savedRoomCode = normalizeRoomCode(initialSaved.roomCode || '');
  if (savedRoomCode) {
    if (!urlRoomCode || (urlRoomCode === savedRoomCode && hostSessionRoom === savedRoomCode)) {
      resumeDialog.open(initialSaved);
    } else {
      roomPanel.joinFromLink();
    }
  } else if (!urlRoomCode) {
    resumeDialog.open(initialSaved);
  } else {
    roomPanel.joinFromLink();
  }
} else if (!roomPanel.joinFromLink()) {
  game.changeTimeControl(controls.timeControlSelect.value);
  game.maybeTriggerBot();
}
setInterval(() => {
  if (!puzzleSession.isActive()) game.tick();
}, 100);
