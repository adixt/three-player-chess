import { alivePlayers, isInsufficientMaterial } from './draw-rules.js';

export function nextAlivePlayer(eliminated, fromTurn) {
  let next = (fromTurn + 1) % 3;
  while (eliminated[next]) next = (next + 1) % 3;
  return next;
}

function advanceTurnPointer(engine) {
  engine.turn = nextAlivePlayer(engine.eliminated, engine.turn);
  engine.epTargets[engine.turn] = null;
}

function finishIfSingleSurvivor(engine) {
  const remaining = alivePlayers(engine.eliminated);
  if (remaining.length === 1) {
    engine.winner = remaining[0];
    return true;
  }
  return remaining.length === 0;
}

function handleNoLegalMoves(engine, alive, events) {
  if (engine.isInCheck(engine.turn)) {
    events.push('mate');
    engine.eliminatePlayer(engine.turn);
    if (engine.variant === 'sudden-death') {
      const remaining = alivePlayers(engine.eliminated);
      const attacker = engine.lastMove?.owner;
      engine.winner = attacker !== undefined && !engine.eliminated[attacker] ? attacker : remaining[0];
      return 'ended';
    }
    return finishIfSingleSurvivor(engine) ? 'ended' : 'continue';
  }
  if (alive.length === 2) {
    engine.drawReason = 'stalemate';
    events.push('stalemate', 'draw');
    return 'ended';
  }
  events.push('stalemate');
  engine.eliminatePlayer(engine.turn);
  return finishIfSingleSurvivor(engine) ? 'ended' : 'continue';
}

function resolveDiscoveredMates(engine, alive, events) {
  let eliminatedAnother = false;
  for (const other of alive) {
    if (other === engine.turn) continue;
    if (engine.isInCheck(other) && !engine.hasAnyLegalMove(other)) {
      events.push('mate');
      engine.eliminatePlayer(other);
      eliminatedAnother = true;
      if (finishIfSingleSurvivor(engine)) return 'ended';
    }
  }
  return eliminatedAnother ? 'eliminated' : 'none';
}

export function advanceTurn(engine, events) {
  for (let tries = 0; tries < 3; tries++) {
    advanceTurnPointer(engine);
    if (finishIfSingleSurvivor(engine)) return;

    const alive = alivePlayers(engine.eliminated);
    if (!engine.hasAnyLegalMove(engine.turn)) {
      if (handleNoLegalMoves(engine, alive, events) === 'ended') return;
      continue;
    }

    if (events.includes('mate') || events.includes('stalemate')) {
      const outcome = resolveDiscoveredMates(engine, alive, events);
      if (outcome === 'ended') return;
      if (outcome === 'eliminated') continue;
    }

    const count = engine.recordPosition();
    engine.checkAutomaticDraws(events, count);
    return;
  }
}

export function resolveAfterElimination(engine, eliminatedId, events) {
  if (finishIfSingleSurvivor(engine)) return;

  if (engine.turn === eliminatedId || engine.eliminated[engine.turn]) {
    advanceTurnPointer(engine);
  }

  for (let tries = 0; tries < 3; tries++) {
    if (finishIfSingleSurvivor(engine)) return;

    const alive = alivePlayers(engine.eliminated);
    if (!engine.hasAnyLegalMove(engine.turn)) {
      if (handleNoLegalMoves(engine, alive, events) === 'ended') return;
      advanceTurnPointer(engine);
      continue;
    }

    const outcome = resolveDiscoveredMates(engine, alive, events);
    if (outcome === 'ended') return;
    if (outcome === 'eliminated') continue;

    if (alive.some((p) => engine.isInCheck(p))) {
      events.push('check');
    }

    engine.recordPosition();
    if (isInsufficientMaterial(engine.board, engine.eliminated)) {
      engine.drawReason = 'insufficient';
      events.push('draw');
    }
    return;
  }
}
