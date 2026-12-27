export const UI_SETTINGS_KEY = 'chess3_ux_v1';

export const DEFAULT_UI_SETTINGS = Object.freeze({
  settingsOpenDesktop: true,
  confirmMove: false,
  showCheckLines: true,
});

function sanitizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    settingsOpenDesktop: typeof src.settingsOpenDesktop === 'boolean'
      ? src.settingsOpenDesktop
      : DEFAULT_UI_SETTINGS.settingsOpenDesktop,
    confirmMove: typeof src.confirmMove === 'boolean'
      ? src.confirmMove
      : DEFAULT_UI_SETTINGS.confirmMove,
    showCheckLines: typeof src.showCheckLines === 'boolean'
      ? src.showCheckLines
      : DEFAULT_UI_SETTINGS.showCheckLines,
  };
}

export function createUiSettings({
  storage = globalThis.localStorage,
  root = globalThis.document?.documentElement,
  key = UI_SETTINGS_KEY,
} = {}) {
  function load() {
    try {
      if (!storage) return { ...DEFAULT_UI_SETTINGS };
      const raw = storage.getItem(key);
      if (!raw) return { ...DEFAULT_UI_SETTINGS };
      return sanitizeSettings(JSON.parse(raw));
    } catch {
      return { ...DEFAULT_UI_SETTINGS };
    }
  }

  let state = load();
  let zenMode = false;

  function persist() {
    try {
      storage?.setItem(key, JSON.stringify(state));
    } catch {
      // Ignoruj błędy dostępu do localStorage
    }
  }

  function applyZen() {
    if (!root?.dataset) return;
    root.dataset.zen = zenMode ? 'true' : 'false';
  }

  function setSettingsOpenDesktop(open) {
    state = { ...state, settingsOpenDesktop: Boolean(open) };
    persist();
    return { ...state };
  }

  function setConfirmMove(enabled) {
    state = { ...state, confirmMove: Boolean(enabled) };
    persist();
    return { ...state };
  }

  function setShowCheckLines(enabled) {
    state = { ...state, showCheckLines: Boolean(enabled) };
    persist();
    return { ...state };
  }

  function setZenMode(enabled) {
    zenMode = Boolean(enabled);
    applyZen();
    return zenMode;
  }

  function toggleZenMode() {
    return setZenMode(!zenMode);
  }

  applyZen();

  return {
    getState: () => ({ ...state }),
    setSettingsOpenDesktop,
    setConfirmMove,
    setShowCheckLines,
    setZenMode,
    toggleZenMode,
    isZenMode: () => zenMode,
  };
}
