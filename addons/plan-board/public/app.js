import { saveSettings, shortcutsOn, showShortcuts } from './page/shared.js';

// The Plan board's page script (#1366): its keyboard shortcut, on every page of the Add-on.
//
// This file is the page's entry, a native ES module (#1701), on every page of the Add-on: the keyboard shortcuts. A
// board's page reads the board's own modules first (page/start.js, ahead of this one in the page), each area of the
// page in its own file under page/. addons/plan-board/README.md says which area lives where; a change of one area edits
// its file alone.

// ---------- keyboard shortcuts ----------
const shortcuts = document.getElementById('shortcuts');
const toggle = open => { shortcuts.hidden = !open; if (open) document.getElementById('shortcuts-close').focus(); };
document.getElementById('shortcuts-close').addEventListener('click', () => toggle(false));
// The app bar's information opens the shortcuts list (#2351), the help gtmworks already has.
document.getElementById('tb-info')?.addEventListener('click', () => toggle(shortcuts.hidden));
// The shortcuts page's "Shortcuts enabled" box (#1841): it reads the person's setting, and a press saves it for them
// alone, on every board. It is applied once saved, so a refusal leaves the page on the setting the person still has.
const enabled = document.getElementById('shortcuts-enabled');
if (enabled) enabled.addEventListener('change', () => {
  const value = enabled.checked;
  saveSettings({ shortcuts: value }).then(saved => showShortcuts(saved ? value : shortcutsOn()));
});
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) return;
  // ? opens the list with shortcuts off too, where the person turns them back on.
  if (event.key === '?') { event.preventDefault(); toggle(shortcuts.hidden); }
  else if (event.key === 'Escape' && !shortcuts.hidden) { event.preventDefault(); toggle(false); }
});
