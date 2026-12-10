import { el, say, t } from './shared.js';

// The top bar's menus (#2353, spec #2350 A5): the Create menu, the information menu and the account menu with its Theme
// sub-menu, each drawn as Trello draws it and anchored under its button, on every page of a person's. Behaviour already
// built is kept: Create goes to the boards home's own board form or its templates, the information menu opens the
// keyboard shortcuts or the templates, and the account menu opens the person's cards, activity and settings. The theme
// is gtmworks's own: the sub-menu saves it on the person through gtmworks (#808, "The Device-First Theme Rule"), and
// the page takes it at once.
const createButton = document.getElementById('tb-create');
const infoButton = document.getElementById('tb-info');
const accountButton = document.getElementById('tb-account');
const shortcuts = document.getElementById('shortcuts');

/** A 16 px line icon of our own, at Trello's places. */
const icon = name => {
  const drawn = document.createElement('span');
  drawn.className = 'menu-icon';
  drawn.setAttribute('aria-hidden', 'true');
  const paths = {
    board: '<rect x="3" y="4" width="4" height="12" rx="1"/><rect x="8" y="4" width="4" height="8" rx="1"/><rect x="13" y="4" width="4" height="10" rx="1"/>',
    template: '<rect x="3" y="3" width="9" height="9" rx="1.5"/><path d="M8 8h9v9H8z"/>',
    keyboard: '<rect x="2.5" y="5" width="15" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5.5 8.5h1M8.5 8.5h1M11.5 8.5h1M14.5 8.5h1M6 11.5h8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
    chevron: '<path d="m8 4 6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>',
    sun: '<circle cx="10" cy="10" r="3.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
    moon: '<path d="M15.5 12.5A6.5 6.5 0 0 1 7.5 4.5a6.5 6.5 0 1 0 8 8Z" fill="currentColor"/>',
    monitor: '<rect x="2.5" y="4" width="15" height="9.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M7 17h6M10 13.5V17" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
    person: '<circle cx="10" cy="7" r="3.25" fill="currentColor"/><path d="M3.8 17c.5-3.1 2.9-5 6.2-5s5.7 1.9 6.2 5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
  };
  drawn.innerHTML = `<svg viewBox="0 0 20 20" width="16" height="16" focusable="false">${paths[name] ?? ''}</svg>`;
  return drawn;
};
const panel = el('section', { class: 'menu-pop', id: 'menu-pop', role: 'dialog', 'aria-modal': 'false', hidden: true });
document.body.append(panel);
/** What is open: its button and its panels, the last drawn; the Theme sub-menu is pushed over the account menu. */
let here = null;

const stackOf = (...words) => el('span', { class: 'menu-stack' }, el('span', { text: words[0] }), words[1] ? el('span', { class: 'menu-sub', text: words[1] }) : null);
const link = (href, name, ...words) => el('a', { class: 'menu-item', href }, name ? icon(name) : null, stackOf(...words));
const separator = () => el('hr', { class: 'menu-sep' });

// One theme save at a time (#2460): the choices stay disabled until it settles, so an older answer cannot undo a
// newer choice. The page takes the choice at once; a save that fails puts back the theme that was saved before it, so
// the page never shows one the person does not have.
let themeSaving = false;
const disableThemeChoices = disabled => { for (const input of panel.querySelectorAll('input[name="menu-theme"]')) input.disabled = disabled; };
const showTheme = (root, theme, scheme) => {
  if (theme === undefined) delete root.dataset.theme; else root.dataset.theme = theme;
  root.style.colorScheme = scheme;
};
/** The account's Theme sub-menu: Trello's three choices, saved on the person through gtmworks. */
async function chooseTheme(value) {
  if (themeSaving) return;
  themeSaving = true;
  const root = document.documentElement;
  const saved = { theme: root.dataset.theme, scheme: root.style.colorScheme };
  showTheme(root, value, value === 'device' ? 'light dark' : value);
  disableThemeChoices(true);
  try {
    const answer = await fetch('/api/theme', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme: value }), credentials: 'same-origin' });
    if (!answer.ok) throw new Error(String(answer.status));
    say(t('settingSaved'));
  } catch {
    showTheme(root, saved.theme, saved.scheme);
    // The Theme sub-menu, when it is open, is drawn again so its checked choice is the saved one.
    if (here?.stack[here.stack.length - 1].kind === 'theme') {
      const focused = panel.contains(document.activeElement);
      themeSaving = false;
      draw();
      if (focused) panel.querySelector('input[name="menu-theme"]:checked')?.focus();
    }
    say(t('saveFailed'));
  } finally { themeSaving = false; disableThemeChoices(false); }
}
const themePanel = () => ({
  kind: 'theme', title: t('theme'), label: t('theme'),
  render: () => {
    const choices = el('div', { class: 'menu-choices' });
    for (const [value, word, name] of [['light', 'themeLight', 'sun'], ['dark', 'themeDark', 'moon'], ['device', 'themeSystem', 'monitor']]) {
      const input = el('input', { type: 'radio', name: 'menu-theme', value, checked: document.documentElement.dataset.theme === value, disabled: themeSaving });
      input.addEventListener('change', () => chooseTheme(value));
      choices.append(el('label', { class: 'menu-choice' }, input, icon(name), el('span', { text: t(word) })));
    }
    return choices;
  },
});
const accountPanel = () => ({
  kind: 'account', title: null, label: t('accountH'),
  render: () => {
    const body = el('div');
    body.append(
      el('p', { class: 'menu-section', text: t('accountH') }),
      el('div', { class: 'menu-person' }, el('span', { class: 'menu-avatar', 'aria-hidden': 'true' }, icon('person')), el('span', { text: t('accountH') })),
      link('cards', '', t('myCards')),
      link('activity', '', t('myActivity')),
      link('settings', '', t('settingsTab')),
      el('button', { type: 'button', class: 'menu-item', onclick: () => push(themePanel()) }, stackOf(t('theme')), el('span', { class: 'menu-end' }, icon('chevron'))),
      separator(),
      el('button', { type: 'button', class: 'menu-item', onclick: () => { closeMenu(false); openShortcuts(); } }, stackOf(t('shortcutsTitle'))));
    return body;
  },
});
const createPanel = () => ({
  kind: 'create', title: null, label: t('createBtn'),
  render: () => el('div', {}, link('./#board-name', 'board', t('createBoard'), t('createBoardSub')), link('./#templates', 'template', t('startTemplate'), t('startTemplateSub'))),
});
const infoPanel = () => ({
  kind: 'info', title: t('information'), label: t('information'),
  render: () => {
    const body = el('div');
    body.append(
      el('button', { type: 'button', class: 'menu-item', onclick: () => { closeMenu(false); openShortcuts(); } }, icon('keyboard'), stackOf(t('shortcutsTitle'))),
      link('./#templates', 'template', t('templates')));
    return body;
  },
});
function openShortcuts() {
  if (!shortcuts) return;
  shortcuts.hidden = false;
  document.getElementById('shortcuts-close')?.focus();
}
function push(next) {
  if (!here) return;
  here.stack.push(next);
  draw(true);
}
function back() {
  if (!here || here.stack.length < 2) return;
  here.stack.pop();
  draw(true);
}
/** Puts the panel under its button as Trello does: its start edge on the button's, 8 px under it, inside the window. */
function place() {
  if (!here) return;
  const at = here.anchor.getBoundingClientRect(), width = panel.offsetWidth;
  let left = document.documentElement.dir === 'rtl' ? at.right - width : at.left;
  left = Math.min(Math.max(4, left), document.documentElement.clientWidth - width - 4);
  let top = at.bottom + 8;
  if (top + panel.offsetHeight > innerHeight - 4) top = Math.max(4, innerHeight - 4 - panel.offsetHeight);
  panel.style.left = `${left}px`;
  panel.style.top = `${top}px`;
}
function draw(moveFocus = false) {
  const top = here.stack[here.stack.length - 1];
  panel.dataset.kind = top.kind;
  panel.setAttribute('aria-label', top.label);
  const head = el('div', { class: 'menu-head' },
    here.stack.length > 1 ? el('button', { type: 'button', class: 'menu-back', 'aria-label': t('back'), onclick: back }, el('span', { class: 'menu-chevron-back', 'aria-hidden': 'true' })) : el('span'),
    el('h2', { text: top.title ?? '' }),
    el('button', { type: 'button', class: 'menu-close', 'aria-label': t('close'), text: '×', onclick: () => closeMenu() }));
  panel.replaceChildren(head, el('div', { class: 'menu-body' }, top.render()));
  place();
  if (moveFocus) (panel.querySelector('.menu-back, .menu-item') ?? panel).focus();
}
function openMenu(anchor, next) {
  if (here?.anchor === anchor) { closeMenu(); return; }
  closeMenu(false);
  here = { anchor, stack: [next] };
  panel.hidden = false;
  anchor.setAttribute('aria-expanded', 'true');
  draw(true);
}
function closeMenu(focus = true) {
  if (!here) return;
  const { anchor } = here;
  here = null;
  panel.hidden = true;
  anchor.setAttribute('aria-expanded', 'false');
  if (focus) anchor.focus();
}
const buttonFor = {
  create: [createButton, createPanel],
  info: [infoButton, infoPanel],
  account: [accountButton, accountPanel],
};
for (const [name, [anchor, make]] of Object.entries(buttonFor)) {
  if (!anchor) continue;
  anchor.setAttribute('aria-controls', 'menu-pop');
  anchor.addEventListener('click', event => { event.preventDefault(); openMenu(anchor, make()); });
  anchor.dataset.menu = name;
}
document.addEventListener('pointerdown', event => {
  if (here && !panel.contains(event.target) && event.target !== here.anchor && !here.anchor.contains(event.target)) closeMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && here) { event.preventDefault(); closeMenu(); }
});
addEventListener('resize', () => { if (here) place(); });
