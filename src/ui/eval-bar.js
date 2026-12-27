import { formatEvalScore } from '../ai/analysis.js';
import { playerName, playerShort, t } from '../i18n/i18n.js';

export function createEvalBar({ container, barEl, labelsEl, hintLabelEl, hintToggleBtn, onToggleHint }) {
  function syncToggle(showHint) {
    if (!hintToggleBtn) return;
    hintToggleBtn.classList.toggle('active', !!showHint);
    hintToggleBtn.setAttribute('aria-pressed', String(!!showHint));
    hintToggleBtn.textContent = showHint ? t('eval.arrowOn') : t('eval.arrowOff');
  }

  hintToggleBtn?.addEventListener('click', () => {
    onToggleHint?.();
  });

  function setVisible(visible) {
    container?.classList.toggle('hidden', !visible);
  }

  function setLoading(active) {
    if (!container) return;
    container.classList.toggle('loading', !!active);
    if (active && hintLabelEl) {
      hintLabelEl.textContent = t('eval.analyzing');
    }
  }

  function render(analysis, { showHint = true } = {}) {
    syncToggle(showHint);
    if (!container || !analysis) return;
    container.classList.remove('loading');

    const shares = Array.isArray(analysis.shares) ? analysis.shares : [33.4, 33.3, 33.3];
    const scores = Array.isArray(analysis.scores) ? analysis.scores : [0, 0, 0];
    const eliminated = analysis.eliminated || [false, false, false];
    const { winner = null, drawReason = null, bestMove = null } = analysis;

    if (barEl) {
      for (let i = 0; i < 3; i++) {
        const seg = barEl.querySelector(`.eval-seg-p${i}`);
        if (seg) {
          const pct = Math.max(0, Math.min(100, shares[i] ?? 0));
          seg.style.width = `${pct}%`;
          seg.title = `${playerName(i)}: ${pct.toFixed(1)}%`;
        }
      }
    }

    if (labelsEl) {
      labelsEl.innerHTML = [0, 1, 2]
        .map((owner) => {
          const raw = formatEvalScore(scores[owner] ?? 0, { eliminated, winner, drawReason, owner });
          const text = raw === 'WYGR' ? t('eval.winShort') : raw === 'OUT' ? t('eval.out') : raw;
          const pct = Math.round(shares[owner] ?? 0);
          return `<span class="eval-score-chip eval-p${owner}"><strong>${playerShort(owner)}</strong> ${text} <span class="eval-pct">${pct}%</span></span>`;
        })
        .join('');
    }

    if (hintLabelEl) {
      if (winner !== null) {
        hintLabelEl.textContent = t('eval.gameOverWin', { player: playerName(winner) });
      } else if (drawReason !== null) {
        hintLabelEl.textContent = t('eval.gameOverDraw');
      } else if (bestMove?.notation) {
        hintLabelEl.textContent = t('eval.bestMove', {
          player: playerShort(analysis.turn ?? 0),
          notation: bestMove.notation,
        });
      } else {
        hintLabelEl.textContent = t('eval.noHint');
      }
    }
  }

  syncToggle(true);
  return { setVisible, setLoading, render, syncToggle };
}
