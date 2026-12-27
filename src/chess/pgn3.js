import { Chess3Engine } from './engine.js';
import { CHAR_TO_OWNER, COLOR_CHARS, loadFEN3 } from './fen3.js';
import { PLAYERS } from './players.js';
import { labelToSqId } from './squares.js';
import { isValidVariant } from './variants.js';

const RESULT_TOKENS = new Set(['*', '1-0-0', '0-1-0', '0-0-1', '1/2-1/2', '1/3-1/3-1/3']);

function formatResult(engine) {
  if (engine.winner === 0) return '1-0-0';
  if (engine.winner === 1) return '0-1-0';
  if (engine.winner === 2) return '0-0-1';
  if (engine.drawReason !== null) {
    return engine.alivePlayers().length === 2 ? '1/2-1/2' : '1/3-1/3-1/3';
  }
  return '*';
}

function escapeHeader(value) {
  return String(value ?? '').replace(/["\r\n]+/g, ' ').trim();
}

function formatHistoryToken(entry, idx) {
  const color = COLOR_CHARS[entry.owner] || 'W';
  const events = entry.events || [];
  let body = entry.notation;
  if (events.includes('resign')) body = 'resign';
  else if (events.includes('timeout')) body = 'timeout';
  else if (entry.notation === 'remis (porozumienie)') body = 'draw';
  else body = body.replace(/\s*½$/, '');
  return `${idx + 1}. ${color}:${body}`;
}

function parseHeaders(raw) {
  const headers = {};
  const headerRe = /^\s*\[([A-Za-z0-9_]+)\s+"([^"]*)"\]\s*$/gm;
  let match;
  while ((match = headerRe.exec(raw)) !== null) headers[match[1]] = match[2];
  return headers;
}

function applyPgnToken(engine, token, moveIdx) {
  let clean = token.replace(/^\d+\.+/, '');
  if (!clean) return;

  let prefixOwner = null;
  const prefixMatch = /^([WBR]):(.+)$/.exec(clean);
  if (prefixMatch) {
    prefixOwner = CHAR_TO_OWNER[prefixMatch[1]];
    clean = prefixMatch[2];
  }

  const stripped = clean.replace(/[+#!?½]+$/g, '');
  if (stripped === 'resign') {
    if (!engine.resign(prefixOwner ?? engine.turn).length) {
      throw new Error(`Nie można wykonać poddania w ruchu ${moveIdx}: "${token}".`);
    }
    return;
  }
  if (stripped === 'timeout') {
    if (!engine.eliminateOnTimeout(prefixOwner ?? engine.turn).length) {
      throw new Error(`Nie można wykonać eliminacji na czas w ruchu ${moveIdx}: "${token}".`);
    }
    return;
  }
  if (stripped === 'draw') {
    if (!engine.declareDraw('agreement').length) {
      throw new Error(`Nie można ogłosić remisu w ruchu ${moveIdx}: "${token}".`);
    }
    return;
  }

  if (prefixOwner !== null && engine.turn !== prefixOwner) {
    throw new Error(`Niezgodny kolor w ruchu ${moveIdx} ("${token}") — oczekiwano ${COLOR_CHARS[engine.turn]}.`);
  }

  if (stripped === 'O-O' || stripped === 'O-O-O' || stripped === '0-0' || stripped === '0-0-0') {
    const side = stripped.length === 3 ? 'K' : 'Q';
    const mv = engine.getAllLegalMoves(engine.turn).find((m) => m.castle === side);
    if (!mv) throw new Error(`Nielegalna roszada w ruchu ${moveIdx}: "${token}".`);
    engine.makeMove(mv, 'Q');
    return;
  }

  const mvMatch = /^[PNBRQK]?([a-l]\d{1,2})[-x]([a-l]\d{1,2})(?:=([QRBN]))?$/i.exec(stripped);
  if (!mvMatch) throw new Error(`Nierozpoznany zapis ruchu ${moveIdx}: "${token}".`);

  const fromSq = labelToSqId(mvMatch[1]);
  const toSq = labelToSqId(mvMatch[2]);
  const promo = mvMatch[3] ? mvMatch[3].toUpperCase() : 'Q';
  if (fromSq === -1 || toSq === -1) throw new Error(`Nieznane pole w ruchu ${moveIdx}: "${token}".`);

  const legal = engine.getLegalMoves(fromSq).find((m) => m.to === toSq);
  if (!legal) throw new Error(`Nielegalny ruch ${moveIdx}: "${token}".`);
  engine.makeMove(legal, promo);
}

export function exportPGN3(engine, meta = {}) {
  const names = Array.isArray(meta.players) && meta.players.length === 3
    ? meta.players
    : PLAYERS.map((p) => p.name);
  const result = formatResult(engine);
  const headers = [
    '[Variant "Yalta-96 Three-Player Chess"]',
    `[White "${escapeHeader(names[0])}"]`,
    `[Black "${escapeHeader(names[1])}"]`,
    `[Red "${escapeHeader(names[2])}"]`,
    `[Result "${result}"]`,
  ];
  if (engine.drawReason) headers.push(`[Termination "${engine.drawReason}"]`);
  if (engine.variant && engine.variant !== 'classic') {
    headers.push(`[RuleVariant "${engine.variant}"]`);
  }
  if (engine.freezeStalemate) {
    headers.push('[FreezeStalemate "1"]');
  }
  if (engine.initialFen) {
    headers.push('[SetUp "1"]');
    headers.push(`[FEN3 "${engine.initialFen}"]`);
  }

  const tokens = engine.history.map(formatHistoryToken);
  tokens.push(result);
  return `${headers.join('\n')}\n\n${tokens.join(' ')}`;
}

export function parsePGN3(text, graph) {
  const raw = String(text ?? '').trim();
  if (!raw) throw new Error('Wklejony zapis PGN3 jest pusty.');

  const headers = parseHeaders(raw);
  const body = raw
    .replace(/^\s*\[[^\]]*\]\s*$/gm, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .trim();

  const variant = isValidVariant(headers.RuleVariant) ? headers.RuleVariant : 'classic';
  const freezeStalemate = headers.FreezeStalemate === '1';
  const engine = new Chess3Engine(graph, { variant, freezeStalemate });
  if (headers.FEN3) {
    loadFEN3(engine, headers.FEN3);
    engine.variant = variant;
    engine.freezeStalemate = freezeStalemate;
  }

  if (!body) {
    if (!headers.FEN3) throw new Error('Brak ruchów w zapisie PGN3.');
    return { engine, headers };
  }

  let moveIdx = 0;
  for (const token of body.split(/\s+/).filter(Boolean)) {
    if (/^\d+\.+$/.test(token)) continue;
    if (RESULT_TOKENS.has(token)) break;
    moveIdx++;
    applyPgnToken(engine, token, moveIdx);
  }
  return { engine, headers };
}

export function loadPGN3(engine, text) {
  const { engine: parsed, headers } = parsePGN3(text, engine.graph);
  engine.loadFull(parsed.serializeFull());
  return headers;
}
