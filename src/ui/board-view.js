import { createBoardGraphics } from './board-graphics.js';

export function createBoardView({ svg, viewButtons, engine, getDisplayState = () => engine, canMove, onMove, isPromotionOpen }) {
  const graphics = createBoardGraphics(svg, viewButtons);
  let selectedSq = null;
  let legalMovesForSelected = [];
  let dragState = null;
  let annotations = [];
  let arrowDrag = null;

  function renderBoard() {
    graphics.render({ engine: getDisplayState(), selectedSq, legalMovesForSelected, dragState, annotations, arrowDrag });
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
  svg.addEventListener('contextmenu', (e) => e.preventDefault());

  svg.addEventListener('pointerdown', (e) => {
    if (isPromotionOpen()) return;
    const { square: sq } = graphics.hitTest(e);

    // Prawy przycisk myszy -> strzałka lub pierścień taktyczny
    if (e.button === 2) {
      if (sq !== null) {
        arrowDrag = { fromSq: sq, toSq: sq, color: colorFromModifiers(e) };
        renderAnnotations();
      }
      return;
    }

    if (e.button !== 0) return;

    // LPM czyści strzałki taktyczne
    if (annotations.length > 0) {
      annotations = [];
      renderAnnotations();
    }

    if (sq === null) {
      selectedSq = null;
      legalMovesForSelected = [];
      renderBoard();
      return;
    }

    // Jeśli kliknięto legalny cel dla już zaznaczonej figury — wykonaj od razu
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
      renderBoard();
    } else {
      selectedSq = null;
      legalMovesForSelected = [];
      renderBoard();
    }
  });

  svg.addEventListener('pointermove', (e) => {
    const pos = graphics.hitTest(e);
    const sq = pos.square;

    if (arrowDrag) {
      if (sq !== null && sq !== arrowDrag.toSq) {
        arrowDrag.toSq = sq;
        renderAnnotations();
      }
      return;
    }

    if (!dragState || e.pointerId !== dragState.pointerId) return;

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
    if (arrowDrag && e.button === 2) {
      const { square: endSq } = graphics.hitTest(e);
      const finalTo = endSq !== null ? endSq : arrowDrag.toSq;
      const existingIdx = annotations.findIndex(
        (a) => a.from === arrowDrag.fromSq && a.to === finalTo && a.color === arrowDrag.color
      );
      if (existingIdx >= 0) {
        annotations.splice(existingIdx, 1);
      } else {
        annotations.push({ from: arrowDrag.fromSq, to: finalTo, color: arrowDrag.color });
      }
      arrowDrag = null;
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
  }

  return { render: renderBoard, rotate: graphics.rotate, clearSelection, clearAnnotations };
}
