import { AI_LEVELS } from '../ai/levels.js';
import { createBot } from '../ai/bot.js';
import { evaluateFor, isValidAIStrategy } from '../ai/search.js';
import { Chess3Engine } from '../chess/engine.js';
import { detectNotationFormat, exportFEN3, exportPGN3, loadFEN3, loadPGN3, parsePGN3 } from '../chess/notation.js';
import { PLAYERS } from '../chess/players.js';
import { buildReplayUrl, decodeReplayParam } from '../chess/replay-link.js';
import { isValidVariant } from '../chess/variants.js';
import { formatMoveCount, playerName, t, variantLabel } from '../i18n/i18n.js';
import { adjustClocksForLatency } from '../online/p2p-sync.js';
import { createChessClock, formatTimeControlValue, parseTimeControl } from './chess-clock.js';
import { createDrawVoting } from './draw-voting.js';
import {
  computeRematchViewRotation,
  drawSystemMessage,
  eliminationSystemMessage,
  toneForElimination,
  toneForMove,
} from './game-feedback.js';
import { createPremoveQueue } from './premove.js';
import { createReadyLobby } from './ready-lobby.js';
import { createReplayState } from './replay-state.js';
import {
  botSeat,
  humanSeat,
  localSeats,
  normalizeAILevel,
  resolveSeatAILevel,
  resolveSeatAIStrategy,
  rotateSeats,
} from './seats.js';
import { createSeriesTracker, isValidSeriesScoringMode } from './series.js';
import { createTakebackVoting } from './takeback-voting.js';

export function createGameController({
  engine, board, promotion, clock = createChessClock(),
  botFactory = createBot, storage = null, archive = null, evaluatePosition = evaluateFor, view, network,
}) {
  let seats = localSeats('Gracz');
  let aiLevel = 4;
  let aiStrategy = 'paranoid';
  let paused = false;
  let timeControl = '300|3';
  let spectatorMode = false;
  let gameRecorded = false;
  let premoveDepth = 0;

  const series = createSeriesTracker();
  const replay = createReplayState(engine);
  const bot = botFactory({ engine, onResult: onBotResult });
  const premoves = createPremoveQueue();
  const drawVoting = createDrawVoting({
    engine,
    getSeats: () => seats,
    evaluatePosition,
    getBotStrategy: (seatId) => resolveSeatAIStrategy(seats[seatId], aiStrategy, isValidAIStrategy),
    onSystemMessage: (msg) => view.onSystemMessage?.(msg),
  });
  const takebackVoting = createTakebackVoting({
    engine,
    getSeats: () => seats,
    onSystemMessage: (msg) => view.onSystemMessage?.(msg),
  });
  const readyLobby = createReadyLobby({
    engine,
    getSeats: () => seats,
    onSystemMessage: (msg) => view.onSystemMessage?.(msg),
  });

  function playerDisplayNames() {
    return seats.map((seat, i) =>
      seat.kind === 'ai' ? t('ai.botShort', { level: resolveSeatAILevel(seat, aiLevel) }) : seat.nick || playerName(i)
    );
  }

  function recordFinishedGame({ updateSeries = true } = {}) {
    if (spectatorMode || gameRecorded || !engine.isGameOver) return;
    gameRecorded = true;
    if (updateSeries) {
      series.recordResult({
        winner: engine.winner,
        drawReason: engine.drawReason,
        eliminated: engine.eliminated,
        eliminationLog: engine.eliminationLog,
        seats,
        aiLevel,
      });
    }
    if (archive) {
      const room = network.status();
      archive.add({
        variant: engine.variant,
        timeControl,
        moves: engine.history.length,
        winner: engine.winner,
        drawReason: engine.drawReason,
        players: playerDisplayNames(),
        pgn: exportPgn(),
        roomCode: room.online ? room.code : null,
      });
      view.onArchiveChange?.();
    }
  }

  function findPeerSeat(peerId) {
    return seats.findIndex((seat, i) => !engine.eliminated[i] && seat.kind === 'human' && seat.peerId === peerId);
  }

  function findSeatedPeer(peerId) {
    return seats.findIndex((seat) => seat.kind === 'human' && seat.peerId === peerId);
  }

  function getActionableSeat() {
    if (engine.isGameOver) return -1;
    const room = network.status();
    if (room.online) return findPeerSeat(room.selfId);
    if (!engine.eliminated[engine.turn] && seats[engine.turn].kind === 'human') return engine.turn;
    const aliveHumans = [0, 1, 2].filter((i) => !engine.eliminated[i] && seats[i].kind === 'human');
    return aliveHumans.length === 1 ? aliveHumans[0] : -1;
  }

  function getLocalSeatedSlot() {
    const room = network.status();
    if (room.online) return findSeatedPeer(room.selfId);
    const actionable = getActionableSeat();
    if (actionable >= 0) return actionable;
    return seats.findIndex((seat) => seat.kind === 'human');
  }

  function getVisiblePremoves() {
    if (spectatorMode || replay.isReplaying() || engine.isGameOver) return [];
    const room = network.status();
    if (room.online) {
      const seatId = findPeerSeat(room.selfId);
      const pm = seatId >= 0 ? premoves.get(seatId) : null;
      return pm ? [pm] : [];
    }
    return premoves.snapshot().filter(Boolean);
  }

  function persist() {
    if (spectatorMode || !storage || !network.isHost()) return;
    if (engine.history.length === 0 && !engine.initialFen) {
      storage.clear();
      return;
    }
    const room = network.status();
    storage.save({
      ...serialize(),
      roomCode: room.online ? room.code : null,
      roomRelay: room.online ? room.relay : null,
    });
  }

  function renderStatus() {
    view.renderStatus({
      engine, displayState: replay.getDisplayState(), replayPly: replay.getPly(),
      seats, paused, aiLevel, aiStrategy, aiThinking: bot.isThinking(),
      spectatorMode, variant: engine.variant,
      freezeStalemate: engine.freezeStalemate,
      seriesScoringMode: series.getScoringMode(),
      timeControl, elimBonusSec: clock.elimBonusSec,
      series: series.snapshot(),
      drawVotes: drawVoting.snapshot(),
      takeback: takebackVoting.snapshot(),
      readyLobby: readyLobby.snapshot(),
      premoves: getVisiblePremoves(),
      actionSeat: spectatorMode ? -1 : getActionableSeat(),
      mySeat: spectatorMode ? -1 : getLocalSeatedSlot(),
      baseTimeSec: clock.baseTimeSec, ...clock.snapshot(),
    });
  }

  function render() {
    board.render();
    renderStatus();
  }

  function clearBoardAndReplay() {
    replay.resetLive();
    board.clearSelection();
    board.clearAnnotations();
  }

  function setReplayPly(ply) {
    if (replay.setPly(ply)) board.clearSelection();
    render();
  }

  function stepReplay(delta) {
    if (engine.history.length === 0) return;
    if (replay.step(delta)) board.clearSelection();
    render();
  }

  function exitReplay() {
    if (replay.exit()) render();
  }

  function canMove(owner) {
    if (
      spectatorMode || replay.isReplaying() || paused || readyLobby.isWaiting()
      || engine.isGameOver || engine.eliminated[owner] || engine.turn !== owner
    ) {
      return false;
    }
    const room = network.status();
    return seats[owner].kind === 'human' && (!room.online || seats[owner].peerId === room.selfId);
  }

  function canPremove(owner) {
    if (
      spectatorMode || replay.isReplaying() || paused || readyLobby.isWaiting()
      || engine.isGameOver || engine.eliminated[owner] || engine.turn === owner
    ) {
      return false;
    }
    const room = network.status();
    return seats[owner]?.kind === 'human' && (!room.online || seats[owner].peerId === room.selfId);
  }

  function queuePremove(move) {
    if (!move || typeof move.from !== 'number' || typeof move.to !== 'number') return false;
    const piece = engine.board[move.from];
    if (!piece || !canPremove(piece.owner)) return false;
    const saved = premoves.set(piece.owner, { from: move.from, to: move.to, promoType: 'Q' });
    if (saved) render();
    return saved;
  }

  function cancelPremoves(owner = null) {
    let changed = false;
    if (owner !== null && owner !== undefined) {
      changed = premoves.clear(owner);
    } else {
      const room = network.status();
      if (room.online) {
        const seatId = findSeatedPeer(room.selfId);
        if (seatId >= 0) changed = premoves.clear(seatId);
      } else {
        changed = premoves.clearAll();
      }
    }
    if (changed) render();
    return changed;
  }

  function flushQueuedPremove() {
    if (premoveDepth >= 6 || spectatorMode || replay.isReplaying() || paused || readyLobby.isWaiting() || engine.isGameOver) {
      return false;
    }
    const owner = engine.turn;
    if (!canMove(owner)) return false;
    const queued = premoves.consume(owner);
    if (!queued) return false;
    const legal = findMove(queued.from, queued.to);
    if (!legal) {
      render();
      return false;
    }
    premoveDepth++;
    try {
      executeMove(legal, queued.promoType || 'Q', true);
    } finally {
      premoveDepth--;
    }
    return true;
  }

  function autoRotate() {
    if (!network.status().online && view.isAutoRotateEnabled() && seats[engine.turn].kind === 'human') {
      board.rotate(PLAYERS[engine.turn].rotView);
    }
  }

  function executeMove(move, promoType = 'Q', fromLocalUser = false) {
    const owner = engine.turn;
    const prevElim = [engine.eliminated[0], engine.eliminated[1], engine.eliminated[2]];
    const events = engine.makeMove(move, promoType, clock.snapshot());
    clock.onMove(owner);

    const newlyEliminated = [0, 1, 2].filter((i) => !prevElim[i] && engine.eliminated[i]).length;
    if (newlyEliminated > 0 && !engine.isGameOver && clock.baseTimeSec > 0 && clock.elimBonusSec > 0) {
      const credited = clock.awardEliminationBonus(owner, newlyEliminated);
      if (credited.length > 0) {
        view.onSystemMessage?.(t('sys.elimBonusPlayer', {
          player: playerName(owner),
          bonus: clock.elimBonusSec * newlyEliminated,
        }));
      }
    }

    clearBoardAndReplay();
    drawVoting.onMovePlayed(
      owner,
      events.includes('mate') || events.includes('stalemate') || events.includes('king-capture') || engine.isGameOver
    );
    takebackVoting.onMovePlayed();
    if (engine.isGameOver) premoves.clearAll();
    else premoves.pruneInvalid(engine.board, engine.eliminated);

    view.playTone(toneForMove(engine, move, events));
    if (events.includes('king-capture')) {
      view.onSystemMessage?.(t('sys.kingCaptured', { player: playerName(owner) }));
    }
    if (events.includes('stalemate-freeze')) {
      view.onSystemMessage?.(t('sys.stalemateFreeze'));
    }
    if (events.includes('draw')) {
      view.onSystemMessage?.(drawSystemMessage(engine.drawReason));
    }
    if (!engine.isGameOver) autoRotate();
    else recordFinishedGame({ updateSeries: true });
    render();
    persist();
    network.onMove(move, promoType, fromLocalUser);
    if (!flushQueuedPremove()) maybeTriggerBot();
  }

  function playLocalMove(move) {
    if (move.isPromo) promotion.open(move, engine.turn);
    else executeMove(move, 'Q', true);
  }

  function findMove(from, to) {
    return engine.getLegalMoves(from).find((move) => move.to === to);
  }

  function onBotResult(result) {
    const move = !paused && !readyLobby.isWaiting() && !engine.isGameOver && result?.move
      ? findMove(result.move.from, result.move.to)
      : null;
    if (move) executeMove(move, result.promo || 'Q');
    else renderStatus();
  }

  function maybeTriggerBot() {
    bot.cancel();
    const owner = engine.turn;
    if (
      spectatorMode || paused || readyLobby.isWaiting() || engine.isGameOver
      || !network.isHost() || engine.eliminated[owner] || seats[owner].kind !== 'ai'
    ) {
      return;
    }
    const seatLevel = resolveSeatAILevel(seats[owner], aiLevel);
    const seatStrategy = resolveSeatAIStrategy(seats[owner], aiStrategy, isValidAIStrategy);
    bot.schedule(owner, { ...AI_LEVELS[seatLevel], strategy: seatStrategy });
    renderStatus();
  }

  function finalizeElimination(owner, events, notify) {
    drawVoting.clear();
    takebackVoting.clear();
    const creditedBonus = !engine.isGameOver && clock.baseTimeSec > 0 && clock.elimBonusSec > 0
      ? clock.awardEliminationBonus(engine.alivePlayers(), 1)
      : [];
    if (engine.isGameOver) premoves.clearAll();
    else premoves.pruneInvalid(engine.board, engine.eliminated);
    clearBoardAndReplay();
    view.playTone(toneForElimination(events));
    notify?.(owner, events);
    const outcomeMsg = eliminationSystemMessage(engine, events);
    if (outcomeMsg) view.onSystemMessage?.(outcomeMsg);
    if (creditedBonus.length > 0) {
      view.onSystemMessage?.(t('sys.elimBonusRemaining', { bonus: clock.elimBonusSec }));
    }
    if (!engine.isGameOver) autoRotate();
    else recordFinishedGame({ updateSeries: true });
    render();
    persist();
    network.broadcast();
    if (!flushQueuedPremove()) maybeTriggerBot();
  }

  function tick() {
    if (spectatorMode) return;
    const turn = engine.turn;
    const active = !paused && !readyLobby.isWaiting() && !engine.isGameOver && !engine.eliminated[turn];
    const remaining = clock.tick(active ? turn : null);
    if (remaining === null) return;
    view.updateClock(turn, remaining, clock.baseTimeSec);
    if (remaining > 0 || !network.isHost()) return;

    bot.cancel();
    const events = engine.eliminateOnTimeout(turn, clock.snapshot());
    finalizeElimination(turn, events, view.onTimeout);
  }

  function resign(playerId) {
    if (spectatorMode || !network.isHost() || playerId < 0 || engine.eliminated[playerId] || engine.isGameOver) return false;
    bot.cancel();
    promotion.close();
    const events = engine.resign(playerId, clock.snapshot());
    if (!events.length) return false;
    finalizeElimination(playerId, events, view.onResign);
    return true;
  }

  function resignLocal() {
    return resign(getActionableSeat());
  }

  function resignPeer(peerId) {
    return resign(findPeerSeat(peerId));
  }

  function voteDraw(seatId, action = 'toggle') {
    if (spectatorMode || !network.isHost()) return false;
    const wasVoted = drawVoting.hasVoted(seatId);
    const { changed, accepted } = drawVoting.vote(seatId, action, () => {
      bot.cancel();
      promotion.close();
      engine.declareDraw('agreement', clock.snapshot());
      premoves.clearAll();
      takebackVoting.clear();
      replay.resetLive();
      view.playTone('draw');
      view.onSystemMessage?.(drawSystemMessage('agreement'));
      recordFinishedGame({ updateSeries: true });
    });
    if (changed) {
      render();
      persist();
      network.broadcast();
    }
    if (action === 'decline' || (action === 'toggle' && wasVoted)) return changed;
    return accepted;
  }

  function handleDrawPeer(peerId, action = 'toggle') {
    return voteDraw(findPeerSeat(peerId), action);
  }

  function performUndo({ stepOverBots = false } = {}) {
    if (engine.snapshots.length === 0) return false;
    bot.cancel();
    promotion.close();
    let meta = engine.undo();
    if (stepOverBots && seats.some((seat) => seat.kind === 'human')) {
      while (engine.snapshots.length > 0 && seats[engine.turn].kind === 'ai') meta = engine.undo();
    }
    if (Array.isArray(meta?.clocksMs)) clock.restore(meta);
    if (!engine.isGameOver) gameRecorded = false;
    drawVoting.clear();
    takebackVoting.clear();
    premoves.clearAll();
    replay.resetLive();
    board.clearSelection();
    board.clearAnnotations({ cancelDrawing: false });
    autoRotate();
    render();
    persist();
    network.broadcast();
    maybeTriggerBot();
    return true;
  }

  function voteTakeback(seatId, action = 'toggle') {
    if (spectatorMode || !network.isHost()) return false;
    const wasVoted = takebackVoting.hasVoted(seatId);
    const { changed, accepted } = takebackVoting.vote(seatId, action, () => {
      view.onSystemMessage?.(t('sys.takebackApplied'));
      performUndo({ stepOverBots: true });
    });
    if (changed && !accepted) {
      render();
      persist();
      network.broadcast();
    }
    if (action === 'decline' || (action === 'toggle' && wasVoted)) return changed;
    return accepted;
  }

  function handleTakebackPeer(peerId, action = 'toggle') {
    return voteTakeback(findSeatedPeer(peerId), action);
  }

  function setReadyLobbyEnabled(enabled) {
    if (spectatorMode || !network.isHost()) return false;
    if (!readyLobby.setEnabled(enabled)) return false;
    render();
    persist();
    network.broadcast();
    if (!readyLobby.isWaiting()) maybeTriggerBot();
    return true;
  }

  function toggleReady(seatId) {
    if (spectatorMode || !network.isHost()) return false;
    const { changed, allReady } = readyLobby.toggleReady(seatId);
    if (!changed) return false;
    if (allReady) {
      clock.resetTick();
      view.playTone('move');
    }
    render();
    persist();
    network.broadcast();
    if (allReady) maybeTriggerBot();
    return true;
  }

  function toggleReadyLocal(seatId = null) {
    const target = seatId ?? getLocalSeatedSlot();
    return target >= 0 ? toggleReady(target) : false;
  }

  function handleReadyPeer(peerId) {
    return toggleReady(findSeatedPeer(peerId));
  }

  function onSeatChanged(seatId = null) {
    drawVoting.clear();
    takebackVoting.clear();
    readyLobby.onSeatChanged(seatId);
    if (seatId === 0 || seatId === 1 || seatId === 2) premoves.clear(seatId);
    else premoves.clearAll();
  }

  function reset() {
    if (!network.isHost()) return;
    if (spectatorMode) {
      exitSpectatorMode();
      return;
    }
    bot.cancel();
    bot.clearCache?.();
    promotion.close();
    engine.reset();
    clock.reset(timeControl);
    drawVoting.clear();
    takebackVoting.clear();
    premoves.clearAll();
    readyLobby.reset({ keepEnabled: true });
    series.reset();
    gameRecorded = false;
    paused = false;
    clearBoardAndReplay();
    if (!network.status().online) board.rotate(0);
    render();
    persist();
    network.broadcast();
    maybeTriggerBot();
  }

  function resetSeries() {
    if (spectatorMode || !network.isHost()) return false;
    series.reset();
    renderStatus();
    persist();
    network.broadcast();
    return true;
  }

  function rematch() {
    if (spectatorMode || !network.isHost() || !engine.isGameOver) return false;
    bot.cancel();
    bot.clearCache?.();
    promotion.close();
    seats = rotateSeats(seats);
    series.onRematch(seats, aiLevel);
    gameRecorded = false;
    engine.reset();
    clock.reset(timeControl);
    drawVoting.clear();
    takebackVoting.clear();
    premoves.clearAll();
    readyLobby.reset({ keepEnabled: true });
    paused = false;
    clearBoardAndReplay();
    const rot = computeRematchViewRotation(seats, network.status());
    if (rot !== null) board.rotate(rot);
    view.onSystemMessage?.(t('sys.rematchStarted'));
    render();
    persist();
    network.broadcast();
    maybeTriggerBot();
    return true;
  }

  function undo() {
    if (spectatorMode || !network.isHost() || engine.snapshots.length === 0) return;
    if (network.status().online) {
      const mySeat = findSeatedPeer(network.status().selfId);
      if (mySeat >= 0) voteTakeback(mySeat, 'toggle');
      return;
    }
    performUndo({ stepOverBots: true });
  }

  function toggleSeat(id, nick) {
    seats[id] = seats[id].kind === 'ai' ? humanSeat('local', nick) : botSeat();
    onSeatChanged(id);
    bot.cancel();
    render();
    persist();
    maybeTriggerBot();
  }

  function changeTimeControl(value) {
    if (!network.isHost()) return;
    timeControl = formatTimeControlValue(parseTimeControl(value));
    clock.reset(timeControl);
    view.syncControls(aiLevel, timeControl, engine.variant, aiStrategy);
    renderStatus();
    persist();
    network.broadcast();
  }

  function changeAILevel(level) {
    aiLevel = level;
    renderStatus();
    persist();
    network.broadcast();
  }

  function changeAIStrategy(strategy) {
    if (!network.isHost() || !isValidAIStrategy(strategy)) return false;
    if (aiStrategy === strategy) return false;
    aiStrategy = strategy;
    view.syncControls(aiLevel, timeControl, engine.variant, aiStrategy, engine.freezeStalemate, series.getScoringMode());
    renderStatus();
    persist();
    network.broadcast();
    return true;
  }

  function changeSeatAI(seatId, { level, strategy } = {}) {
    if (spectatorMode || !network.isHost()) return false;
    if (seatId !== 0 && seatId !== 1 && seatId !== 2) return false;
    const seat = seats[seatId];
    if (!seat || seat.kind !== 'ai') return false;

    const nextSeat = { ...seat };
    let changed = false;

    if (level !== undefined) {
      if (level === null) {
        if (nextSeat.aiLevel !== undefined) {
          delete nextSeat.aiLevel;
          changed = true;
        }
      } else {
        const normalized = normalizeAILevel(level);
        if (normalized !== null && nextSeat.aiLevel !== normalized) {
          nextSeat.aiLevel = normalized;
          changed = true;
        }
      }
    }

    if (strategy !== undefined) {
      if (strategy === null) {
        if (nextSeat.aiStrategy !== undefined) {
          delete nextSeat.aiStrategy;
          changed = true;
        }
      } else if (isValidAIStrategy(strategy) && nextSeat.aiStrategy !== strategy) {
        nextSeat.aiStrategy = strategy;
        changed = true;
      }
    }

    if (!changed) return false;
    seats[seatId] = nextSeat;
    renderStatus();
    persist();
    network.broadcast();
    return true;
  }

  function togglePause() {
    if (!network.isHost()) return;
    paused = !paused;
    clock.resetTick();
    if (paused) bot.cancel();
    renderStatus();
    persist();
    network.broadcast();
    if (!paused) {
      if (!flushQueuedPremove()) maybeTriggerBot();
    }
  }

  function changeVariant(variant) {
    if (spectatorMode || !network.isHost() || !isValidVariant(variant)) return false;
    if (engine.history.length > 0 && !engine.isGameOver) return false;
    bot.cancel();
    bot.clearCache?.();
    promotion.close();
    engine.reset(variant);
    clock.reset(timeControl);
    drawVoting.clear();
    takebackVoting.clear();
    premoves.clearAll();
    readyLobby.reset({ keepEnabled: true });
    gameRecorded = false;
    paused = false;
    clearBoardAndReplay();
    view.syncControls(aiLevel, timeControl, engine.variant, aiStrategy, engine.freezeStalemate, series.getScoringMode());
    view.onSystemMessage?.(t('sys.variantSet', { variant: variantLabel(variant) }));
    render();
    persist();
    network.broadcast();
    maybeTriggerBot();
    return true;
  }

  function changeFreezeStalemate(enabled) {
    if (spectatorMode || !network.isHost()) return false;
    if (engine.history.length > 0 && !engine.isGameOver) return false;
    const next = Boolean(enabled);
    if (engine.freezeStalemate === next) return false;
    bot.cancel();
    bot.clearCache?.();
    promotion.close();
    engine.reset(engine.variant, { freezeStalemate: next });
    clock.reset(timeControl);
    drawVoting.clear();
    takebackVoting.clear();
    premoves.clearAll();
    readyLobby.reset({ keepEnabled: true });
    gameRecorded = false;
    paused = false;
    clearBoardAndReplay();
    view.syncControls(aiLevel, timeControl, engine.variant, aiStrategy, engine.freezeStalemate, series.getScoringMode());
    view.onSystemMessage?.(t(next ? 'sys.freezeStalemateOn' : 'sys.freezeStalemateOff'));
    render();
    persist();
    network.broadcast();
    maybeTriggerBot();
    return true;
  }

  function changeSeriesScoringMode(mode) {
    if (spectatorMode || !network.isHost() || !isValidSeriesScoringMode(mode)) return false;
    if (series.getScoringMode() === mode) return false;
    series.setScoringMode(mode);
    view.syncControls(aiLevel, timeControl, engine.variant, aiStrategy, engine.freezeStalemate, series.getScoringMode());
    view.onSystemMessage?.(t('sys.seriesScoringSet', { mode: t(`series.mode.${mode}`) }));
    renderStatus();
    persist();
    network.broadcast();
    return true;
  }

  function buildShareReplayUrl(baseHref) {
    return buildReplayUrl(baseHref, engine, { players: playerDisplayNames() });
  }

  function loadReplayLink(param) {
    const decoded = decodeReplayParam(param, engine.graph);
    bot.cancel();
    promotion.close();
    engine.loadFull(decoded.engine.serializeFull());
    seats = decoded.players.map((nick) => humanSeat('spectator', nick));
    spectatorMode = true;
    gameRecorded = true;
    paused = false;
    drawVoting.clear();
    takebackVoting.clear();
    premoves.clearAll();
    readyLobby.reset({ keepEnabled: false });
    clearBoardAndReplay();
    view.syncControls(aiLevel, timeControl, engine.variant);
    view.onSystemMessage?.(t('sys.replayOpened', {
      count: formatMoveCount(engine.history.length),
      variant: variantLabel(engine.variant),
    }));
    render();
    return { moves: engine.history.length, variant: engine.variant };
  }

  function openArchivedGame(entry) {
    if (!entry || typeof entry.pgn !== 'string') {
      throw new Error(t('sys.archiveNoPgn'));
    }
    const parsed = parsePGN3(entry.pgn, engine.graph);
    const names = Array.isArray(entry.players) && entry.players.length === 3
      ? entry.players
      : [parsed.headers?.White, parsed.headers?.Black, parsed.headers?.Red];
    bot.cancel();
    promotion.close();
    engine.loadFull(parsed.engine.serializeFull());
    seats = names.map((nick, i) => humanSeat('spectator', nick || playerName(i)));
    spectatorMode = true;
    gameRecorded = true;
    paused = false;
    drawVoting.clear();
    takebackVoting.clear();
    premoves.clearAll();
    readyLobby.reset({ keepEnabled: false });
    clearBoardAndReplay();
    view.syncControls(aiLevel, timeControl, engine.variant);
    view.onSystemMessage?.(t('sys.archiveOpened', {
      count: formatMoveCount(engine.history.length),
      variant: variantLabel(engine.variant),
    }));
    render();
    return { moves: engine.history.length, variant: engine.variant };
  }

  function exitSpectatorMode() {
    if (!spectatorMode) return;
    spectatorMode = false;
    gameRecorded = false;
    engine.reset('classic');
    seats = localSeats('Gracz');
    clock.reset(timeControl);
    drawVoting.clear();
    takebackVoting.clear();
    premoves.clearAll();
    readyLobby.reset({ keepEnabled: false });
    paused = false;
    clearBoardAndReplay();
    board.rotate(0);
    view.syncControls(aiLevel, timeControl, engine.variant);
    view.onExitSpectator?.();
    render();
    maybeTriggerBot();
  }

  function restoreSaved(data) {
    if (!data?.state) return false;
    bot.cancel();
    promotion.close();
    spectatorMode = false;
    engine.loadFull(data.state);
    if (Array.isArray(data.seats) && data.seats.length === 3) {
      seats = data.seats.map((seat) => (seat.kind === 'human' ? humanSeat('local', seat.nick || 'Gracz') : { ...seat }));
    }
    if (typeof data.aiLevel === 'number') aiLevel = data.aiLevel;
    if (isValidAIStrategy(data.aiStrategy)) aiStrategy = data.aiStrategy;
    paused = false;
    drawVoting.restore(data.drawVotes);
    takebackVoting.clear();
    premoves.clearAll();
    readyLobby.restore(data.readyLobby);
    if (data.series) series.restore(data.series);
    else series.reset();
    gameRecorded = engine.isGameOver;
    if (data.timeControl) {
      timeControl = formatTimeControlValue(parseTimeControl(data.timeControl));
      clock.setTimeControl(timeControl);
    }
    clock.restore(data);
    clearBoardAndReplay();
    view.syncControls(aiLevel, timeControl, engine.variant, aiStrategy, engine.freezeStalemate, series.getScoringMode());
    board.rotate(seats[engine.turn]?.kind === 'human' ? PLAYERS[engine.turn].rotView : 0);
    view.onSystemMessage?.(t('sys.resumedSaved'));
    render();
    persist();
    maybeTriggerBot();
    return true;
  }

  function exportFen() {
    return exportFEN3(engine);
  }

  function exportPgn() {
    return exportPGN3(engine, { players: playerDisplayNames() });
  }

  function importNotation(rawText) {
    if (!network.isHost()) {
      throw new Error(t('import.hostOnly'));
    }
    const format = detectNotationFormat(rawText);
    const scratch = new Chess3Engine(engine.graph);
    if (format === 'fen3') loadFEN3(scratch, rawText);
    else loadPGN3(scratch, rawText);

    bot.cancel();
    bot.clearCache?.();
    promotion.close();
    engine.loadFull(scratch.serializeFull());
    gameRecorded = engine.isGameOver;
    clock.reset(timeControl);
    drawVoting.clear();
    takebackVoting.clear();
    premoves.clearAll();
    readyLobby.reset({ keepEnabled: false });
    paused = false;
    clearBoardAndReplay();
    view.onSystemMessage?.(
      format === 'fen3'
        ? t('sys.importedFen')
        : t('sys.importedPgn', { count: formatMoveCount(engine.history.length) })
    );
    render();
    persist();
    network.broadcast();
    maybeTriggerBot();
    return { format, moves: engine.history.length };
  }

  function getReplayFrame(ply) {
    const target = ply === null || ply === undefined ? engine.timeline.length - 1 : ply;
    const idx = Math.max(0, Math.min(target, engine.timeline.length - 1));
    return engine.timeline[idx] || null;
  }

  function onLeaveRoom() {
    takebackVoting.clear();
    premoves.clearAll();
    readyLobby.reset({ keepEnabled: false });
    persist();
  }

  function getClockSyncPayload() {
    return {
      ...clock.snapshot(),
      turn: engine.turn,
      paused: paused || readyLobby.isWaiting(),
      gameOver: engine.isGameOver,
      sentAt: Date.now(),
    };
  }

  function applyClockSync(payload, halfRttMs = 0) {
    if (network.isHost() || !payload || payload.turn !== engine.turn) return false;
    if (!Array.isArray(payload.clocksMs) || payload.clocksMs.length !== 3) return false;
    const adjusted = adjustClocksForLatency(payload, halfRttMs);
    clock.restore({ clocksMs: adjusted, clockActive: !!payload.clockActive });
    for (let i = 0; i < 3; i++) {
      view.updateClock(i, adjusted[i], clock.baseTimeSec);
    }
    return true;
  }

  function serialize() {
    return {
      state: engine.serializeFull(), seats, aiLevel, aiStrategy, paused, timeControl,
      series: series.snapshot(),
      drawVotes: drawVoting.snapshot(),
      takeback: takebackVoting.snapshot(),
      readyLobby: readyLobby.snapshot(),
      ...clock.snapshot(),
    };
  }

  function sync(data) {
    const wasOver = engine.isGameOver;
    bot.cancel();
    promotion.close();
    engine.loadFull(data.state);
    seats = data.seats;
    aiLevel = data.aiLevel;
    if (isValidAIStrategy(data.aiStrategy)) aiStrategy = data.aiStrategy;
    paused = !!data.paused;
    drawVoting.restore(data.drawVotes);
    takebackVoting.restore(data.takeback);
    readyLobby.restore(data.readyLobby);
    if (data.series) series.restore(data.series);
    if (!wasOver && engine.isGameOver) {
      recordFinishedGame({ updateSeries: false });
    } else {
      gameRecorded = engine.isGameOver;
    }
    if (data.timeControl) {
      timeControl = formatTimeControlValue(parseTimeControl(data.timeControl));
      clock.setTimeControl(timeControl);
    }
    clock.restore(data);
    if (engine.isGameOver || engine.history.length === 0) premoves.clearAll();
    else premoves.pruneInvalid(engine.board, engine.eliminated);
    replay.resetLive();
    board.clearSelection();
    view.syncControls(aiLevel, timeControl, engine.variant, aiStrategy, engine.freezeStalemate, series.getScoringMode());
    const mySeat = seats.findIndex((seat) => seat.kind === 'human' && seat.peerId === network.status().selfId);
    if (mySeat >= 0) board.rotate(PLAYERS[mySeat].rotView);
    render();
    flushQueuedPremove();
  }

  return {
    get seats() { return seats; },
    set seats(value) { seats = value; },
    get turn() { return engine.turn; },
    get timeControl() { return timeControl; },
    get aiStrategy() { return aiStrategy; },
    get freezeStalemate() { return engine.freezeStalemate; },
    get seriesScoringMode() { return series.getScoringMode(); },
    isSpectator: () => spectatorMode,
    getActionableSeat,
    clearDrawVotes: drawVoting.clear,
    clearTakebackVotes: takebackVoting.clear,
    onSeatChanged,
    isReplaying: replay.isReplaying,
    getDisplayState: replay.getDisplayState,
    getReplayFrame,
    setReplayPly, stepReplay, exitReplay,
    restoreSaved, discardSaved: () => storage?.clear(),
    exportFen, exportPgn, importNotation,
    buildShareReplayUrl, loadReplayLink, openArchivedGame, exitSpectatorMode,
    changeVariant, changeFreezeStalemate, changeSeriesScoringMode,
    onLeaveRoom,
    canMove, canPremove, queuePremove, cancelPremoves, getVisiblePremoves,
    playLocalMove, executeMove, findMove, render, renderStatus, maybeTriggerBot,
    tick, resign, resignLocal, resignPeer,
    voteDraw, handleDrawPeer,
    voteTakeback, handleTakebackPeer,
    setReadyLobbyEnabled, toggleReady, toggleReadyLocal, handleReadyPeer,
    getClockSyncPayload, applyClockSync,
    reset, resetSeries, rematch, undo, toggleSeat, changeTimeControl, changeAILevel, changeAIStrategy, changeSeatAI, togglePause, serialize, sync,
  };
}
