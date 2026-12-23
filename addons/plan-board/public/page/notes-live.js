import { api, later } from './shared.js';
import { refreshPush } from './push-client.js';
import { readOrder } from './read-order.js';
import { heardVersion } from './upgraded.js';

// The person's Plan board notifications as they change (#1377, #4131): the Add-on's own socket (/live) tells this page
// each notification as it is made, and this page tells the app's one bell (app/shell-bell) at once and each card front how
// many of its card's notifications are unread (#3702). The bell itself, its panel and the browser notification switch are
// gtmworks's: the top bar's bell and Settings › Your account.
const notes = { held: [], heard: 0 };
const noteReads = readOrder();
let toldUnread = '';
/** Tells the board's fronts (lists.js) how many unread notifications each card has, whenever that changes. */
function tellUnread() {
  const byCard = {};
  for (const note of notes.held) if (!note.read && note.card) byCard[note.card.id] = (byCard[note.card.id] ?? 0) + 1;
  const told = JSON.stringify(byCard);
  if (told === toldUnread) return;
  toldUnread = told;
  document.dispatchEvent(new CustomEvent('planboard:unread', { detail: byCard }));
}
/** Tells gtmworks's bell that notifications changed, when this page is in gtmworks's frame (or its solo wrapper). */
function tellBell(detail = {}) {
  try { if (typeof parent !== 'undefined' && parent !== window) parent.dispatchEvent(new CustomEvent('planboard:notes', { detail })); } catch { /* not gtmworks's frame */ }
}
/** Reads the person's first page of notifications for the card fronts, and tells the bell how many are unread in all. */
async function read(again = 2, mine = noteReads.next()) {
  const heard = notes.heard;
  try {
    const answer = await api('GET', 'notifications?');
    if (noteReads.older(mine)) return;
    // A notification the socket brought while this was read may be missing from it: read it again.
    if (notes.heard !== heard && again > 0) { void read(again - 1); return; }
    noteReads.draw(mine);
    notes.held = answer.notifications;
    tellUnread();
    tellBell({ unread: answer.unread });
  } catch { /* the next socket hello or notification reads again */ }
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
      // Anything made before the socket listened, the first time or while it was away, is read.
      void read();
      tries = 0;
    } else if (message.kind === 'notification') {
      const note = message.notification;
      notes.heard += 1;
      if (!notes.held.some(one => one.id === note.id)) { notes.held.unshift(note); tellUnread(); }
      tellBell({ note });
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
connect();
// A mark made in gtmworks's bell (or Inbox) reaches the board's fronts too.
addEventListener('inbox:read', () => void read());
// A browser that already shows the person's notifications tells the Add-on again, so it keeps it (and its language);
// one that shows another person's stays theirs, and is off until this person turns it on (#2078).
void refreshPush(new URL('./', document.baseURI).href);
