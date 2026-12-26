export function createMobileTabs({ nav, sidebar, defaultTab = 'players' }) {
  const buttons = [...nav.querySelectorAll('[data-tab]')];
  let activeTab = defaultTab;

  function setTab(tab) {
    activeTab = tab;
    sidebar.dataset.activeTab = tab;
    for (const btn of buttons) {
      const selected = btn.dataset.tab === tab;
      btn.classList.toggle('active', selected);
      btn.setAttribute('aria-selected', String(selected));
    }
  }

  for (const btn of buttons) {
    btn.addEventListener('click', () => setTab(btn.dataset.tab));
  }

  setTab(defaultTab);
  return { setTab, getTab: () => activeTab };
}
