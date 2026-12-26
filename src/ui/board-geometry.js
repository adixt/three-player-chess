import { sqId, yaltaLabel } from '../chess/squares.js';

const R = 262;
const FRAME_R = 294;

function polar(deg, radius) {
  const rad = (deg * Math.PI) / 180;
  return { x: Math.cos(rad) * radius, y: Math.sin(rad) * radius };
}

function mid(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function bilerp(p00, p10, p01, p11, u, v) {
  const x = (1 - u) * (1 - v) * p00.x + u * (1 - v) * p10.x + (1 - u) * v * p01.x + u * v * p11.x;
  const y = (1 - u) * (1 - v) * p00.y + u * (1 - v) * p10.y + (1 - u) * v * p01.y + u * v * p11.y;
  return { x, y };
}

export function buildGeometry() {
  const squares = new Array(96);
  const origin = { x: 0, y: 0 };
  const seams = [];
  const edgeLabels = [];

  for (let p = 0; p < 3; p++) {
    const rot = p * 120;
    const vLeft = polar(120 + rot, R);
    const vRight = polar(60 + rot, R);
    const vFarLeft = polar(180 + rot, R);
    const vFarRight = polar(0 + rot, R);

    const mBack = mid(vLeft, vRight);
    const mLeft = mid(vLeft, vFarLeft);
    const mRight = mid(vRight, vFarRight);

    seams.push({ a: origin, b: mLeft });

    for (let r = 0; r < 4; r++) {
      for (let f = 0; f < 8; f++) {
        const isLeft = f < 4;
        const u0 = (isLeft ? f : f - 4) / 4;
        const u1 = u0 + 0.25;
        const v0 = r / 4;
        const v1 = v0 + 0.25;

        const p00 = isLeft ? vLeft : mBack;
        const p10 = isLeft ? mBack : vRight;
        const p01 = isLeft ? mLeft : origin;
        const p11 = isLeft ? origin : mRight;

        const poly = [
          bilerp(p00, p10, p01, p11, u0, v0),
          bilerp(p00, p10, p01, p11, u1, v0),
          bilerp(p00, p10, p01, p11, u1, v1),
          bilerp(p00, p10, p01, p11, u0, v1),
        ];
        const center = bilerp(p00, p10, p01, p11, (u0 + u1) / 2, (v0 + v1) / 2);

        const id = sqId(p, f, r);
        squares[id] = {
          id,
          p,
          f,
          r,
          label: yaltaLabel(p, f, r),
          isLight: (f + r) % 2 === 1,
          poly,
          center,
        };

        if (r === 0) {
          const edgeMid = mid(poly[0], poly[1]);
          const len = Math.hypot(edgeMid.x, edgeMid.y);
          edgeLabels.push({
            text: yaltaLabel(p, f, 0)[0],
            x: edgeMid.x + (edgeMid.x / len) * 15,
            y: edgeMid.y + (edgeMid.y / len) * 15,
          });
        }
        if (f === 0) {
          const edgeMid = mid(poly[0], poly[3]);
          const len = Math.hypot(edgeMid.x, edgeMid.y);
          edgeLabels.push({
            text: yaltaLabel(p, 0, r).slice(1),
            x: edgeMid.x + (edgeMid.x / len) * 16,
            y: edgeMid.y + (edgeMid.y / len) * 16,
          });
        }
      }
    }
  }

  const outerHex = [60, 120, 180, 240, 300, 0].map((a) => polar(a, R));
  const frameHex = [60, 120, 180, 240, 300, 0].map((a) => polar(a, FRAME_R));
  return { squares, seams, edgeLabels, outerHex, frameHex };
}

export function pointInQuad(x, y, poly) {
  let pos = 0;
  let neg = 0;
  for (let i = 0; i < 4; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % 4];
    const cross = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (cross > 0) pos++;
    else if (cross < 0) neg++;
  }
  return pos === 0 || neg === 0;
}
