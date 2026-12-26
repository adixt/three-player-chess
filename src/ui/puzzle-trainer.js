import { PUZZLE_CATEGORIES, PUZZLES } from '../game/puzzles.js';

export function createPuzzleTrainer({
  barEl,
  selectEl,
  metaEl,
  promptEl,
  feedbackEl,
  hintBtn,
  retryBtn,
  nextBtn,
  exitBtn,
  openBtn,
  progressBadgeEl,
  session,
  board,
  playTone,
  onEnter,
  onExit,
  onRosetteSync,
}) {
  let previousRosette = false;
  let rosetteAutoEnabled = false;

  function populateSelect(activeId) {
    if (!selectEl) return;
    selectEl.replaceChildren();
    const state = session.getState();
    const solvedSet = new Set(state.progress.solvedIds);
    for (const [idx, puzzle] of PUZZLES.entries()) {
      const opt = document.createElement('option');
      opt.value = puzzle.id;
      const done = solvedSet.has(puzzle.id) ? ' ✓' : '';
      const cat = PUZZLE_CATEGORIES[puzzle.category] || puzzle.category;
      opt.textContent = `${idx + 1}. [${cat}] ${puzzle.title}${done}`;
      if (puzzle.id === activeId) opt.selected = true;
      selectEl.appendChild(opt);
    }
  }

  function syncProgressBadge(progress) {
    if (!progressBadgeEl) return;
    progressBadgeEl.textContent = `${progress.solvedIds.length}/${PUZZLES.length}`;
  }

  function syncRosetteHelper(puzzle) {
    if (!board?.getHelpers || !board?.setHelpers) return;
    if (puzzle.category === 'rosette' && !board.getHelpers().rosette) {
      rosetteAutoEnabled = true;
      board.setHelpers({ rosette: true });
      onRosetteSync?.(true);
    } else if (puzzle.category !== 'rosette' && rosetteAutoEnabled && !previousRosette) {
      rosetteAutoEnabled = false;
      board.setHelpers({ rosette: false });
      onRosetteSync?.(false);
    }
  }

  function render() {
    const state = session.getState();
    syncProgressBadge(state.progress);
    if (!barEl) return;
    barEl.classList.toggle('hidden', !state.active);
    if (!state.active) return;

    populateSelect(state.puzzle.id);
    const catLabel = PUZZLE_CATEGORIES[state.puzzle.category] || state.puzzle.category;
    const stars = '★'.repeat(state.puzzle.difficulty) + '☆'.repeat(Math.max(0, 3 - state.puzzle.difficulty));
    if (metaEl) {
      metaEl.textContent = `${catLabel} • ${stars} • Postęp: ${state.progress.solvedIds.length}/${state.total}`;
    }
    if (promptEl) {
      promptEl.textContent = state.puzzle.prompt;
    }
    if (feedbackEl) {
      feedbackEl.textContent = state.feedback;
      feedbackEl.className = `trainer-feedback${state.status === 'solved' ? ' solved' : state.status === 'wrong' ? ' wrong' : ''}`;
    }
    if (hintBtn) {
      hintBtn.disabled = state.status === 'solved' || state.hintLevel >= 2;
      hintBtn.textContent = state.hintLevel === 1 ? 'Pokaż strzałkę' : 'Podpowiedź';
    }
    board?.setEngineHint?.(state.hintArrow);
  }

  function open(puzzleId = null) {
    const wasActive = session.isActive();
    if (!wasActive) {
      previousRosette = Boolean(board?.getHelpers?.().rosette);
      rosetteAutoEnabled = false;
    }
    const state = session.start(puzzleId);
    if (!wasActive) {
      onEnter?.();
    }
    board?.rotate?.(0);
    board?.clearSelection?.();
    board?.clearAnnotations?.();
    syncRosetteHelper(state.puzzle);
    render();
    board?.render?.();
  }

  function close() {
    if (!session.isActive()) return;
    session.exit();
    board?.setEngineHint?.(null);
    board?.clearSelection?.();
    board?.clearAnnotations?.();
    if (rosetteAutoEnabled) {
      board?.setHelpers?.({ rosette: previousRosette });
      onRosetteSync?.(previousRosette);
      rosetteAutoEnabled = false;
    }
    render();
    onExit?.();
  }

  function handleMove(move) {
    const result = session.tryMove(move, 'Q');
    if (result.ok) {
      playTone?.(result.tone);
    }
    board?.clearSelection?.();
    render();
    board?.render?.();
    return result;
  }

  function syncOpenButton({ online = false } = {}) {
    if (!openBtn) return;
    openBtn.disabled = online && !session.isActive();
    openBtn.textContent = session.isActive() ? 'Wróć do gry' : 'Otwórz Trenera Rozetki';
  }

  openBtn?.addEventListener('click', () => {
    if (session.isActive()) close();
    else open();
  });
  selectEl?.addEventListener('change', () => {
    const state = session.start(selectEl.value);
    board?.clearSelection?.();
    board?.clearAnnotations?.();
    syncRosetteHelper(state.puzzle);
    render();
    board?.render?.();
  });
  hintBtn?.addEventListener('click', () => {
    session.requestHint();
    render();
    board?.render?.();
  });
  retryBtn?.addEventListener('click', () => {
    session.retry();
    board?.clearSelection?.();
    board?.clearAnnotations?.();
    render();
    board?.render?.();
  });
  nextBtn?.addEventListener('click', () => {
    const state = session.next();
    board?.clearSelection?.();
    board?.clearAnnotations?.();
    syncRosetteHelper(state.puzzle);
    render();
    board?.render?.();
  });
  exitBtn?.addEventListener('click', close);

  render();

  return {
    isActive: () => session.isActive(),
    open,
    close,
    handleMove,
    render,
    syncOpenButton,
  };
}
