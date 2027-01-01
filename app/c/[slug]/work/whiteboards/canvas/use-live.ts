import { useEffect } from 'react';
import { movedCode } from '@/lib/holding.mjs';
import { onReach, reopens } from '@/lib/install-reach';
import type { Answer } from '@/lib/whiteboards/doc.mjs';
import type { BoardMap } from './store';

// What others change on an open board (#5050): one WebSocket to gtmworks's own /api/whiteboards/events (lib/whiteboards/stream.mjs),
// which sends what came after the change this page holds. A browser tab out of sight holds none, and asks from where it was
// when it is shown again. One that drops is opened again by the page's one rule (lib/install-reach.ts); a board the person may no longer see
// is not (`gone`).
const closed = { signedOut: 4401, notFound: 4404 };

export function useLive(map: BoardMap, board: string, gone: () => void) {
 useEffect(() => {
  let socket: WebSocket | null = null; let writing: string | null = null;
  // An Agent leaves the node a person is writing in alone (#5051): the server is told which it is.
  const says = (force = false) => { const { editing, noting } = map.get(); const now = editing ?? noting; if ((force ? now : now !== writing) && socket?.readyState === WebSocket.OPEN) { writing = now; socket.send(JSON.stringify({ typing: now })); } }; let over = false;
  const leave = () => { const was = socket; socket = null; writing = null; was?.close(); };
  const open = () => {
   leave(); if (over || document.visibilityState === 'hidden') return;
   const own = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/whiteboards/events?board=${encodeURIComponent(board)}&since=${map.since()}`);
   socket = own;
   own.addEventListener('message', event => {
    if (socket !== own || typeof event.data !== 'string') return;
    let said: { changes?: Answer, working?: string[] } | null = null; try { said = JSON.parse(event.data); } catch { return; }
    again.opened(); if (said?.changes) { map.receive(said.changes); says(writing === null); } if (Array.isArray(said?.working)) map.working(said.working);
   });
   own.addEventListener('close', event => {
    if (socket !== own) return; socket = null; writing = null; map.working([]); if (over) return;
    if (event.code === closed.notFound) { over = true; gone(); return; }
    // An ordinary request refreshes the session a socket cannot (lib/socket-person.mjs).
    if (event.code === closed.signedOut) void fetch('/api/whiteboards', { cache: 'no-store' }).catch(() => {});
    again.closed(event.code === movedCode);
   });
  };
  const seen = () => { if (document.visibilityState === 'hidden') { void map.flush(); leave(); } else { again.opened(); open(); } };
  // What is not saved goes first, and a socket the page still took for open is opened anew: it may have died unseen.
  const quietly = onReach(() => { void map.flush(); if (socket) open(); }), again = reopens(open);
  const quiet = map.subscribe(() => says()); document.addEventListener('visibilitychange', seen); open();
  return () => { over = true; quiet(); document.removeEventListener('visibilitychange', seen); quietly(); again.end(); leave(); };
 }, [map, board, gone]);
}
