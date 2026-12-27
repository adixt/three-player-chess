export function bindReplayShortcuts({ isBlocked, onStep, onStart, onEnd, onEscape }) {
  function onKeyDown(event) {
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable) return;
    if (event.target?.id === 'boardSvg' || event.target?.closest?.('#boardSvg')) return;
    if (isBlocked()) return;

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      onStep(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      onStep(1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      onStart();
    } else if (event.key === 'End') {
      event.preventDefault();
      onEnd();
    } else if (event.key === 'Escape') {
      onEscape?.();
    }
  }

  document.addEventListener('keydown', onKeyDown);
  return () => document.removeEventListener('keydown', onKeyDown);
}
