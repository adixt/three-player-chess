import { isValidVariant } from '../chess/variants.js';

export const PREFERENCES_KEY = 'chess3_prefs_v1';
export const VALID_RELAYS = new Set(['auto', 'nostr', 'mqtt']);

export const DEFAULT_PREFERENCES = {
  soundEnabled: true,
  autoRotate: true,
  relay: 'auto',
  variant: 'classic',
};

function sanitizePreferences(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    soundEnabled: typeof src.soundEnabled === 'boolean' ? src.soundEnabled : DEFAULT_PREFERENCES.soundEnabled,
    autoRotate: typeof src.autoRotate === 'boolean' ? src.autoRotate : DEFAULT_PREFERENCES.autoRotate,
    relay: typeof src.relay === 'string' && VALID_RELAYS.has(src.relay) ? src.relay : DEFAULT_PREFERENCES.relay,
    variant: typeof src.variant === 'string' && isValidVariant(src.variant) ? src.variant : DEFAULT_PREFERENCES.variant,
  };
}

export function createPreferencesStorage(storage = globalThis.localStorage, key = PREFERENCES_KEY) {
  function load() {
    try {
      if (!storage) return { ...DEFAULT_PREFERENCES };
      const raw = storage.getItem(key);
      if (!raw) return { ...DEFAULT_PREFERENCES };
      return sanitizePreferences(JSON.parse(raw));
    } catch {
      return { ...DEFAULT_PREFERENCES };
    }
  }

  function save(partial = {}) {
    const current = load();
    const next = sanitizePreferences({ ...current, ...partial });
    try {
      if (storage) storage.setItem(key, JSON.stringify(next));
    } catch {
      // Ignoruj błędy dostępu do localStorage
    }
    return next;
  }

  function reset() {
    try {
      storage?.removeItem(key);
    } catch {
      // Ignoruj błędy dostępu do localStorage
    }
    return { ...DEFAULT_PREFERENCES };
  }

  return { load, save, reset };
}
