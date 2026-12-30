import { api, later, pageId, readLimit, say, t } from './shared.js';
import { boardGone, boardId, heardFrom, load, noHello, refresh } from './board.js';
import { received } from './changes.js';
import { role, visiting } from './who.js';
import { held } from './state.js';
import { heardVersion } from './upgraded.js';
import { drawAgain } from './drawn-again.js';

/** When this area starts: last, once every other area is going, reading the board and opening its socket (../../areas.mjs pageAreas). */
export const starts = { when: 'last' };

// The board's live socket (#1369, #1701).
const live = document.getElementById('live');
// The person's Role in the Company, as the page was drawn for it (`role` is their role on this board).
const companyRole = document.body.dataset.role;
const show = state => { live.dataset.live = state; live.textContent = live.dataset[state] ?? ''; };
let tries = 0, over = false, silenceAfter = 40000;
// The board is still shown as it was last read, or read once, so the page is never left empty.
// No hello will come: a board read before it is settled as it is (board.js noHello).
const stayClosed = () => { over = true; show('closed'); noHello(); if (!held.board && !held.loading) load(); };
/**
 * The person's role on the board is no longer the one the page was drawn for (#4242): the page is drawn again for the one they have,
 * so it offers what they may do and hears the board's changes. Once for each role told: a page drawn again for it and told
 * the same at once stays as it is.
 */
function drawnForAnother(...told) {
  const key = 'plan-board-drawn-again', now = Date.now();
  try {
    const [before, at] = JSON.parse(sessionStorage.getItem(key) || '[]');
    if (before === told.join() && now - at < 10000) return;
    sessionStorage.setItem(key, JSON.stringify([told.join(), now]));
  } catch { return; }
  drawAgain();
}
function connect() {
  const url = new URL(`live?board=${encodeURIComponent(boardId)}&page=${pageId}`, document.baseURI);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(url.href);
  let silence = 0;
  const heard = () => { clearTimeout(silence); silence = setTimeout(() => socket.close(), silenceAfter); };
  // A socket that never says hello is taken as dropped too, and the board read without it.
  heard();
  socket.addEventListener('message', event => {
    heard();
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.kind === 'hello') {
      // Told another Role than the page was drawn for: what the page offers is no longer what the person may do.
      if (message.role !== companyRole) { over = true; socket.close(); return; }
      // Told another role on this board than the page was drawn for (#1370): it is drawn again for that one (#4242).
      if ('boardRole' in message && (message.boardRole ?? null) !== role) { over = true; socket.close(); drawnForAnother(boardId, message.boardRole); return; }
      // Told the Add-on was replaced since it drew the page (#3074): the page reloads once nothing of its own is on its way.
      heardVersion(message.version);
      tries = 0;
      // Two beats missed, and a little more, is a connection gone.
      if (message.beat > 0) silenceAfter = message.beat * 2 + 10000;
      heard();
      show('open');
      // The first hello: the board read beside the socket is read again only if it may miss a change the socket does
      // not carry (board.js heardFrom, #3081). A hello after a drop: the board is read again, which holds every change
      // made while the socket was down, mirrors' included.
      if (held.socketFrom === null && Number.isInteger(message.lastChange)) heardFrom(message.lastChange);
      // A hello that says no change, or one after a drop, ends the wait for a hello too (board.js noHello, #3119).
      else { noHello(); refresh(); if (held.rulesMissed) { held.rulesMissed = false; held.rulesChanged?.(); } }
    } else if (message.kind === 'change') received(message);
    // A card a mirror on this board shows was changed (#1379): the board is read again, the mirror with it.
    else if (message.kind === 'mirror') refresh();
  });
  // A rule changed while no socket listens is not heard (#3492): the rules the buttons were read with are no longer the
  // board's, and they are read again when the next socket says hello, the card's Automation popover reading its own meanwhile.
  socket.addEventListener('close', () => { clearTimeout(silence); held.boardRules = null; held.rulesMissed = true; void dropped(); });
}
/**
 * The socket closed. The gate closes it when the person's Role, membership or session ends, and then says so when
 * asked who they are (the missing page, or another Role): the page stays as it is, its socket closed. Otherwise it
 * was dropped, and another is opened, at once and then less often while none opens. A question never answered is let go
 * at `readLimit` and says nothing, so another socket is opened all the same (#5166).
 */
async function dropped() {
  if (over) return stayClosed();
  show('reconnecting');
  // The page says it is reconnecting: the board drawn is not held busy for a hello that may be long in coming (#3119).
  noHello();
  if (!held.board && !held.loading) load();
  let me = null;
  try { me = await api('GET', 'me', undefined, false, {}, readLimit); } catch (error) { if (error.status === 404 || error.status === 403) return stayClosed(); }
  if (me && me.role !== companyRole) return stayClosed();
  // A board deleted meanwhile has no socket to open again.
  if (me) {
    try { await api('GET', `boards/${boardId}/activity?before=1`, undefined, false, {}, readLimit); } catch (error) {
      if (error.status === 404) { say(t('boardMissing')); boardGone(); return stayClosed(); }
    }
  }
  setTimeout(connect, later(tries++));
}

/** What this area sets going once every area of the page is read: its listeners and its first drawing. */
export function start() {
  // A visitor to a public board has no socket (lib/plan-board-gate.mjs): the board is read once, as it is.
  // Anyone else's board is read at once too, beside its socket, so its lists and Plan cards do not wait for the hello (#3081).
  load();
  if (visiting) { show('off'); noHello(); } else connect();
}
