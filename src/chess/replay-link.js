import { COLOR_CHARS } from './fen3.js';
import { parsePGN3 } from './pgn3.js';
import { PLAYERS } from './players.js';
import { isValidVariant } from './variants.js';

function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(param) {
  const padded = String(param ?? '').replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function moveTokenFromHistory(entry) {
  const color = COLOR_CHARS[entry.owner] || 'W';
  const events = entry.events || [];
  let body = entry.notation;
  if (events.includes('resign')) body = 'resign';
  else if (events.includes('timeout')) body = 'timeout';
  else if (entry.notation === 'remis (porozumienie)') body = 'draw';
  else body = body.replace(/\s*½$/, '');
  return `${color}:${body}`;
}

export function encodeReplayParam(engine, meta = {}) {
  const players = Array.isArray(meta.players) && meta.players.length === 3
    ? meta.players
    : PLAYERS.map((p) => p.name);
  const payload = {
    v: 1,
    r: engine.variant || 'classic',
    p: players,
    m: engine.history.map(moveTokenFromHistory),
  };
  if (engine.freezeStalemate) payload.fs = 1;
  if (engine.initialFen) payload.f = engine.initialFen;
  return toBase64Url(JSON.stringify(payload));
}

export function decodeReplayParam(param, graph) {
  let payload;
  try {
    payload = JSON.parse(fromBase64Url(param));
  } catch {
    throw new Error('Nieprawidłowy lub uszkodzony link do powtórki.');
  }
  if (!payload || payload.v !== 1 || !Array.isArray(payload.m)) {
    throw new Error('Nieobsługiwany format linku do powtórki.');
  }

  const variant = isValidVariant(payload.r) ? payload.r : 'classic';
  const players = Array.isArray(payload.p) && payload.p.length === 3
    ? payload.p.map((name, i) => String(name || PLAYERS[i].name))
    : PLAYERS.map((p) => p.name);

  const lines = [`[RuleVariant "${variant}"]`];
  if (payload.fs === 1) lines.push('[FreezeStalemate "1"]');
  if (payload.f) lines.push(`[FEN3 "${payload.f}"]`);
  const movesLine = payload.m.map((tok, i) => `${i + 1}. ${tok}`).join(' ');
  const pgn = `${lines.join('\n')}\n\n${movesLine || '*'}`;
  const { engine } = parsePGN3(pgn, graph);
  return { engine, variant, players };
}

export function buildReplayUrl(baseHref, engine, meta = {}) {
  const url = new URL(baseHref);
  url.searchParams.delete('room');
  url.searchParams.set('replay', encodeReplayParam(engine, meta));
  return url.toString();
}
