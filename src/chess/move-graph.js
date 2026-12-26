import { fromId, sqId } from './squares.js';

function stepOrtho(p, f, r, df, dr) {
  if (df !== 0) {
    const nf = f + df;
    return nf >= 0 && nf <= 7 ? { p, f: nf, r, df, dr: 0 } : null;
  }
  if (dr === -1) {
    return r > 0 ? { p, f, r: r - 1, df: 0, dr: -1 } : null;
  }
  if (r < 3) {
    return { p, f, r: r + 1, df: 0, dr: 1 };
  }
  const np = f <= 3 ? (p + 1) % 3 : (p + 2) % 3;
  return { p: np, f: 7 - f, r: 3, df: 0, dr: -1 };
}

function stepDiag(p, f, r, df, dr) {
  const nf = f + df;
  const nr = r + dr;
  if (nf >= 0 && nf <= 7 && nr >= 0 && nr <= 3) {
    return [{ p, f: nf, r: nr, df, dr }];
  }
  if (nr < 0 || nf < 0 || nf > 7) {
    return [];
  }
  if (f === 3 && df === 1) {
    return [
      { p: (p + 1) % 3, f: 3, r: 3, df: -1, dr: -1 },
      { p: (p + 2) % 3, f: 3, r: 3, df: -1, dr: -1 },
    ];
  }
  if (f === 4 && df === -1) {
    return [
      { p: (p + 1) % 3, f: 4, r: 3, df: 1, dr: -1 },
      { p: (p + 2) % 3, f: 4, r: 3, df: 1, dr: -1 },
    ];
  }
  const np = f <= 3 ? (p + 1) % 3 : (p + 2) % 3;
  return [{ p: np, f: 7 - nf, r: 3, df: -df, dr: -1 }];
}

export function buildMoveGraph() {
  const orthoRays = Array.from({ length: 96 }, () => []);
  const diagRays = Array.from({ length: 96 }, () => []);
  const kingMoves = Array.from({ length: 96 }, () => []);
  const knightMoves = Array.from({ length: 96 }, () => []);
  const pawnStep = Array.from({ length: 3 }, () => new Array(96).fill(null));
  const pawnAttacks = Array.from({ length: 3 }, () => Array.from({ length: 96 }, () => []));
  const pawnAttackedBy = Array.from({ length: 3 }, () => Array.from({ length: 96 }, () => []));

  const ORTHO_DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  const DIAG_DIRS = [[1, 1], [-1, 1], [1, -1], [-1, -1]];

  for (let id = 0; id < 96; id++) {
    const { p, f, r } = fromId(id);
    const kingSet = new Set();

    for (const [df, dr] of ORTHO_DIRS) {
      const ray = [];
      let cur = stepOrtho(p, f, r, df, dr);
      while (cur) {
        const cid = sqId(cur.p, cur.f, cur.r);
        ray.push(cid);
        cur = stepOrtho(cur.p, cur.f, cur.r, cur.df, cur.dr);
      }
      if (ray.length) {
        orthoRays[id].push(ray);
        kingSet.add(ray[0]);
      }
    }

    const traceDiag = (state, prefix) => {
      const cid = sqId(state.p, state.f, state.r);
      const nextPrefix = [...prefix, cid];
      const nextStates = stepDiag(state.p, state.f, state.r, state.df, state.dr);
      if (nextStates.length === 0) {
        diagRays[id].push(nextPrefix);
      } else {
        for (const ns of nextStates) traceDiag(ns, nextPrefix);
      }
    };

    for (const [df, dr] of DIAG_DIRS) {
      const firsts = stepDiag(p, f, r, df, dr);
      for (const st of firsts) {
        kingSet.add(sqId(st.p, st.f, st.r));
        traceDiag(st, []);
      }
    }

    kingMoves[id] = [...kingSet];

    const kSet = new Set();
    const perpOf = (df, dr) => (df === 0 ? [[1, 0], [-1, 0]] : [[0, 1], [0, -1]]);

    for (const [df, dr] of ORTHO_DIRS) {
      const s1 = stepOrtho(p, f, r, df, dr);
      if (!s1) continue;

      const s2 = stepOrtho(s1.p, s1.f, s1.r, s1.df, s1.dr);
      if (s2) {
        for (const [pdf, pdr] of perpOf(s2.df, s2.dr)) {
          const s3 = stepOrtho(s2.p, s2.f, s2.r, pdf, pdr);
          if (s3) kSet.add(sqId(s3.p, s3.f, s3.r));
        }
      }

      for (const [pdf, pdr] of perpOf(s1.df, s1.dr)) {
        const b1 = stepOrtho(s1.p, s1.f, s1.r, pdf, pdr);
        if (!b1) continue;
        const b2 = stepOrtho(b1.p, b1.f, b1.r, b1.df, b1.dr);
        if (b2) kSet.add(sqId(b2.p, b2.f, b2.r));
      }
    }
    knightMoves[id] = [...kSet];

    for (let owner = 0; owner < 3; owner++) {
      const forwardDr = p === owner ? 1 : -1;
      const fwd = stepOrtho(p, f, r, 0, forwardDr);
      if (fwd) pawnStep[owner][id] = sqId(fwd.p, fwd.f, fwd.r);

      const attSet = new Set();
      for (const ddf of [-1, 1]) {
        for (const st of stepDiag(p, f, r, ddf, forwardDr)) {
          attSet.add(sqId(st.p, st.f, st.r));
        }
      }
      pawnAttacks[owner][id] = [...attSet];
      for (const target of attSet) {
        pawnAttackedBy[owner][target].push(id);
      }
    }
  }

  return { orthoRays, diagRays, kingMoves, knightMoves, pawnStep, pawnAttacks, pawnAttackedBy };
}
