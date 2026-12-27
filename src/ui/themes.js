export const THEME_STORAGE_KEY = 'chess3_theme_v1';
export const BOARD_THEMES = Object.freeze(['classic', 'emerald', 'ocean', 'midnight']);
export const VALID_THEMES = new Set(BOARD_THEMES);

export const DEFAULT_THEME_STATE = Object.freeze({
  theme: 'classic',
  highContrast: false,
});

function sanitizeThemeState(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    theme: typeof src.theme === 'string' && VALID_THEMES.has(src.theme)
      ? src.theme
      : DEFAULT_THEME_STATE.theme,
    highContrast: typeof src.highContrast === 'boolean'
      ? src.highContrast
      : DEFAULT_THEME_STATE.highContrast,
  };
}

export function createThemeManager({
  storage = globalThis.localStorage,
  root = globalThis.document?.documentElement,
  key = THEME_STORAGE_KEY,
} = {}) {
  function load() {
    try {
      if (!storage) return { ...DEFAULT_THEME_STATE };
      const raw = storage.getItem(key);
      if (!raw) return { ...DEFAULT_THEME_STATE };
      return sanitizeThemeState(JSON.parse(raw));
    } catch {
      return { ...DEFAULT_THEME_STATE };
    }
  }

  let state = load();

  function persist() {
    try {
      storage?.setItem(key, JSON.stringify(state));
    } catch {
      // Ignoruj błędy dostępu do localStorage
    }
  }

  function apply() {
    if (!root?.dataset) return;
    root.dataset.boardTheme = state.theme;
    root.dataset.contrast = state.highContrast ? 'high' : 'normal';
  }

  function setTheme(theme) {
    if (typeof theme !== 'string' || !VALID_THEMES.has(theme)) {
      return { ...state };
    }
    state = { ...state, theme };
    persist();
    apply();
    return { ...state };
  }

  function setHighContrast(enabled) {
    state = { ...state, highContrast: Boolean(enabled) };
    persist();
    apply();
    return { ...state };
  }

  function toggleHighContrast() {
    return setHighContrast(!state.highContrast);
  }

  apply();

  return {
    getState: () => ({ ...state }),
    apply,
    setTheme,
    setHighContrast,
    toggleHighContrast,
  };
}
