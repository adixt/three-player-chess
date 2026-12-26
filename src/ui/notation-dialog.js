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
    setNotice(hint || (allowed ? 'Wklej zapis FEN3 lub PGN3 i kliknij „Wczytaj”.' : 'Tylko Host może wczytać pozycję w pokoju online.'));
    modal.classList.remove('hidden');
    textarea.focus();
  }

  function close() {
    modal.classList.add('hidden');
    setNotice('');
  }

  showFenBtn.addEventListener('click', () => {
    textarea.value = getFen();
    setNotice('Wygenerowano bieżącą pozycję FEN3.');
  });
  showPgnBtn.addEventListener('click', () => {
    textarea.value = getPgn();
    setNotice('Wygenerowano zapis partii PGN3.');
  });
  copyBtn.addEventListener('click', async () => {
    const text = textarea.value.trim();
    if (!text) {
      setNotice('Pole jest puste.', true);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setNotice('Skopiowano do schowka!');
    } catch {
      textarea.select();
      setNotice('Zaznaczono tekst — skopiuj go skrótem Ctrl+C.');
    }
  });
  applyBtn.addEventListener('click', () => {
    try {
      onImport(textarea.value);
      close();
    } catch (error) {
      setNotice(error?.message || 'Nie udało się wczytać zapisu.', true);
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
