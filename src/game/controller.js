import { AI_LEVELS } from '../ai/levels.js';
import { createBot } from '../ai/bot.js';
import { PLAYERS } from '../chess/players.js';
import { createChessClock } from './chess-clock.js';
import { botSeat, humanSeat, localSeats } from './seats.js';

export function createGameController({ engine, board, promotion, clock = createChessClock(), view, network }) {
  let seats = localSeats('Gracz');
  let aiLevel = 4;
  let paused = false;
  let timeControl = '300|3';
  const bot = createBot({ engine, onResult: onBotResult });

  function renderStatus() {
    view.renderStatus({
      engine, seats, paused, aiLevel, aiThinking: bot.isThinking(),
      baseTimeSec: clock.baseTimeSec, ...clock.snapshot(),
    });
  }

  function render() {
    board.render();
    renderStatus();
  }

  function canMove(owner) {
    if (paused || engine.winner !== null || engine.eliminated[owner] || engine.turn !== owner) return false;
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
    board.clearSelection();
    board.clearAnnotations();

    if (events.includes('mate') || events.includes('stalemate')) view.playTone('eliminate');
    else if (engine.winner === null && engine.isInCheck(engine.turn)) view.playTone('check');
    else view.playTone(move.isCapture ? 'capture' : 'move');

    if (engine.winner === null) autoRotate();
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
    const move = !paused && engine.winner === null && result?.move
      ? findMove(result.move.from, result.move.to)
      : null;
    if (move) executeMove(move, result.promo || 'Q');
    else renderStatus();
  }

  function maybeTriggerBot() {
    bot.cancel();
    const owner = engine.turn;
    if (paused || engine.winner !== null || !network.isHost() || engine.eliminated[owner] || seats[owner].kind !== 'ai') return;
    bot.schedule(owner, AI_LEVELS[aiLevel]);
    renderStatus();
  }

  function tick() {
    const turn = engine.turn;
    const active = !paused && engine.winner === null && !engine.eliminated[turn];
    const remaining = clock.tick(active ? turn : null);
    if (remaining === null) return;
    view.updateClock(turn, remaining, clock.baseTimeSec);
    if (remaining > 0 || !network.isHost()) return;

    bot.cancel();
    engine.eliminateOnTimeout(turn, clock.snapshot());
    view.playTone('eliminate');
    view.onTimeout(turn);
    render();
    network.broadcast();
    maybeTriggerBot();
  }

  function reset() {
    if (!network.isHost()) return;
    bot.cancel();
    promotion.close();
    engine.reset();
    clock.reset(timeControl);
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
    board.clearSelection();
    board.clearAnnotations({ cancelDrawing: false });
    autoRotate();
    render();
    network.broadcast();
    maybeTriggerBot();
  }

  function toggleSeat(id, nick) {
    seats[id] = seats[id].kind === 'ai' ? humanSeat('local', nick) : botSeat();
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
    return { state: engine.serializeFull(), seats, aiLevel, paused, timeControl, ...clock.snapshot() };
  }

  function sync(data) {
    bot.cancel();
    promotion.close();
    engine.loadFull(data.state);
    seats = data.seats;
    aiLevel = data.aiLevel;
    paused = !!data.paused;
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
    canMove, playLocalMove, executeMove, findMove, render, renderStatus, maybeTriggerBot,
    tick, reset, undo, toggleSeat, changeTimeControl, changeAILevel, togglePause, serialize, sync,
  };
}
