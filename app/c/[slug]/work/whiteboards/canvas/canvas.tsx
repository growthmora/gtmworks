'use client';
import '@xyflow/react/dist/base.css';
import '@/design/whiteboard.css';
import './canvas.css';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ReactFlowProvider } from '@xyflow/react';
import { toast } from '@/app/toast';
import { mostAsked } from '@/lib/whiteboards/clean-acts.mjs';
import type { Act, Answer } from '@/lib/whiteboards/doc.mjs';
import type { Sent } from '@/lib/whiteboards/sync.mjs';
import { say } from '../words';
import { boardActions, nodeActions } from './actions';
import { Bar } from './bar';
import { Flow } from './flow';
import { commandOf } from './keys';
import { painter } from './painter';
import { boardMap, type BoardMap, type Whole } from './store';
import { Title } from './title';
import { Tree } from './tree';
import { useLive } from './use-live';
import { MapContext, PainterContext } from './use-map';
import { Zoom } from './zoom';

// An open whiteboard (#5050, ADR 0091): the mind map on React Flow's canvas, which pans, zooms and drags; what is on it, where
// it goes and how it moves are gtmworks's (./store.ts, lib/whiteboards/, ./painter.ts). This file is loaded by the board's own
// page and by no other.
/** The change a page that is closing hands over: the first of what waits, as many as a request may still carry then. The browser
 * takes 64 KiB from a page that is gone. */
function handOver(company: string, acts: Act[], since: number) {
 let few = acts.slice(0, mostAsked); const body = () => JSON.stringify({ company, acts: few, since });
 while (few.length && new Blob([body()]).size > 60000) few = few.slice(0, few.length >> 1);
 return { all: few.length === acts.length, some: few.length > 0, body: body() };
}
const words: Record<string, Parameters<typeof say>[0]> = { whiteboardFull: 'refusedFull', whiteboardArchived: 'refusedArchived', whiteboardReadOnly: 'refusedReadOnly', whiteboardNotYours: 'refusedNotYours' };

function openBoard(company: string, first: Answer, on: { gone: () => void }): BoardMap {
 const { id } = first.board; const address = `/api/whiteboards/${id}`;
 const sent = async (request: Promise<Response>): Promise<Sent> => {
  const response = await request; const body = await response.json().catch(() => null) as (Answer & { error?: string }) | null;
  if (response.ok && body?.board) return { answer: body };
  if (response.status === 404) { on.gone(); return { refused: 'whiteboardNotFound' }; }
  // A fault of the server's, or a session to be refreshed, is asked again: what the person did is kept.
  return response.status >= 500 || response.status === 401 || response.status === 429 || !body?.error ? { lost: true } : { refused: body.error };
 };
 const send = (acts: Act[], since: number) => sent(fetch(address, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company, acts, since }), signal: AbortSignal.timeout(20000) }));
 const read = (since = 0) => sent(fetch(`${address}?company=${company}&since=${since}`, { cache: 'no-store', signal: AbortSignal.timeout(20000) }));
 const map: BoardMap = boardMap({ first, send, read: () => read(), refused: why => { if (why !== 'whiteboardNotFound') toast(say(words[why] ?? 'refused'), { icon: 'x' }); },
  whole: async (what: Whole) => {
   const response = await fetch(address, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company, do: what }) }).catch(() => null);
   if (!response?.ok) { toast(say('failed'), { icon: 'x' }); return false; }
   toast(say(what === 'share' ? 'nowShared' : what === 'private' ? 'nowPrivate' : 'nowRestored'));
   const now = await read(map.since()).catch(() => null); if (now && 'answer' in now) map.receive(now.answer);
   return true;
  } });
 return map;
}

export default function Canvas({ company, first, back }: { company: string, first: Answer, back: string }) {
 const router = useRouter(); const box = useRef<HTMLElement>(null); const home = useRef<HTMLDivElement>(null);
 // The small map would lie over the map on a narrow screen: there it waits to be asked for.
 const [overview, setOverview] = useState(() => window.matchMedia('(min-width: 1180px)').matches);
 // A board the person may no longer see is drawn again as one that does not exist.
 const [{ map, paint }] = useState(() => ({ map: openBoard(company, first, { gone: () => router.refresh() }), paint: painter(() => document.querySelector<HTMLElement>('.wb')) }));
 const [gone] = useState(() => () => router.refresh());
 useLive(map, first.board.id, gone);
 useEffect(() => {
  // The browser leaves the page with something unsaved: it is handed over now, and asked about when there is no connection
  // to do it, or more than can be handed over. Another page of gtmworks opened over this one leaves the saving to finish by itself.
  const left = () => handOver(company, map.left(), map.since());
  const leaving = () => { const { some, body } = left(); if (some) void fetch(`/api/whiteboards/${first.board.id}`, { method: 'PATCH', keepalive: true, headers: { 'Content-Type': 'application/json' }, body }).catch(() => {}); };
  const ask = (event: BeforeUnloadEvent) => { const { all, some } = left(); if (some && map.get().saving === 'offline' || !all) event.preventDefault(); };
  window.addEventListener('pagehide', leaving); window.addEventListener('beforeunload', ask);
  return () => { window.removeEventListener('pagehide', leaving); window.removeEventListener('beforeunload', ask); map.finish(); void map.flush(); };
 }, [map, company, first.board.id]);
 // Undo and Redo answer wherever the focus is on the page, but in a field, whose own they are.
 const keys = (event: KeyboardEvent<HTMLElement>) => {
  if ((event.target as Element).closest('input,textarea,[role="tree"]')) return;
  const command = commandOf(event.nativeEvent); if (command !== 'undo' && command !== 'redo') return;
  event.preventDefault(); map[command]();
 };
 return <MapContext value={map}><PainterContext value={paint}><ReactFlowProvider>
  <section ref={box} className="wb" aria-label={say('whiteboard')} onKeyDown={keys}>
   <Tree home={home} />
   <Flow paint={paint} box={box} overview={overview} />
   <Title back={back} />
   <Bar className="wb-bar--board" actions={boardActions} label={say('boardTools')} />
   <Bar className="wb-bar--node" actions={nodeActions} label={say('nodeTools')} />
   <Zoom overview={overview} setOverview={setOverview} />
  </section>
 </ReactFlowProvider></PainterContext></MapContext>;
}
