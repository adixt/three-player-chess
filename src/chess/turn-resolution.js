import { alivePlayers, isInsufficientMaterial } from './draw-rules.js';

export function nextAlivePlayer(eliminated, fromTurn) {
  const safeTurn = fromTurn === 0 || fromTurn === 1 || fromTurn === 2 ? fromTurn : 0;
  let next = (safeTurn + 1) % 3;
  while (eliminated[next]) next = (next + 1) % 3;
  return next === 0 ? 0 : next === 1 ? 1 : 2;
}

function advanceTurnPointer(engine) {
  const nextTurn = nextAlivePlayer(engine.eliminated, engine.turn);
  engine.turn = nextTurn;
  if (nextTurn === 0) engine.epTargets[0] = null;
  else if (nextTurn === 1) engine.epTargets[1] = null;
  else engine.epTargets[2] = null;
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
    engine.eliminatePlayer(engine.turn, { by: engine.lastMove?.owner ?? null, reason: 'mate' });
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
  if (engine.freezeStalemate) {
    if (engine.frozen) engine.frozen[engine.turn] = true;
    events.push('stalemate-freeze');
    return 'frozen';
  }
  events.push('stalemate');
  engine.eliminatePlayer(engine.turn, { by: engine.lastMove?.owner ?? null, reason: 'stalemate' });
  return finishIfSingleSurvivor(engine) ? 'ended' : 'continue';
}

function resolveDiscoveredMates(engine, alive, events) {
  let eliminatedAnother = false;
  for (const other of alive) {
    if (other === engine.turn) continue;
    if (engine.isInCheck(other) && !engine.hasAnyLegalMove(other)) {
      events.push('mate');
      engine.eliminatePlayer(other, { by: null, reason: 'mate' });
      eliminatedAnother = true;
      if (finishIfSingleSurvivor(engine)) return 'ended';
    }
  }
  return eliminatedAnother ? 'eliminated' : 'none';
}

export function advanceTurn(engine, events) {
  let frozenCount = 0;
  for (let tries = 0; tries < 3; tries++) {
    advanceTurnPointer(engine);
    if (finishIfSingleSurvivor(engine)) return;

    const alive = alivePlayers(engine.eliminated);
    if (!engine.hasAnyLegalMove(engine.turn)) {
      const status = handleNoLegalMoves(engine, alive, events);
      if (status === 'ended') return;
      if (status === 'frozen') {
        frozenCount++;
        if (frozenCount >= alive.length) {
          engine.drawReason = 'stalemate';
          events.push('stalemate', 'draw');
          return;
        }
      }
      continue;
    }

    if (engine.frozen) engine.frozen[engine.turn] = false;

    if (events.includes('mate') || events.includes('stalemate') || events.includes('king-capture')) {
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

  let frozenCount = 0;
  for (let tries = 0; tries < 3; tries++) {
    if (finishIfSingleSurvivor(engine)) return;

    const alive = alivePlayers(engine.eliminated);
    if (!engine.hasAnyLegalMove(engine.turn)) {
      const status = handleNoLegalMoves(engine, alive, events);
      if (status === 'ended') return;
      if (status === 'frozen') {
        frozenCount++;
        if (frozenCount >= alive.length) {
          engine.drawReason = 'stalemate';
          events.push('stalemate', 'draw');
          return;
        }
      }
      advanceTurnPointer(engine);
      continue;
    }

    if (engine.frozen) engine.frozen[engine.turn] = false;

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
