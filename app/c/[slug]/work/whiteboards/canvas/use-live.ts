import { useEffect } from 'react';
import { movedCode } from '@/lib/holding.mjs';
import type { Answer } from '@/lib/whiteboards/doc.mjs';
import type { BoardMap } from './store';

// What others change on an open board (#5050): one WebSocket to gtmworks's own /api/whiteboards/events (lib/whiteboards/stream.mjs),
// which sends what came after the change this page holds. A browser tab out of sight holds none, and asks from where it was
// when it is shown again. One that drops is opened again after a pause, longer each time; a board the person may no longer see
// is not (`gone`).
const againAfter = [500, 1500, 5000, 15000, 30000];
const closed = { signedOut: 4401, notFound: 4404 };

export function useLive(map: BoardMap, board: string, gone: () => void) {
 useEffect(() => {
  let socket: WebSocket | null = null; let writing: string | null = null;
  // An Agent leaves the node a person is writing in alone (#5051): the server is told which it is.
  const says = (force = false) => { const { editing, noting } = map.get(); const now = editing ?? noting; if ((force ? now : now !== writing) && socket?.readyState === WebSocket.OPEN) { writing = now; socket.send(JSON.stringify({ typing: now })); } }; let timer: ReturnType<typeof setTimeout> | undefined; let tries = 0; let over = false;
  const leave = () => { clearTimeout(timer); timer = undefined; const was = socket; socket = null; writing = null; was?.close(); };
  const open = () => {
   leave(); if (over || document.visibilityState === 'hidden') return;
   const own = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/whiteboards/events?board=${encodeURIComponent(board)}&since=${map.since()}`);
   socket = own;
   own.addEventListener('message', event => {
    if (socket !== own || typeof event.data !== 'string') return;
    let said: { changes?: Answer, working?: string[] } | null = null; try { said = JSON.parse(event.data); } catch { return; }
    tries = 0; if (said?.changes) { map.receive(said.changes); says(writing === null); } if (Array.isArray(said?.working)) map.working(said.working);
   });
   own.addEventListener('close', event => {
    if (socket !== own) return; socket = null; writing = null; map.working([]); if (over) return;
    if (event.code === closed.notFound) { over = true; gone(); return; }
    // An ordinary request refreshes the session a socket cannot (lib/socket-person.mjs).
    if (event.code === closed.signedOut) void fetch('/api/whiteboards', { cache: 'no-store' }).catch(() => {});
    timer = setTimeout(open, event.code === movedCode ? 0 : againAfter[Math.min(tries, againAfter.length - 1)]); tries += 1;
   });
  };
  const seen = () => { if (document.visibilityState === 'hidden') { void map.flush(); leave(); } else open(); };
  const back = () => { tries = 0; void map.flush(); open(); };
  const quiet = map.subscribe(() => says()); document.addEventListener('visibilitychange', seen); window.addEventListener('online', back); open();
  return () => { over = true; quiet(); document.removeEventListener('visibilitychange', seen); window.removeEventListener('online', back); leave(); };
 }, [map, board, gone]);
}
