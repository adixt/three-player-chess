import { sqId } from '../chess/squares.js';

export const DEFAULT_ANIMATION_MS = 180;

export function prefersReducedMotion(win = globalThis.window) {
  try {
    return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
}

export function moveSignature(lastMove, ply = 0) {
  if (!lastMove || typeof lastMove.from !== 'number' || typeof lastMove.to !== 'number') {
    return `none:${ply}`;
  }
  return `${ply}:${lastMove.owner ?? ''}:${lastMove.from}->${lastMove.to}`;
}

export function computeMoveAnimations(prevSig, lastMove, ply, board, { skip = false } = {}) {
  const sig = moveSignature(lastMove, ply);
  const animations = new Map();
  if (skip || prevSig === null || prevSig === sig || !lastMove) {
    return { sig, animations };
  }
  const { from, to, owner } = lastMove;
  if (typeof from !== 'number' || typeof to !== 'number' || from === to) {
    return { sig, animations };
  }
  const landed = board?.[to];
  if (!landed) return { sig, animations };

  animations.set(to, { fromSq: from, toSq: to });

  // Wykryj roszadę (ruch króla o 2 pola na linii startowej), aby płynnie przesunąć również wieżę
  if (landed.type === 'K' && (owner === 0 || owner === 1 || owner === 2)) {
    const homeKing = sqId(owner, 4, 0);
    if (from === homeKing && to === sqId(owner, 6, 0)) {
      const rookTo = sqId(owner, 5, 0);
      if (board[rookTo]?.type === 'R' && board[rookTo]?.owner === owner) {
        animations.set(rookTo, { fromSq: sqId(owner, 7, 0), toSq: rookTo });
      }
    } else if (from === homeKing && to === sqId(owner, 2, 0)) {
      const rookTo = sqId(owner, 3, 0);
      if (board[rookTo]?.type === 'R' && board[rookTo]?.owner === owner) {
        animations.set(rookTo, { fromSq: sqId(owner, 0, 0), toSq: rookTo });
      }
    }
  }

  return { sig, animations };
}

export function easeOutCubic(t) {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - (1 - clamped) ** 3;
}

export function animatePieceNodes(
  entries,
  {
    getBoardRotation = () => 0,
    durationMs = DEFAULT_ANIMATION_MS,
    raf = globalThis.requestAnimationFrame?.bind(globalThis),
    caf = globalThis.cancelAnimationFrame?.bind(globalThis),
    now = () => performance.now(),
  } = {}
) {
  if (!entries.length || !raf || durationMs <= 0) {
    return () => {};
  }

  let frameId = null;
  let cancelled = false;
  const startTime = now();

  for (const item of entries) {
    item.node.classList.add('piece-animating');
    item.node.setAttribute('data-animating', 'true');
  }

  function applyProgress(progress) {
    const eased = easeOutCubic(progress);
    const rot = -getBoardRotation();
    for (const { node, fromPos, toPos } of entries) {
      const x = fromPos.x + (toPos.x - fromPos.x) * eased;
      const y = fromPos.y + (toPos.y - fromPos.y) * eased;
      node.setAttribute('data-x', x.toFixed(2));
      node.setAttribute('data-y', y.toFixed(2));
      node.setAttribute('transform', `translate(${x.toFixed(2)},${y.toFixed(2)}) rotate(${rot})`);
    }
  }

  function finish() {
    const rot = -getBoardRotation();
    for (const { node, toPos } of entries) {
      node.classList.remove('piece-animating');
      node.removeAttribute('data-animating');
      node.setAttribute('data-x', toPos.x.toFixed(2));
      node.setAttribute('data-y', toPos.y.toFixed(2));
      node.setAttribute('transform', `translate(${toPos.x.toFixed(2)},${toPos.y.toFixed(2)}) rotate(${rot})`);
    }
    frameId = null;
  }

  function step() {
    if (cancelled) return;
    const elapsed = now() - startTime;
    if (elapsed >= durationMs) {
      finish();
      return;
    }
    applyProgress(elapsed / durationMs);
    frameId = raf(step);
  }

  applyProgress(0);
  frameId = raf(step);

  return function cancel() {
    cancelled = true;
    if (frameId !== null && caf) caf(frameId);
    frameId = null;
    for (const { node } of entries) {
      node.classList.remove('piece-animating');
      node.removeAttribute('data-animating');
    }
  };
}
