import { AI_LEVELS } from '../ai/levels.js';
import { createBot } from '../ai/bot.js';
import { evaluateFor } from '../ai/search.js';
import { Chess3Engine } from '../chess/engine.js';
import { detectNotationFormat, exportFEN3, exportPGN3, loadFEN3, loadPGN3 } from '../chess/notation.js';
import { PLAYERS } from '../chess/players.js';
import { createChessClock } from './chess-clock.js';
import { botSeat, humanSeat, localSeats, rotateSeats } from './seats.js';

const DRAW_MESSAGES = {
  stalemate: 'Remis przez pat w końcówce 1 na 1.',
  insufficient: 'Remis z powodu niewystarczającego materiału.',
  'fifty-move': 'Remis według zasady 50 ruchów.',
  repetition: 'Remis przez trzykrotne powtórzenie pozycji.',
  agreement: 'Partia zakończona remisem za porozumieniem graczy.',
};

export function createGameController({ engine, board, promotion, clock = createChessClock(), botFactory = createBot, storage = null, view, network }) {
  let seats = localSeats('Gracz');
  let aiLevel = 4;
  let paused = false;
  let timeControl = '300|3';
  let drawVotes = [false, false, false];
  let replayPly = null;
  const bot = botFactory({ engine, onResult: onBotResult });

  function isReplaying() {
    return replayPly !== null;
  }

  function getDisplayState() {
    return replayPly === null ? engine : engine.getReplayState(replayPly);
  }

  function setReplayPly(ply) {
    if (engine.timeline.length <= 1) {
      replayPly = null;
      render();
      return;
    }
    const target = Math.max(0, Math.min(ply, engine.history.length));
    if (target >= engine.history.length) {
      replayPly = null;
    } else {
      replayPly = target;
      board.clearSelection();
    }
    render();
  }

  function stepReplay(delta) {
    if (engine.history.length === 0) return;
    const cur = replayPly === null ? engine.history.length : replayPly;
    setReplayPly(cur + delta);
  }

  function exitReplay() {
    if (replayPly === null) return;
    replayPly = null;
    render();
  }

  function persist() {
    if (!storage || !network.isHost()) return;
    if (engine.history.length === 0 && !engine.initialFen) {
      storage.clear();
      return;
    }
    const room = network.status();
    storage.save({ ...serialize(), roomCode: room.online ? room.code : null });
  }

  function clearDrawVotes() {
    drawVotes = [false, false, false];
  }

  function hasPendingDraw() {
    return drawVotes.some(Boolean);
  }

  function getActionableSeat() {
    if (engine.isGameOver) return -1;
    const room = network.status();
    if (room.online) {
      return seats.findIndex(
        (seat, i) => !engine.eliminated[i] && seat.kind === 'human' && seat.peerId === room.selfId
      );
    }
    if (!engine.eliminated[engine.turn] && seats[engine.turn].kind === 'human') return engine.turn;
    const aliveHumans = [0, 1, 2].filter((i) => !engine.eliminated[i] && seats[i].kind === 'human');
    return aliveHumans.length === 1 ? aliveHumans[0] : -1;
  }

  function notifyEliminationOutcome(events) {
    if (events.includes('draw')) {
      view.onSystemMessage?.(DRAW_MESSAGES[engine.drawReason] || 'Partia zakończona remisem.');
    } else if (events.includes('mate')) {
      view.onSystemMessage?.('Odkryty szach-mat po eliminacji!');
    } else if (events.includes('check')) {
      view.onSystemMessage?.('Odkryty szach po eliminacji!');
    }
  }

  function renderStatus() {
    view.renderStatus({
      engine, displayState: getDisplayState(), replayPly,
      seats, paused, aiLevel, aiThinking: bot.isThinking(),
      drawVotes: [...drawVotes], actionSeat: getActionableSeat(),
      baseTimeSec: clock.baseTimeSec, ...clock.snapshot(),
    });
  }

  function render() {
    board.render();
    renderStatus();
  }

  function canMove(owner) {
    if (isReplaying() || paused || engine.isGameOver || engine.eliminated[owner] || engine.turn !== owner) return false;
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
    const hadPendingDraw = hasPendingDraw();
    const moverVoted = drawVotes[owner];
    const events = engine.makeMove(move, promoType, clock.snapshot());
    clock.onMove(owner);
    replayPly = null;
    board.clearSelection();
    board.clearAnnotations();

    if (events.includes('mate') || events.includes('stalemate') || engine.isGameOver) {
      clearDrawVotes();
    } else if (hadPendingDraw && !moverVoted) {
      clearDrawVotes();
      view.onSystemMessage?.(`${PLAYERS[owner].name} wykonali ruch — propozycja remisu wygasła.`);
    }

    if (events.includes('draw')) {
      view.playTone('draw');
      view.onSystemMessage?.(DRAW_MESSAGES[engine.drawReason] || 'Partia zakończona remisem.');
    } else if (events.includes('mate') || events.includes('stalemate')) {
      view.playTone('eliminate');
    } else if (!engine.isGameOver && engine.isInCheck(engine.turn)) {
      view.playTone('check');
    } else {
      view.playTone(move.isCapture ? 'capture' : 'move');
    }

    if (!engine.isGameOver) autoRotate();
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
    if (paused || engine.isGameOver || !network.isHost() || engine.eliminated[owner] || seats[owner].kind !== 'ai') return;
    bot.schedule(owner, AI_LEVELS[aiLevel]);
    renderStatus();
  }

  function tick() {
    const turn = engine.turn;
    const active = !paused && !engine.isGameOver && !engine.eliminated[turn];
    const remaining = clock.tick(active ? turn : null);
    if (remaining === null) return;
    view.updateClock(turn, remaining, clock.baseTimeSec);
    if (remaining > 0 || !network.isHost()) return;

    bot.cancel();
    const events = engine.eliminateOnTimeout(turn, clock.snapshot());
    clearDrawVotes();
    replayPly = null;
    if (events.includes('draw')) view.playTone('draw');
    else if (events.includes('check')) view.playTone('check');
    else view.playTone('eliminate');
    view.onTimeout(turn, events);
    notifyEliminationOutcome(events);
    if (!engine.isGameOver) autoRotate();
    render();
    persist();
    network.broadcast();
    maybeTriggerBot();
  }

  function resign(playerId) {
    if (!network.isHost() || playerId < 0 || engine.eliminated[playerId] || engine.isGameOver) return false;
    bot.cancel();
    promotion.close();
    const events = engine.resign(playerId, clock.snapshot());
    if (!events.length) return false;
    clearDrawVotes();
    replayPly = null;
    board.clearSelection();
    board.clearAnnotations();
    if (events.includes('draw')) view.playTone('draw');
    else if (events.includes('check')) view.playTone('check');
    else view.playTone('eliminate');
    view.onResign?.(playerId, events);
    notifyEliminationOutcome(events);
    if (!engine.isGameOver) autoRotate();
    render();
    persist();
    network.broadcast();
    maybeTriggerBot();
    return true;
  }

  function resignLocal() {
    const seatId = getActionableSeat();
    if (seatId < 0) return false;
    return resign(seatId);
  }

  function resignPeer(peerId) {
    const seatId = seats.findIndex(
      (seat, i) => !engine.eliminated[i] && seat.kind === 'human' && seat.peerId === peerId
    );
    if (seatId < 0) return false;
    return resign(seatId);
  }

  function evaluateDrawConsensus() {
    const aliveHumans = [0, 1, 2].filter((i) => !engine.eliminated[i] && seats[i].kind === 'human');
    if (aliveHumans.length === 0 || !aliveHumans.every((i) => drawVotes[i])) return false;
    const aliveBots = [0, 1, 2].filter((i) => !engine.eliminated[i] && seats[i].kind === 'ai');
    for (const botId of aliveBots) {
      if (evaluateFor(engine, botId) > 150) {
        clearDrawVotes();
        view.onSystemMessage?.(`${PLAYERS[botId].name} (Bot AI) odrzucają propozycję remisu.`);
        return false;
      }
    }
    bot.cancel();
    promotion.close();
    engine.declareDraw('agreement', clock.snapshot());
    clearDrawVotes();
    view.playTone('draw');
    view.onSystemMessage?.(DRAW_MESSAGES.agreement);
    return true;
  }

  function voteDraw(seatId, action = 'toggle') {
    if (!network.isHost() || engine.isGameOver || seatId < 0 || engine.eliminated[seatId]) return false;
    if (seats[seatId].kind !== 'human') return false;

    if (action === 'decline') {
      if (!hasPendingDraw()) return false;
      clearDrawVotes();
      view.onSystemMessage?.(`${PLAYERS[seatId].name} odrzucili propozycję remisu.`);
      render();
      persist();
      network.broadcast();
      return true;
    }

    const wasAlready = drawVotes[seatId];
    if (action === 'toggle' && wasAlready) {
      drawVotes[seatId] = false;
      view.onSystemMessage?.(`${PLAYERS[seatId].name} wycofali głos za remisem.`);
      render();
      persist();
      network.broadcast();
      return true;
    }

    drawVotes[seatId] = true;
    const accepted = evaluateDrawConsensus();
    if (accepted) {
      replayPly = null;
    } else if (drawVotes[seatId]) {
      const aliveHumans = [0, 1, 2].filter((i) => !engine.eliminated[i] && seats[i].kind === 'human');
      const count = aliveHumans.filter((i) => drawVotes[i]).length;
      const total = aliveHumans.length;
      const label = count === 1 ? 'proponują remis' : 'zgadzają się na remis';
      view.onSystemMessage?.(`${PLAYERS[seatId].name} ${label} (${count}/${total}).`);
    }
    render();
    persist();
    network.broadcast();
    return accepted;
  }

  function handleDrawPeer(peerId, action = 'toggle') {
    const seatId = seats.findIndex(
      (seat, i) => !engine.eliminated[i] && seat.kind === 'human' && seat.peerId === peerId
    );
    if (seatId < 0) return false;
    return voteDraw(seatId, action);
  }

  function reset() {
    if (!network.isHost()) return;
    bot.cancel();
    promotion.close();
    engine.reset();
    clock.reset(timeControl);
    clearDrawVotes();
    replayPly = null;
    paused = false;
    board.clearSelection();
    board.clearAnnotations();
    if (!network.status().online) board.rotate(0);
    render();
    persist();
    network.broadcast();
    maybeTriggerBot();
  }

  function rematch() {
    if (!network.isHost() || !engine.isGameOver) return false;
    bot.cancel();
    promotion.close();
    seats = rotateSeats(seats);
    engine.reset();
    clock.reset(timeControl);
    clearDrawVotes();
    replayPly = null;
    paused = false;
    board.clearSelection();
    board.clearAnnotations();
    const room = network.status();
    if (room.online) {
      const mySeat = seats.findIndex((seat) => seat.kind === 'human' && seat.peerId === room.selfId);
      if (mySeat >= 0) board.rotate(PLAYERS[mySeat].rotView);
    } else if (seats[0].kind === 'human') {
      board.rotate(0);
    } else {
      const humanIdx = seats.findIndex((seat) => seat.kind === 'human');
      board.rotate(humanIdx >= 0 ? PLAYERS[humanIdx].rotView : 0);
    }
    view.onSystemMessage?.('Rozpoczęto rewanż z rotacją kolorów (Białe → Czarne → Czerwone).');
    render();
    persist();
    network.broadcast();
    maybeTriggerBot();
    return true;
  }

  function undo() {
    if (!network.isHost() || engine.snapshots.length === 0) return;
    bot.cancel();
    promotion.close();
    let meta = engine.undo();
    if (!network.status().online && seats.some((seat) => seat.kind === 'human')) {
      while (engine.snapshots.length > 0 && seats[engine.turn].kind === 'ai') meta = engine.undo();
    }
    if (Array.isArray(meta?.clocksMs)) clock.restore(meta);
    clearDrawVotes();
    replayPly = null;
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
    clearDrawVotes();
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

  function restoreSaved(data) {
    if (!data?.state) return false;
    bot.cancel();
    promotion.close();
    engine.loadFull(data.state);
    if (Array.isArray(data.seats) && data.seats.length === 3) {
      seats = data.seats.map((seat) => (seat.kind === 'human' ? humanSeat('local', seat.nick || 'Gracz') : { ...seat }));
    }
    if (typeof data.aiLevel === 'number') aiLevel = data.aiLevel;
    paused = false;
    drawVotes = Array.isArray(data.drawVotes) && data.drawVotes.length === 3
      ? data.drawVotes.map(Boolean)
      : [false, false, false];
    if (data.timeControl) {
      timeControl = data.timeControl;
      clock.setTimeControl(timeControl);
    }
    clock.restore(data);
    replayPly = null;
    board.clearSelection();
    board.clearAnnotations();
    view.syncControls(aiLevel, timeControl);
    if (seats[engine.turn]?.kind === 'human') board.rotate(PLAYERS[engine.turn].rotView);
    else board.rotate(0);
    view.onSystemMessage?.('Wznowiono ostatnią zapisaną partię.');
    render();
    persist();
    maybeTriggerBot();
    return true;
  }

  function discardSaved() {
    storage?.clear();
  }

  function exportFen() {
    return exportFEN3(engine);
  }

  function exportPgn() {
    const players = seats.map((seat, i) =>
      seat.kind === 'ai' ? `Bot AI (poz. ${aiLevel})` : seat.nick || PLAYERS[i].name
    );
    return exportPGN3(engine, { players });
  }

  function importNotation(rawText) {
    if (!network.isHost()) {
      throw new Error('Tylko Host może wczytać pozycję w pokoju online.');
    }
    const format = detectNotationFormat(rawText);
    const scratch = new Chess3Engine(engine.graph);
    if (format === 'fen3') {
      loadFEN3(scratch, rawText);
    } else {
      loadPGN3(scratch, rawText);
    }

    bot.cancel();
    promotion.close();
    engine.loadFull(scratch.serializeFull());
    clock.reset(timeControl);
    clearDrawVotes();
    replayPly = null;
    paused = false;
    board.clearSelection();
    board.clearAnnotations();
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

  function serialize() {
    return {
      state: engine.serializeFull(),
      seats,
      aiLevel,
      paused,
      timeControl,
      drawVotes: [...drawVotes],
      ...clock.snapshot(),
    };
  }

  function sync(data) {
    bot.cancel();
    promotion.close();
    engine.loadFull(data.state);
    seats = data.seats;
    aiLevel = data.aiLevel;
    paused = !!data.paused;
    drawVotes = Array.isArray(data.drawVotes) && data.drawVotes.length === 3
      ? data.drawVotes.map(Boolean)
      : [false, false, false];
    if (data.timeControl) {
      timeControl = data.timeControl;
      clock.setTimeControl(timeControl);
    }
    clock.restore(data);
    replayPly = null;
    board.clearSelection();
    view.syncControls(aiLevel, timeControl);

    const mySeat = seats.findIndex((seat) => seat.kind === 'human' && seat.peerId === network.status().selfId);
    if (mySeat >= 0) board.rotate(PLAYERS[mySeat].rotView);
    render();
  }

  return {
    get seats() { return seats; },
    set seats(value) { seats = value; },
    get turn() { return engine.turn; },
    getActionableSeat, clearDrawVotes,
    isReplaying, getDisplayState, setReplayPly, stepReplay, exitReplay,
    restoreSaved, discardSaved, exportFen, exportPgn, importNotation,
    canMove, playLocalMove, executeMove, findMove, render, renderStatus, maybeTriggerBot,
    tick, resign, resignLocal, resignPeer, voteDraw, handleDrawPeer,
    reset, rematch, undo, toggleSeat, changeTimeControl, changeAILevel, togglePause, serialize, sync,
  };
}
