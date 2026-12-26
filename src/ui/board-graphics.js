import { buildGeometry, pointInQuad } from './board-geometry.js';
import { PIECE_SVG } from './piece-icons.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ARROW_COLORS = {
  green: 'rgba(65, 198, 92, 0.84)',
  red: 'rgba(235, 76, 70, 0.84)',
  blue: 'rgba(66, 153, 240, 0.84)',
  amber: 'rgba(242, 184, 58, 0.86)',
};

export function createBoardGraphics(svg, viewButtons) {
  const geo = buildGeometry();
  let boardRotation = 0;
  let ghost = null;
  let rotatorGroup, overlayGroup, hintsGroup, piecesGroup, annotationGroup, labelsGroup, dragLayer;

  function el(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  }

  function polyPoints(pts) {
    return pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
  }

  function initBoardSvg() {
    svg.innerHTML = '';

    // Definicje grotów strzałek taktycznych
    const defs = el('defs');
    for (const [key, color] of Object.entries(ARROW_COLORS)) {
      const marker = el('marker', {
        id: `arrow-${key}`,
        viewBox: '0 0 10 10',
        refX: '6.8',
        refY: '5',
        markerWidth: '4.6',
        markerHeight: '4.6',
        orient: 'auto-start-reverse',
      });
      marker.appendChild(el('path', { d: 'M 0 1.2 L 9 5 L 0 8.8 z', fill: color }));
      defs.appendChild(marker);
    }
    svg.appendChild(defs);

    rotatorGroup = el('g', { id: 'boardRotator' });

    // Rama drewniana
    rotatorGroup.appendChild(
      el('polygon', {
        points: polyPoints(geo.frameHex),
        fill: '#4e3422',
        stroke: '#8a623f',
        'stroke-width': 3,
      })
    );
    rotatorGroup.appendChild(
      el('polygon', {
        points: polyPoints(geo.outerHex),
        fill: '#2e1d12',
        stroke: '#2a180d',
        'stroke-width': 3,
      })
    );

    // 96 pól
    const sqGroup = el('g');
    for (const sq of geo.squares) {
      sqGroup.appendChild(
        el('polygon', {
          points: polyPoints(sq.poly),
          class: `square-poly ${sq.isLight ? 'light' : 'dark'}`,
          'data-sq': sq.id,
        })
      );
    }
    rotatorGroup.appendChild(sqGroup);

    // Linie podziału sektorów i rozetka
    for (const seam of geo.seams) {
      rotatorGroup.appendChild(
        el('line', {
          x1: seam.a.x,
          y1: seam.a.y,
          x2: seam.b.x,
          y2: seam.b.y,
          class: 'sector-seam',
        })
      );
    }
    rotatorGroup.appendChild(el('circle', { cx: 0, cy: 0, r: 4.2, class: 'center-rosette' }));

    overlayGroup = el('g');
    hintsGroup = el('g');
    piecesGroup = el('g');
    annotationGroup = el('g', { class: 'annotation-layer' });
    labelsGroup = el('g');
    dragLayer = el('g', { class: 'drag-layer' });

    rotatorGroup.appendChild(overlayGroup);
    rotatorGroup.appendChild(hintsGroup);
    rotatorGroup.appendChild(piecesGroup);
    rotatorGroup.appendChild(annotationGroup);
    rotatorGroup.appendChild(labelsGroup);

    for (const lbl of geo.edgeLabels) {
      const g = el('g', {
        class: 'upright-item',
        'data-x': lbl.x.toFixed(2),
        'data-y': lbl.y.toFixed(2),
      });
      const text = el('text', { class: 'coord-label' });
      text.textContent = lbl.text;
      g.appendChild(text);
      labelsGroup.appendChild(g);
    }

    svg.appendChild(rotatorGroup);
    svg.appendChild(dragLayer);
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

  function renderAnnotations(annotations, arrowDrag) {
    annotationGroup.innerHTML = '';
    const list = arrowDrag ? [...annotations, { from: arrowDrag.fromSq, to: arrowDrag.toSq, color: arrowDrag.color, preview: true }] : annotations;

    for (const ann of list) {
      const stroke = ARROW_COLORS[ann.color] || ARROW_COLORS.green;
      const p1 = geo.squares[ann.from].center;
      if (ann.from === ann.to) {
        annotationGroup.appendChild(
          el('circle', {
            cx: p1.x,
            cy: p1.y,
            r: 16,
            fill: 'none',
            stroke,
            'stroke-width': 3.6,
            opacity: ann.preview ? 0.65 : 0.95,
          })
        );
      } else {
        const p2 = geo.squares[ann.to].center;
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const x1 = p1.x + ux * 8;
        const y1 = p1.y + uy * 8;
        const x2 = p2.x - ux * 9;
        const y2 = p2.y - uy * 9;
        annotationGroup.appendChild(
          el('line', {
            x1,
            y1,
            x2,
            y2,
            stroke,
            'stroke-width': 6.2,
            'stroke-linecap': 'round',
            'marker-end': `url(#arrow-${ann.color})`,
            opacity: ann.preview ? 0.65 : 0.95,
          })
        );
      }
    }
  }

  function render({ engine, selectedSq, legalMovesForSelected, dragState, annotations, arrowDrag }) {
    overlayGroup.innerHTML = '';
    hintsGroup.innerHTML = '';
    piecesGroup.innerHTML = '';

    if (engine.lastMove) {
      for (const id of [engine.lastMove.from, engine.lastMove.to]) {
        overlayGroup.appendChild(
          el('polygon', {
            points: polyPoints(geo.squares[id].poly),
            class: 'square-overlay overlay-last',
          })
        );
      }
    }

    for (let p = 0; p < 3; p++) {
      if (!engine.eliminated[p] && engine.isInCheck(p)) {
        const kSq = engine.findKing(p);
        if (kSq !== -1) {
          overlayGroup.appendChild(
            el('polygon', {
              points: polyPoints(geo.squares[kSq].poly),
              class: 'square-overlay overlay-check',
            })
          );
        }
      }
    }

    if (selectedSq !== null) {
      overlayGroup.appendChild(
        el('polygon', {
          points: polyPoints(geo.squares[selectedSq].poly),
          class: 'square-overlay overlay-selected',
        })
      );

      for (const mv of legalMovesForSelected) {
        if (dragState && dragState.active && dragState.hoverSq === mv.to) {
          overlayGroup.appendChild(
            el('polygon', {
              points: polyPoints(geo.squares[mv.to].poly),
              class: 'square-overlay overlay-drag-target',
            })
          );
        }
        const { x, y } = geo.squares[mv.to].center;
        if (mv.isCapture) {
          hintsGroup.appendChild(el('circle', { cx: x, cy: y, r: 13.5, class: 'capture-ring' }));
        } else {
          hintsGroup.appendChild(el('circle', { cx: x, cy: y, r: 5.5, class: 'move-dot' }));
        }
      }
    }

    for (let id = 0; id < 96; id++) {
      const piece = engine.board[id];
      if (!piece) continue;
      const { x, y } = geo.squares[id].center;
      const isOrigin = dragState && dragState.active && dragState.fromSq === id;
      const g = el('g', {
        class: `piece-group piece-p${piece.owner} upright-item${isOrigin ? ' dragging-origin' : ''}`,
        'data-x': x.toFixed(2),
        'data-y': y.toFixed(2),
        transform: `translate(${x.toFixed(2)},${y.toFixed(2)}) rotate(${-boardRotation})`,
      });
      const scaleWrap = el('g', { transform: 'scale(0.95)' });
      scaleWrap.innerHTML = PIECE_SVG[piece.type];
      g.appendChild(scaleWrap);
      piecesGroup.appendChild(g);
    }

    renderAnnotations(annotations, arrowDrag);
  }

  function hitTest(event) {
    const { sx, sy, lx, ly } = clientToBoardLocal(event.clientX, event.clientY);
    return { sx, sy, square: findSquareAt(lx, ly) };
  }

  function beginGhost(piece, position) {
    ghost = el('g', { class: `drag-ghost piece-p${piece.owner}` });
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
