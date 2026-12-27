import { fromId, yaltaLabel } from '../chess/squares.js';
import { DEAD_OWNER } from '../chess/variants.js';
import { drawLabel, pieceName, playerName, t } from '../i18n/i18n.js';

export function describeSquare(
  sq,
  displayState,
  { selectedSq = null, legalMoves = [], premoveTargets = [] } = {}
) {
  if (sq === null || sq === undefined || sq < 0 || sq >= 96 || !displayState?.board) return '';
  const { p, f, r } = fromId(sq);
  const label = yaltaLabel(p, f, r);
  const piece = displayState.board[sq];

  let text;
  if (!piece) {
    text = t('a11y.squareEmpty', { label });
  } else if (piece.owner === DEAD_OWNER) {
    text = t('a11y.squareDead', { label });
  } else {
    text = t('a11y.squarePiece', {
      label,
      player: playerName(piece.owner),
      piece: pieceName(piece.type),
    });
  }

  if (selectedSq === sq) {
    text += t('a11y.squareSelected');
  }
  const legal = Array.isArray(legalMoves) ? legalMoves.find((m) => m.to === sq) : null;
  if (legal) {
    text += legal.isCapture ? t('a11y.squareCapture') : t('a11y.squareTarget');
  } else if (Array.isArray(premoveTargets) && premoveTargets.some((m) => m.to === sq)) {
    text += t('a11y.squarePremove');
  }
  return text;
}

export function createA11yAnnouncer({ politeEl = null, assertiveEl = null } = {}) {
  let prev = null;
  let lastPolite = '';
  let lastAssertive = '';

  function write(el, text, isAssertive, force) {
    if (!el || !text) return;
    if (!force && (isAssertive ? text === lastAssertive : text === lastPolite)) return;
    if (isAssertive) lastAssertive = text;
    else lastPolite = text;
    if (el.textContent === text) {
      el.textContent = '';
    }
    el.textContent = text;
  }

  function announce(text, { assertive = false, force = false } = {}) {
    write(assertive ? assertiveEl : politeEl, String(text || '').trim(), assertive, force);
  }

  function checkMaskFor(engine) {
    return [0, 1, 2].map((owner) => (
      !engine.eliminated[owner] && typeof engine.isInCheck === 'function' && engine.isInCheck(owner)
    ));
  }

  function announceGameState(state) {
    const engine = state?.engine;
    if (!engine) return;
    const snap = {
      ply: Array.isArray(engine.history) ? engine.history.length : 0,
      turn: engine.turn,
      winner: engine.winner ?? null,
      drawReason: engine.drawReason ?? null,
      checks: checkMaskFor(engine),
      eliminated: [Boolean(engine.eliminated[0]), Boolean(engine.eliminated[1]), Boolean(engine.eliminated[2])],
      paused: Boolean(state.paused),
      replayPly: state.replayPly ?? null,
    };

    if (!prev) {
      prev = snap;
      return;
    }

    const old = prev;
    prev = snap;

    if (snap.replayPly !== old.replayPly) {
      if (snap.replayPly !== null) {
        const label = snap.replayPly === 0
          ? t('status.replayStart')
          : t('status.replayPly', { ply: snap.replayPly, total: snap.ply });
        announce(t('a11y.replayStep', { label }));
      } else if (!snap.winner && snap.drawReason === null) {
        announce(t('a11y.turnNow', { player: playerName(snap.turn) }));
      }
      return;
    }

    if (snap.winner !== null && snap.winner !== old.winner) {
      announce(t('a11y.winAlert', { player: playerName(snap.winner) }), { assertive: true, force: true });
      return;
    }
    if (snap.drawReason !== null && snap.drawReason !== old.drawReason) {
      announce(t('a11y.drawAlert', { reason: drawLabel(snap.drawReason) }), { assertive: true, force: true });
      return;
    }
    if (snap.paused !== old.paused) {
      announce(snap.paused ? t('a11y.paused') : t('a11y.resumed'), { force: true });
      return;
    }

    const assertiveParts = [];
    for (let owner = 0; owner < 3; owner++) {
      if (snap.eliminated[owner] && !old.eliminated[owner]) {
        assertiveParts.push(t('a11y.eliminatedAlert', { player: playerName(owner) }));
      } else if (snap.checks[owner] && !old.checks[owner]) {
        assertiveParts.push(t('a11y.checkAlert', { player: playerName(owner) }));
      }
    }

    const politeParts = [];
    if (snap.ply > old.ply && engine.history.length > 0) {
      const last = engine.history[engine.history.length - 1];
      if (last && typeof last.owner === 'number' && last.notation) {
        politeParts.push(t('a11y.movePlayed', {
          player: playerName(last.owner),
          notation: last.notation,
        }));
      }
    }
    if (snap.turn !== old.turn || snap.ply !== old.ply) {
      politeParts.push(t('a11y.turnNow', { player: playerName(snap.turn) }));
    }

    if (politeParts.length > 0) announce(politeParts.join(' '), { force: true });
    if (assertiveParts.length > 0) announce(assertiveParts.join(' '), { assertive: true, force: true });
  }

  function announceSquare(sq, displayState, options) {
    const desc = describeSquare(sq, displayState, options);
    if (desc) announce(desc, { force: true });
  }

  function reset() {
    prev = null;
    lastPolite = '';
    lastAssertive = '';
  }

  return { announce, announceGameState, announceSquare, reset };
}
