import { createAiPanel, mayAskBoard } from './create-ai.js';
import { readOrder } from './read-order.js';
import { makesBoards, openCreateBoard, toggleCreateBoard } from './create-board.js';
import { el, inWork, notice, t, toggleShortcuts } from './shared.js';

// The top bar's menus (#2353, spec #2350 A5): the Create menu, the information menu and the account menu, each drawn as
// Trello draws it and anchored under its button, on every page of a person's. Behaviour already built is kept: Create
// opens the Create board form over the page (create-board.js) or goes to the templates, the information menu opens the keyboard shortcuts or the
// templates, and the account menu opens the person's cards, activity and settings. There is no Theme sub-menu: the
// Plan board is dark, as gtmworks is (ADR 0070). The header's states that had nothing behind them (#2451) are drawn here too: Create board
// with AI (page/create-ai.js), What's new from gtmworks's own entries, the apps switcher, the information menu's tips
// and its Help, Privacy and More pages, and the account menu's Switch accounts, Manage account, Profile and visibility,
// Help and Log out. Create Workspace is not offered: gtmworks makes a Company from its install, not from a web page.
const appsButton = document.getElementById('tb-apps');
// Inside gtmworks's Work page (its frame is named `gw-plan`, app/c/[slug]/plan/[[...path]]/plan-frame.tsx), gtmworks's rail
// covers every place the apps switcher offers (#3701): Work's Plan tab is the Plan board and its boards, the boards home
// its Views, a board's menu its Automation and Power-Ups, You › Your account the account, and the rail gtmworks itself.
// The switcher stays where the page is alone (a Guest's, a public board's), with no rail around it.
if (window.name === 'gw-plan' && appsButton) appsButton.hidden = true;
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
    sparkle: '<path d="M8 3.5 9.7 9.3 15.5 11l-5.8 1.7L8 18.5l-1.7-5.8L.5 11l5.8-1.7Zm8-2.5.9 2.6 2.6.9-2.6.9L16 8l-.9-2.6-2.6-.9 2.6-.9Z" fill="currentColor"/>',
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
/** What is open: its button and its panels, the last drawn; a sub-menu is pushed over the menu it opens from. */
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
    notice(t('logOutFailed'));
  }
}
const createPanel = () => ({
  kind: 'create', title: t('createBtn'), label: t('createBtn'),
  render: () => el('div', {},
    mayAskBoard() ? el('button', { type: 'button', class: 'menu-item', id: 'menu-create-ai', onclick: () => push(aiPanel()) }, icon('sparkle'), stackOf(t('createBoardAI'))) : null,
    // The form opens over the page the person is on (#4547), and gives the focus back to the menu's button.
    makesBoards ? el('button', { type: 'button', class: 'menu-item', id: 'menu-create-board', 'aria-haspopup': 'dialog', onclick: () => { const { anchor } = here; closeMenu(); openCreateBoard(anchor); } },
      icon('board'), stackOf(t('createBoard'))) : null,
    link('./templates', 'template', t('startTemplate'))),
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
      el('div', { class: 'menu-tip needs-keys' }, el('img', { class: 'menu-tip-art', src: new URL(`stickers/${['bulb', 'star', 'sparkle'][tip]}.svg`, document.baseURI).href, alt: '', width: 48, height: 48 }), said),
      el('button', { type: 'button', class: 'menu-link-button needs-keys', id: 'menu-new-tip', onclick: () => { tip = (tip + 1) % tips.length; draw(); document.getElementById('menu-new-tip')?.focus(); } }, t('newTip')),
      el('hr', { class: 'menu-sep needs-keys' }),
      el('button', { type: 'button', class: 'menu-item', onclick: () => { closeMenu(false); openShortcuts(); } }, icon('keyboard'), stackOf(t('shortcutsTitle'))),
      link('./templates', 'template', t('templates')),
      el('div', { class: 'menu-footer-links' }, el('a', { href: role === 'guest' ? '/support' : settingsAt('about'), target: '_top', id: 'menu-more', text: t('moreLink') })));
    return body;
  },
});
/** What's new: gtmworks's own entries (lib/whats-new.mjs, through its route), newest first. */
let news = null;
const newsReads = readOrder();
const newsPanel = () => ({
  kind: 'news', title: t('whatsNew'), label: t('whatsNew'),
  open: () => {
    // Read once it succeeded; a failed read is tried again the next time the menu opens.
    if (news && news !== 'failed') return;
    news = null;
    const land = read => { news = read; if (here?.stack.at(-1).kind === 'news') draw(); };
    newsReads.ask(() => fetch('/api/whats-new', { credentials: 'same-origin' }).then(answer => answer.ok ? answer.json() : Promise.reject(new Error(String(answer.status)))),
      read => land(read.entries ?? []), () => land('failed'));
  },
  render: () => {
    if (news === null) return el('p', { class: 'menu-sub menu-pad', role: 'status', text: t('aiLoading') });
    if (news === 'failed') return el('p', { class: 'menu-pad', role: 'alert', id: 'news-failed', text: t('whatsNewFailed') });
    if (!news.length) return el('p', { class: 'menu-sub menu-pad', id: 'news-empty', text: t('whatsNewEmpty') });
    // An entry's date is a calendar day: said as that day wherever the person is.
    const when = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
    const newest = [...news].sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.issue - a.issue);
    return el('ul', { class: 'menu-news', id: 'news-list' }, ...newest.map(entry => {
      const said = entry.en;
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
  let left = at.left;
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
// Inside gtmworks's Work page the Add-on's own top bar is not drawn (#3702, #3704): the page's one head row, a board's or
// any other page's (pages.mjs page), ends with what the top bar holds that gtmworks's frame does not: Create and
// the information menu. On the boards home Create is the layout's two buttons instead, Create a board with AI and Create
// board (design-reference-layout: Home), the second opening the Create board form (create-board.js).
if (inWork) {
  const boardHead = document.querySelector('.board-head'), row = boardHead ?? document.getElementById('work-head-acts');
  const createsHere = !boardHead && document.getElementById('create-board-button');
  const ai = createsHere && mayAskBoard() ? el('button', { type: 'button', class: 'wh-btn', id: 'head-create-ai', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'menu-pop' },
    icon('sparkle'), el('span', { text: t('createBoardAI') })) : null;
  ai?.addEventListener('click', () => openMenu(ai, aiPanel()));
  const board = createsHere ? el('button', { type: 'button', class: 'wh-btn wh-primary', id: 'head-create-board', 'aria-haspopup': 'dialog', 'aria-controls': 'create-board' },
    el('span', { class: 'wh-plus', 'aria-hidden': 'true', text: '+' }), el('span', { text: t('createBoard') })) : null;
  board?.addEventListener('click', () => toggleCreateBoard(board));
  row?.append(...(createsHere ? [ai, board] : [createButton]).filter(Boolean), infoButton);
}
document.addEventListener('pointerdown', event => {
  if (here && !panel.contains(event.target) && event.target !== here.anchor && !here.anchor.contains(event.target)) closeMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && here) { event.preventDefault(); closeMenu(); }
});
addEventListener('resize', () => { if (here) place(); });
