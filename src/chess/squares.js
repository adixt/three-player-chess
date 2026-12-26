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
