import { generatePremoveTargets } from '../game/premove.js';
import { createBoardGraphics } from './board-graphics.js';
import { findDirectionalNeighbor, pickInitialFocusSquare } from './board-keyboard.js';

export function createBoardView({
  svg, viewButtons, engine, getDisplayState = () => engine, getInteractiveEngine = () => engine, canMove,
  canPremove = () => false, getPremoves = () => [], onMove, onPremove = () => {}, onCancelPremove = () => {},
  isPromotionOpen, onInspectSquare, onFocusSquare,
}) {
  const graphics = createBoardGraphics(svg, viewButtons);
  let selectedSq = null;
  let selectedMode = null;
  let legalMovesForSelected = [];
  let premoveTargetsForSelected = [];
  let dragState = null;
  let annotations = [];
  let arrowDrag = null;
  let arrowMode = false;
  let arrowColor = 'green';
  let showRosette = false;
  let showAttackers = false;
  let showCheckLines = true;
  let inspectedSq = null;
  let engineHint = null;
  let skipNextAnimation = false;
  let focusedSq = null;
  let pointerDownActive = false;
  let pendingMove = null;

  function renderBoard() {
    const display = getDisplayState();
    const activeEngine = getInteractiveEngine();
    const ply = Array.isArray(display.history)
      ? display.history.length
      : activeEngine.history.length;
    const skipAnimation = skipNextAnimation;
    skipNextAnimation = false;
    graphics.render({
      engine: display,
      graph: activeEngine.graph,
      selectedSq,
      legalMovesForSelected,
      dragState,
      annotations,
      arrowDrag,
      showRosette,
      showAttackers,
      showCheckLines,
      inspectedSq,
      engineHint,
      premoves: getPremoves(),
      premoveTargets: premoveTargetsForSelected,
      skipAnimation,
      ply,
      focusedSq,
      pendingMove,
    });
  }

  function notifyFocus(sq) {
    if (sq === null || sq === undefined) return;
    onFocusSquare?.(sq, {
      displayState: getDisplayState(),
      selectedSq,
      legalMoves: legalMovesForSelected,
      premoveTargets: premoveTargetsForSelected,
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
    pointerDownActive = true;
    focusedSq = null;
    if (isPromotionOpen()) return;
    const { square: sq } = graphics.hitTest(e);

    const drawArrow = e.button === 2 || (arrowMode && e.button === 0);
    if (drawArrow) {
      if (e.button === 2 && getPremoves().length > 0) {
        onCancelPremove();
      }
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
      clearSelection();
      updateInspectedSquare(null);
      if (getPremoves().length > 0) onCancelPremove();
      else renderBoard();
      return;
    }

    if (selectedSq !== null) {
      if (selectedMode === 'move') {
        const chosen = legalMovesForSelected.find((m) => m.to === sq);
        if (chosen) {
          e.preventDefault();
          onMove(chosen);
          return;
        }
      } else if (selectedMode === 'premove') {
        const chosen = premoveTargetsForSelected.find((m) => m.to === sq);
        if (chosen) {
          e.preventDefault();
          clearSelection();
          onPremove(chosen);
          return;
        }
      }
    }

    const activeEngine = getInteractiveEngine();
    const piece = activeEngine.board[sq];
    if (piece && canMove(piece.owner)) {
      const wasAlreadySelected = selectedSq === sq && selectedMode === 'move';
      selectedSq = sq;
      selectedMode = 'move';
      legalMovesForSelected = activeEngine.getLegalMoves(sq);
      premoveTargetsForSelected = [];
      dragState = {
        fromSq: sq,
        piece,
        mode: 'move',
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
    } else if (piece && canPremove(piece.owner)) {
      const wasAlreadySelected = selectedSq === sq && selectedMode === 'premove';
      selectedSq = sq;
      selectedMode = 'premove';
      legalMovesForSelected = [];
      premoveTargetsForSelected = generatePremoveTargets(activeEngine, sq);
      dragState = {
        fromSq: sq,
        piece,
        mode: 'premove',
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
      const hadPremove = getPremoves().length > 0;
      clearSelection();
      if (showAttackers) {
        inspectedSq = sq;
        onInspectSquare?.(sq);
      }
      if (hadPremove) onCancelPremove();
      else renderBoard();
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
      if (ds.mode === 'move') {
        const chosen = dropSq !== null ? legalMovesForSelected.find((m) => m.to === dropSq) : null;
        if (chosen) {
          e.preventDefault();
          skipNextAnimation = true;
          onMove(chosen);
          return;
        }
      } else if (ds.mode === 'premove') {
        const chosen = dropSq !== null ? premoveTargetsForSelected.find((m) => m.to === dropSq) : null;
        if (chosen) {
          e.preventDefault();
          clearSelection();
          onPremove(chosen);
          return;
        }
      }
      renderBoard();
    } else if (ds.wasAlreadySelected) {
      clearSelection();
      renderBoard();
    }
  }

  function finishPointerWithFlag(e) {
    pointerDownActive = false;
    finishPointer(e);
  }

  svg.addEventListener('pointerup', finishPointerWithFlag);
  svg.addEventListener('pointercancel', finishPointerWithFlag);

  function activateSquareFromKeyboard(sq) {
    if (sq === null || sq === undefined || isPromotionOpen()) return;
    if (selectedSq !== null) {
      if (selectedMode === 'move') {
        const chosen = legalMovesForSelected.find((m) => m.to === sq);
        if (chosen) {
          onMove(chosen);
          return;
        }
      } else if (selectedMode === 'premove') {
        const chosen = premoveTargetsForSelected.find((m) => m.to === sq);
        if (chosen) {
          clearSelection();
          onPremove(chosen);
          notifyFocus(sq);
          return;
        }
      }
      if (selectedSq === sq) {
        clearSelection();
        renderBoard();
        notifyFocus(sq);
        return;
      }
    }

    const activeEngine = getInteractiveEngine();
    const piece = activeEngine.board[sq];
    if (piece && canMove(piece.owner)) {
      selectedSq = sq;
      selectedMode = 'move';
      legalMovesForSelected = activeEngine.getLegalMoves(sq);
      premoveTargetsForSelected = [];
      if (showAttackers) {
        inspectedSq = sq;
        onInspectSquare?.(sq);
      }
      renderBoard();
      notifyFocus(sq);
    } else if (piece && canPremove(piece.owner)) {
      selectedSq = sq;
      selectedMode = 'premove';
      legalMovesForSelected = [];
      premoveTargetsForSelected = generatePremoveTargets(activeEngine, sq);
      if (showAttackers) {
        inspectedSq = sq;
        onInspectSquare?.(sq);
      }
      renderBoard();
      notifyFocus(sq);
    } else {
      const hadPremove = getPremoves().length > 0;
      clearSelection();
      if (showAttackers) {
        inspectedSq = sq;
        onInspectSquare?.(sq);
      }
      if (hadPremove) onCancelPremove();
      else renderBoard();
      notifyFocus(sq);
    }
  }

  svg.addEventListener('focus', () => {
    if (pointerDownActive) return;
    if (focusedSq === null) {
      focusedSq = pickInitialFocusSquare(getInteractiveEngine(), selectedSq, canMove);
      if (showAttackers) {
        inspectedSq = focusedSq;
        onInspectSquare?.(focusedSq);
      }
      renderBoard();
      notifyFocus(focusedSq);
    }
  });

  svg.addEventListener('blur', () => {
    pointerDownActive = false;
    if (focusedSq !== null) {
      focusedSq = null;
      renderBoard();
    }
  });

  svg.addEventListener('keydown', (e) => {
    if (isPromotionOpen() || e.key === 'Tab') return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (focusedSq === null) {
        focusedSq = pickInitialFocusSquare(getInteractiveEngine(), selectedSq, canMove);
      } else {
        focusedSq = findDirectionalNeighbor(graphics.getSquares(), focusedSq, e.key, graphics.getRotation());
      }
      if (showAttackers) {
        inspectedSq = focusedSq;
        onInspectSquare?.(focusedSq);
      }
      renderBoard();
      notifyFocus(focusedSq);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (focusedSq === null) {
        focusedSq = pickInitialFocusSquare(getInteractiveEngine(), selectedSq, canMove);
        renderBoard();
      }
      activateSquareFromKeyboard(focusedSq);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (selectedSq !== null) {
        clearSelection();
        renderBoard();
        if (focusedSq !== null) notifyFocus(focusedSq);
      } else if (getPremoves().length > 0) {
        onCancelPremove();
      }
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusedSq = pickInitialFocusSquare(getInteractiveEngine(), null, canMove);
      renderBoard();
      notifyFocus(focusedSq);
    }
  });

  function clearSelection() {
    selectedSq = null;
    selectedMode = null;
    legalMovesForSelected = [];
    premoveTargetsForSelected = [];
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

  function setCheckLines(enabled) {
    showCheckLines = Boolean(enabled);
    renderBoard();
  }

  function setPendingMove(move) {
    const next = move && typeof move.from === 'number' && typeof move.to === 'number'
      ? { from: move.from, to: move.to }
      : null;
    if (pendingMove?.from === next?.from && pendingMove?.to === next?.to) return;
    pendingMove = next;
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
    setCheckLines,
    getCheckLinesEnabled: () => showCheckLines,
    setPendingMove,
    setEngineHint,
  };
}
