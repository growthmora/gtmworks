// The Plan board's page script (#1366): its live socket, behind gtmworks's gate like every request of the Add-on, and its
// one keyboard shortcut. A socket the gate closes stays closed: it is never opened again by this page.
(() => {
  const live = document.getElementById('live');
  if (live) {
    const url = new URL('live', document.baseURI);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(url.href);
    const show = state => { live.dataset.live = state; live.textContent = live.dataset[state] ?? ''; };
    socket.addEventListener('message', () => show('open'));
    socket.addEventListener('close', () => show('closed'));
  }
  const shortcuts = document.getElementById('shortcuts');
  const toggle = open => { shortcuts.hidden = !open; if (open) document.getElementById('shortcuts-close').focus(); };
  document.getElementById('shortcuts-close').addEventListener('click', () => toggle(false));
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) return;
    if (event.key === '?') { event.preventDefault(); toggle(shortcuts.hidden); }
    else if (event.key === 'Escape' && !shortcuts.hidden) { event.preventDefault(); toggle(false); }
  });
})();
