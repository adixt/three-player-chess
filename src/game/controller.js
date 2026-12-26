import { AI_LEVELS } from '../ai/levels.js';
import { createBot } from '../ai/bot.js';
import { evaluateFor } from '../ai/search.js';
import { PLAYERS } from '../chess/players.js';
import { createChessClock } from './chess-clock.js';
import { botSeat, humanSeat, localSeats } from './seats.js';

const DRAW_MESSAGES = {
  stalemate: 'Remis przez pat w końcówce 1 na 1.',
  insufficient: 'Remis z powodu niewystarczającego materiału.',
  'fifty-move': 'Remis według zasady 50 ruchów.',
  repetition: 'Remis przez trzykrotne powtórzenie pozycji.',
  agreement: 'Partia zakończona remisem za porozumieniem graczy.',
};

export function createGameController({ engine, board, promotion, clock = createChessClock(), botFactory = createBot, view, network }) {
  let seats = localSeats('Gracz');
  let aiLevel = 4;
  let paused = false;
  let timeControl = '300|3';
  let drawVotes = [false, false, false];
  const bot = botFactory({ engine, onResult: onBotResult });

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
      engine, seats, paused, aiLevel, aiThinking: bot.isThinking(),
      drawVotes: [...drawVotes], actionSeat: getActionableSeat(),
      baseTimeSec: clock.baseTimeSec, ...clock.snapshot(),
    });
  }

  function render() {
    board.render();
    renderStatus();
  }

  function canMove(owner) {
    if (paused || engine.isGameOver || engine.eliminated[owner] || engine.turn !== owner) return false;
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
    if (events.includes('draw')) view.playTone('draw');
    else if (events.includes('check')) view.playTone('check');
    else view.playTone('eliminate');
    view.onTimeout(turn, events);
    notifyEliminationOutcome(events);
    if (!engine.isGameOver) autoRotate();
    render();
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
    board.clearSelection();
    board.clearAnnotations();
    if (events.includes('draw')) view.playTone('draw');
    else if (events.includes('check')) view.playTone('check');
    else view.playTone('eliminate');
    view.onResign?.(playerId, events);
    notifyEliminationOutcome(events);
    if (!engine.isGameOver) autoRotate();
    render();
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
      network.broadcast();
      return true;
    }

    const wasAlready = drawVotes[seatId];
    if (action === 'toggle' && wasAlready) {
      drawVotes[seatId] = false;
      view.onSystemMessage?.(`${PLAYERS[seatId].name} wycofali głos za remisem.`);
      render();
      network.broadcast();
      return true;
    }

    drawVotes[seatId] = true;
    const accepted = evaluateDrawConsensus();
    if (!accepted && drawVotes[seatId]) {
      const aliveHumans = [0, 1, 2].filter((i) => !engine.eliminated[i] && seats[i].kind === 'human');
      const count = aliveHumans.filter((i) => drawVotes[i]).length;
      const total = aliveHumans.length;
      const label = count === 1 ? 'proponują remis' : 'zgadzają się na remis';
      view.onSystemMessage?.(`${PLAYERS[seatId].name} ${label} (${count}/${total}).`);
    }
    render();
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
    paused = false;
    board.clearSelection();
    board.clearAnnotations();
    if (!network.status().online) board.rotate(0);
    render();
    network.broadcast();
    maybeTriggerBot();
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
    board.clearSelection();
    board.clearAnnotations({ cancelDrawing: false });
    autoRotate();
    render();
    network.broadcast();
    maybeTriggerBot();
  }

  function toggleSeat(id, nick) {
    seats[id] = seats[id].kind === 'ai' ? humanSeat('local', nick) : botSeat();
    clearDrawVotes();
    bot.cancel();
    render();
    maybeTriggerBot();
  }

  function changeTimeControl(value) {
    if (!network.isHost()) return;
    timeControl = value;
    clock.reset(value);
    renderStatus();
    network.broadcast();
  }

  function changeAILevel(level) {
    aiLevel = level;
    renderStatus();
    network.broadcast();
  }

  function togglePause() {
    if (!network.isHost()) return;
    paused = !paused;
    clock.resetTick();
    if (paused) bot.cancel();
    renderStatus();
    network.broadcast();
    if (!paused) maybeTriggerBot();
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
    canMove, playLocalMove, executeMove, findMove, render, renderStatus, maybeTriggerBot,
    tick, resign, resignLocal, resignPeer, voteDraw, handleDrawPeer,
    reset, undo, toggleSeat, changeTimeControl, changeAILevel, togglePause, serialize, sync,
  };
}
