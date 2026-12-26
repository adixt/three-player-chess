import { Chess3Engine } from './engine.js';
import { PLAYERS } from './players.js';
import { fromId, labelToSqId, sqId, yaltaLabel } from './squares.js';

const COLOR_CHARS = ['W', 'B', 'R'];
const CHAR_TO_OWNER = { W: 0, B: 1, R: 2 };
const PIECE_TYPES = new Set(['P', 'N', 'B', 'R', 'Q', 'K']);
const RESULT_TOKENS = new Set(['*', '1-0-0', '0-1-0', '0-0-1', '1/2-1/2', '1/3-1/3-1/3']);

export function detectNotationFormat(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed || trimmed.includes('\n') || trimmed.includes('[')) return 'pgn3';
  const parts = trimmed.split(/\s+/);
  if ((parts.length === 6 || parts.length === 7) && parts[0].includes(';')) return 'fen3';
  return 'pgn3';
}

export function exportFEN3(engine) {
  const sectors = [];
  for (let p = 0; p < 3; p++) {
    const ranks = [];
    for (let r = 3; r >= 0; r--) {
      let row = '';
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const piece = engine.board[sqId(p, f, r)];
        if (!piece) {
          empty++;
        } else {
          if (empty > 0) {
            row += String(empty);
            empty = 0;
          }
          row += `${COLOR_CHARS[piece.owner]}${piece.type}`;
        }
      }
      if (empty > 0) row += String(empty);
      ranks.push(row);
    }
    sectors.push(ranks.join('/'));
  }

  const turn = COLOR_CHARS[engine.turn] || 'W';
  const alive = engine.alivePlayers().map((p) => COLOR_CHARS[p]).join('');
  const castling = engine.castling
    .map((c) => `${c.K ? 'K' : ''}${c.Q ? 'Q' : ''}` || '-')
    .join(',');

  const epParts = [];
  for (let p = 0; p < 3; p++) {
    const ep = engine.epTargets[p];
    if (!ep || engine.eliminated[p]) continue;
    const { p: epP, f, r } = fromId(ep.sq);
    epParts.push(`${COLOR_CHARS[p]}:${yaltaLabel(epP, f, r)}`);
  }
  const epField = epParts.length ? epParts.join(',') : '-';
  const halfmove = engine.halfmoveClock || 0;
  const moveNum = Math.floor(engine.history.length / 3) + 1;

  return `${sectors.join(';')} ${turn} ${alive} ${castling} ${epField} ${halfmove} ${moveNum}`;
}

export function parseFEN3(text, graph) {
  const trimmed = String(text ?? '').trim();
  const parts = trimmed.split(/\s+/);
  if (parts.length !== 6 && parts.length !== 7) {
    throw new Error('Nieprawidłowy format FEN3: oczekiwano 6 lub 7 pól oddzielonych spacją.');
  }

  const [boardStr, turnStr, aliveStr, castleStr, epStr, halfStr] = parts;
  const sectorStrs = boardStr.split(';');
  if (sectorStrs.length !== 3) {
    throw new Error('Nieprawidłowy format FEN3: plansza musi zawierać dokładnie 3 sektory oddzielone średnikiem.');
  }

  const board = new Array(96).fill(null);
  const kingCounts = [0, 0, 0];
  const pieceCounts = [0, 0, 0];

  for (let p = 0; p < 3; p++) {
    const rankStrs = sectorStrs[p].split('/');
    if (rankStrs.length !== 4) {
      throw new Error(`Nieprawidłowy format FEN3: sektor ${COLOR_CHARS[p]} musi mieć dokładnie 4 rzędy.`);
    }
    for (let ri = 0; ri < 4; ri++) {
      const r = 3 - ri;
      const row = rankStrs[ri];
      let f = 0;
      let i = 0;
      while (i < row.length) {
        const ch = row[i];
        if (ch >= '1' && ch <= '8') {
          f += Number(ch);
          i++;
        } else if (ch in CHAR_TO_OWNER) {
          const type = row[i + 1];
          if (!type || !PIECE_TYPES.has(type)) {
            throw new Error(`Nieprawidłowy kod figury w FEN3: "${row.slice(i, i + 2)}".`);
          }
          if (f >= 8) {
            throw new Error(`Zbyt wiele pól w rzędzie sektora ${COLOR_CHARS[p]} w FEN3.`);
          }
          const owner = CHAR_TO_OWNER[ch];
          board[sqId(p, f, r)] = { owner, type };
          pieceCounts[owner]++;
          if (type === 'K') kingCounts[owner]++;
          f++;
          i += 2;
        } else {
          throw new Error(`Nieznany znak w opisie planszy FEN3: "${ch}".`);
        }
      }
      if (f !== 8) {
        throw new Error(`Nieprawidłowa liczba kolumn (${f}/8) w sektorze ${COLOR_CHARS[p]} w FEN3.`);
      }
    }
  }

  const turn = CHAR_TO_OWNER[turnStr];
  if (turn === undefined) {
    throw new Error(`Nieprawidłowy znak tury w FEN3: "${turnStr}" (dozwolone: W, B, R).`);
  }

  if (!/^[WBR]{1,3}$/.test(aliveStr)) {
    throw new Error(`Nieprawidłowa lista żywych graczy w FEN3: "${aliveStr}".`);
  }
  const eliminated = [true, true, true];
  for (const ch of aliveStr) {
    eliminated[CHAR_TO_OWNER[ch]] = false;
  }

  for (let p = 0; p < 3; p++) {
    if (!eliminated[p]) {
      if (kingCounts[p] !== 1) {
        throw new Error(`Gracz ${PLAYERS[p].name} musi mieć dokładnie jednego króla (znaleziono ${kingCounts[p]}).`);
      }
    } else if (pieceCounts[p] > 0) {
      throw new Error(`Wyeliminowany gracz ${PLAYERS[p].name} nie może mieć figur na planszy.`);
    }
  }

  if (eliminated[turn]) {
    throw new Error(`Tura w FEN3 należy do wyeliminowanego gracza (${turnStr}).`);
  }

  const castleParts = castleStr.split(',');
  if (castleParts.length !== 3) {
    throw new Error('Nieprawidłowe prawa roszady w FEN3: oczekiwano 3 wpisów rozdzielonych przecinkiem.');
  }
  const castling = castleParts.map((token, idx) => {
    if (token === '-') return { K: false, Q: false };
    if (!/^[KQ]{1,2}$/.test(token)) {
      throw new Error(`Nieprawidłowe prawa roszady dla ${PLAYERS[idx].name}: "${token}".`);
    }
    return { K: token.includes('K'), Q: token.includes('Q') };
  });

  const epTargets = [null, null, null];
  if (epStr !== '-') {
    for (const entry of epStr.split(',')) {
      const m = /^([WBR]):([a-l]\d{1,2})$/i.exec(entry);
      if (!m) {
        throw new Error(`Nieprawidłowy zapis bicia w przelocie w FEN3: "${entry}".`);
      }
      const owner = CHAR_TO_OWNER[m[1].toUpperCase()];
      const sq = labelToSqId(m[2]);
      if (sq === -1) {
        throw new Error(`Nieznane pole bicia w przelocie w FEN3: "${m[2]}".`);
      }
      const pos = fromId(sq);
      if (pos.p !== owner || pos.r !== 2) {
        throw new Error(`Pole en passant "${m[2]}" nie pasuje do sektora gracza ${PLAYERS[owner].name}.`);
      }
      const pawnSq = sqId(owner, pos.f, 3);
      const pawn = board[pawnSq];
      if (!pawn || pawn.owner !== owner || pawn.type !== 'P') {
        throw new Error(`Brak piona ${PLAYERS[owner].name} odpowiadającego polu en passant "${m[2]}".`);
      }
      epTargets[owner] = { sq, pawnSq, owner };
    }
  }

  if (!/^\d+$/.test(halfStr)) {
    throw new Error(`Nieprawidłowy licznik półruchów w FEN3: "${halfStr}".`);
  }
  const halfmoveClock = Number(halfStr);

  const engine = new Chess3Engine(graph);
  engine.board = board;
  engine.turn = turn;
  engine.eliminated = eliminated;
  engine.castling = castling;
  engine.epTargets = epTargets;
  engine.captured = [[], [], []];
  engine.lastMove = null;
  engine.halfmoveClock = halfmoveClock;
  engine.history = [];
  engine.snapshots = [];
  const alive = engine.alivePlayers();
  engine.winner = alive.length === 1 ? alive[0] : null;
  engine.drawReason = engine.winner === null && engine.isInsufficientMaterial() ? 'insufficient' : null;
  engine.positionCounts = { [engine.positionKey()]: 1 };
  engine.initialFen = exportFEN3(engine);
  engine.timeline = [engine.captureFrame()];
  return engine;
}

export function loadFEN3(engine, text) {
  const parsed = parseFEN3(text, engine.graph);
  engine.loadFull(parsed.serializeFull());
  return engine;
}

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
  if (engine.drawReason) {
    headers.push(`[Termination "${engine.drawReason}"]`);
  }
  if (engine.initialFen) {
    headers.push('[SetUp "1"]');
    headers.push(`[FEN3 "${engine.initialFen}"]`);
  }

  const tokens = engine.history.map((entry, idx) => {
    const color = COLOR_CHARS[entry.owner] || 'W';
    const events = entry.events || [];
    let body = entry.notation;
    if (events.includes('resign')) body = 'resign';
    else if (events.includes('timeout')) body = 'timeout';
    else if (entry.notation === 'remis (porozumienie)') body = 'draw';
    else body = body.replace(/\s*½$/, '');
    return `${idx + 1}. ${color}:${body}`;
  });
  tokens.push(result);

  return `${headers.join('\n')}\n\n${tokens.join(' ')}`;
}

export function parsePGN3(text, graph) {
  const raw = String(text ?? '').trim();
  if (!raw) {
    throw new Error('Wklejony zapis PGN3 jest pusty.');
  }

  const headers = {};
  const headerRe = /^\s*\[([A-Za-z0-9_]+)\s+"([^"]*)"\]\s*$/gm;
  let match;
  while ((match = headerRe.exec(raw)) !== null) {
    headers[match[1]] = match[2];
  }

  const body = raw
    .replace(/^\s*\[[^\]]*\]\s*$/gm, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .trim();

  const engine = new Chess3Engine(graph);
  if (headers.FEN3) {
    loadFEN3(engine, headers.FEN3);
  }

  if (!body) {
    if (!headers.FEN3) {
      throw new Error('Brak ruchów w zapisie PGN3.');
    }
    return { engine, headers };
  }

  const tokens = body.split(/\s+/).filter(Boolean);
  let moveIdx = 0;

  for (const token of tokens) {
    if (/^\d+\.+$/.test(token)) continue;
    if (RESULT_TOKENS.has(token)) break;

    moveIdx++;
    let clean = token.replace(/^\d+\.+/, '');
    if (!clean) continue;

    let prefixOwner = null;
    const prefixMatch = /^([WBR]):(.+)$/.exec(clean);
    if (prefixMatch) {
      prefixOwner = CHAR_TO_OWNER[prefixMatch[1]];
      clean = prefixMatch[2];
    }

    const stripped = clean.replace(/[+#!?½]+$/g, '');
    if (stripped === 'resign') {
      const target = prefixOwner ?? engine.turn;
      if (!engine.resign(target).length) {
        throw new Error(`Nie można wykonać poddania w ruchu ${moveIdx}: "${token}".`);
      }
      continue;
    }
    if (stripped === 'timeout') {
      const target = prefixOwner ?? engine.turn;
      if (!engine.eliminateOnTimeout(target).length) {
        throw new Error(`Nie można wykonać eliminacji na czas w ruchu ${moveIdx}: "${token}".`);
      }
      continue;
    }
    if (stripped === 'draw') {
      if (!engine.declareDraw('agreement').length) {
        throw new Error(`Nie można ogłosić remisu w ruchu ${moveIdx}: "${token}".`);
      }
      continue;
    }

    if (prefixOwner !== null && engine.turn !== prefixOwner) {
      throw new Error(`Niezgodny kolor w ruchu ${moveIdx} ("${token}") — oczekiwano ${COLOR_CHARS[engine.turn]}.`);
    }

    if (stripped === 'O-O' || stripped === 'O-O-O' || stripped === '0-0' || stripped === '0-0-0') {
      const side = stripped.length === 3 ? 'K' : 'Q';
      const mv = engine.getAllLegalMoves(engine.turn).find((m) => m.castle === side);
      if (!mv) {
        throw new Error(`Nielegalna roszada w ruchu ${moveIdx}: "${token}".`);
      }
      engine.makeMove(mv, 'Q');
      continue;
    }

    const mvMatch = /^[PNBRQK]?([a-l]\d{1,2})[-x]([a-l]\d{1,2})(?:=([QRBN]))?$/i.exec(stripped);
    if (!mvMatch) {
      throw new Error(`Nierozpoznany zapis ruchu ${moveIdx}: "${token}".`);
    }
    const fromSq = labelToSqId(mvMatch[1]);
    const toSq = labelToSqId(mvMatch[2]);
    const promo = mvMatch[3] ? mvMatch[3].toUpperCase() : 'Q';
    if (fromSq === -1 || toSq === -1) {
      throw new Error(`Nieznane pole w ruchu ${moveIdx}: "${token}".`);
    }
    const legal = engine.getLegalMoves(fromSq).find((m) => m.to === toSq);
    if (!legal) {
      throw new Error(`Nielegalny ruch ${moveIdx}: "${token}".`);
    }
    engine.makeMove(legal, promo);
  }

  return { engine, headers };
}

export function loadPGN3(engine, text) {
  const { engine: parsed, headers } = parsePGN3(text, engine.graph);
  engine.loadFull(parsed.serializeFull());
  return headers;
}
