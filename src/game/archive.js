export const ARCHIVE_KEY = 'chess3_archive_v1';
export const MAX_ARCHIVE_ENTRIES = 30;

function isValidEntry(entry) {
  return entry && typeof entry === 'object'
    && typeof entry.id === 'string' && entry.id.length > 0
    && typeof entry.pgn === 'string' && entry.pgn.length > 0;
}

function createId() {
  return `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createGameArchive(storage = globalThis.localStorage, key = ARCHIVE_KEY, maxEntries = MAX_ARCHIVE_ENTRIES) {
  function readAll() {
    try {
      if (!storage) return [];
      const raw = storage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(isValidEntry);
    } catch {
      return [];
    }
  }

  function writeAll(entries) {
    try {
      if (!storage) return false;
      storage.setItem(key, JSON.stringify(entries));
      return true;
    } catch {
      return false;
    }
  }

  function list() {
    return readAll();
  }

  function add(entry) {
    if (!entry || typeof entry.pgn !== 'string' || !entry.pgn.trim()) return null;
    const record = {
      id: createId(),
      finishedAt: Date.now(),
      variant: entry.variant || 'classic',
      timeControl: entry.timeControl || '0|0',
      moves: Math.max(0, Number(entry.moves) || 0),
      winner: typeof entry.winner === 'number' ? entry.winner : null,
      drawReason: entry.drawReason || null,
      players: Array.isArray(entry.players) && entry.players.length === 3
        ? entry.players.map((p) => String(p || ''))
        : ['Białe', 'Czarne', 'Czerwone'],
      pgn: entry.pgn,
      roomCode: entry.roomCode || null,
    };
    const next = [record, ...readAll()].slice(0, maxEntries);
    writeAll(next);
    return record;
  }

  function remove(id) {
    const current = readAll();
    const next = current.filter((item) => item.id !== id);
    if (next.length === current.length) return false;
    return writeAll(next);
  }

  function clear() {
    try {
      storage?.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }

  return { list, add, remove, clear };
}
