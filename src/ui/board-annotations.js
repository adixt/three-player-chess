import { createSvgEl } from './svg-utils.js';

export const ARROW_COLORS = {
  green: 'rgba(65, 198, 92, 0.84)',
  red: 'rgba(235, 76, 70, 0.84)',
  blue: 'rgba(66, 153, 240, 0.84)',
  amber: 'rgba(242, 184, 58, 0.86)',
};

export function createArrowDefs() {
  const defs = createSvgEl('defs');
  const allColors = { ...ARROW_COLORS, engine: 'rgba(183, 124, 242, 0.92)' };
  for (const [key, color] of Object.entries(allColors)) {
    const marker = createSvgEl('marker', {
      id: `arrow-${key}`,
      viewBox: '0 0 10 10',
      refX: '6.8',
      refY: '5',
      markerWidth: '4.6',
      markerHeight: '4.6',
      orient: 'auto-start-reverse',
    });
    marker.appendChild(createSvgEl('path', { d: 'M 0 1.2 L 9 5 L 0 8.8 z', fill: color }));
    defs.appendChild(marker);
  }
  return defs;
}

export function renderBoardAnnotations(annotationGroup, squares, annotations, arrowDrag) {
  annotationGroup.innerHTML = '';
  const list = arrowDrag
    ? [...annotations, { from: arrowDrag.fromSq, to: arrowDrag.toSq, color: arrowDrag.color, preview: true }]
    : annotations;

  for (const ann of list) {
    const stroke = ARROW_COLORS[ann.color] || ARROW_COLORS.green;
    const p1 = squares[ann.from].center;
    if (ann.from === ann.to) {
      annotationGroup.appendChild(
        createSvgEl('circle', {
          cx: p1.x,
          cy: p1.y,
          r: 16,
          fill: 'none',
          stroke,
          'stroke-width': 3.6,
          opacity: ann.preview ? 0.65 : 0.95,
        })
      );
      continue;
    }
    const p2 = squares[ann.to].center;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    annotationGroup.appendChild(
      createSvgEl('line', {
        x1: p1.x + ux * 8,
        y1: p1.y + uy * 8,
        x2: p2.x - ux * 9,
        y2: p2.y - uy * 9,
        stroke,
        'stroke-width': 6.2,
        'stroke-linecap': 'round',
        'marker-end': `url(#arrow-${ann.color})`,
        opacity: ann.preview ? 0.65 : 0.95,
      })
    );
  }
}

export function renderEngineHintArrow(group, squares, hint) {
  if (!group) return;
  group.innerHTML = '';
  if (!hint || hint.from === undefined || hint.to === undefined || hint.from === hint.to) return;
  const p1 = squares[hint.from]?.center;
  const p2 = squares[hint.to]?.center;
  if (!p1 || !p2) return;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  group.appendChild(
    createSvgEl('line', {
      x1: p1.x + ux * 8,
      y1: p1.y + uy * 8,
      x2: p2.x - ux * 10,
      y2: p2.y - uy * 10,
      class: 'engine-hint-arrow',
      'marker-end': 'url(#arrow-engine)',
    })
  );
}
