export const AUTOSAVE_KEY = 'chess3_autosave_v1';

export function createGameStorage(storage = globalThis.localStorage, key = AUTOSAVE_KEY) {
  function save(snapshot) {
    try {
      if (!storage) return false;
      const payload = { version: 1, savedAt: Date.now(), ...snapshot };
      storage.setItem(key, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  function load() {
    try {
      if (!storage) return null;
      const raw = storage.getItem(key);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || data.version !== 1) return null;
      if (!data.state || !Array.isArray(data.state.board) || data.state.board.length !== 96) {
        return null;
      }
      return data;
    } catch {
      return null;
    }
  }

  function clear() {
    try {
      storage?.removeItem(key);
    } catch {
      // Ignoruj błędy dostępu do localStorage
    }
  }

  return { save, load, clear };
}
