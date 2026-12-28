import { drawLabel, formatMoveCount, playerName, playerShort, t, variantLabel } from '../i18n/i18n.js';
import { escapeHtml } from './escape-html.js';
import { createSvgEl } from './svg-utils.js';

const CHART_W = 320;
const CHART_H = 112;
const PAD_X = 6;
const PAD_Y = 8;

function xForPly(ply, totalPlies) {
  const innerW = CHART_W - PAD_X * 2;
  if (totalPlies <= 0) return PAD_X + innerW / 2;
  return PAD_X + (ply / totalPlies) * innerW;
}

function yForShare(share) {
  const innerH = CHART_H - PAD_Y * 2;
  const clamped = Math.max(0, Math.min(100, share ?? 0));
  return PAD_Y + (1 - clamped / 100) * innerH;
}

function outcomeText(engine) {
  if (engine.winner !== null) return t('eval.winOutcome', { player: playerName(engine.winner) });
  if (engine.drawReason !== null) return t('eval.drawOutcome', { reason: drawLabel(engine.drawReason) });
  return t('eval.inProgress');
}

export function createEvalChart({ container, svg, summaryEl, onSelectPly }) {
  function setVisible(visible) {
    container?.classList.toggle('hidden', !visible);
  }

  function render({ points = [], summary = null, curPly = 0, engine }) {
    if (!container || !svg || !summaryEl) return;
    svg.innerHTML = '';

    const totalPlies = Math.max(0, points.length - 1);
    const gridLines = [
      { share: 33.3, label: '33%', cls: 'chart-grid-ref' },
      { share: 50, label: '50%', cls: 'chart-grid-mid' },
    ];
    for (const ref of gridLines) {
      const y = yForShare(ref.share);
      svg.appendChild(createSvgEl('line', {
        x1: PAD_X,
        y1: y.toFixed(1),
        x2: CHART_W - PAD_X,
        y2: y.toFixed(1),
        class: `chart-grid ${ref.cls}`,
      }));
    }

    if (points.length > 0) {
      for (let owner = 0; owner < 3; owner++) {
        const pts = points
          .map((pt) => `${xForPly(pt.ply, totalPlies).toFixed(1)},${yForShare(pt.shares?.[owner] ?? 0).toFixed(1)}`)
          .join(' ');
        svg.appendChild(createSvgEl('polyline', {
          points: pts,
          class: `eval-line eval-line-p${owner}`,
        }));
      }

      const safePly = Math.max(0, Math.min(curPly, totalPlies));
      const cx = xForPly(safePly, totalPlies);
      svg.appendChild(createSvgEl('line', {
        x1: cx.toFixed(1),
        y1: PAD_Y,
        x2: cx.toFixed(1),
        y2: CHART_H - PAD_Y,
        class: 'chart-cursor',
      }));

      const tp = summary?.turningPoint;
      if (tp && tp.ply >= 0 && tp.ply <= totalPlies) {
        const tx = xForPly(tp.ply, totalPlies);
        const ty = yForShare(points[tp.ply]?.shares?.[tp.owner] ?? 50);
        svg.appendChild(createSvgEl('circle', {
          cx: tx.toFixed(1),
          cy: ty.toFixed(1),
          r: 4,
          class: 'chart-turning-dot',
        }));
      }

      const stepW = totalPlies > 0 ? (CHART_W - PAD_X * 2) / totalPlies : CHART_W - PAD_X * 2;
      for (let ply = 0; ply <= totalPlies; ply++) {
        const xCenter = xForPly(ply, totalPlies);
        const rectX = Math.max(0, xCenter - stepW / 2);
        const hit = createSvgEl('rect', {
          x: rectX.toFixed(1),
          y: 0,
          width: Math.max(4, stepW).toFixed(1),
          height: CHART_H,
          class: 'chart-hit',
          'data-chart-ply': String(ply),
        });
        hit.appendChild(Object.assign(createSvgEl('title'), {
          textContent: ply === 0
            ? t('status.replayStart')
            : t('status.replayPly', { ply, total: totalPlies }),
        }));
        hit.addEventListener('click', () => onSelectPly?.(ply));
        svg.appendChild(hit);
      }
    }

    const moves = engine?.history?.length ?? totalPlies;
    const varLabel = variantLabel(engine?.variant || 'classic');
    const tp = summary?.turningPoint;
    const turningHtml = tp
      ? `<button type="button" class="btn btn-xs chart-jump-btn" data-jump-ply="${tp.ply}">${t('eval.turningPoint', { ply: tp.ply })}${tp.notation ? ` (${escapeHtml(tp.notation)})` : ''}</button>`
      : '';
    const replayFromStartHtml = engine?.isGameOver && curPly === moves && moves > 0
      ? `<button type="button" class="btn btn-xs" data-jump-ply="0">${t('eval.fromStart')}</button>`
      : '';

    const playerStats = Array.isArray(summary?.playerStats) ? summary.playerStats : [];
    const hasQualityStats = playerStats.some((s) => s.moves > 0);
    const qualityGridHtml = hasQualityStats
      ? `
      <div class="summary-quality-grid" aria-label="${escapeHtml(t('eval.errorsSummary'))}">
        ${playerStats.map((s) => `
          <div class="sq-row" data-quality-player="${s.owner}">
            <span class="sq-player"><span class="swatch p${s.owner}"></span>${playerShort(s.owner)}</span>
            <span class="sq-counts">
              <span class="sq-pill mq-brilliant" title="${escapeHtml(t('eval.qualityBrilliant'))}">!! ${s.brilliant}</span>
              <span class="sq-pill mq-good" title="${escapeHtml(t('eval.qualityGood'))}">! ${s.good}</span>
              <span class="sq-pill mq-inaccuracy" title="${escapeHtml(t('eval.qualityInaccuracy'))}">?! ${s.inaccuracies}</span>
              <span class="sq-pill mq-mistake" title="${escapeHtml(t('eval.qualityMistake'))}">? ${s.mistakes}</span>
              <span class="sq-pill mq-blunder" title="${escapeHtml(t('eval.qualityBlunder'))}">?? ${s.blunders}</span>
            </span>
          </div>
        `).join('')}
      </div>`
      : '';

    summaryEl.innerHTML = `
      <div class="summary-meta">
        <span><strong>${escapeHtml(outcomeText(engine))}</strong> • ${escapeHtml(formatMoveCount(moves))}</span>
        <span class="muted">${escapeHtml(varLabel)}</span>
      </div>
      <div class="summary-legend">
        <span class="legend-item p0">${playerShort(0)}</span>
        <span class="legend-item p1">${playerShort(1)}</span>
        <span class="legend-item p2">${playerShort(2)}</span>
        ${turningHtml}
        ${replayFromStartHtml}
      </div>
      ${qualityGridHtml}
    `;
    summaryEl.querySelectorAll('[data-jump-ply]').forEach((btn) => {
      btn.addEventListener('click', () => onSelectPly?.(Number(btn.dataset.jumpPly)));
    });
  }

  return { setVisible, render };
}
