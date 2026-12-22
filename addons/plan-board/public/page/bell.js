import { api, cutShort, el, later, notice, t } from './shared.js';
import { noteQuote, noteSaid } from './note-words.js';
import { emailPanel } from './email-notifications.js';
import { hold, reading, region } from './settled.js';
import { readOrder } from './read-order.js';
import { heardVersion } from './upgraded.js';

// The Plan board's bell (#1377, spec #1365 story 89), on every page of a person's (a visitor has none): how many of their
// notifications are unread, and a panel of them, grouped by Plan card (a board's own in the board's group), newest
// first. A notification opens its card, and is read once opened; each is marked read or unread, a card's group all read,
// or all of them; the panel shows only the unread, or one filter's kinds. New ones arrive on the page's own socket
// (/live, live.mjs) as they are made. Desktop notifications are the browser's own push, turned on here once the person
// allows them (sw.js shows them). Email notifications are chosen here too (email-notifications.js, #1396).
const bell = document.getElementById('bell');
const panel = document.getElementById('bell-panel');
const count = document.getElementById('bell-count');
const groups = document.getElementById('bell-groups');
const onlyUnread = document.getElementById('bell-unread');
const filter = document.getElementById('bell-filter');
const desktop = document.getElementById('bell-desktop');
const desktopSaid = document.getElementById('bell-desktop-said');
const email = emailPanel(document.getElementById('bell-email'));
const when = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' });
const pageSize = 50;
// The panel is busy while a read of it is open, from the page's first (#2890).
region('bell', () => panel);

/**
 * What the panel holds: its notifications as read, newest first, whether more are left, and how many are unread in all;
 * the read it waits for, and how many notifications the socket has brought (a read they overtake is read again).
 */
const held = { notes: [], more: false, unread: 0, heard: 0 };
/**
 * The order of the panel's reads (#3082, ADR 0064): each takes its number as it is asked, and an answer older than one
 * drawn is not drawn, so a first page read before a next page was drawn never takes the next page's place, nor a next page
 * one read anew. A filter changed asks anew: an answer to the filter before is never drawn.
 */
const noteReads = readOrder();

/**
 * The cards with notifications the person has not read, as the panel holds them, told to the board's fronts (lists.js)
 * each time they change: each card front shows how many (#3702, TRELLO-GAPS a/board).
 */
let toldUnread = '';
function tellUnread() {
  const byCard = {};
  for (const note of held.notes) if (!note.read && note.card) byCard[note.card.id] = (byCard[note.card.id] ?? 0) + 1;
  const told = JSON.stringify(byCard);
  if (told === toldUnread) return;
  toldUnread = told;
  document.dispatchEvent(new CustomEvent('planboard:unread', { detail: byCard }));
}
function showCount() {
  tellUnread();
  count.textContent = held.unread > 99 ? '99+' : String(held.unread);
  count.hidden = held.unread === 0;
  bell.setAttribute('aria-label', held.unread ? t('notificationsUnread', String(held.unread)) : t('notifications'));
}
/** Whether a notification is one the panel shows now, by its filters. */
const shown = note => (!onlyUnread.checked || !note.read) && (!filter.value || (filter.selectedOptions[0]?.dataset.kinds ?? '').split(' ').includes(note.kind));

/** The panel's notifications read again from the start, or the next page of them (`more`); `mine` is the read's number. */
async function read(more = false, again = 2, mine = noteReads.next()) {
  const heard = held.heard, done = hold('bell');
  const query = new URLSearchParams();
  if (onlyUnread.checked) query.set('unread', '1');
  if (filter.value) query.set('filter', filter.value);
  const last = () => held.notes[held.notes.length - 1]?.id;
  const before = more ? last() : undefined;
  if (before !== undefined) query.set('before', String(before));
  try {
    const answer = await api('GET', `notifications?${query}`);
    // A read the panel drew since is newer than this one, and a next page another More drew already is not added twice.
    if (noteReads.older(mine) || (more && last() !== before)) return;
    // A notification the socket brought while this was read may be missing from it: the panel is read again.
    if (held.heard !== heard && again > 0) { void read(more, again - 1); return; }
    noteReads.draw(mine);
    held.notes = more ? [...held.notes, ...answer.notifications] : answer.notifications;
    held.more = answer.notifications.length >= pageSize;
    held.unread = answer.unread;
    showCount();
    draw();
  } catch { if (!noteReads.older(mine)) notice(t('saveFailed')); } finally { done(); }
}

/** One notification's mark: read, or unread again. */
async function mark(note, marked) {
  const was = note.read;
  note.read = marked;
  draw();
  try {
    const answer = await api('PUT', `notifications/${note.id}`, { read: marked });
    // Saved with its answer cut (#3618): the count is not known, so the notifications are read again as they are now.
    if (cutShort(answer)) { await read(); return; }
    held.unread = answer.unread; showCount(); if (onlyUnread.checked && marked) draw();
  } catch { note.read = was; draw(); notice(t('saveFailed')); }
}
/** Every notification marked read, or a card's alone. */
async function markAll(card = null) {
  try {
    const answer = await api('POST', 'notifications/read', card ? { card } : {});
    // Saved with its answer cut (#3618): the count comes with the read below instead.
    if (!cutShort(answer)) { held.unread = answer.unread; showCount(); }
  } catch { notice(t('saveFailed')); return; }
  // Read again as they are now: one that came while they were marked may be unread still.
  await read();
}

/** The panel's groups: a notification's card, or its board for a board's own, in the order their newest came. */
function grouped() {
  const byKey = new Map();
  for (const note of held.notes.filter(shown)) {
    const key = note.card ? `c ${note.card.id}` : `b ${note.board.id}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(note);
  }
  return [...byKey.values()];
}
function draw() {
  tellUnread();
  const drawn = grouped();
  groups.replaceChildren(...drawn.map(notes => {
    const [first] = notes;
    const unread = notes.some(note => !note.read);
    const title = first.card ? first.card.name || '' : t('noteBoardGroup', first.board.name);
    const head = el('div', { class: 'bell-group-head' },
      el('a', { class: 'bell-group-name', href: first.card ? `c/${first.card.id}` : `b/${first.board.id}`, onclick: () => { for (const note of notes) if (!note.read) void mark(note, true); } }, el('bdi', { text: title })),
      first.card ? el('span', { class: 'bell-group-board' }, t('noteOnBoard', ''), el('bdi', { text: first.board.name })) : null,
      // A card's group marks every notification of the card; a board's own, which have no card, are marked one by one.
      unread ? el('button', { type: 'button', class: 'bell-group-read', text: t('markRead'), 'aria-label': t('markCardRead', title),
        onclick: () => first.card ? markAll(first.card.id) : notes.filter(note => !note.read).forEach(note => void mark(note, true)) }) : null);
    return el('li', { class: 'bell-group', 'data-group': first.card?.id ?? first.board.id }, head,
      el('ul', { class: 'bell-notes' }, notes.map(noteItem)));
  }));
  groups.hidden = !drawn.length;
  const empty = document.getElementById('bell-empty');
  empty.hidden = drawn.length > 0;
  empty.textContent = t(onlyUnread.checked ? 'noUnreadNotifications' : 'noNotifications');
  document.getElementById('bell-more').hidden = !held.more;
  document.getElementById('bell-read-all').disabled = held.unread === 0;
}
function noteItem(note) {
  const { text, path } = noteSaid(note, t);
  const about = note.about ?? {};
  return el('li', { class: `bell-note${note.read ? '' : ' unread'}`, 'data-note': String(note.id), 'data-kind': note.kind },
    el('a', { class: 'bell-note-open', href: path, onclick: () => { if (!note.read) void mark(note, true); } },
      el('span', { class: 'bell-note-text' }, el('bdi', { text })),
      about.text ? el('span', { class: 'bell-note-quote' }, el('bdi', { text: noteQuote(about.text) })) : null,
      about.due ? el('span', { class: 'bell-note-due', text: t('noteDue', when.format(new Date(about.due))) }) : null,
      el('time', { class: 'bell-note-at', datetime: note.at, text: when.format(new Date(note.at)) })),
    el('button', { type: 'button', class: 'bell-note-mark', 'aria-pressed': String(!note.read), 'aria-label': t(note.read ? 'markUnread' : 'markRead'),
      title: t(note.read ? 'markUnread' : 'markRead'), onclick: () => mark(note, !note.read) }, el('span', { class: 'dot', 'aria-hidden': 'true' })));
}

/** Puts the panel under the bell where it is drawn, not under where the top bar starts: a page with body padding is taller than 48. */
function place() {
  const at = bell.getBoundingClientRect(), top = at.bottom + 8;
  panel.style.top = `${top}px`;
  panel.style.maxHeight = `${Math.max(240, innerHeight - top - 4)}px`;
}
function open(opened) {
  panel.hidden = !opened;
  bell.setAttribute('aria-expanded', String(opened));
  // The email choice is a read of the panel's too: it is busy until both are drawn (#2890).
  if (opened) { place(); void read(); void showDesktop(); void reading('bell', () => email.read()); panel.querySelector('input,select,button')?.focus(); }
}

// ---------- the socket: notifications as they are made ----------
let tries = 0, over = false, silenceAfter = 40000;
function connect() {
  const url = new URL('live', document.baseURI);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(url.href);
  let silence = 0;
  const heard = () => { clearTimeout(silence); silence = setTimeout(() => socket.close(), silenceAfter); };
  heard();
  socket.addEventListener('message', event => {
    heard();
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.kind === 'hello') {
      // Told another Role than the page was drawn for: the gate let another person in, or none (live.js says so too).
      if (message.role !== document.body.dataset.role) { over = true; socket.close(); return; }
      // Told the Add-on was replaced since it drew the page (#3074, upgraded.js): every person's page, a board's or not.
      heardVersion(message.version);
      if (message.beat > 0) silenceAfter = message.beat * 2 + 10000;
      // Anything made before the socket listened, the first time or while it was away, is read: the page's first read of
      // them, and each time it opens again.
      void read();
      tries = 0;
    } else if (message.kind === 'notification') {
      const note = message.notification;
      held.heard += 1;
      if (held.notes.some(one => one.id === note.id)) return;
      held.unread += note.read ? 0 : 1;
      held.notes.unshift(note);
      showCount();
      if (!panel.hidden) draw();
    }
  });
  socket.addEventListener('close', () => {
    clearTimeout(silence);
    if (over) return;
    setTimeout(async () => {
      // The gate closed it for good (the session or the Role ended): no other is opened.
      try { const me = await api('GET', 'me'); if (me.role !== document.body.dataset.role) return; }
      catch (error) { if (error.status === 404 || error.status === 403) return; }
      connect();
    }, later(tries++));
  });
}

// ---------- desktop notifications: the browser's own push ----------
const pushable = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const worker = () => new URL('sw.js', document.baseURI);
const base64 = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** This browser's subscription to the person's notifications, if it has one. */
async function subscription() {
  const registration = await navigator.serviceWorker.getRegistration(worker().href);
  return registration ? registration.pushManager.getSubscription() : null;
}
// On a phone (#1397) the same push is the phone's notifications, said so; an iPhone's browser pushes only to the Plan
// board added to its home screen, so there it says how to add it.
const phone = matchMedia('(pointer: coarse)').matches;
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
// An iPad's browser names itself a Mac's, and is told apart by its touch screen.
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const sayings = {
  on: { desktop: 'desktopOn', phone: 'phoneOn' },
  off: { desktop: 'desktopOff', phone: 'phoneOff' },
  isOn: { desktop: 'desktopIsOn', phone: 'phoneIsOn' },
  unavailable: { desktop: 'desktopUnavailable', phone: 'phoneUnavailable' },
  failed: { desktop: 'desktopFailed', phone: 'phoneFailed' },
  turnedOff: { desktop: 'desktopTurnedOff', phone: 'phoneTurnedOff' },
};
const said = saying => t(sayings[saying][phone ? 'phone' : 'desktop']);
async function showDesktop(saying) {
  let state = 'unavailable';
  if (pushable) state = Notification.permission === 'denied' ? 'blocked' : (await subscription().catch(() => null)) && Notification.permission === 'granted' && await ownSubscription ? 'on' : 'off';
  desktop.dataset.state = state;
  desktop.hidden = state === 'unavailable' || state === 'blocked';
  desktop.textContent = said(state === 'on' ? 'off' : 'on');
  const unavailable = phone && !installed && apple ? t('phoneInstallFirst') : said('unavailable');
  desktopSaid.textContent = saying ?? (state === 'on' ? said('isOn') : state === 'blocked' ? t('desktopBlocked') : state === 'unavailable' ? unavailable : '');
}
/** A registration's worker once it is active (a page outside its scope, as the frame's home `…/addon` is, waits for it
 * here: `navigator.serviceWorker.ready` only settles for a page the worker controls). */
function activated(registration) {
  const worker = registration.installing ?? registration.waiting ?? registration.active;
  if (!worker || worker.state === 'activated') return Promise.resolve();
  return new Promise((resolve, reject) => worker.addEventListener('statechange', () => {
    if (worker.state === 'activated') resolve();
    else if (worker.state === 'redundant') reject(new Error('The service worker was not installed.'));
  }));
}
/**
 * Whether this browser's subscription is the signed-in person's (#2078): one another person of the Company turned on here
 * is not, until this person turns it on themselves. The bell shows desktop notifications as on only when it is.
 */
let ownSubscription = Promise.resolve(false);
/**
 * This browser subscribed with the install's push key, and the Add-on told of it, in the person's language: as theirs
 * from now on, or, with `refresh` (a page load), only renewed when it is theirs already. Whether it is theirs.
 */
async function subscribe(refresh = false) {
  const registration = await navigator.serviceWorker.register(worker().href);
  await activated(registration);
  const { key } = await api('GET', 'push');
  let made = await registration.pushManager.getSubscription();
  /** The address of one made again, so a page load keeps the browser the person's at its new address. */
  let previous = null;
  // One made with another key (the install's gate key changed) is no longer reached: it is made again.
  if (made && made.options?.applicationServerKey && base64(made.options.applicationServerKey) !== key) { previous = made.endpoint; await made.unsubscribe(); made = null; }
  made ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const renewal = refresh ? { refresh: true, ...previous ? { previous } : {} } : {};
  return (await api('PUT', 'push', { ...made.toJSON(), ...renewal })).subscribed === true;
}
async function turnDesktop() {
  desktop.disabled = true;
  try {
    if (desktop.dataset.state === 'on') {
      // The browser stops first, so a reply that is lost cannot leave it subscribed and told again on the next page.
      const made = await subscription();
      if (made) { const { endpoint } = made; await made.unsubscribe(); ownSubscription = Promise.resolve(false); await api('DELETE', 'push', { endpoint }); }
      await showDesktop(said('turnedOff'));
      return;
    }
    // The browser asks the person first; nothing is subscribed unless they allow it.
    const allowed = await Notification.requestPermission();
    if (allowed !== 'granted') { await showDesktop(allowed === 'denied' ? t('desktopBlocked') : ''); return; }
    ownSubscription = Promise.resolve(await subscribe());
    await showDesktop(said('isOn'));
  } catch { await showDesktop(said('failed')).catch(() => {}); }
  finally { desktop.disabled = false; }
}

if (bell) {
  bell.addEventListener('click', () => open(panel.hidden));
  document.getElementById('bell-close').addEventListener('click', () => { open(false); bell.focus(); });
  onlyUnread.addEventListener('change', () => read(false, 2, noteReads.anew()));
  filter.addEventListener('change', () => read(false, 2, noteReads.anew()));
  document.getElementById('bell-read-all').addEventListener('click', () => markAll());
  document.getElementById('bell-more').addEventListener('click', () => read(true));
  desktop.addEventListener('click', turnDesktop);
  panel.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); open(false); bell.focus(); } });
  // A click outside closes it: by the click's path, as a click inside may redraw what it hit out of the page.
  document.addEventListener('click', event => { if (!panel.hidden && !event.composedPath().some(node => node === panel || node === bell)) open(false); });
  addEventListener('resize', () => { if (!panel.hidden) place(); });
  // The notifications are read once, when the socket says hello (#3492): what was made before it listened is in that
  // read, and a read at the page's start beside it would be a second of the same, sent before the page's own read.
  connect();
  // A browser that already shows the person's notifications tells the Add-on again, so it keeps it (and their language);
  // one that shows another person's stays theirs, and is off here until this person turns it on (#2078).
  if (pushable && Notification.permission === 'granted') ownSubscription = subscription().then(made => Boolean(made) && subscribe(true)).catch(() => false);
}
