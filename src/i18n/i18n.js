import { DICTIONARIES, EN_PUZZLE_CATEGORIES, EN_PUZZLES } from './dictionaries.js';
import { PUZZLE_CATEGORIES } from '../game/puzzles.js';

export const LOCALE_STORAGE_KEY = 'chess3_lang_v1';
export const SUPPORTED_LOCALES = Object.freeze(['pl', 'en']);

let currentLocale = 'pl';

function normalizeLocaleTag(tag) {
  if (typeof tag !== 'string') return null;
  const lower = tag.trim().toLowerCase();
  if (lower.startsWith('pl')) return 'pl';
  if (lower.startsWith('en')) return 'en';
  return null;
}

export function detectBrowserLocale(navigatorObj = globalThis.navigator) {
  const candidates = [];
  if (Array.isArray(navigatorObj?.languages)) {
    candidates.push(...navigatorObj.languages);
  }
  if (typeof navigatorObj?.language === 'string') {
    candidates.push(navigatorObj.language);
  }
  for (const raw of candidates) {
    const matched = normalizeLocaleTag(raw);
    if (matched) return matched;
  }
  return 'pl';
}

export function getLocale() {
  return currentLocale;
}

export function setLocale(locale, { persist = true, storage = globalThis.localStorage } = {}) {
  const next = locale === 'en' ? 'en' : 'pl';
  currentLocale = next;
  if (persist) {
    try {
      storage?.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Ignoruj błędy dostępu do localStorage
    }
  }
  return next;
}

export function initLocale({ storage = globalThis.localStorage, navigatorObj = globalThis.navigator } = {}) {
  try {
    const saved = storage?.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'pl' || saved === 'en') {
      currentLocale = saved;
      return currentLocale;
    }
  } catch {
    // Ignoruj błędy dostępu do localStorage
  }
  currentLocale = detectBrowserLocale(navigatorObj);
  return currentLocale;
}

export function t(key, params = {}) {
  const activeDict = currentLocale === 'en' ? DICTIONARIES.en : DICTIONARIES.pl;
  let template = Object.hasOwn(activeDict, key)
    ? activeDict[key]
    : Object.hasOwn(DICTIONARIES.pl, key)
      ? DICTIONARIES.pl[key]
      : key;
  if (params && typeof params === 'object') {
    template = template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) => (
      Object.hasOwn(params, name) ? String(params[name]) : match
    ));
  }
  return template;
}

export function playerName(owner) {
  if (owner === 0) return t('player.0.name');
  if (owner === 1) return t('player.1.name');
  if (owner === 2) return t('player.2.name');
  return String(owner ?? '');
}

export function playerShort(owner) {
  if (owner === 0) return t('player.0.short');
  if (owner === 1) return t('player.1.short');
  if (owner === 2) return t('player.2.short');
  return String(owner ?? '');
}

export function pieceName(type) {
  if (type === 'K') return t('piece.K');
  if (type === 'Q') return t('piece.Q');
  if (type === 'R') return t('piece.R');
  if (type === 'B') return t('piece.B');
  if (type === 'N') return t('piece.N');
  if (type === 'P') return t('piece.P');
  return String(type ?? '');
}

export function drawLabel(reason) {
  if (reason === 'stalemate') return t('draw.stalemate');
  if (reason === 'insufficient') return t('draw.insufficient');
  if (reason === 'fifty-move') return t('draw.fifty-move');
  if (reason === 'repetition') return t('draw.repetition');
  if (reason === 'agreement') return t('draw.agreement');
  return String(reason ?? '');
}

export function variantLabel(variant) {
  if (variant === 'dead-obstacles') return t('variant.dead-obstacles');
  if (variant === 'sudden-death') return t('variant.sudden-death');
  if (variant === 'capture-king') return t('variant.capture-king');
  return t('variant.classic');
}

export function aiLevelLabel(level) {
  const num = Number(level);
  if (num >= 1 && num <= 8) return t(`ai.level.${num}`);
  return t('ai.level.4');
}

export function puzzleCategoryLabel(category) {
  if (currentLocale === 'en' && Object.hasOwn(EN_PUZZLE_CATEGORIES, category)) {
    return EN_PUZZLE_CATEGORIES[category];
  }
  return Object.hasOwn(PUZZLE_CATEGORIES, category) ? PUZZLE_CATEGORIES[category] : String(category ?? '');
}

export function puzzleText(puzzle) {
  if (!puzzle) return { title: '', prompt: '', hint: '', successMessage: '' };
  if (currentLocale === 'en' && Object.hasOwn(EN_PUZZLES, puzzle.id)) {
    return EN_PUZZLES[puzzle.id];
  }
  return {
    title: puzzle.title,
    prompt: puzzle.prompt,
    hint: puzzle.hint,
    successMessage: puzzle.successMessage,
  };
}

export function formatMoveCount(n) {
  const count = Number(n) || 0;
  if (currentLocale === 'en') {
    return `${count} ${count === 1 ? 'move' : 'moves'}`;
  }
  return `${count} ruchów`;
}

export function formatGameCount(n) {
  const count = Number(n) || 0;
  if (currentLocale === 'en') {
    return `${count} ${count === 1 ? 'game' : 'games'}`;
  }
  return `${count} ${count === 1 ? 'partia' : count < 5 && count > 1 ? 'partie' : 'partii'}`;
}

export function formatSeriesGameCount(n) {
  const count = Number(n) || 0;
  if (currentLocale === 'en') {
    return `${count} ${count === 1 ? 'game' : 'games'}`;
  }
  return `${count} ${count === 1 ? 'partia' : 'partii'}`;
}

export function formatPeerCount(n) {
  const count = Number(n) || 0;
  if (currentLocale === 'en') {
    return `${count} ${count === 1 ? 'player' : 'players'}`;
  }
  return count === 1 ? '1 osoba' : count < 5 ? `${count} osoby` : `${count} osób`;
}

export function formatHistoryNotation(notation) {
  if (typeof notation !== 'string') return '';
  if (currentLocale !== 'en') return notation;
  if (notation.startsWith('czas (eliminacja)')) {
    return t('history.timeout') + notation.slice('czas (eliminacja)'.length);
  }
  if (notation.startsWith('poddanie')) {
    return t('history.resign') + notation.slice('poddanie'.length);
  }
  if (notation.startsWith('remis (porozumienie)')) {
    return t('history.drawAgreement') + notation.slice('remis (porozumienie)'.length);
  }
  return notation;
}

export function applyDomTranslations(root = globalThis.document) {
  if (!root) return;
  if (root.documentElement) {
    root.documentElement.lang = currentLocale;
  }
  if (typeof root.title === 'string') {
    root.title = t('app.pageTitle');
  }
  root.querySelectorAll?.('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll?.('[data-i18n-title]').forEach((el) => {
    el.setAttribute('title', t(el.dataset.i18nTitle));
  });
  root.querySelectorAll?.('[data-i18n-placeholder]').forEach((el) => {
    el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder));
  });
  root.querySelectorAll?.('[data-i18n-aria-label]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAriaLabel));
  });
  root.querySelectorAll?.('[data-i18n-roledescription]').forEach((el) => {
    el.setAttribute('aria-roledescription', t(el.dataset.i18nRoledescription));
  });
  root.querySelectorAll?.('[data-quick-key]').forEach((el) => {
    const label = t(el.dataset.quickKey);
    el.textContent = label;
    el.dataset.quick = label;
  });
}
