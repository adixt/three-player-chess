export function sqId(p, f, r) {
  return p * 32 + r * 8 + f;
}

export function fromId(id) {
  const p = Math.floor(id / 32);
  const rem = id % 32;
  return { p, r: Math.floor(rem / 8), f: rem % 8 };
}

export function yaltaLabel(p, f, r) {
  if (p === 0) return 'abcdefgh'[f] + (r + 1);
  if (p === 1) {
    const file = f >= 4 ? 'dcba'[f - 4] : 'lkji'[f];
    return file + (8 - r);
  }
  const file = f < 4 ? 'hgfe'[f] : 'ijkl'[f - 4];
  return file + (12 - r);
}

const LABEL_TO_SQ = new Map();
for (let id = 0; id < 96; id++) {
  const { p, f, r } = fromId(id);
  LABEL_TO_SQ.set(yaltaLabel(p, f, r).toLowerCase(), id);
}

export function labelToSqId(label) {
  if (typeof label !== 'string') return -1;
  const id = LABEL_TO_SQ.get(label.trim().toLowerCase());
  return id === undefined ? -1 : id;
}

const PIECE_ENCODE = [
  { P: 'P', N: 'N', B: 'B', R: 'R', Q: 'Q', K: 'K' },
  { P: 'p', N: 'n', B: 'b', R: 'r', Q: 'q', K: 'k' },
  { P: '1', N: '2', B: '3', R: '4', Q: '5', K: '6' },
  { P: 'x', N: 'x', B: 'x', R: 'x', Q: 'x', K: 'x' },
];

const PIECE_DECODE = new Map();
for (let owner = 0; owner < 3; owner++) {
  for (const [type, ch] of Object.entries(PIECE_ENCODE[owner])) {
    PIECE_DECODE.set(ch, { owner, type });
  }
}
PIECE_DECODE.set('x', { owner: 3, type: 'P' });

export function encodeBoard(board) {
  let out = '';
  for (let i = 0; i < 96; i++) {
    const piece = board[i];
    out += piece ? PIECE_ENCODE[piece.owner][piece.type] : '.';
  }
  return out;
}

export function decodeBoard(str) {
  const board = new Array(96).fill(null);
  if (typeof str !== 'string' || str.length !== 96) return board;
  for (let i = 0; i < 96; i++) {
    const decoded = PIECE_DECODE.get(str[i]);
    if (decoded) board[i] = { owner: decoded.owner, type: decoded.type };
  }
  return board;
}
