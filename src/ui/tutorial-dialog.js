import { t } from '../i18n/i18n.js';

const STEP_DIAGRAMS = [
  `<svg viewBox="0 0 240 160" aria-hidden="true" class="tutorial-svg">
    <polygon points="120,10 198,55 198,105 120,150 42,105 42,55" fill="#2b241d" stroke="#d4a359" stroke-width="3"/>
    <polygon points="120,80 42,105 120,150 198,105" fill="#edd6b0" fill-opacity="0.32"/>
    <polygon points="120,80 42,55 42,105" fill="#2c2d30" fill-opacity="0.65"/>
    <polygon points="120,80 120,10 198,55 198,105" fill="#c23632" fill-opacity="0.42"/>
    <circle cx="120" cy="80" r="8" fill="#d4a359" stroke="#161512" stroke-width="2"/>
    <text x="120" y="130" text-anchor="middle" fill="#f6f3eb" font-size="13" font-weight="700">1. B / W</text>
    <text x="72" y="82" text-anchor="middle" fill="#e4e8ee" font-size="12" font-weight="700">2. Cz / B</text>
    <text x="158" y="64" text-anchor="middle" fill="#ffe4e1" font-size="12" font-weight="700">3. Cw / R</text>
  </svg>`,
  `<svg viewBox="0 0 240 160" aria-hidden="true" class="tutorial-svg">
    <polygon points="120,10 198,55 198,105 120,150 42,105 42,55" fill="#221e1a" stroke="#8a623f" stroke-width="2.5"/>
    <line x1="70" y1="126" x2="120" y2="80" stroke="#5cb4ff" stroke-width="4" stroke-linecap="round"/>
    <line x1="120" y1="80" x2="180" y2="54" stroke="#5cb4ff" stroke-width="4" stroke-dasharray="6 4" stroke-linecap="round"/>
    <line x1="120" y1="80" x2="62" y2="48" stroke="#b77cf2" stroke-width="4" stroke-dasharray="6 4" stroke-linecap="round"/>
    <circle cx="120" cy="80" r="10" fill="#d4a359" stroke="#161512" stroke-width="2"/>
    <circle cx="70" cy="126" r="10" fill="#fbf8f1" stroke="#231f1b" stroke-width="2"/>
    <text x="70" y="130" text-anchor="middle" font-size="13" fill="#231f1b">♗</text>
    <circle cx="180" cy="54" r="9" fill="#c23632" stroke="#fff0d8" stroke-width="1.5"/>
    <circle cx="62" cy="48" r="9" fill="#2c2d30" stroke="#e3d6be" stroke-width="1.5"/>
  </svg>`,
  `<svg viewBox="0 0 240 160" aria-hidden="true" class="tutorial-svg">
    <rect x="26" y="20" width="188" height="120" rx="12" fill="#221e1a" stroke="#d4a359" stroke-width="2"/>
    <line x1="56" y1="92" x2="184" y2="52" stroke="#ff5252" stroke-width="4" stroke-dasharray="7 5" stroke-linecap="round"/>
    <circle cx="56" cy="92" r="13" fill="#fbf8f1" stroke="#231f1b" stroke-width="2"/>
    <text x="56" y="97" text-anchor="middle" font-size="15" fill="#231f1b">♕</text>
    <circle cx="120" cy="72" r="11" fill="#2c2d30" fill-opacity="0.45" stroke="#a7b0be" stroke-width="2" stroke-dasharray="3 2"/>
    <text x="120" y="76" text-anchor="middle" font-size="12" fill="#e5e7eb">×</text>
    <circle cx="184" cy="52" r="13" fill="#c23632" stroke="#ffe0d8" stroke-width="2"/>
    <text x="184" y="57" text-anchor="middle" font-size="15" fill="#fff">♚</text>
    <text x="120" y="122" text-anchor="middle" fill="#e8cfa6" font-size="11" font-weight="600">← ↑ ↓ →  •  Enter  •  Tab</text>
  </svg>`,
];

const STEPS = [
  { titleKey: 'tutorial.step1Title', bodyKey: 'tutorial.step1Body' },
  { titleKey: 'tutorial.step2Title', bodyKey: 'tutorial.step2Body' },
  { titleKey: 'tutorial.step3Title', bodyKey: 'tutorial.step3Body' },
];

export function createTutorialDialog({
  modal,
  titleEl,
  stepBadgeEl,
  diagramEl,
  bodyEl,
  dotsEl,
  prevBtn,
  nextBtn,
  finishBtn,
  openTrainerBtn,
  closeBtn,
  onOpenTrainer,
}) {
  let step = 0;

  function isOpen() {
    return Boolean(modal && !modal.classList.contains('hidden'));
  }

  function render() {
    if (!modal) return;
    const def = STEPS[step] || STEPS[0];
    if (titleEl) titleEl.textContent = t(def.titleKey);
    if (stepBadgeEl) stepBadgeEl.textContent = t('tutorial.stepCount', { step: step + 1, total: STEPS.length });
    if (diagramEl) diagramEl.innerHTML = STEP_DIAGRAMS[step] || STEP_DIAGRAMS[0];
    if (bodyEl) bodyEl.textContent = t(def.bodyKey);

    if (dotsEl) {
      dotsEl.innerHTML = '';
      for (let i = 0; i < STEPS.length; i++) {
        const dot = document.createElement('span');
        dot.className = `tutorial-dot${i === step ? ' active' : ''}`;
        dotsEl.appendChild(dot);
      }
    }

    const isFirst = step === 0;
    const isLast = step === STEPS.length - 1;
    if (prevBtn) prevBtn.disabled = isFirst;
    nextBtn?.classList.toggle('hidden', isLast);
    finishBtn?.classList.toggle('hidden', !isLast);
    openTrainerBtn?.classList.toggle('hidden', !isLast);
  }

  function open(initialStep = 0) {
    if (!modal) return;
    step = Math.max(0, Math.min(STEPS.length - 1, initialStep));
    render();
    modal.classList.remove('hidden');
    (nextBtn && !nextBtn.classList.contains('hidden') ? nextBtn : finishBtn)?.focus?.();
  }

  function close() {
    modal?.classList.add('hidden');
  }

  prevBtn?.addEventListener('click', () => {
    if (step > 0) {
      step -= 1;
      render();
    }
  });
  nextBtn?.addEventListener('click', () => {
    if (step < STEPS.length - 1) {
      step += 1;
      render();
    }
  });
  finishBtn?.addEventListener('click', close);
  closeBtn?.addEventListener('click', close);
  openTrainerBtn?.addEventListener('click', () => {
    close();
    onOpenTrainer?.();
  });
  modal?.addEventListener('click', (event) => {
    if (event.target === modal) close();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isOpen()) close();
  });

  render();
  return { open, close, render, isOpen };
}
