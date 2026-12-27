import { t } from '../i18n/i18n.js';

export function createNotationDialog({
  modal, textarea, noticeEl, showFenBtn, showPgnBtn, applyBtn, copyBtn, closeBtn,
  getFen, getPgn, onImport, canImport,
}) {
  function isOpen() {
    return !modal.classList.contains('hidden');
  }

  function setNotice(text, isError = false) {
    noticeEl.textContent = text;
    noticeEl.classList.toggle('error', isError);
  }

  function open(initialText = '', hint = '') {
    textarea.value = initialText;
    const allowed = canImport();
    applyBtn.disabled = !allowed;
    setNotice(hint || (allowed ? t('import.defaultHint') : t('import.hostOnly')));
    modal.classList.remove('hidden');
    textarea.focus();
  }

  function close() {
    modal.classList.add('hidden');
    setNotice('');
  }

  showFenBtn.addEventListener('click', () => {
    textarea.value = getFen();
    setNotice(t('import.fenReady'));
  });
  showPgnBtn.addEventListener('click', () => {
    textarea.value = getPgn();
    setNotice(t('import.pgnReady'));
  });
  copyBtn.addEventListener('click', async () => {
    const text = textarea.value.trim();
    if (!text) {
      setNotice(t('import.empty'), true);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setNotice(t('import.copied'));
    } catch {
      textarea.select();
      setNotice(t('import.manualCopy'));
    }
  });
  applyBtn.addEventListener('click', () => {
    try {
      onImport(textarea.value);
      close();
    } catch (error) {
      setNotice(error?.message || t('import.failed'), true);
    }
  });
  closeBtn.addEventListener('click', close);
  modal.addEventListener('click', (event) => {
    if (event.target === modal) close();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isOpen()) close();
  });

  return { open, close, isOpen };
}
