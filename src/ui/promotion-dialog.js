import { pieceName } from '../i18n/i18n.js';
import { PIECE_SVG } from './piece-icons.js';

export function createPromotionDialog({ modal: promoModal, choices: promoChoices, cancelButton: promoCancelBtn, onConfirm }) {
  let pendingPromo = null;
  let promoReadyAt = 0;
  let armedPromoType = null;

  function openPromoModal(move, owner) {
    pendingPromo = { move, owner };
    armedPromoType = null;
    promoChoices.innerHTML = '';

    let firstBtn = null;
    for (const type of ['Q', 'R', 'B', 'N']) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'promo-btn';
      btn.innerHTML = `
        <svg viewBox="-20 -20 40 40" width="46" height="46">
          <g class="piece-p${owner}">${PIECE_SVG[type]}</g>
        </svg>
        <span>${pieceName(type)}</span>
      `;

      // Wymagaj świadomego pointerdown -> pointerup PO otwarciu okna
      btn.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        if (performance.now() < promoReadyAt) return;
        armedPromoType = type;
      });
      btn.addEventListener('pointerup', (e) => {
        e.stopPropagation();
        if (performance.now() < promoReadyAt) return;
        if (armedPromoType === type) {
          confirmPromo(type);
        }
        armedPromoType = null;
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        // Obsługa nawigacji z klawiatury (Enter/Spacja daje detail === 0)
        if (e.detail === 0 && performance.now() >= promoReadyAt) {
          confirmPromo(type);
        }
      });

      if (!firstBtn) firstBtn = btn;
      promoChoices.appendChild(btn);
    }

    promoModal.classList.remove('hidden');
    requestAnimationFrame(() => {
      promoReadyAt = performance.now() + 220;
      firstBtn?.focus?.();
    });
  }

  function closePromoModal() {
    pendingPromo = null;
    armedPromoType = null;
    promoModal.classList.add('hidden');
  }

  function confirmPromo(type) {
    if (!pendingPromo) return;
    const { move } = pendingPromo;
    closePromoModal();
    onConfirm(move, type);
  }

  promoCancelBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closePromoModal();
  });

  promoModal.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (e.target === promoModal && performance.now() >= promoReadyAt) {
      closePromoModal();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pendingPromo) {
      closePromoModal();
    }
  });

  return { open: openPromoModal, close: closePromoModal, isOpen: () => pendingPromo !== null };
}
