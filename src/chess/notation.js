export { exportFEN3, loadFEN3, parseFEN3 } from './fen3.js';
export { exportPGN3, loadPGN3, parsePGN3 } from './pgn3.js';

export function detectNotationFormat(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed || trimmed.includes('\n') || trimmed.includes('[')) return 'pgn3';
  const parts = trimmed.split(/\s+/);
  if ((parts.length === 6 || parts.length === 7) && parts[0].includes(';')) return 'fen3';
  return 'pgn3';
}
