import { createSvgEl } from './svg-utils.js';

// ISO/IEC 18004 QR Code (Byte mode, Error Correction Level M, Versions 1..10)
const VERSION_SPEC_M = [
  null,
  { version: 1, total: 26, data: 16, ecPerBlock: 10, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0, align: [] },
  { version: 2, total: 44, data: 28, ecPerBlock: 16, g1Blocks: 1, g1Data: 28, g2Blocks: 0, g2Data: 0, align: [6, 18] },
  { version: 3, total: 70, data: 44, ecPerBlock: 26, g1Blocks: 1, g1Data: 44, g2Blocks: 0, g2Data: 0, align: [6, 22] },
  { version: 4, total: 100, data: 64, ecPerBlock: 18, g1Blocks: 2, g1Data: 32, g2Blocks: 0, g2Data: 0, align: [6, 26] },
  { version: 5, total: 134, data: 86, ecPerBlock: 24, g1Blocks: 2, g1Data: 43, g2Blocks: 0, g2Data: 0, align: [6, 30] },
  { version: 6, total: 172, data: 108, ecPerBlock: 16, g1Blocks: 4, g1Data: 27, g2Blocks: 0, g2Data: 0, align: [6, 34] },
  { version: 7, total: 196, data: 124, ecPerBlock: 18, g1Blocks: 4, g1Data: 31, g2Blocks: 0, g2Data: 0, align: [6, 22, 38] },
  { version: 8, total: 242, data: 154, ecPerBlock: 22, g1Blocks: 2, g1Data: 38, g2Blocks: 2, g2Data: 39, align: [6, 24, 42] },
  { version: 9, total: 292, data: 182, ecPerBlock: 22, g1Blocks: 3, g1Data: 36, g2Blocks: 2, g2Data: 37, align: [6, 26, 46] },
  { version: 10, total: 346, data: 216, ecPerBlock: 26, g1Blocks: 4, g1Data: 43, g2Blocks: 1, g2Data: 44, align: [6, 28, 50] },
];

const EC_M_FORMAT_BITS = 0b00;

function gfMultiply(a, b) {
  let result = 0;
  let x = a;
  let y = b;
  while (y > 0) {
    if (y & 1) result ^= x;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
    y >>= 1;
  }
  return result;
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  let root = 1;
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMultiply(poly[j], root);
    }
    poly = next;
    root = gfMultiply(root, 2);
  }
  return poly;
}

function rsRemainder(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Array(ecCount).fill(0);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.shift();
    rem.push(0);
    for (let i = 0; i < ecCount; i++) {
      rem[i] ^= gfMultiply(gen[i + 1], factor);
    }
  }
  return rem;
}

function encodeUtf8(text) {
  return Array.from(new TextEncoder().encode(text));
}

function selectVersion(byteLength) {
  for (let v = 1; v < VERSION_SPEC_M.length; v++) {
    const spec = VERSION_SPEC_M[v];
    const countBits = v < 10 ? 8 : 16;
    const capacityBytes = Math.floor((spec.data * 8 - 4 - countBits) / 8);
    if (byteLength <= capacityBytes) return spec;
  }
  throw new Error('Tekst jest zbyt długi dla kodu QR.');
}

function buildDataCodewords(bytes, spec) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, spec.version < 10 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = spec.data * 8;
  const term = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i + b];
    codewords.push(byte);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (codewords.length < spec.data) {
    codewords.push(padBytes[padIdx % 2]);
    padIdx++;
  }
  return codewords;
}

function buildInterleavedCodewords(dataCodewords, spec) {
  const blocks = [];
  let offset = 0;
  for (let i = 0; i < spec.g1Blocks; i++) {
    const data = dataCodewords.slice(offset, offset + spec.g1Data);
    offset += spec.g1Data;
    blocks.push({ data, ec: rsRemainder(data, spec.ecPerBlock) });
  }
  for (let i = 0; i < spec.g2Blocks; i++) {
    const data = dataCodewords.slice(offset, offset + spec.g2Data);
    offset += spec.g2Data;
    blocks.push({ data, ec: rsRemainder(data, spec.ecPerBlock) });
  }

  const out = [];
  const maxDataLen = Math.max(spec.g1Data, spec.g2Data);
  for (let i = 0; i < maxDataLen; i++) {
    for (const block of blocks) {
      if (i < block.data.length) out.push(block.data[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const block of blocks) out.push(block.ec[i]);
  }
  return out;
}

function createMatrix(size) {
  return {
    size,
    modules: Array.from({ length: size }, () => new Array(size).fill(false)),
    reserved: Array.from({ length: size }, () => new Array(size).fill(false)),
  };
}

function setFunctionModule(mat, r, c, dark) {
  if (r < 0 || c < 0 || r >= mat.size || c >= mat.size) return;
  mat.modules[r][c] = dark;
  mat.reserved[r][c] = true;
}

function drawFinder(mat, top, left) {
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = top + dr;
      const c = left + dc;
      if (r < 0 || c < 0 || r >= mat.size || c >= mat.size) continue;
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      setFunctionModule(mat, r, c, inOuter && (onBorder || inCore));
    }
  }
}

function drawAlignment(mat, centerR, centerC) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      setFunctionModule(mat, centerR + dr, centerC + dc, dist !== 1);
    }
  }
}

function drawFunctionPatterns(mat, spec) {
  const n = mat.size;
  drawFinder(mat, 0, 0);
  drawFinder(mat, 0, n - 7);
  drawFinder(mat, n - 7, 0);

  for (let i = 8; i < n - 8; i++) {
    setFunctionModule(mat, 6, i, i % 2 === 0);
    setFunctionModule(mat, i, 6, i % 2 === 0);
  }

  for (const r of spec.align) {
    for (const c of spec.align) {
      if (mat.reserved[r][c]) continue;
      drawAlignment(mat, r, c);
    }
  }

  // Reserve format info areas and dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunctionModule(mat, 8, i, false);
      setFunctionModule(mat, i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunctionModule(mat, 8, n - 1 - i, false);
    setFunctionModule(mat, n - 1 - i, 8, false);
  }
  setFunctionModule(mat, n - 8, 8, true);

  if (spec.version >= 7) {
    drawVersionInfo(mat, spec.version);
  }
}

function computeFormatBits(mask) {
  const data = (EC_M_FORMAT_BITS << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function drawFormatInfo(mat, mask) {
  const n = mat.size;
  const bits = computeFormatBits(mask);
  const bit = (i) => Boolean((bits >>> i) & 1);

  // Top-left vertical (bits 0..7)
  for (let i = 0; i <= 5; i++) mat.modules[i][8] = bit(i);
  mat.modules[7][8] = bit(6);
  mat.modules[8][8] = bit(7);
  mat.modules[8][7] = bit(8);
  for (let i = 9; i < 15; i++) mat.modules[8][14 - i] = bit(i);

  // Top-right horizontal (bits 0..7) & bottom-left vertical (bits 8..14)
  for (let i = 0; i < 8; i++) mat.modules[8][n - 1 - i] = bit(i);
  for (let i = 8; i < 15; i++) mat.modules[n - 15 + i][8] = bit(i);
  mat.modules[n - 8][8] = true;
}

function drawVersionInfo(mat, version) {
  const n = mat.size;
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  const bits = (version << 12) | rem;
  for (let i = 0; i < 18; i++) {
    const dark = Boolean((bits >>> i) & 1);
    const a = n - 11 + (i % 3);
    const b = Math.floor(i / 3);
    setFunctionModule(mat, a, b, dark);
    setFunctionModule(mat, b, a, dark);
  }
}

function placeCodewords(mat, codewords) {
  const n = mat.size;
  const bits = [];
  for (const byte of codewords) {
    for (let i = 7; i >= 0; i--) bits.push(Boolean((byte >>> i) & 1));
  }
  let idx = 0;
  let upward = true;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < n; step++) {
      const r = upward ? n - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (!mat.reserved[r][c]) {
          mat.modules[r][c] = idx < bits.length ? bits[idx++] : false;
        }
      }
    }
    upward = !upward;
  }
}

function maskCondition(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function applyMask(mat, mask) {
  const n = mat.size;
  const out = mat.modules.map((row) => [...row]);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!mat.reserved[r][c] && maskCondition(mask, r, c)) {
        out[r][c] = !out[r][c];
      }
    }
  }
  const masked = { size: n, modules: out, reserved: mat.reserved };
  drawFormatInfo(masked, mask);
  return masked;
}

function penaltyScore(modules) {
  const n = modules.length;
  let penalty = 0;

  // Rule 1: consecutive runs >= 5
  for (let r = 0; r < n; r++) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < n; c++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < n; c++) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < n; r++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const color = modules[r][c];
      if (color === modules[r][c + 1] && color === modules[r + 1][c] && color === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 4: dark ratio balance
  let darkCount = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (modules[r][c]) darkCount++;
    }
  }
  const percent = (darkCount * 100) / (n * n);
  penalty += Math.floor(Math.abs(percent - 50) / 5) * 10;

  return penalty;
}

export function generateQrMatrix(text) {
  if (typeof text !== 'string' || text.length === 0) {
    throw new Error('Brak danych do zakodowania w kodzie QR.');
  }
  const bytes = encodeUtf8(text);
  const spec = selectVersion(bytes.length);
  const dataCodewords = buildDataCodewords(bytes, spec);
  const allCodewords = buildInterleavedCodewords(dataCodewords, spec);

  const size = 17 + spec.version * 4;
  const base = createMatrix(size);
  drawFunctionPatterns(base, spec);
  placeCodewords(base, allCodewords);

  let best = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = applyMask(base, mask);
    const score = penaltyScore(candidate.modules);
    if (score < bestScore) {
      bestScore = score;
      best = { version: spec.version, size, mask, modules: candidate.modules };
    }
  }
  return best;
}

export function buildQrSvgPath(matrix, quietZone = 4) {
  const parts = [];
  const { size, modules } = matrix;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) {
        parts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }
  return parts.join('');
}

export function renderQrCodeSvg(container, text, { quietZone = 4, dark = '#12100e', light = '#ffffff' } = {}) {
  if (!container) return null;
  const qr = generateQrMatrix(text);
  const total = qr.size + quietZone * 2;
  const svg = createSvgEl('svg', {
    viewBox: `0 0 ${total} ${total}`,
    class: 'qr-svg',
    role: 'img',
    'aria-label': 'Kod QR zaproszenia do pokoju',
    'shape-rendering': 'crispEdges',
  });
  svg.appendChild(createSvgEl('rect', { width: total, height: total, fill: light }));
  svg.appendChild(createSvgEl('path', { d: buildQrSvgPath(qr, quietZone), fill: dark }));
  container.replaceChildren(svg);
  return qr;
}
