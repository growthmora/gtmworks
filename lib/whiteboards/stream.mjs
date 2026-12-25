import { WebSocketServer } from 'ws';
import { sessionEnded } from '../cookie-session.mjs';
import { movedAway, movedCode } from '../holding.mjs';
import { signedOut, socketPerson } from '../socket-person.mjs';
import { isUuid } from '../uuid.mjs';
import { agentsAt, onAgents, writesIn } from './here.mjs';
import { onChange } from './nudge.mjs';
import { readBoard, refusal, sinceOf } from './server.mjs';

// An open whiteboard's live changes (#5050, ADR 0091): one WebSocket on gtmworks's own web server for each page that shows a
// board (scripts/web-server.mjs, as the Kanban board's, lib/board-stream.mjs). Each remembers the newest change it sent and,
// told that the board changed (./nudge.mjs), reads what came after it with its own person's session, so the database is
// asked every time whether they may still see the board, and nobody is sent it whole again. A frame is
// {changes:{board,items}}; one that finds nothing new is not sent. A slow read of the same kind covers a change written by
// another process and a right that ended with no change to the board. A page says which node its person is writing in,
// {typing:id|null}, and every page is told which Agents are at work on the board, {working:[id]} (#5051, ./here.mjs).
export const whiteboardStreamPath = '/api/whiteboards/events';
const notFound = 4404;
const unreachable = 4503;

/** @typedef {{db:any,person:string,expiresAt:number,board:string,since:number}} Seat */
/** @typedef {{admit:(request:import('node:http').IncomingMessage,query:URLSearchParams)=>Promise<Seat|{refused:number}>,ended:(at:any)=>Promise<boolean>,read:typeof readBoard,opened:(at:any)=>Promise<unknown>}} People */
/** @type {People} */
export const signedInPeople = {
 async admit(request, query) {
  const board = query.get('board');
  if (!isUuid(board)) return { refused: 400 };
  const signedIn = await socketPerson(request);
  return 'refused' in signedIn ? signedIn : { ...signedIn, board, since: sinceOf(query.get('since')) };
 },
 ended: async at => Date.now() >= at.expiresAt || await sessionEnded(at.db, at.person),
 read: readBoard,
 // Counts the opening (whiteboards.last_opened_at).
 opened: async at => at.db.rpc('whiteboard_opened', { b: at.board }),
};

/** @param {{people?:People,again?:number,recheck?:number,beat?:number}} [options] */
export function whiteboardStreams({ people = signedInPeople, again = 10000, recheck = 60000, beat = 15000 } = {}) {
 const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });

 /** @param {import('ws').WebSocket} browser @param {Seat} at */
 const serve = (browser, at) => {
  let ended = false; let reading = false; let asked = false; let since = at.since; let head = ''; let checkedAt = Date.now();
  const close = (/** @type {number} */ code, /** @type {string} */ why) => { browser.close(code, why); end(); };
  // One read at a time; whatever is said meanwhile is one more after it.
  const read = async () => {
   if (reading) { asked = true; return; }
   reading = true;
   do {
    asked = false;
    if (Date.now() - checkedAt >= recheck) { if (await people.ended(at).catch(() => false)) { close(signedOut, 'signed out'); return; } checkedAt = Date.now(); }
    const now = await people.read(at.db, at.board, since).catch(error => ({ error }));
    if (ended) return;
    if ('answer' in now) {
     const says = JSON.stringify(now.answer.board);
     if (now.answer.items.length || says !== head) browser.send(JSON.stringify({ changes: now.answer }));
     head = says; since = now.answer.board.seq; agents();
    } else if (refusal(now.error)?.status === 404) close(await people.ended(at).catch(() => false) ? signedOut : notFound, 'not found');
    else if (Date.now() >= at.expiresAt) close(signedOut, 'signed out');
   } while (asked && !ended);
   reading = false;
  };
  const told = () => { void read(); };
  // The Agents at work are told once the first read has shown that the person may see the board.
  let hands = ''; const agents = () => { const now = agentsAt(at.board); if (ended || !head || now.join() === hands) return; hands = now.join(); browser.send(JSON.stringify({ working: now })); };
  const still = onAgents(at.board, agents); const quiet = onChange(at.board, told); const slow = setInterval(told, again);
  let answered = true; browser.on('pong', () => { answered = true; });
  const beating = setInterval(() => { if (!answered) { browser.terminate(); return; } answered = false; browser.ping(); }, beat);
  // Another process holds from here on (#4494): the page opens its socket there.
  const moved = movedAway(); const away = () => browser.close(movedCode, 'moved'); moved.addEventListener('abort', away, { once: true });
  const end = () => { if (ended) return; ended = true; quiet(); still(); writesIn(at.board, browser, null); clearInterval(slow); clearInterval(beating); moved.removeEventListener('abort', away); };
  browser.on('close', end); browser.on('error', end); browser.on('message', said => {
   if (!head) return; let typing; try { ({ typing } = JSON.parse(String(said))); } catch { return; }
   if (typing === null || isUuid(typing)) writesIn(at.board, browser, typing);
  });
  told(); void people.opened(at).catch(() => {});
 };

 /** @param {import('node:http').IncomingMessage} request @param {import('node:stream').Duplex} socket @param {Buffer} head @param {URLSearchParams} query */
 return async (request, socket, head, query) => {
  socket.on('error', () => {});
  /** @type {Seat|{refused:number}} */ let at;
  try { at = await people.admit(request, query); } catch { at = { refused: unreachable }; }
  if ('refused' in at && at.refused < 1000) { socket.end(`HTTP/1.1 ${at.refused} ${at.refused === 403 ? 'Forbidden' : 'Bad Request'}\r\nConnection: close\r\n\r\n`); return; }
  sockets.handleUpgrade(request, socket, head, browser => {
   if ('refused' in at) { browser.close(at.refused, 'refused'); return; }
   serve(browser, at);
  });
 };
}
