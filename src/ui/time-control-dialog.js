import {
  formatTimeControlLabel,
  formatTimeControlValue,
  parseTimeControl,
} from '../game/chess-clock.js';
import { t } from '../i18n/i18n.js';

export function syncTimeControlSelect(selectEl, value) {
  if (!selectEl) return;
  const canonical = formatTimeControlValue(parseTimeControl(value));
  let customOpt = selectEl.querySelector('option[data-custom-tc="true"]');
  const standardMatch = [...selectEl.options].find(
    (opt) => !opt.dataset.customTc && opt.value === canonical
  );
  if (standardMatch) {
    if (customOpt) customOpt.remove();
    selectEl.value = canonical;
    return;
  }
  if (!customOpt) {
    customOpt = document.createElement('option');
    customOpt.dataset.customTc = 'true';
    selectEl.appendChild(customOpt);
  }
  customOpt.value = canonical;
  customOpt.textContent = formatTimeControlLabel(canonical);
  selectEl.value = canonical;
}

export function createTimeControlDialog({
  modal,
  minutesInput,
  secondsInput,
  incrementInput,
  elimBonusInput,
  previewEl,
  presetButtons = [],
  applyBtn,
  cancelBtn,
  onApply,
}) {
  let opened = false;

  function buildValueFromInputs() {
    const mins = Math.max(0, Math.min(180, Math.floor(Number(minutesInput?.value) || 0)));
    const secs = Math.max(0, Math.min(59, Math.floor(Number(secondsInput?.value) || 0)));
    const inc = Math.max(0, Math.min(300, Math.floor(Number(incrementInput?.value) || 0)));
    const bonus = Math.max(0, Math.min(300, Math.floor(Number(elimBonusInput?.value) || 0)));
    const baseTimeSec = mins * 60 + secs;
    return formatTimeControlValue({ baseTimeSec, incrementSec: inc, elimBonusSec: bonus });
  }

  function updatePreview() {
    if (!previewEl) return;
    const value = buildValueFromInputs();
    previewEl.textContent = t('time.preview', { label: formatTimeControlLabel(value) });
  }

  function populate(currentValue) {
    const parsed = parseTimeControl(currentValue);
    if (minutesInput) minutesInput.value = String(Math.floor(parsed.baseTimeSec / 60));
    if (secondsInput) secondsInput.value = String(parsed.baseTimeSec % 60);
    if (incrementInput) incrementInput.value = String(parsed.incrementSec);
    if (elimBonusInput) elimBonusInput.value = String(parsed.elimBonusSec);
    updatePreview();
  }

  function open(currentValue = '300|3') {
    if (!modal) return;
    opened = true;
    populate(currentValue);
    modal.classList.remove('hidden');
    minutesInput?.focus();
  }

  function close() {
    if (!modal) return;
    opened = false;
    modal.classList.add('hidden');
  }

  for (const input of [minutesInput, secondsInput, incrementInput, elimBonusInput]) {
    input?.addEventListener('input', updatePreview);
  }

  for (const btn of presetButtons) {
    btn.addEventListener('click', () => {
      if (btn.dataset.tcPreset) populate(btn.dataset.tcPreset);
    });
  }

  applyBtn?.addEventListener('click', () => {
    const value = buildValueFromInputs();
    close();
    onApply?.(value);
  });

  cancelBtn?.addEventListener('click', close);
  modal?.addEventListener('click', (event) => {
    if (event.target === modal) close();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && opened) close();
  });

  return { open, close, isOpen: () => opened };
}
