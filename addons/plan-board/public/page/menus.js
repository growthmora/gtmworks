import { createAiPanel, mayAskBoard } from './create-ai.js';
import { el, say, t, toggleShortcuts } from './shared.js';

// The top bar's menus (#2353, spec #2350 A5): the Create menu, the information menu and the account menu with its Theme
// sub-menu, each drawn as Trello draws it and anchored under its button, on every page of a person's. Behaviour already
// built is kept: Create goes to the boards home's own board form or its templates, the information menu opens the
// keyboard shortcuts or the templates, and the account menu opens the person's cards, activity and settings. The theme
// is gtmworks's own: the sub-menu saves it on the person through gtmworks (#808, "The Device-First Theme Rule"), and
// the page takes it at once. The header's states that had nothing behind them (#2451) are drawn here too: Create board
// with AI (page/create-ai.js), What's new from gtmworks's own entries, the apps switcher, the information menu's tips
// and its Help, Privacy and More pages, and the account menu's Switch accounts, Manage account, Profile and visibility,
// Help and Log out. Create Workspace is not offered: gtmworks makes a Company from its install, not from a web page.
const appsButton = document.getElementById('tb-apps');
const newsButton = document.getElementById('tb-news');
const createButton = document.getElementById('tb-create');
const infoButton = document.getElementById('tb-info');
const accountButton = document.getElementById('tb-account');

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
    sparkle: '<path d="M10 2.5 11.6 8.4 17.5 10l-5.9 1.6L10 17.5l-1.6-5.9L2.5 10l5.9-1.6Z" fill="currentColor"/>',
    grid: '<path d="M3 3h4v4H3zM8 3h4v4H8zM13 3h4v4h-4zM3 8h4v4H3zM8 8h4v4H8zM13 8h4v4h-4zM3 13h4v4H3zM8 13h4v4H8zM13 13h4v4h-4z" fill="currentColor"/>',
    bolt: '<path d="M11 2.5 4.5 11H10l-1 6.5L15.5 9H10Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
    plug: '<path d="M7 2.5v4M13 2.5v4M5 6.5h10v3a5 5 0 0 1-10 0Zm5 8v3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
    check: '<path d="m4.5 10.5 3.5 3.5 7.5-8" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>',
    external: '<path d="M11.5 3.5h5v5M16.5 3.5 9.5 10.5M14.5 12v3.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1H8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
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
/** A page of gtmworks's own, outside the Plan board's frame, opened in the whole window. */
const topLink = (href, name, word, end = null) => el('a', { class: 'menu-item', href, target: '_top' }, name ? icon(name) : null, stackOf(word), end ? el('span', { class: 'menu-end' }, icon(end)) : null);
const role = document.body.dataset.role ?? '';
const onBoard = () => Boolean(document.getElementById('board'));
/** A button of the board's head pressed, the menu closed first: Automation's or Power-Ups'. */
const press = id => () => { closeMenu(false); document.getElementById(id)?.click(); };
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
    const name = el('span', { class: 'menu-person-name', id: 'menu-person-name', dir: 'auto', text: profile?.name || t('accountH') });
    const handle = el('span', { class: 'menu-sub', id: 'menu-person-handle', dir: 'ltr', text: profile?.username ? `@${profile.username}` : '', hidden: !profile?.username });
    readProfile();
    // The person's settings are gtmworks's (#3420): Your profile and Your account, in the whole window. A Guest has no
    // Settings of gtmworks's (they see the boards they are on and nothing else), so neither is offered them.
    const settings = role === 'guest' ? [] : [topLink(settingsAt('profile'), '', t('yourProfile')), topLink(settingsAt('account'), '', t('yourAccount'))];
    body.append(
      el('p', { class: 'menu-section', text: t('accountH') }),
      el('div', { class: 'menu-person' }, el('span', { class: 'menu-avatar', id: 'menu-person-face', 'aria-hidden': 'true' }, profile?.photo ? photoOf(profile) : icon('person')), el('span', { class: 'menu-stack' }, name, handle)),
      ...settings,
      separator(),
      el('p', { class: 'menu-section', text: t('appPlanBoard') }),
      link('cards', '', t('myCards')),
      link('activity', '', t('myActivity')),
      el('button', { type: 'button', class: 'menu-item', onclick: () => push(themePanel()) }, stackOf(t('theme')), el('span', { class: 'menu-end' }, icon('chevron'))),
      separator(),
      el('button', { type: 'button', class: 'menu-item', onclick: () => { closeMenu(false); openShortcuts(); } }, stackOf(t('shortcutsTitle'))),
      separator(),
      el('button', { type: 'button', class: 'menu-item', id: 'menu-log-out', onclick: logOut }, stackOf(t('logOut'))));
    return body;
  },
});
/** A section of gtmworks's Settings (#3420): the Company's, beside the Plan board's address. */
const settingsAt = section => new URL(`../../settings?section=${section}`, document.baseURI).href;
/** The person's photo (#3420), as gtmworks serves it to whoever may see them; the initial's place when it is not there. */
const photoOf = person => el('img', { class: 'menu-photo', src: `/api/profile/photo/${encodeURIComponent(person.id)}`, alt: '', width: 32, height: 32,
  onerror: event => event.currentTarget.replaceWith(icon('person')) });
/** The person's own name, username and whether they have a photo, read once for the account menu (routes/home.mjs). */
let profile = null, profileAsked = false;
function readProfile() {
  if (profileAsked) return;
  profileAsked = true;
  fetch(new URL('api/me/profile', document.baseURI), { credentials: 'same-origin' }).then(answer => answer.ok ? answer.json() : null).then(read => {
    if (!read) return;
    profile = read;
    const name = document.getElementById('menu-person-name'), handle = document.getElementById('menu-person-handle');
    if (name && read.name) name.textContent = read.name;
    if (handle && read.username) { handle.textContent = `@${read.username}`; handle.hidden = false; }
    if (read.photo) document.getElementById('menu-person-face')?.replaceChildren(photoOf(read));
  }).catch(() => {});
}
/** Log out: this browser's session ended through gtmworks (#2583's route), then gtmworks's sign-in in the whole window. */
async function logOut() {
  const button = document.getElementById('menu-log-out');
  if (button) button.disabled = true;
  try {
    const answer = await fetch('/api/account/sign-out', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ all: false }) });
    if (!answer.ok) throw new Error(String(answer.status));
    (window.top ?? window).location.assign('/sign-in');
  } catch {
    if (button) button.disabled = false;
    say(t('logOutFailed'));
  }
}
const createPanel = () => ({
  kind: 'create', title: null, label: t('createBtn'),
  render: () => el('div', {},
    mayAskBoard() ? el('button', { type: 'button', class: 'menu-item', id: 'menu-create-ai', onclick: () => push(aiPanel()) }, icon('sparkle'), stackOf(t('createBoardAI'), t('createBoardAISub'))) : null,
    link('./#board-name', 'board', t('createBoard'), t('createBoardSub')), link('./templates', 'template', t('startTemplate'), t('startTemplateSub'))),
});
const aiPanel = () => {
  const made = createAiPanel({
    redraw: () => { if (here?.stack.at(-1) === made) { const focused = document.activeElement?.id; draw(); if (focused) document.getElementById(focused)?.focus(); } },
    isOpen: () => here?.stack.at(-1) === made,
    close: () => closeMenu(false),
  });
  return made;
};
/** The information menu's tips (the reference's three), one at a time; Get a new tip shows the next. */
const tips = ['tip1', 'tip2', 'tip3'];
let tip = 0;
const infoPanel = () => ({
  kind: 'info', title: t('information'), label: t('information'),
  render: () => {
    const body = el('div');
    const said = el('p', { class: 'menu-tip-text', id: 'menu-tip', 'aria-live': 'polite', text: t(tips[tip]) });
    body.append(
      el('div', { class: 'menu-tip' }, el('img', { class: 'menu-tip-art', src: new URL(`stickers/${['bulb', 'star', 'sparkle'][tip]}.svg`, document.baseURI).href, alt: '', width: 48, height: 48 }), said),
      el('button', { type: 'button', class: 'menu-link-button', id: 'menu-new-tip', onclick: () => { tip = (tip + 1) % tips.length; draw(); document.getElementById('menu-new-tip')?.focus(); } }, t('newTip')),
      separator(),
      el('button', { type: 'button', class: 'menu-item', onclick: () => { closeMenu(false); openShortcuts(); } }, icon('keyboard'), stackOf(t('shortcutsTitle'))),
      link('./templates', 'template', t('templates')),
      el('div', { class: 'menu-footer-links' }, el('a', { href: '/support', target: '_top', id: 'menu-more', text: t('moreLink') })));
    return body;
  },
});
/** What's new: gtmworks's own entries (lib/whats-new.mjs, through its route), newest first, in the person's language. */
let news = null;
const newsPanel = () => ({
  kind: 'news', title: t('whatsNew'), label: t('whatsNew'),
  open: () => {
    // Read once it succeeded; a failed read is tried again the next time the menu opens.
    if (news && news !== 'failed') return;
    news = null;
    fetch('/api/whats-new', { credentials: 'same-origin' }).then(answer => answer.ok ? answer.json() : Promise.reject(new Error(String(answer.status))))
      .then(read => { news = read.entries ?? []; }).catch(() => { news = 'failed'; }).finally(() => { if (here?.stack.at(-1).kind === 'news') draw(); });
  },
  render: () => {
    if (news === null) return el('p', { class: 'menu-sub menu-pad', role: 'status', text: t('aiLoading') });
    if (news === 'failed') return el('p', { class: 'menu-pad', role: 'alert', id: 'news-failed', text: t('whatsNewFailed') });
    if (!news.length) return el('p', { class: 'menu-sub menu-pad', id: 'news-empty', text: t('whatsNewEmpty') });
    const lang = document.documentElement.lang === 'ar' ? 'ar' : 'en';
    // An entry's date is a calendar day: said as that day wherever the person is.
    const when = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en', { dateStyle: 'medium', timeZone: 'UTC' });
    const newest = [...news].sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.issue - a.issue);
    return el('ul', { class: 'menu-news', id: 'news-list' }, ...newest.map(entry => {
      const said = entry[lang] ?? entry.en;
      return el('li', { class: 'menu-news-entry', 'data-issue': String(entry.issue) },
        el('p', { class: 'menu-news-title', dir: 'auto', text: said.title }),
        el('p', { class: 'menu-sub', dir: 'auto', text: said.body }),
        el('time', { class: 'menu-sub', datetime: entry.date, text: when.format(new Date(`${entry.date}T12:00:00Z`)) }));
    }));
  },
});
/** The apps switcher: the Plan board (here), its boards and the Company's views, a board's Automation and Power-Ups, the account, and gtmworks. */
const appsPanel = () => ({
  kind: 'apps', title: t('switchToH'), label: t('switchToH'),
  render: () => el('div', {},
    el('p', { class: 'menu-section', text: t('appGtmworks') }),
    el('button', { type: 'button', class: 'menu-item', id: 'apps-here', 'aria-current': 'page', onclick: () => closeMenu() }, icon('board'), stackOf(t('appPlanBoard')),
      el('span', { class: 'menu-end' }, el('span', { class: 'menu-sub', text: t('youAreHere') }), icon('check'))),
    link('./', 'grid', t('appBoards')),
    ['guest', 'visitor'].includes(role) ? null : link('views', 'template', t('appWorkspace')),
    onBoard() && document.getElementById('automation-button') ? el('button', { type: 'button', class: 'menu-item', id: 'apps-automation', onclick: press('automation-button') }, icon('bolt'), stackOf(t('appAutomation'))) : null,
    onBoard() && document.getElementById('power-ups-button') ? el('button', { type: 'button', class: 'menu-item', id: 'apps-power-ups', onclick: press('power-ups-button') }, icon('plug'), stackOf(t('appPowerUps'))) : null,
    role === 'guest' ? null : topLink(settingsAt('account'), 'person', t('appAccount')),
    topLink(new URL('../../', document.baseURI).href, 'external', t('appGtmworks'))),
});
const openShortcuts = () => toggleShortcuts(true);
function push(next) {
  if (!here) return;
  here.stack.push(next);
  draw(true);
  next.open?.();
}
function back() {
  if (!here || here.stack.length < 2) return;
  here.stack.pop();
  draw(true);
}
/**
 * Puts the panel under its button as Trello does: its start edge on the button's, 8 px under it, inside the window. A
 * panel taller than the room under its button scrolls its body there, never rising over the top bar's other buttons.
 */
function place() {
  if (!here) return;
  const at = here.anchor.getBoundingClientRect(), width = panel.offsetWidth;
  let left = document.documentElement.dir === 'rtl' ? at.right - width : at.left;
  left = Math.min(Math.max(4, left), document.documentElement.clientWidth - width - 4);
  const top = at.bottom + 8;
  panel.style.maxHeight = `${Math.max(0, innerHeight - top - 8)}px`;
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
  next.open?.();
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
  apps: [appsButton, appsPanel],
  news: [newsButton, newsPanel],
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
