import { Chess3Engine } from './engine.js';
import { PLAYERS } from './players.js';
import { fromId, labelToSqId, sqId, yaltaLabel } from './squares.js';
import { DEAD_OWNER } from './variants.js';

export const COLOR_CHARS = ['W', 'B', 'R'];
export const CHAR_TO_OWNER = { W: 0, B: 1, R: 2 };
const PIECE_TYPES = new Set(['P', 'N', 'B', 'R', 'Q', 'K']);

function parseBoardSection(boardStr) {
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
        } else if (ch === 'X' && row[i + 1] === 'P') {
          if (f >= 8) {
            throw new Error(`Zbyt wiele pól w rzędzie sektora ${COLOR_CHARS[p]} w FEN3.`);
          }
          board[sqId(p, f, r)] = { owner: DEAD_OWNER, type: 'P' };
          f++;
          i += 2;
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

  return { board, kingCounts, pieceCounts };
}

function validateAliveAndKings(aliveStr, turnStr, kingCounts, pieceCounts) {
  const turn = CHAR_TO_OWNER[turnStr];
  if (turn === undefined) {
    throw new Error(`Nieprawidłowy znak tury w FEN3: "${turnStr}" (dozwolone: W, B, R).`);
  }
  if (!/^[WBR]{1,3}$/.test(aliveStr)) {
    throw new Error(`Nieprawidłowa lista żywych graczy w FEN3: "${aliveStr}".`);
  }
  const eliminated = [true, true, true];
  for (const ch of aliveStr) eliminated[CHAR_TO_OWNER[ch]] = false;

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
  return { turn, eliminated };
}

function parseCastlingSection(castleStr) {
  const castleParts = castleStr.split(',');
  if (castleParts.length !== 3) {
    throw new Error('Nieprawidłowe prawa roszady w FEN3: oczekiwano 3 wpisów rozdzielonych przecinkiem.');
  }
  return castleParts.map((token, idx) => {
    if (token === '-') return { K: false, Q: false };
    if (!/^[KQ]{1,2}$/.test(token)) {
      throw new Error(`Nieprawidłowe prawa roszady dla ${PLAYERS[idx].name}: "${token}".`);
    }
    return { K: token.includes('K'), Q: token.includes('Q') };
  });
}

function parseEnPassantSection(epStr, board) {
  const epTargets = [null, null, null];
  if (epStr === '-') return epTargets;

  for (const entry of epStr.split(',')) {
    const m = /^([WBR]):([a-l]\d{1,2})$/i.exec(entry);
    if (!m) throw new Error(`Nieprawidłowy zapis bicia w przelocie w FEN3: "${entry}".`);
    const owner = CHAR_TO_OWNER[m[1].toUpperCase()];
    const sq = labelToSqId(m[2]);
    if (sq === -1) throw new Error(`Nieznane pole bicia w przelocie w FEN3: "${m[2]}".`);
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
  return epTargets;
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
          row += piece.owner === DEAD_OWNER ? 'XP' : `${COLOR_CHARS[piece.owner]}${piece.type}`;
        }
      }
      if (empty > 0) row += String(empty);
      ranks.push(row);
    }
    sectors.push(ranks.join('/'));
  }

  const turn = COLOR_CHARS[engine.turn] || 'W';
  const alive = engine.alivePlayers().map((p) => COLOR_CHARS[p]).join('');
  const castling = engine.castling.map((c) => `${c.K ? 'K' : ''}${c.Q ? 'Q' : ''}` || '-').join(',');
  const epParts = [];
  for (let p = 0; p < 3; p++) {
    const ep = engine.epTargets[p];
    if (!ep || engine.eliminated[p]) continue;
    const { p: epP, f, r } = fromId(ep.sq);
    epParts.push(`${COLOR_CHARS[p]}:${yaltaLabel(epP, f, r)}`);
  }
  const epField = epParts.length ? epParts.join(',') : '-';
  const moveNum = Math.floor(engine.history.length / 3) + 1;
  return `${sectors.join(';')} ${turn} ${alive} ${castling} ${epField} ${engine.halfmoveClock || 0} ${moveNum}`;
}

export function parseFEN3(text, graph) {
  const parts = String(text ?? '').trim().split(/\s+/);
  if (parts.length !== 6 && parts.length !== 7) {
    throw new Error('Nieprawidłowy format FEN3: oczekiwano 6 lub 7 pól oddzielonych spacją.');
  }
  const [boardStr, turnStr, aliveStr, castleStr, epStr, halfStr] = parts;
  const { board, kingCounts, pieceCounts } = parseBoardSection(boardStr);
  const { turn, eliminated } = validateAliveAndKings(aliveStr, turnStr, kingCounts, pieceCounts);
  const castling = parseCastlingSection(castleStr);
  const epTargets = parseEnPassantSection(epStr, board);
  if (!/^\d+$/.test(halfStr)) {
    throw new Error(`Nieprawidłowy licznik półruchów w FEN3: "${halfStr}".`);
  }

  const engine = new Chess3Engine(graph);
  engine.board = board;
  engine.turn = turn;
  engine.eliminated = eliminated;
  engine.castling = castling;
  engine.epTargets = epTargets;
  engine.captured = [[], [], []];
  engine.lastMove = null;
  engine.halfmoveClock = Number(halfStr);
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
