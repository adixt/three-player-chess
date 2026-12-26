import { AI_LEVELS } from '../ai/levels.js';
import { createBot } from '../ai/bot.js';
import { evaluateFor } from '../ai/search.js';
import { Chess3Engine } from '../chess/engine.js';
import { detectNotationFormat, exportFEN3, exportPGN3, loadFEN3, loadPGN3, parsePGN3 } from '../chess/notation.js';
import { PLAYERS } from '../chess/players.js';
import { buildReplayUrl, decodeReplayParam } from '../chess/replay-link.js';
import { isValidVariant, VARIANT_LABELS } from '../chess/variants.js';
import { adjustClocksForLatency } from '../online/p2p-sync.js';
import { createChessClock } from './chess-clock.js';
import { createDrawVoting } from './draw-voting.js';
import {
  computeRematchViewRotation,
  DRAW_MESSAGES,
  eliminationSystemMessage,
  toneForElimination,
  toneForMove,
} from './game-feedback.js';
import { createReplayState } from './replay-state.js';
import { botSeat, humanSeat, localSeats, rotateSeats } from './seats.js';
import { createSeriesTracker } from './series.js';

export function createGameController({
  engine, board, promotion, clock = createChessClock(),
  botFactory = createBot, storage = null, archive = null, evaluatePosition = evaluateFor, view, network,
}) {
  let seats = localSeats('Gracz');
  let aiLevel = 4;
  let paused = false;
  let timeControl = '300|3';
  let spectatorMode = false;
  let gameRecorded = false;

  const series = createSeriesTracker();
  const replay = createReplayState(engine);
  const bot = botFactory({ engine, onResult: onBotResult });
  const drawVoting = createDrawVoting({
    engine,
    getSeats: () => seats,
    evaluatePosition,
    onSystemMessage: (msg) => view.onSystemMessage?.(msg),
  });

  function playerDisplayNames() {
    return seats.map((seat, i) =>
      seat.kind === 'ai' ? `Bot AI (poz. ${aiLevel})` : seat.nick || PLAYERS[i].name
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

  function getActionableSeat() {
    if (engine.isGameOver) return -1;
    const room = network.status();
    if (room.online) return findPeerSeat(room.selfId);
    if (!engine.eliminated[engine.turn] && seats[engine.turn].kind === 'human') return engine.turn;
    const aliveHumans = [0, 1, 2].filter((i) => !engine.eliminated[i] && seats[i].kind === 'human');
    return aliveHumans.length === 1 ? aliveHumans[0] : -1;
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
      seats, paused, aiLevel, aiThinking: bot.isThinking(),
      spectatorMode, variant: engine.variant,
      series: series.snapshot(),
      drawVotes: drawVoting.snapshot(), actionSeat: spectatorMode ? -1 : getActionableSeat(),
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
    if (spectatorMode || replay.isReplaying() || paused || engine.isGameOver || engine.eliminated[owner] || engine.turn !== owner) return false;
    const room = network.status();
    return seats[owner].kind === 'human' && (!room.online || seats[owner].peerId === room.selfId);
  }

  function autoRotate() {
    if (!network.status().online && view.isAutoRotateEnabled() && seats[engine.turn].kind === 'human') {
      board.rotate(PLAYERS[engine.turn].rotView);
    }
  }

  function executeMove(move, promoType = 'Q', fromLocalUser = false) {
    const owner = engine.turn;
    const events = engine.makeMove(move, promoType, clock.snapshot());
    clock.onMove(owner);
    clearBoardAndReplay();
    drawVoting.onMovePlayed(owner, events.includes('mate') || events.includes('stalemate') || engine.isGameOver);

    view.playTone(toneForMove(engine, move, events));
    if (events.includes('draw')) {
      view.onSystemMessage?.(DRAW_MESSAGES[engine.drawReason] || 'Partia zakończona remisem.');
    }
    if (!engine.isGameOver) autoRotate();
    else recordFinishedGame({ updateSeries: true });
    render();
    persist();
    network.onMove(move, promoType, fromLocalUser);
    maybeTriggerBot();
  }

  function playLocalMove(move) {
    if (move.isPromo) promotion.open(move, engine.turn);
    else executeMove(move, 'Q', true);
  }

  function findMove(from, to) {
    return engine.getLegalMoves(from).find((move) => move.to === to);
  }

  function onBotResult(result) {
    const move = !paused && !engine.isGameOver && result?.move
      ? findMove(result.move.from, result.move.to)
      : null;
    if (move) executeMove(move, result.promo || 'Q');
    else renderStatus();
  }

  function maybeTriggerBot() {
    bot.cancel();
    const owner = engine.turn;
    if (spectatorMode || paused || engine.isGameOver || !network.isHost() || engine.eliminated[owner] || seats[owner].kind !== 'ai') return;
    bot.schedule(owner, AI_LEVELS[aiLevel]);
    renderStatus();
  }

  function finalizeElimination(owner, events, notify) {
    drawVoting.clear();
    clearBoardAndReplay();
    view.playTone(toneForElimination(events));
    notify?.(owner, events);
    const outcomeMsg = eliminationSystemMessage(engine, events);
    if (outcomeMsg) view.onSystemMessage?.(outcomeMsg);
    if (!engine.isGameOver) autoRotate();
    else recordFinishedGame({ updateSeries: true });
    render();
    persist();
    network.broadcast();
    maybeTriggerBot();
  }

  function tick() {
    if (spectatorMode) return;
    const turn = engine.turn;
    const active = !paused && !engine.isGameOver && !engine.eliminated[turn];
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
      replay.resetLive();
      view.playTone('draw');
      view.onSystemMessage?.(DRAW_MESSAGES.agreement);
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

  function reset() {
    if (!network.isHost()) return;
    if (spectatorMode) {
      exitSpectatorMode();
      return;
    }
    bot.cancel();
    promotion.close();
    engine.reset();
    clock.reset(timeControl);
    drawVoting.clear();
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
    promotion.close();
    seats = rotateSeats(seats);
    series.onRematch(seats, aiLevel);
    gameRecorded = false;
    engine.reset();
    clock.reset(timeControl);
    drawVoting.clear();
    paused = false;
    clearBoardAndReplay();
    const rot = computeRematchViewRotation(seats, network.status());
    if (rot !== null) board.rotate(rot);
    view.onSystemMessage?.('Rozpoczęto rewanż z rotacją kolorów (Białe → Czarne → Czerwone).');
    render();
    persist();
    network.broadcast();
    maybeTriggerBot();
    return true;
  }

  function undo() {
    if (spectatorMode || !network.isHost() || engine.snapshots.length === 0) return;
    bot.cancel();
    promotion.close();
    let meta = engine.undo();
    if (!network.status().online && seats.some((seat) => seat.kind === 'human')) {
      while (engine.snapshots.length > 0 && seats[engine.turn].kind === 'ai') meta = engine.undo();
    }
    if (Array.isArray(meta?.clocksMs)) clock.restore(meta);
    if (!engine.isGameOver) gameRecorded = false;
    drawVoting.clear();
    replay.resetLive();
    board.clearSelection();
    board.clearAnnotations({ cancelDrawing: false });
    autoRotate();
    render();
    persist();
    network.broadcast();
    maybeTriggerBot();
  }

  function toggleSeat(id, nick) {
    seats[id] = seats[id].kind === 'ai' ? humanSeat('local', nick) : botSeat();
    drawVoting.clear();
    bot.cancel();
    render();
    persist();
    maybeTriggerBot();
  }

  function changeTimeControl(value) {
    if (!network.isHost()) return;
    timeControl = value;
    clock.reset(value);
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

  function togglePause() {
    if (!network.isHost()) return;
    paused = !paused;
    clock.resetTick();
    if (paused) bot.cancel();
    renderStatus();
    persist();
    network.broadcast();
    if (!paused) maybeTriggerBot();
  }

  function changeVariant(variant) {
    if (spectatorMode || !network.isHost() || !isValidVariant(variant)) return false;
    if (engine.history.length > 0 && !engine.isGameOver) return false;
    bot.cancel();
    promotion.close();
    engine.reset(variant);
    clock.reset(timeControl);
    drawVoting.clear();
    gameRecorded = false;
    paused = false;
    clearBoardAndReplay();
    view.syncControls(aiLevel, timeControl, engine.variant);
    view.onSystemMessage?.(`Ustawiono wariant zasad: ${VARIANT_LABELS[variant]}.`);
    render();
    persist();
    network.broadcast();
    maybeTriggerBot();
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
    clearBoardAndReplay();
    view.syncControls(aiLevel, timeControl, engine.variant);
    view.onSystemMessage?.(`Otwarto powtórkę partii (${engine.history.length} ruchów, wariant: ${VARIANT_LABELS[engine.variant]}).`);
    render();
    return { moves: engine.history.length, variant: engine.variant };
  }

  function openArchivedGame(entry) {
    if (!entry || typeof entry.pgn !== 'string') {
      throw new Error('Brak zapisu PGN3 dla wybranej partii.');
    }
    const parsed = parsePGN3(entry.pgn, engine.graph);
    const names = Array.isArray(entry.players) && entry.players.length === 3
      ? entry.players
      : [parsed.headers?.White, parsed.headers?.Black, parsed.headers?.Red];
    bot.cancel();
    promotion.close();
    engine.loadFull(parsed.engine.serializeFull());
    seats = names.map((nick, i) => humanSeat('spectator', nick || PLAYERS[i].name));
    spectatorMode = true;
    gameRecorded = true;
    paused = false;
    drawVoting.clear();
    clearBoardAndReplay();
    view.syncControls(aiLevel, timeControl, engine.variant);
    view.onSystemMessage?.(`Otwarto partię z archiwum (${engine.history.length} ruchów, wariant: ${VARIANT_LABELS[engine.variant]}).`);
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
    paused = false;
    drawVoting.restore(data.drawVotes);
    if (data.series) series.restore(data.series);
    else series.reset();
    gameRecorded = engine.isGameOver;
    if (data.timeControl) {
      timeControl = data.timeControl;
      clock.setTimeControl(timeControl);
    }
    clock.restore(data);
    clearBoardAndReplay();
    view.syncControls(aiLevel, timeControl, engine.variant);
    board.rotate(seats[engine.turn]?.kind === 'human' ? PLAYERS[engine.turn].rotView : 0);
    view.onSystemMessage?.('Wznowiono ostatnią zapisaną partię.');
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
      throw new Error('Tylko Host może wczytać pozycję w pokoju online.');
    }
    const format = detectNotationFormat(rawText);
    const scratch = new Chess3Engine(engine.graph);
    if (format === 'fen3') loadFEN3(scratch, rawText);
    else loadPGN3(scratch, rawText);

    bot.cancel();
    promotion.close();
    engine.loadFull(scratch.serializeFull());
    gameRecorded = engine.isGameOver;
    clock.reset(timeControl);
    drawVoting.clear();
    paused = false;
    clearBoardAndReplay();
    view.onSystemMessage?.(
      format === 'fen3'
        ? 'Wczytano pozycję z zapisu FEN3.'
        : `Wczytano partię PGN3 (${engine.history.length} ruchów).`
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
    persist();
  }

  function getClockSyncPayload() {
    return {
      ...clock.snapshot(),
      turn: engine.turn,
      paused,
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
      state: engine.serializeFull(), seats, aiLevel, paused, timeControl,
      series: series.snapshot(),
      drawVotes: drawVoting.snapshot(), ...clock.snapshot(),
    };
  }

  function sync(data) {
    const wasOver = engine.isGameOver;
    bot.cancel();
    promotion.close();
    engine.loadFull(data.state);
    seats = data.seats;
    aiLevel = data.aiLevel;
    paused = !!data.paused;
    drawVoting.restore(data.drawVotes);
    if (data.series) series.restore(data.series);
    if (!wasOver && engine.isGameOver) {
      recordFinishedGame({ updateSeries: false });
    } else {
      gameRecorded = engine.isGameOver;
    }
    if (data.timeControl) {
      timeControl = data.timeControl;
      clock.setTimeControl(timeControl);
    }
    clock.restore(data);
    replay.resetLive();
    board.clearSelection();
    view.syncControls(aiLevel, timeControl, engine.variant);
    const mySeat = seats.findIndex((seat) => seat.kind === 'human' && seat.peerId === network.status().selfId);
    if (mySeat >= 0) board.rotate(PLAYERS[mySeat].rotView);
    render();
  }

  return {
    get seats() { return seats; },
    set seats(value) { seats = value; },
    get turn() { return engine.turn; },
    isSpectator: () => spectatorMode,
    getActionableSeat,
    clearDrawVotes: drawVoting.clear,
    isReplaying: replay.isReplaying,
    getDisplayState: replay.getDisplayState,
    getReplayFrame,
    setReplayPly, stepReplay, exitReplay,
    restoreSaved, discardSaved: () => storage?.clear(),
    exportFen, exportPgn, importNotation,
    buildShareReplayUrl, loadReplayLink, openArchivedGame, exitSpectatorMode, changeVariant,
    onLeaveRoom,
    canMove, playLocalMove, executeMove, findMove, render, renderStatus, maybeTriggerBot,
    tick, resign, resignLocal, resignPeer, voteDraw, handleDrawPeer,
    getClockSyncPayload, applyClockSync,
    reset, resetSeries, rematch, undo, toggleSeat, changeTimeControl, changeAILevel, togglePause, serialize, sync,
  };
}
