import { Chess3Engine } from '../chess/engine.js';
import { labelToSqId } from '../chess/squares.js';
import { isValidVariant } from '../chess/variants.js';

export const PUZZLE_PROGRESS_KEY = 'chess3_puzzles_v1';

export const PUZZLE_CATEGORIES = {
  rosette: 'Rozetka',
  'double-check': 'Podwójny szach',
  elimination: 'Eliminacja',
};

function makePieces(list) {
  return list.map(([label, owner, type]) => ({ label, owner, type }));
}

export const PUZZLES = [
  {
    id: 'rosette-mate',
    title: 'Mat hetmanem przez rozetkę',
    category: 'rosette',
    difficulty: 1,
    variant: 'classic',
    eliminated: [false, false, true],
    prompt: 'Białe na ruchu: znajdź mata w 1 ruchu, wykorzystując rozgałęzienie przekątnej przez środkową rozetkę.',
    hint: 'Hetman z c3 może przejść przez rozetkę (d4 → i5 → j6) aż do sektora Czarnych.',
    pieces: makePieces([
      ['e1', 0, 'K'], ['c3', 0, 'Q'], ['k6', 0, 'R'],
      ['l8', 1, 'K'], ['l7', 1, 'P'], ['k8', 1, 'P'],
    ]),
    solution: { from: 'c3', to: 'k7' },
    acceptAnyMate: true,
    verify(engine, events) {
      return events.includes('mate') && engine.winner === 0;
    },
    successMessage: 'Świetnie! Hetman przeskoczył przez rozetkę i zadał mata na k7.',
  },
  {
    id: 'rosette-fork',
    title: 'Rozwidlenie przez centrum rozetki',
    category: 'rosette',
    difficulty: 1,
    variant: 'classic',
    eliminated: [false, false, false],
    prompt: 'Białe na ruchu: zagraj gońcem na centrum rozetki, aby jednocześnie dać szacha Czarnym i zaatakować hetmana Czerwonych.',
    hint: 'Ustaw gońca z c2 na centralnym polu e4 — rozgałęzi przekątną w oba sektory rywali.',
    pieces: makePieces([
      ['e1', 0, 'K'], ['c2', 0, 'B'],
      ['a8', 1, 'K'],
      ['h12', 2, 'K'], ['l12', 2, 'Q'],
    ]),
    solution: { from: 'c2', to: 'e4' },
    verify(engine) {
      return engine.isInCheck(1) && engine.isSquareAttackedBy(labelToSqId('l12'), 0);
    },
    successMessage: 'Brawo! Z pola e4 goniec jednocześnie szachuje Czarnych (a8) i atakuje hetmana Czerwonych (l12).',
  },
  {
    id: 'double-check-both',
    title: 'Podwójny szach obu rywali',
    category: 'double-check',
    difficulty: 2,
    variant: 'classic',
    eliminated: [false, false, false],
    prompt: 'Białe na ruchu: jednym ruchem daj szacha jednocześnie królowi Czarnych i królowi Czerwonych!',
    hint: 'Wykorzystaj drugie centralne pole rozetki — goniec z f2 może wejść na d4.',
    pieces: makePieces([
      ['e1', 0, 'K'], ['f2', 0, 'B'],
      ['l8', 1, 'K'], ['b7', 1, 'R'],
      ['h12', 2, 'K'], ['f11', 2, 'R'],
    ]),
    solution: { from: 'f2', to: 'd4' },
    verify(engine) {
      return engine.isInCheck(1) && engine.isInCheck(2);
    },
    successMessage: 'Znakomicie! Goniec na d4 rozgałęzia atak przez rozetkę i szachuje obu przeciwników naraz.',
  },
  {
    id: 'double-check-mate',
    title: 'Odkryty podwójny szach-mat',
    category: 'double-check',
    difficulty: 2,
    variant: 'classic',
    eliminated: [false, false, true],
    prompt: 'Białe na ruchu: daj odkrytego podwójnego szach-mata w 1 ruchu za pomocą skoczka i wieży.',
    hint: 'Odskocz skoczkiem z l6 na j7, aby otworzyć linię wieży na l5 i jednocześnie zaszachować króla skoczkiem.',
    pieces: makePieces([
      ['e1', 0, 'K'], ['l5', 0, 'R'], ['l6', 0, 'N'], ['k5', 0, 'R'],
      ['l8', 1, 'K'],
    ]),
    solution: { from: 'l6', to: 'j7' },
    acceptAnyMate: true,
    verify(engine, events) {
      return events.includes('mate') && engine.winner === 0;
    },
    successMessage: 'Perfekcyjnie! Skoczek na j7 daje podwójny szach razem z odkrytą wieżą z l5 — król nie ma ucieczki.',
  },
  {
    id: 'elim-discovered-mate',
    title: 'Podwójny mat z odsłony po eliminacji',
    category: 'elimination',
    difficulty: 3,
    variant: 'classic',
    eliminated: [false, false, false],
    prompt: 'Białe na ruchu: zmatuj Czarnych tak, aby zniknięcie ich piona g11 odsłoniło natychmiastowego mata na Czerwonych!',
    hint: 'Zagrać trzeba hetmanem z j7 na k7# — po eliminacji Czarnych goniec c3 automatycznie zmatuje Czerwonych przez rozetkę.',
    pieces: makePieces([
      ['e1', 0, 'K'], ['j7', 0, 'Q'], ['k5', 0, 'R'], ['c3', 0, 'B'],
      ['l8', 1, 'K'], ['l7', 1, 'P'], ['k8', 1, 'B'], ['g11', 1, 'P'],
      ['h12', 2, 'K'], ['h11', 2, 'P'], ['g12', 2, 'B'],
    ]),
    solution: { from: 'j7', to: 'k7' },
    verify(engine, events) {
      return engine.winner === 0
        && engine.eliminated[1]
        && engine.eliminated[2]
        && events.filter((e) => e === 'mate').length >= 2;
    },
    successMessage: 'Niesamowite! Mat na Czarnych usunął piona g11 i odsłonił mata gońcem c3 na Czerwonych!',
  },
  {
    id: 'sudden-death-mate',
    title: 'Nagła śmierć w 1 ruchu',
    category: 'elimination',
    difficulty: 2,
    variant: 'sudden-death',
    eliminated: [false, false, false],
    prompt: 'Wariant Nagła śmierć: Czerwoni mają ogromną przewagę, ale pierwszy mat kończy partię. Zmatuj Czarnych natychmiast!',
    hint: 'Hetman z j6 wspierany przez wieżę k5 daje mata na k7#.',
    pieces: makePieces([
      ['e1', 0, 'K'], ['j6', 0, 'Q'], ['k5', 0, 'R'],
      ['l8', 1, 'K'], ['l7', 1, 'P'], ['k8', 1, 'B'], ['i7', 1, 'P'],
      ['h12', 2, 'K'], ['l12', 2, 'Q'], ['k12', 2, 'R'], ['j12', 2, 'R'],
    ]),
    solution: { from: 'j6', to: 'k7' },
    acceptAnyMate: true,
    verify(engine, events) {
      return events.includes('mate') && engine.winner === 0 && engine.isGameOver && !engine.eliminated[2];
    },
    successMessage: 'Zwycięstwo! W Nagłej śmierci pierwszy mat na k7 natychmiast zakończył całą partię.',
  },
];

const PUZZLE_IDS = new Set(PUZZLES.map((p) => p.id));

export function findPuzzleById(id) {
  return PUZZLES.find((p) => p.id === id) || PUZZLES[0];
}

export function buildPuzzleEngine(puzzle, graph) {
  const variant = isValidVariant(puzzle?.variant) ? puzzle.variant : 'classic';
  const engine = new Chess3Engine(graph, { variant });
  engine.board.fill(null);
  engine.eliminated = [
    Boolean(puzzle?.eliminated?.[0]),
    Boolean(puzzle?.eliminated?.[1]),
    Boolean(puzzle?.eliminated?.[2]),
  ];
  engine.castling = [
    { K: false, Q: false },
    { K: false, Q: false },
    { K: false, Q: false },
  ];
  engine.epTargets = [null, null, null];
  engine.turn = 0;
  engine.winner = null;
  engine.drawReason = null;
  engine.lastMove = null;
  engine.history = [];
  engine.snapshots = [];
  engine.positionCounts = {};
  for (const item of puzzle?.pieces || []) {
    const sq = labelToSqId(item.label);
    if (sq >= 0 && (item.owner === 0 || item.owner === 1 || item.owner === 2)) {
      engine.board[sq] = { owner: item.owner, type: item.type };
    }
  }
  engine.recordPosition();
  engine.timeline = [engine.captureFrame()];
  return engine;
}

function emptyProgress() {
  return { solvedIds: [], attempts: 0, hintsUsed: 0 };
}

function sanitizeProgress(raw) {
  if (!raw || typeof raw !== 'object') return emptyProgress();
  const solved = Array.isArray(raw.solvedIds)
    ? [...new Set(raw.solvedIds.filter((id) => typeof id === 'string' && PUZZLE_IDS.has(id)))]
    : [];
  const attempts = Number.isFinite(raw.attempts) && raw.attempts >= 0 ? Math.floor(raw.attempts) : 0;
  const hintsUsed = Number.isFinite(raw.hintsUsed) && raw.hintsUsed >= 0 ? Math.floor(raw.hintsUsed) : 0;
  return { solvedIds: solved, attempts, hintsUsed };
}

export function createPuzzleProgressStorage(storage = globalThis.localStorage, key = PUZZLE_PROGRESS_KEY) {
  function load() {
    try {
      if (!storage) return emptyProgress();
      const raw = storage.getItem(key);
      if (!raw) return emptyProgress();
      return sanitizeProgress(JSON.parse(raw));
    } catch {
      return emptyProgress();
    }
  }

  function save(next) {
    const clean = sanitizeProgress(next);
    try {
      if (storage) storage.setItem(key, JSON.stringify(clean));
    } catch {
      // Ignoruj błędy dostępu do localStorage
    }
    return clean;
  }

  function markSolved(id) {
    const current = load();
    if (PUZZLE_IDS.has(id) && !current.solvedIds.includes(id)) {
      current.solvedIds.push(id);
    }
    return save(current);
  }

  function recordAttempt() {
    const current = load();
    current.attempts += 1;
    return save(current);
  }

  function recordHint() {
    const current = load();
    current.hintsUsed += 1;
    return save(current);
  }

  function reset() {
    try {
      storage?.removeItem(key);
    } catch {
      // Ignoruj błędy dostępu do localStorage
    }
    return emptyProgress();
  }

  return { load, save, markSolved, recordAttempt, recordHint, reset };
}

export function createPuzzleSession({ graph, progressStorage = createPuzzleProgressStorage() }) {
  let active = false;
  let currentIndex = 0;
  let engine = null;
  let status = 'idle'; // 'idle' | 'playing' | 'solved' | 'wrong'
  let hintLevel = 0; // 0 = brak, 1 = tekst + pole startowe, 2 = pełna strzałka from->to
  let feedback = '';

  function currentPuzzle() {
    return PUZZLES[currentIndex] || PUZZLES[0];
  }

  function getHintArrow() {
    if (!active || hintLevel < 2) return null;
    const puzzle = currentPuzzle();
    const from = labelToSqId(puzzle.solution.from);
    const to = labelToSqId(puzzle.solution.to);
    return from >= 0 && to >= 0 ? { from, to } : null;
  }

  function loadAt(index) {
    currentIndex = ((index % PUZZLES.length) + PUZZLES.length) % PUZZLES.length;
    const puzzle = currentPuzzle();
    engine = buildPuzzleEngine(puzzle, graph);
    status = 'playing';
    hintLevel = 0;
    feedback = puzzle.prompt;
    return getState();
  }

  function start(puzzleId = null) {
    active = true;
    if (puzzleId) {
      const idx = PUZZLES.findIndex((p) => p.id === puzzleId);
      return loadAt(idx >= 0 ? idx : 0);
    }
    return loadAt(currentIndex);
  }

  function next() {
    if (!active) return start();
    return loadAt(currentIndex + 1);
  }

  function prev() {
    if (!active) return start();
    return loadAt(currentIndex - 1);
  }

  function retry() {
    if (!active) return getState();
    return loadAt(currentIndex);
  }

  function requestHint() {
    if (!active || status === 'solved') return getState();
    const puzzle = currentPuzzle();
    if (hintLevel < 2) {
      hintLevel += 1;
      progressStorage.recordHint();
    }
    feedback = hintLevel === 1
      ? `Podpowiedź: ${puzzle.hint}`
      : `Pełna podpowiedź: zagraj ${puzzle.solution.from} → ${puzzle.solution.to}.`;
    return getState();
  }

  function tryMove(move, promoType = 'Q') {
    if (!active || !engine || status === 'solved') {
      return { ok: false, solved: false, tone: 'move', state: getState() };
    }
    const legal = engine.getLegalMoves(move.from).find((m) => m.to === move.to);
    if (!legal) {
      return { ok: false, solved: false, tone: 'move', state: getState() };
    }

    const puzzle = currentPuzzle();
    const solFrom = labelToSqId(puzzle.solution.from);
    const solTo = labelToSqId(puzzle.solution.to);
    const snap = engine.cloneState();
    const events = engine.makeMove(legal, promoType);
    progressStorage.recordAttempt();

    const exactMatch = legal.from === solFrom && legal.to === solTo;
    const verified = exactMatch || (Boolean(puzzle.acceptAnyMate) && events.includes('mate'));
    const solved = verified && (typeof puzzle.verify !== 'function' || puzzle.verify(engine, events));

    if (solved) {
      status = 'solved';
      feedback = puzzle.successMessage;
      progressStorage.markSolved(puzzle.id);
      const tone = events.includes('mate') ? 'eliminate' : engine.isInCheck(1) || engine.isInCheck(2) ? 'check' : 'move';
      return { ok: true, solved: true, tone, state: getState() };
    }

    // Cofnij błędny ruch, aby użytkownik mógł od razu spróbować ponownie
    engine.restoreState(snap);
    status = 'wrong';
    feedback = 'To nie jest najlepsze rozwiązanie — spróbuj ponownie lub użyj podpowiedzi.';
    return { ok: true, solved: false, tone: 'move', state: getState() };
  }

  function exit() {
    active = false;
    engine = null;
    status = 'idle';
    hintLevel = 0;
    feedback = '';
    return getState();
  }

  function resetProgress() {
    progressStorage.reset();
    return getState();
  }

  function getState() {
    const progress = progressStorage.load();
    const puzzle = currentPuzzle();
    return {
      active,
      index: currentIndex,
      total: PUZZLES.length,
      puzzle,
      status,
      hintLevel,
      hintArrow: getHintArrow(),
      feedback,
      progress,
      solvedCurrent: progress.solvedIds.includes(puzzle.id),
      canMove: active && status !== 'solved' && Boolean(engine && !engine.isGameOver),
    };
  }

  return {
    isActive: () => active,
    canMove: () => active && status !== 'solved' && Boolean(engine && !engine.isGameOver),
    getEngine: () => engine,
    getState,
    start,
    next,
    prev,
    retry,
    requestHint,
    tryMove,
    exit,
    resetProgress,
  };
}
