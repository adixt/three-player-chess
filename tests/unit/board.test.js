import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import { fromId, sqId, yaltaLabel } from '../../src/chess/squares.js';
import { buildGeometry, pointInQuad } from '../../src/ui/board-geometry.js';

test('all 96 board squares have round-trippable coordinates and distinct labels', () => {
  const labels = new Set();
  for (let id = 0; id < 96; id++) {
    const { p, f, r } = fromId(id);
    assert.equal(sqId(p, f, r), id);
    labels.add(yaltaLabel(p, f, r));
  }
  assert.equal(labels.size, 96);
  assert.deepEqual([yaltaLabel(0, 0, 0), yaltaLabel(1, 0, 0), yaltaLabel(2, 0, 0)], ['a1', 'l8', 'h12']);
});

test('orthogonal and diagonal routes cross sectors at the rosette', () => {
  const graph = buildMoveGraph();
  assert.ok(graph.orthoRays[sqId(0, 3, 3)].some((ray) => ray[0] === sqId(1, 4, 3)));
  const branches = graph.diagRays[sqId(0, 2, 2)]
    .filter(([first]) => first === sqId(0, 3, 3))
    .map(([, second]) => second);
  assert.deepEqual(branches, [sqId(1, 3, 3), sqId(2, 3, 3)]);
});

test('knight moves are symmetric even when they cross a sector boundary', () => {
  const { knightMoves } = buildMoveGraph();
  for (const [from, moves] of knightMoves.entries()) {
    assert.equal(new Set(moves).size, moves.length);
    for (const to of moves) assert.ok(knightMoves[to].includes(from), `${from} → ${to}`);
  }
  assert.ok(knightMoves[sqId(0, 0, 3)].some((to) => fromId(to).p !== 0));
});

test('the SVG geometry contains each square center in exactly its own polygon', () => {
  const { squares } = buildGeometry();
  for (const { id, center } of squares) {
    const hits = squares.filter(({ poly }) => pointInQuad(center.x, center.y, poly));
    assert.deepEqual(hits.map((square) => square.id), [id]);
  }
  assert.ok(squares.every(({ poly }) => !pointInQuad(500, 500, poly)));
});
