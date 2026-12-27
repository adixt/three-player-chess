import {
  getBoardAttackMap,
  getCheckLines,
  getSquareAttackers,
  ROSETTE_DARK_RAYS,
  ROSETTE_DARK_SQUARES,
  ROSETTE_LIGHT_RAYS,
  ROSETTE_LIGHT_SQUARES,
} from '../chess/board-helpers.js';
import { createSvgEl, polyPoints } from './svg-utils.js';

function drawRays(group, squares, rays, className) {
  for (const ray of rays) {
    const pts = ray.map((id) => `${squares[id].center.x.toFixed(1)},${squares[id].center.y.toFixed(1)}`).join(' ');
    group.appendChild(createSvgEl('polyline', { points: pts, class: `rosette-line ${className}` }));
  }
}

export function renderRosetteGuides(group, squares, enabled) {
  if (!enabled) return;
  for (const id of ROSETTE_DARK_SQUARES) {
    group.appendChild(
      createSvgEl('polygon', { points: polyPoints(squares[id].poly), class: 'square-overlay overlay-rosette-dark' })
    );
  }
  for (const id of ROSETTE_LIGHT_SQUARES) {
    group.appendChild(
      createSvgEl('polygon', { points: polyPoints(squares[id].poly), class: 'square-overlay overlay-rosette-light' })
    );
  }
  drawRays(group, squares, ROSETTE_DARK_RAYS, 'rosette-dark');
  drawRays(group, squares, ROSETTE_LIGHT_RAYS, 'rosette-light');
}

export function renderAttackOverlay(group, squares, state, graph, enabled, inspectedSq) {
  if (!enabled || !graph) return;
  const attackMap = getBoardAttackMap(state.board, graph, state.eliminated);
  for (let sq = 0; sq < 96; sq++) {
    const owners = attackMap[sq];
    if (!owners.length) continue;
    const { x, y } = squares[sq].center;
    const spacing = 7.2;
    const startX = x - ((owners.length - 1) * spacing) / 2;
    owners.forEach((owner, idx) => {
      group.appendChild(
        createSvgEl('circle', {
          cx: (startX + idx * spacing).toFixed(1),
          cy: (y + 11).toFixed(1),
          r: 2.9,
          class: `attacker-dot attacker-p${owner}`,
        })
      );
    });
  }

  if (inspectedSq === null || inspectedSq === undefined) return;
  group.appendChild(
    createSvgEl('polygon', { points: polyPoints(squares[inspectedSq].poly), class: 'square-overlay overlay-inspect' })
  );
  const attackers = getSquareAttackers(state.board, graph, state.eliminated, inspectedSq);
  for (const att of attackers) {
    const { x, y } = squares[att.from].center;
    group.appendChild(
      createSvgEl('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 15, class: `attacker-source-ring attacker-p${att.owner}` })
    );
  }
}

export function renderCheckLines(group, squares, state, graph, enabled = true) {
  if (!enabled || !graph || !state?.board || !state?.eliminated) return;
  const lines = getCheckLines(state.board, graph, state.eliminated);
  for (const line of lines) {
    const pts = line.path
      .map((id) => `${squares[id].center.x.toFixed(1)},${squares[id].center.y.toFixed(1)}`)
      .join(' ');
    group.appendChild(
      createSvgEl('polyline', {
        points: pts,
        class: `check-line check-line-p${line.attacker}`,
        'data-check-line': 'true',
      })
    );
    const src = squares[line.from].center;
    group.appendChild(
      createSvgEl('circle', {
        cx: src.x.toFixed(1),
        cy: src.y.toFixed(1),
        r: 16.5,
        class: `check-source-ring check-line-p${line.attacker}`,
        'data-check-source': String(line.from),
      })
    );
  }
}
