import { createArrowDefs, renderBoardAnnotations, renderEngineHintArrow } from './board-annotations.js';
import { buildGeometry, pointInQuad } from './board-geometry.js';
import { renderAttackOverlay, renderRosetteGuides } from './board-helpers-layer.js';
import { PIECE_SVG } from './piece-icons.js';
import { createSvgEl, polyPoints } from './svg-utils.js';

export function createBoardGraphics(svg, viewButtons) {
  const geo = buildGeometry();
  let boardRotation = 0;
  let ghost = null;
  let rotatorGroup, overlayGroup, helperGroup, hintsGroup, piecesGroup, engineHintGroup, annotationGroup, labelsGroup, dragLayer;

  function initBoardSvg() {
    svg.innerHTML = '';
    svg.appendChild(createArrowDefs());

    rotatorGroup = createSvgEl('g', { id: 'boardRotator' });
    rotatorGroup.appendChild(
      createSvgEl('polygon', {
        points: polyPoints(geo.frameHex),
        fill: '#4e3422',
        stroke: '#8a623f',
        'stroke-width': 3,
      })
    );
    rotatorGroup.appendChild(
      createSvgEl('polygon', {
        points: polyPoints(geo.outerHex),
        fill: '#2e1d12',
        stroke: '#2a180d',
        'stroke-width': 3,
      })
    );

    const sqGroup = createSvgEl('g');
    for (const sq of geo.squares) {
      sqGroup.appendChild(
        createSvgEl('polygon', {
          points: polyPoints(sq.poly),
          class: `square-poly ${sq.isLight ? 'light' : 'dark'}`,
          'data-sq': sq.id,
        })
      );
    }
    rotatorGroup.appendChild(sqGroup);

    for (const seam of geo.seams) {
      rotatorGroup.appendChild(
        createSvgEl('line', { x1: seam.a.x, y1: seam.a.y, x2: seam.b.x, y2: seam.b.y, class: 'sector-seam' })
      );
    }
    rotatorGroup.appendChild(createSvgEl('circle', { cx: 0, cy: 0, r: 4.2, class: 'center-rosette' }));

    overlayGroup = createSvgEl('g');
    helperGroup = createSvgEl('g', { class: 'helper-layer' });
    hintsGroup = createSvgEl('g');
    piecesGroup = createSvgEl('g');
    engineHintGroup = createSvgEl('g', { class: 'engine-hint-layer' });
    annotationGroup = createSvgEl('g', { class: 'annotation-layer' });
    labelsGroup = createSvgEl('g');
    dragLayer = createSvgEl('g', { class: 'drag-layer' });
    rotatorGroup.append(overlayGroup, helperGroup, hintsGroup, piecesGroup, engineHintGroup, annotationGroup, labelsGroup);

    for (const lbl of geo.edgeLabels) {
      const g = createSvgEl('g', {
        class: 'upright-item',
        'data-x': lbl.x.toFixed(2),
        'data-y': lbl.y.toFixed(2),
      });
      const text = createSvgEl('text', { class: 'coord-label' });
      text.textContent = lbl.text;
      g.appendChild(text);
      labelsGroup.appendChild(g);
    }

    svg.append(rotatorGroup, dragLayer);
  }

  function applyRotation(deg) {
    boardRotation = ((deg % 360) + 360) % 360;
    rotatorGroup.style.transform = `rotate(${boardRotation}deg)`;

    svg.querySelectorAll('.upright-item').forEach((node) => {
      const x = node.getAttribute('data-x');
      const y = node.getAttribute('data-y');
      node.setAttribute('transform', `translate(${x},${y}) rotate(${-boardRotation})`);
    });

    viewButtons.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.rotate) === boardRotation);
    });
  }

  function clientToBoardLocal(clientX, clientY) {
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return { sx: 0, sy: 0, lx: 0, ly: 0 };
    const svgPt = pt.matrixTransform(ctm.inverse());
    const rad = (-boardRotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return {
      sx: svgPt.x,
      sy: svgPt.y,
      lx: svgPt.x * cos - svgPt.y * sin,
      ly: svgPt.x * sin + svgPt.y * cos,
    };
  }

  function findSquareAt(lx, ly) {
    for (let i = 0; i < 96; i++) {
      if (pointInQuad(lx, ly, geo.squares[i].poly)) return i;
    }
    return null;
  }

  function addOverlay(id, className) {
    overlayGroup.appendChild(
      createSvgEl('polygon', { points: polyPoints(geo.squares[id].poly), class: `square-overlay ${className}` })
    );
  }

  function renderOverlaysAndHints(engine, selectedSq, legalMovesForSelected, dragState) {
    overlayGroup.innerHTML = '';
    hintsGroup.innerHTML = '';

    if (engine.lastMove) {
      addOverlay(engine.lastMove.from, 'overlay-last');
      addOverlay(engine.lastMove.to, 'overlay-last');
    }

    for (let p = 0; p < 3; p++) {
      if (!engine.eliminated[p] && engine.isInCheck(p)) {
        const kSq = engine.findKing(p);
        if (kSq !== -1) addOverlay(kSq, 'overlay-check');
      }
    }

    if (selectedSq === null) return;
    addOverlay(selectedSq, 'overlay-selected');

    for (const mv of legalMovesForSelected) {
      if (dragState?.active && dragState.hoverSq === mv.to) {
        addOverlay(mv.to, 'overlay-drag-target');
      }
      const { x, y } = geo.squares[mv.to].center;
      hintsGroup.appendChild(
        mv.isCapture
          ? createSvgEl('circle', { cx: x, cy: y, r: 13.5, class: 'capture-ring' })
          : createSvgEl('circle', { cx: x, cy: y, r: 5.5, class: 'move-dot' })
      );
    }
  }

  function renderPieces(engine, dragState) {
    piecesGroup.innerHTML = '';
    for (let id = 0; id < 96; id++) {
      const piece = engine.board[id];
      if (!piece) continue;
      const { x, y } = geo.squares[id].center;
      const isOrigin = dragState?.active && dragState.fromSq === id;
      const g = createSvgEl('g', {
        class: `piece-group piece-p${piece.owner} upright-item${isOrigin ? ' dragging-origin' : ''}`,
        'data-x': x.toFixed(2),
        'data-y': y.toFixed(2),
        transform: `translate(${x.toFixed(2)},${y.toFixed(2)}) rotate(${-boardRotation})`,
      });
      const scaleWrap = createSvgEl('g', { transform: 'scale(0.95)' });
      scaleWrap.innerHTML = PIECE_SVG[piece.type];
      g.appendChild(scaleWrap);
      piecesGroup.appendChild(g);
    }
  }

  function renderAnnotations(annotations, arrowDrag) {
    renderBoardAnnotations(annotationGroup, geo.squares, annotations, arrowDrag);
  }

  function render({
    engine, graph, selectedSq, legalMovesForSelected, dragState, annotations, arrowDrag,
    showRosette = false, showAttackers = false, inspectedSq = null, engineHint = null,
  }) {
    renderOverlaysAndHints(engine, selectedSq, legalMovesForSelected, dragState);
    helperGroup.innerHTML = '';
    renderRosetteGuides(helperGroup, geo.squares, showRosette);
    renderAttackOverlay(helperGroup, geo.squares, engine, graph || engine.graph, showAttackers, inspectedSq);
    renderPieces(engine, dragState);
    renderEngineHintArrow(engineHintGroup, geo.squares, engineHint);
    renderAnnotations(annotations, arrowDrag);
  }

  function hitTest(event) {
    const { sx, sy, lx, ly } = clientToBoardLocal(event.clientX, event.clientY);
    return { sx, sy, square: findSquareAt(lx, ly) };
  }

  function beginGhost(piece, position) {
    ghost = createSvgEl('g', { class: `drag-ghost piece-p${piece.owner}` });
    ghost.innerHTML = PIECE_SVG[piece.type];
    moveGhost(position);
    dragLayer.replaceChildren(ghost);
  }

  function moveGhost({ sx, sy }) {
    ghost.setAttribute('transform', `translate(${sx.toFixed(2)},${sy.toFixed(2)}) scale(1.12)`);
  }

  function endGhost() {
    ghost = null;
    dragLayer.replaceChildren();
  }

  initBoardSvg();
  viewButtons.forEach((button) => {
    button.addEventListener('click', () => applyRotation(Number(button.dataset.rotate)));
  });

  return { render, renderAnnotations, rotate: applyRotation, hitTest, beginGhost, moveGhost, endGhost };
}
