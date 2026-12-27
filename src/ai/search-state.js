import { alivePlayers } from '../chess/draw-rules.js';
import { sqId } from '../chess/squares.js';
import { nextAlivePlayer } from '../chess/turn-resolution.js';
import { DEAD_OWNER } from '../chess/variants.js';
import { castleHashKey, elimHashKey, epHashKey, pieceHashKey, turnHashKey } from './zobrist.js';

function getCastlingBit(engine, playerId, side) {
  if (playerId === 0) return engine.castling[0][side];
  if (playerId === 1) return engine.castling[1][side];
  if (playerId === 2) return engine.castling[2][side];
  return false;
}

function setCastlingBit(engine, playerId, side, value) {
  if (playerId === 0) {
    if (side === 'K') engine.castling[0].K = value;
    else engine.castling[0].Q = value;
  } else if (playerId === 1) {
    if (side === 'K') engine.castling[1].K = value;
    else engine.castling[1].Q = value;
  } else if (playerId === 2) {
    if (side === 'K') engine.castling[2].K = value;
    else engine.castling[2].Q = value;
  }
}

function getEpSlot(engine, playerId) {
  if (playerId === 0) return engine.epTargets[0];
  if (playerId === 1) return engine.epTargets[1];
  if (playerId === 2) return engine.epTargets[2];
  return null;
}

function setEpSlot(engine, playerId, value) {
  if (playerId === 0) engine.epTargets[0] = value;
  else if (playerId === 1) engine.epTargets[1] = value;
  else if (playerId === 2) engine.epTargets[2] = value;
}

function getElimSlot(engine, playerId) {
  if (playerId === 0) return engine.eliminated[0];
  if (playerId === 1) return engine.eliminated[1];
  if (playerId === 2) return engine.eliminated[2];
  return false;
}

function setElimSlot(engine, playerId, value) {
  if (playerId === 0) engine.eliminated[0] = value;
  else if (playerId === 1) engine.eliminated[1] = value;
  else if (playerId === 2) engine.eliminated[2] = value;
}

function readCastlingMask(engine) {
  return (
    (engine.castling[0].K ? 1 : 0)
    | (engine.castling[0].Q ? 2 : 0)
    | (engine.castling[1].K ? 4 : 0)
    | (engine.castling[1].Q ? 8 : 0)
    | (engine.castling[2].K ? 16 : 0)
    | (engine.castling[2].Q ? 32 : 0)
  );
}

function writeCastlingMask(engine, mask) {
  engine.castling[0].K = Boolean(mask & 1);
  engine.castling[0].Q = Boolean(mask & 2);
  engine.castling[1].K = Boolean(mask & 4);
  engine.castling[1].Q = Boolean(mask & 8);
  engine.castling[2].K = Boolean(mask & 16);
  engine.castling[2].Q = Boolean(mask & 32);
}

export function makeSearchMove(engine, mv, promoType = 'Q', posHash = 0n, { forceNextTurn = null } = {}) {
  const board = engine.board;
  const moving = board[mv.from];
  const owner = moving.owner;
  const capturedSq = mv.isEp ? mv.epPawnSq : mv.to;
  const captured = board[capturedSq];
  const rookPiece = mv.castle ? board[mv.rookFrom] : null;

  const prevCastlingMask = readCastlingMask(engine);
  const prevEp0 = engine.epTargets[0];
  const prevEp1 = engine.epTargets[1];
  const prevEp2 = engine.epTargets[2];
  const prevTurn = engine.turn;
  const prevWinner = engine.winner;
  const prevDrawReason = engine.drawReason;
  const prevHalfmove = engine.halfmoveClock;
  const prevLastMove = engine.lastMove;
  const prevPosCounts = engine.positionCounts;

  let hash = posHash;

  const disableCastle = (playerId, side) => {
    if (getCastlingBit(engine, playerId, side)) {
      setCastlingBit(engine, playerId, side, false);
      hash ^= castleHashKey(playerId, side);
    }
  };

  const updateEp = (playerId, nextEp) => {
    const prev = getEpSlot(engine, playerId);
    if (prev && prev.sq >= 0 && prev.sq < 96) hash ^= epHashKey(playerId, prev.sq);
    setEpSlot(engine, playerId, nextEp);
    if (nextEp && nextEp.sq >= 0 && nextEp.sq < 96) hash ^= epHashKey(playerId, nextEp.sq);
  };

  const setTurn = (nextTurn) => {
    if (nextTurn !== engine.turn) {
      hash ^= turnHashKey(engine.turn) ^ turnHashKey(nextTurn);
      engine.turn = nextTurn;
    }
  };

  // Aktualizacja praw roszady
  if (moving.type === 'K') {
    disableCastle(owner, 'K');
    disableCastle(owner, 'Q');
  }
  if (moving.type === 'R') {
    if (mv.from === sqId(owner, 7, 0)) disableCastle(owner, 'K');
    if (mv.from === sqId(owner, 0, 0)) disableCastle(owner, 'Q');
  }
  if (captured && captured.type === 'R' && (captured.owner === 0 || captured.owner === 1 || captured.owner === 2)) {
    if (capturedSq === sqId(captured.owner, 7, 0)) disableCastle(captured.owner, 'K');
    if (capturedSq === sqId(captured.owner, 0, 0)) disableCastle(captured.owner, 'Q');
  }

  // Czyszczenie bitego piona en passant jeśli ktoś zajął jego pole
  for (const p of [0, 1, 2]) {
    const ep = getEpSlot(engine, p);
    if (ep && ep.pawnSq === mv.to) {
      updateEp(p, null);
    }
  }

  // Przesunięcie figury + bicie na planszy z inkrementalnym XOR
  hash ^= pieceHashKey(moving.owner, moving.type, mv.from);
  board[mv.from] = null;

  if (captured) {
    hash ^= pieceHashKey(captured.owner, captured.type, capturedSq);
    if (mv.isEp) board[capturedSq] = null;
  }

  const placedType = mv.isPromo ? promoType : moving.type;
  board[mv.to] = { owner, type: placedType };
  hash ^= pieceHashKey(owner, placedType, mv.to);

  if (mv.castle && rookPiece) {
    hash ^= pieceHashKey(rookPiece.owner, rookPiece.type, mv.rookFrom);
    hash ^= pieceHashKey(rookPiece.owner, rookPiece.type, mv.rookTo);
    board[mv.rookTo] = rookPiece;
    board[mv.rookFrom] = null;
  }

  // Nowy cel bicia w przelocie po podwójnym ruchu piona
  updateEp(owner, mv.isDouble ? { sq: mv.epSq, pawnSq: mv.to, owner } : null);

  let posCountsReset = false;
  if (moving.type === 'P' || captured) {
    engine.halfmoveClock = 0;
    engine.positionCounts = {};
    posCountsReset = true;
  } else {
    engine.halfmoveClock += 1;
  }

  engine.lastMove = { from: mv.from, to: mv.to, owner };

  let eliminatedRecords = null;
  const eliminateForSearch = (playerId) => {
    if ((playerId !== 0 && playerId !== 1 && playerId !== 2) || getElimSlot(engine, playerId)) return;
    setElimSlot(engine, playerId, true);
    hash ^= elimHashKey(playerId);
    updateEp(playerId, null);
    disableCastle(playerId, 'K');
    disableCastle(playerId, 'Q');

    const turnToObstacle = engine.variant === 'dead-obstacles';
    const squares = [];
    for (let sq = 0; sq < 96; sq++) {
      const p = board[sq];
      if (p && p.owner === playerId) {
        squares.push({ sq, piece: p });
        hash ^= pieceHashKey(p.owner, p.type, sq);
        if (turnToObstacle) {
          board[sq] = { owner: DEAD_OWNER, type: 'P' };
          hash ^= pieceHashKey(DEAD_OWNER, 'P', sq);
        } else {
          board[sq] = null;
        }
      }
    }
    if (!eliminatedRecords) eliminatedRecords = [];
    eliminatedRecords.push({ playerId, squares });
    engine.halfmoveClock = 0;
    if (!posCountsReset) {
      engine.positionCounts = {};
      posCountsReset = true;
    }
  };

  let hadMateOrStalemate = false;
  let recordedKey = null;
  let recordedPrevCount = 0;
  let frozenSkipped = 0;

  const finishIfSingleSurvivor = () => {
    const remaining = alivePlayers(engine.eliminated);
    if (remaining.length === 1) {
      engine.winner = remaining[0];
      return true;
    }
    return remaining.length === 0;
  };

  if (
    engine.variant === 'capture-king'
    && captured?.type === 'K'
    && captured.owner !== owner
    && captured.owner < 3
  ) {
    hadMateOrStalemate = true;
    eliminateForSearch(captured.owner);
  }

  const handleNoLegalMoves = (alive) => {
    if (engine.isInCheck(engine.turn)) {
      hadMateOrStalemate = true;
      eliminateForSearch(engine.turn);
      if (engine.variant === 'sudden-death') {
        const remaining = alivePlayers(engine.eliminated);
        const attacker = engine.lastMove?.owner;
        engine.winner = attacker !== undefined && !engine.eliminated[attacker] ? attacker : remaining[0];
        return 'ended';
      }
      return finishIfSingleSurvivor() ? 'ended' : 'continue';
    }
    if (alive.length === 2) {
      engine.drawReason = 'stalemate';
      hadMateOrStalemate = true;
      return 'ended';
    }
    if (engine.freezeStalemate) {
      frozenSkipped++;
      if (frozenSkipped >= alive.length) {
        engine.drawReason = 'stalemate';
        return 'ended';
      }
      return 'continue';
    }
    hadMateOrStalemate = true;
    eliminateForSearch(engine.turn);
    return finishIfSingleSurvivor() ? 'ended' : 'continue';
  };

  const resolveDiscoveredMates = (alive) => {
    let eliminatedAnother = false;
    for (const other of alive) {
      if (other === engine.turn) continue;
      if (engine.isInCheck(other) && !engine.hasAnyLegalMove(other)) {
        hadMateOrStalemate = true;
        eliminateForSearch(other);
        eliminatedAnother = true;
        if (finishIfSingleSurvivor()) return 'ended';
      }
    }
    return eliminatedAnother ? 'eliminated' : 'none';
  };

  // Odpowiednik advanceTurn z pełnym inkrementalnym hashem
  if (!finishIfSingleSurvivor()) {
    for (let tries = 0; tries < 3; tries++) {
      const nextTurn = nextAlivePlayer(engine.eliminated, engine.turn);
      setTurn(nextTurn);
      updateEp(nextTurn, null);
      if (finishIfSingleSurvivor()) break;

      const alive = alivePlayers(engine.eliminated);
      if (!engine.hasAnyLegalMove(engine.turn)) {
        if (handleNoLegalMoves(alive) === 'ended') break;
        continue;
      }

      if (hadMateOrStalemate) {
        const outcome = resolveDiscoveredMates(alive);
        if (outcome === 'ended') break;
        if (outcome === 'eliminated') continue;
      }

      const key = engine.positionKey();
      const prevCount = engine.positionCounts[key] || 0;
      const nextCount = prevCount + 1;
      recordedKey = key;
      recordedPrevCount = prevCount;
      engine.positionCounts[key] = nextCount;
      const dummyEvents = [];
      engine.checkAutomaticDraws(dummyEvents, nextCount);
      break;
    }
  }

  // Opcjonalne wymuszenie kolejki dla Best-Reply Search (MIN -> MAX)
  if (
    (forceNextTurn === 0 || forceNextTurn === 1 || forceNextTurn === 2)
    && !engine.isGameOver
    && !getElimSlot(engine, forceNextTurn)
  ) {
    setTurn(forceNextTurn);
    updateEp(forceNextTurn, null);
  }

  const undo = {
    prevTurn,
    prevWinner,
    prevDrawReason,
    prevHalfmove,
    prevLastMove,
    prevHash: posHash,
    prevCastlingMask,
    prevEp0,
    prevEp1,
    prevEp2,
    movingPiece: moving,
    capturedSq,
    capturedPiece: captured,
    rookPiece,
    eliminatedRecords,
    posCountsReset,
    prevPosCounts,
    recordedKey,
    recordedPrevCount,
  };

  return { hash, undo };
}

export function unmakeSearchMove(engine, mv, undo) {
  const board = engine.board;

  if (undo.eliminatedRecords) {
    for (let i = undo.eliminatedRecords.length - 1; i >= 0; i--) {
      const rec = undo.eliminatedRecords[i];
      setElimSlot(engine, rec.playerId, false);
      for (const item of rec.squares) {
        board[item.sq] = item.piece;
      }
    }
  }

  if (mv.castle && undo.rookPiece) {
    board[mv.rookFrom] = undo.rookPiece;
    board[mv.rookTo] = null;
  }

  board[mv.from] = undo.movingPiece;
  if (mv.isEp) {
    board[mv.to] = null;
    board[undo.capturedSq] = undo.capturedPiece;
  } else {
    board[mv.to] = undo.capturedPiece;
  }

  writeCastlingMask(engine, undo.prevCastlingMask);
  engine.epTargets[0] = undo.prevEp0;
  engine.epTargets[1] = undo.prevEp1;
  engine.epTargets[2] = undo.prevEp2;
  engine.turn = undo.prevTurn;
  engine.winner = undo.prevWinner;
  engine.drawReason = undo.prevDrawReason;
  engine.halfmoveClock = undo.prevHalfmove;
  engine.lastMove = undo.prevLastMove;

  if (undo.posCountsReset) {
    engine.positionCounts = undo.prevPosCounts;
  } else if (undo.recordedKey !== null) {
    if (undo.recordedPrevCount === 0) delete engine.positionCounts[undo.recordedKey];
    else engine.positionCounts[undo.recordedKey] = undo.recordedPrevCount;
  }

  return undo.prevHash;
}
