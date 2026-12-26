import { createBoardGraphics } from './board-graphics.js';

export function createBoardView({
  svg, viewButtons, engine, getDisplayState = () => engine, canMove, onMove, isPromotionOpen, onInspectSquare,
}) {
  const graphics = createBoardGraphics(svg, viewButtons);
  let selectedSq = null;
  let legalMovesForSelected = [];
  let dragState = null;
  let annotations = [];
  let arrowDrag = null;
  let arrowMode = false;
  let arrowColor = 'green';
  let showRosette = false;
  let showAttackers = false;
  let inspectedSq = null;
  let engineHint = null;

  function renderBoard() {
    graphics.render({
      engine: getDisplayState(),
      graph: engine.graph,
      selectedSq,
      legalMovesForSelected,
      dragState,
      annotations,
      arrowDrag,
      showRosette,
      showAttackers,
      inspectedSq,
      engineHint,
    });
  }

  function renderAnnotations() {
    graphics.renderAnnotations(annotations, arrowDrag);
  }

  function colorFromModifiers(e) {
    if (e.shiftKey) return 'red';
    if (e.altKey) return 'blue';
    if (e.ctrlKey || e.metaKey) return 'amber';
    return 'green';
  }

  function updateInspectedSquare(sq) {
    if (!showAttackers || sq === inspectedSq) return;
    inspectedSq = sq;
    renderBoard();
    onInspectSquare?.(sq);
  }

  svg.addEventListener('contextmenu', (e) => e.preventDefault());

  svg.addEventListener('pointerdown', (e) => {
    if (isPromotionOpen()) return;
    const { square: sq } = graphics.hitTest(e);

    const drawArrow = e.button === 2 || (arrowMode && e.button === 0);
    if (drawArrow) {
      if (sq !== null) {
        arrowDrag = {
          fromSq: sq,
          toSq: sq,
          color: e.button === 2 ? colorFromModifiers(e) : arrowColor,
          pointerId: e.pointerId,
          isRightClick: e.button === 2,
        };
        try {
          svg.setPointerCapture(e.pointerId);
        } catch (_err) {}
        renderAnnotations();
      }
      return;
    }

    if (e.button !== 0) return;

    if (annotations.length > 0) {
      annotations = [];
      renderAnnotations();
    }

    if (sq === null) {
      selectedSq = null;
      legalMovesForSelected = [];
      updateInspectedSquare(null);
      renderBoard();
      return;
    }

    if (selectedSq !== null) {
      const chosen = legalMovesForSelected.find((m) => m.to === sq);
      if (chosen) {
        e.preventDefault();
        onMove(chosen);
        return;
      }
    }

    const piece = engine.board[sq];
    if (piece && canMove(piece.owner)) {
      const wasAlreadySelected = selectedSq === sq;
      selectedSq = sq;
      legalMovesForSelected = engine.getLegalMoves(sq);
      dragState = {
        fromSq: sq,
        piece,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        wasAlreadySelected,
        hoverSq: sq,
      };
      try {
        svg.setPointerCapture(e.pointerId);
      } catch (_err) {}
      if (showAttackers) {
        inspectedSq = sq;
        onInspectSquare?.(sq);
      }
      renderBoard();
    } else {
      selectedSq = null;
      legalMovesForSelected = [];
      if (showAttackers) {
        inspectedSq = sq;
        onInspectSquare?.(sq);
      }
      renderBoard();
    }
  });

  svg.addEventListener('pointermove', (e) => {
    const pos = graphics.hitTest(e);
    const sq = pos.square;

    if (arrowDrag) {
      if (arrowDrag.isRightClick || e.pointerId === arrowDrag.pointerId) {
        if (sq !== null && sq !== arrowDrag.toSq) {
          arrowDrag.toSq = sq;
          renderAnnotations();
        }
      }
      return;
    }

    if (!dragState) {
      if (showAttackers) updateInspectedSquare(sq);
      return;
    }
    if (e.pointerId !== dragState.pointerId) return;

    const dist = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
    if (!dragState.active && dist > 6) {
      dragState.active = true;
      graphics.beginGhost(dragState.piece, pos);
      renderBoard();
    }

    if (dragState.active) {
      graphics.moveGhost(pos);
      if (sq !== dragState.hoverSq) {
        dragState.hoverSq = sq;
        renderBoard();
      }
    }
  });

  function finishPointer(e) {
    if (arrowDrag && (arrowDrag.isRightClick ? e.button === 2 : e.pointerId === arrowDrag.pointerId)) {
      const { square: endSq } = graphics.hitTest(e);
      const finalTo = endSq !== null ? endSq : arrowDrag.toSq;
      const existingIdx = annotations.findIndex(
        (a) => a.from === arrowDrag.fromSq && a.to === finalTo && a.color === arrowDrag.color
      );
      if (existingIdx >= 0) annotations.splice(existingIdx, 1);
      else annotations.push({ from: arrowDrag.fromSq, to: finalTo, color: arrowDrag.color });
      arrowDrag = null;
      try {
        svg.releasePointerCapture(e.pointerId);
      } catch (_err) {}
      renderAnnotations();
      return;
    }

    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const ds = dragState;
    dragState = null;
    graphics.endGhost();

    try {
      svg.releasePointerCapture(e.pointerId);
    } catch (_err) {}

    if (ds.active) {
      const { square: dropSq } = graphics.hitTest(e);
      const chosen = dropSq !== null ? legalMovesForSelected.find((m) => m.to === dropSq) : null;
      if (chosen) {
        e.preventDefault();
        onMove(chosen);
        return;
      }
      renderBoard();
    } else if (ds.wasAlreadySelected) {
      selectedSq = null;
      legalMovesForSelected = [];
      renderBoard();
    }
  }

  svg.addEventListener('pointerup', finishPointer);
  svg.addEventListener('pointercancel', finishPointer);

  function clearSelection() {
    selectedSq = null;
    legalMovesForSelected = [];
  }

  function clearAnnotations({ cancelDrawing = true } = {}) {
    annotations = [];
    if (cancelDrawing) arrowDrag = null;
    renderAnnotations();
  }

  function setArrowMode(enabled) {
    arrowMode = !!enabled;
    if (arrowMode) {
      clearSelection();
      renderBoard();
    }
  }

  function setArrowColor(color) {
    arrowColor = color;
  }

  function setHelpers({ rosette, attackers } = {}) {
    if (typeof rosette === 'boolean') showRosette = rosette;
    if (typeof attackers === 'boolean') {
      showAttackers = attackers;
      if (!showAttackers) inspectedSq = null;
    }
    renderBoard();
    if (showAttackers) onInspectSquare?.(inspectedSq);
  }

  function setEngineHint(nextHint) {
    const normalized = nextHint && typeof nextHint.from === 'number' && typeof nextHint.to === 'number'
      ? { from: nextHint.from, to: nextHint.to }
      : null;
    if (
      engineHint?.from === normalized?.from
      && engineHint?.to === normalized?.to
    ) {
      return;
    }
    engineHint = normalized;
    renderBoard();
  }

  return {
    render: renderBoard,
    rotate: graphics.rotate,
    clearSelection,
    clearAnnotations,
    setArrowMode,
    isArrowMode: () => arrowMode,
    setArrowColor,
    setHelpers,
    getHelpers: () => ({ rosette: showRosette, attackers: showAttackers, inspectedSq }),
    setEngineHint,
  };
}
