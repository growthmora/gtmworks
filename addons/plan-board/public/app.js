import { saveSettings, shortcutsOn, showShortcuts, toggleShortcuts } from './page/shared.js';

// The Plan board's page script (#1366): its keyboard shortcut, on every page of the Add-on.
//
// This file is the page's entry, a native ES module (#1701), on every page of the Add-on: the keyboard shortcuts. A
// board's page reads the board's own modules first (page/start.js, ahead of this one in the page), each area of the
// page in its own file under page/. addons/plan-board/README.md says which area lives where; a change of one area edits
// its file alone.

// ---------- inside gtmworks's Work page (#3702) ----------
// Its frame is named `gw-plan` (app/c/[slug]/plan/[[...path]]/plan-frame.tsx); the page's head marks it so before it is
// drawn (pages.mjs page), and a board's head, the Work page's one head row there, shows its Plan and Kanban tabs.
if (window.name === 'gw-plan') {
  // ⌘K (Ctrl K) inside the page opens gtmworks's one search box, which finds boards and cards too (#3701), as it does
  // anywhere else in gtmworks: the frame hears it (plan-frame.tsx).
  addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && (event.code === 'KeyK' || event.key.toLowerCase() === 'k')) { event.preventDefault(); openGtmworksSearch(); }
  });
}
/** gtmworks's search box, from inside its Work page (#3702). */
function openGtmworksSearch() {
  try { parent.dispatchEvent(new parent.CustomEvent('planboard:search')); } catch { /* not gtmworks's frame */ }
}

// ---------- a choice made in gtmworks's Settings while the page is open (#3462) ----------
// Settings › Your account saves the person's colour-blind mode and keyboard shortcuts beside the open page, and the
// frame passes what it saved on to this window (plan-frame.tsx). The page takes them at once, as a reload would: its
// colour-blind class on the page's main part (a board, a person's own page, Company views), and its shortcuts.
addEventListener('planboard:settings', event => {
  const chosen = event.detail ?? {};
  if (typeof chosen.colourBlind === 'boolean') {
    for (const main of document.querySelectorAll('main#board, main#mine, main#company-views')) main.classList.toggle('colour-blind', chosen.colourBlind);
    for (const box of document.querySelectorAll('[data-setting="colour-blind"]')) box.checked = chosen.colourBlind;
  }
  if (typeof chosen.shortcuts === 'boolean') showShortcuts(chosen.shortcuts);
  // The person's Reduce motion and Show suggested actions (#3704), kept on their own row by gtmworks and passed here at every
  // load and whenever Settings changes them: on <html>, where public/reduce-motion.css drops the animations while
  // data-reduce-motion is set, and where a page hides what it suggests while data-suggestions is "off".
  if (typeof chosen.reduceMotion === 'boolean') {
    if (chosen.reduceMotion) document.documentElement.dataset.reduceMotion = 'on'; else delete document.documentElement.dataset.reduceMotion;
  }
  if (typeof chosen.suggestions === 'boolean') {
    if (chosen.suggestions) delete document.documentElement.dataset.suggestions; else document.documentElement.dataset.suggestions = 'off';
  }
});

// ---------- keyboard shortcuts ----------
// The list is Trello's dialog (#2362): a blanket over the page, the shortcuts at its head, a press outside or Escape
// closes it, and the keyboard goes back where it was.
const shortcuts = document.getElementById('shortcuts');
const blanket = document.getElementById('shortcut-blanket');
const toggle = toggleShortcuts;
document.getElementById('shortcuts-close').addEventListener('click', () => toggle(false));
blanket?.addEventListener('click', () => toggle(false));
// The account Settings page's button opens the list (#2362); the top bar's information menu does too (#2353, menus.js).
for (const button of document.querySelectorAll('[data-open-shortcuts]')) button.addEventListener('click', () => toggle(true));
// Tab stays in the dialog while it is open, as Trello's does.
shortcuts.addEventListener('keydown', event => {
  if (event.key !== 'Tab') return;
  const stops = [...shortcuts.querySelectorAll('button, input')].filter(stop => !stop.disabled && stop.getClientRects().length);
  if (!stops.length) return;
  const first = stops[0], last = stops[stops.length - 1];
  if (event.shiftKey ? event.target === first : event.target === last) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
});
// The shortcuts page's "Shortcuts enabled" box (#1841): it reads the person's setting, and a press saves it for them
// alone, on every board. It is applied once saved, so a refusal leaves the page on the setting the person still has.
const enabled = document.getElementById('shortcuts-enabled');
if (enabled) enabled.addEventListener('change', () => {
  const value = enabled.checked;
  saveSettings({ shortcuts: value }).then(saved => showShortcuts(saved ? value : shortcutsOn()));
});
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  // Escape closes the list from its own switch too; the input guard below is for the keys that write (#2362).
  if (event.key === 'Escape' && !shortcuts.hidden) { event.preventDefault(); toggle(false); return; }
  if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) return;
  // ? opens the list with shortcuts off too, where the person turns them back on.
  if (event.key === '?') { event.preventDefault(); toggle(shortcuts.hidden); }
});
