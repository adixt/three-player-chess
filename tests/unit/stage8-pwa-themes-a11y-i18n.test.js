import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { Chess3Engine } from '../../src/chess/engine.js';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import { sqId } from '../../src/chess/squares.js';
import { PUZZLES } from '../../src/game/puzzles.js';
import { DICTIONARIES, EN_PUZZLES } from '../../src/i18n/dictionaries.js';
import {
  detectBrowserLocale,
  formatMoveCount,
  getLocale,
  initLocale,
  LOCALE_STORAGE_KEY,
  puzzleText,
  setLocale,
  t,
} from '../../src/i18n/i18n.js';
import { createA11yAnnouncer, describeSquare } from '../../src/ui/a11y-announcer.js';
import { buildGeometry } from '../../src/ui/board-geometry.js';
import { findDirectionalNeighbor, pickInitialFocusSquare } from '../../src/ui/board-keyboard.js';
import { BOARD_THEMES, createThemeManager, THEME_STORAGE_KEY } from '../../src/ui/themes.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

function makeFakeEl() {
  return { textContent: '' };
}

test('i18n dictionaries have identical keys, all puzzles are translated, and locale persists safely', () => {
  const plKeys = Object.keys(DICTIONARIES.pl).sort();
  const enKeys = Object.keys(DICTIONARIES.en).sort();
  assert.deepEqual(enKeys, plKeys);

  for (const puzzle of PUZZLES) {
    assert.ok(Object.hasOwn(EN_PUZZLES, puzzle.id), `Missing EN translation for ${puzzle.id}`);
    const tr = EN_PUZZLES[puzzle.id];
    assert.ok(tr.title && tr.prompt && tr.hint && tr.successMessage);
  }

  assert.equal(detectBrowserLocale({ languages: ['en-GB', 'pl'], language: 'pl-PL' }), 'en');
  assert.equal(detectBrowserLocale({ languages: ['de-DE', 'en-US'], language: 'de-DE' }), 'en');
  assert.equal(detectBrowserLocale({ languages: ['fr-FR'], language: 'fr-FR' }), 'pl');
  assert.equal(detectBrowserLocale({ languages: ['pl-PL', 'en-US'], language: 'en-US' }), 'pl');

  const storage = makeMemoryStorage();
  const originalLocale = getLocale();
  try {
    assert.equal(initLocale({ storage, navigatorObj: { languages: ['en-US'] } }), 'en');
    assert.equal(t('topbar.reset'), 'New game');
    assert.equal(formatMoveCount(1), '1 move');
    assert.equal(formatMoveCount(2), '2 moves');
    assert.equal(puzzleText(PUZZLES[0]).title, EN_PUZZLES[PUZZLES[0].id].title);

    setLocale('invalid', { storage });
    assert.equal(getLocale(), 'pl');
    assert.equal(storage.getItem(LOCALE_STORAGE_KEY), 'pl');
    assert.equal(initLocale({ storage, navigatorObj: { languages: ['en-US'] } }), 'pl');
    assert.equal(t('status.turn', { player: 'Białe', who: 'Człowiek' }), 'Tura: Białe (Człowiek)');
  } finally {
    setLocale(originalLocale, { persist: false });
  }
});

test('createThemeManager persists valid themes and high-contrast mode and ignores invalid values', () => {
  const storage = makeMemoryStorage();
  const root = { dataset: {} };
  const manager = createThemeManager({ storage, root });

  assert.deepEqual(manager.getState(), { theme: 'classic', highContrast: false });
  assert.equal(root.dataset.boardTheme, 'classic');
  assert.equal(root.dataset.contrast, 'normal');

  manager.setTheme('emerald');
  assert.equal(root.dataset.boardTheme, 'emerald');
  manager.toggleHighContrast();
  assert.equal(root.dataset.contrast, 'high');

  // Invalid theme must not overwrite current valid theme
  manager.setTheme('neon-unicorn');
  assert.equal(manager.getState().theme, 'emerald');

  // Reloading from storage restores both fields
  const reloadedRoot = { dataset: {} };
  const reloaded = createThemeManager({ storage, root: reloadedRoot });
  assert.deepEqual(reloaded.getState(), { theme: 'emerald', highContrast: true });
  assert.equal(reloadedRoot.dataset.boardTheme, 'emerald');
  assert.equal(reloadedRoot.dataset.contrast, 'high');
  assert.ok(BOARD_THEMES.every((name) => typeof name === 'string'));

  storage.setItem(THEME_STORAGE_KEY, '{broken');
  const fallback = createThemeManager({ storage, root: { dataset: {} } });
  assert.deepEqual(fallback.getState(), { theme: 'classic', highContrast: false });
});

test('keyboard navigation picks initial focus and moves accurately across board rotations and rosette', () => {
  const geo = buildGeometry();
  const graph = buildMoveGraph();
  const engine = new Chess3Engine(graph);

  const initialSq = pickInitialFocusSquare(engine, null, (owner) => owner === 0);
  assert.equal(initialSq, engine.findKing(0));
  assert.equal(pickInitialFocusSquare(engine, 12, (owner) => owner === 0), 12);

  // At 0° rotation, ArrowUp from e2 (12) reaches e3 (20), then e4 (28), then crosses rosette
  const e2 = sqId(0, 4, 1);
  const e3 = sqId(0, 4, 2);
  const e4 = sqId(0, 4, 3);
  const up1 = findDirectionalNeighbor(geo.squares, e2, 'ArrowUp', 0);
  const up2 = findDirectionalNeighbor(geo.squares, up1, 'ArrowUp', 0);
  assert.equal(up1, e3);
  assert.equal(up2, e4);
  const acrossRosette = findDirectionalNeighbor(geo.squares, e4, 'ArrowUp', 0);
  assert.notEqual(acrossRosette, e4);
  assert.notEqual(geo.squares[acrossRosette].p, 0);

  // At 120° and 240° rotations, moving in every arrow direction returns a valid square index
  for (const rot of [0, 120, 240]) {
    for (const dir of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
      const target = findDirectionalNeighbor(geo.squares, e4, dir, rot);
      assert.ok(target >= 0 && target < 96, `Invalid target for rot=${rot} dir=${dir}`);
      assert.notEqual(target, e4, `Center square e4 should have neighbor in direction ${dir} at rot=${rot}`);
    }
  }

  // Right from e2 (12) moves to f2 (13) at 0°
  assert.equal(findDirectionalNeighbor(geo.squares, e2, 'ArrowRight', 0), sqId(0, 5, 1));
  assert.equal(findDirectionalNeighbor(geo.squares, e2, 'ArrowLeft', 0), sqId(0, 3, 1));
});

test('a11y announcer emits polite/assertive transitions and describes squares in PL and EN', () => {
  const originalLocale = getLocale();
  try {
    setLocale('pl', { persist: false });
    const politeEl = makeFakeEl();
    const assertiveEl = makeFakeEl();
    const announcer = createA11yAnnouncer({ politeEl, assertiveEl });
    const graph = buildMoveGraph();
    const engine = new Chess3Engine(graph);

    const e2 = sqId(0, 4, 1);
    const e4 = sqId(0, 4, 3);
    const legal = engine.getLegalMoves(e2);
    assert.match(describeSquare(e2, engine, { selectedSq: e2, legalMoves: legal }), /Białe.*Pion.*zaznaczone/);
    assert.match(describeSquare(e4, engine, { selectedSq: e2, legalMoves: legal }), /możliwy ruch/);

    announcer.announceGameState({ engine, paused: false, replayPly: null });
    assert.equal(politeEl.textContent, '');

    engine.makeMove(legal.find((m) => m.to === e4));
    announcer.announceGameState({ engine, paused: false, replayPly: null });
    assert.match(politeEl.textContent, /Białe: e2-e4/);
    assert.match(politeEl.textContent, /Tura: Czarne/);

    engine.resign(1);
    announcer.announceGameState({ engine, paused: false, replayPly: null });
    assert.match(assertiveEl.textContent, /Czarne wyeliminowani/);

    setLocale('en', { persist: false });
    assert.match(describeSquare(e4, engine, {}), /White Pawn/);
    engine.resign(2);
    announcer.announceGameState({ engine, paused: false, replayPly: null });
    assert.match(assertiveEl.textContent, /Winner: White/);
  } finally {
    setLocale(originalLocale, { persist: false });
  }
});

test('PWA manifest, PNG/SVG icons, and Service Worker are valid and use relative paths', () => {
  const root = path.resolve(import.meta.dirname, '..', '..');
  const manifestPath = path.join(root, 'public', 'manifest.webmanifest');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 4);

  for (const icon of manifest.icons) {
    assert.ok(icon.src.startsWith('./'), `Icon path must be relative: ${icon.src}`);
    const iconFile = path.join(root, 'public', icon.src.slice(2));
    assert.ok(fs.existsSync(iconFile), `Missing icon file: ${iconFile}`);
    const buf = fs.readFileSync(iconFile);
    if (icon.type === 'image/png') {
      assert.deepEqual(
        [...buf.subarray(0, 8)],
        [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
        `Invalid PNG signature for ${icon.src}`
      );
    }
  }

  const swSource = fs.readFileSync(path.join(root, 'public', 'sw.js'), 'utf8');
  assert.match(swSource, /__CACHE_SUFFIX__/);
  assert.match(swSource, /__PRECACHE_ASSETS__/);
  assert.match(swSource, /url\.origin !== self\.location\.origin/);
  assert.match(swSource, /request\.method !== 'GET'/);
});
