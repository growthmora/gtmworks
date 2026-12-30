'use client';
import '@xyflow/react/dist/base.css';
import '@/design/whiteboard.css';
import './canvas.css';
import './loose.css';
import './node-panel.css';
import './agreement.css';
import './came-back.css';
import './walk.css';
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ReactFlowProvider } from '@xyflow/react';
import { useToday, useZone } from '@/app/agent-made';
import { toast } from '@/app/toast';
import { mostAsked } from '@/lib/whiteboards/clean-acts.mjs';
import type { Act, Answer } from '@/lib/whiteboards/doc.mjs';
import type { Sent } from '@/lib/whiteboards/sync.mjs';
import { say } from '../words';
import { boardActions, nodeActions, placeActions } from './actions';
import { AgentHere } from './agent-here';
import { Bar } from './bar';
import { CameUnread, NowLooks } from './came-back';
import { Flow } from './flow';
import { Hint } from './hint';
import { putImages } from './images';
import { commandOf } from './keys';
import { Making } from './making';
import { Menu } from './menu';
import { NodePanel } from './node-panel';
import { Offer } from './offer';
import { painter } from './painter';
import { boardMap, type BoardMap, type Whole } from './store';
import { Title } from './title';
import { Tree } from './tree';
import { useLive } from './use-live';
import { useWorks } from './use-works';
import { Walk } from './walk';
import { MapContext, PainterContext, PlaceContext, useBoardMap } from './use-map';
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

function Works() { useWorks(useBoardMap()); return null; }
/** The reader's own day, which goes on while the board is open: what needs a look is found from it and from what the page holds. */
function Day() { const map = useBoardMap(); const today = useToday(useZone()); useLayoutEffect(() => map.day(today), [map, today]); return null; }

export default function Canvas({ company, slug, person, first, back, node, gone: left }: { company: string, slug: string, person: string, first: Answer, back: string | null, node?: string, gone?: () => void }) {
 const router = useRouter(); const box = useRef<HTMLElement>(null); const home = useRef<HTMLDivElement>(null);
 // The small map would lie over the map on a narrow screen: there it waits to be asked for.
 const [overview, setOverview] = useState(() => back !== null && window.matchMedia('(min-width: 1180px)').matches);
 // A board the person may no longer see is drawn again as one that does not exist.
 // A page of its own, where the strip of tabs is drawn (from 768px), comes back where it was left (#5171).
 const [own] = useState(() => back !== null && window.matchMedia('(min-width: 768px)').matches);
 const [{ map, paint }] = useState(() => ({ map: openBoard(company, first, { gone: () => (left ?? (() => router.refresh()))() }), paint: painter(() => document.querySelector<HTMLElement>('.wb')) }));
 const [place] = useState({ company, slug, person }); const [gone] = useState(() => () => (left ?? (() => router.refresh()))());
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
 // An image dropped on the board is put where it is dropped.
 const drop = (event: DragEvent<HTMLElement>) => { const files = [...event.dataTransfer.files].filter(file => file.type.startsWith('image/')); if (!files.length) return; event.preventDefault(); if (map.get().state.board.edits) void putImages(map, files, map.at({ x: event.clientX, y: event.clientY })); };
 return <PlaceContext value={place}><MapContext value={map}><PainterContext value={paint}><ReactFlowProvider>
  <div className="wb-beside" onKeyDown={keys}>
  <section ref={box} className="wb" aria-label={say('whiteboard')} onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }} onDrop={drop}>
   <Tree home={home} />
   <Flow paint={paint} box={box} overview={overview} own={own} node={node} />
   <Title back={back} />
   <Bar className="wb-bar--board" actions={boardActions} label={say('boardTools')} />
   <Bar className="wb-bar--place" actions={placeActions} label={say('placeTools')} />
   <Bar className="wb-bar--node" actions={nodeActions} label={say('nodeTools')} />
   <Offer /><Hint /><AgentHere /><CameUnread />
   <Zoom box={box} overview={overview} setOverview={setOverview} />
   <Menu />
  </section>
  <NodePanel />
  </div>
  <Works /><Day /><NowLooks /><Making /><Walk />
 </ReactFlowProvider></PainterContext></MapContext></PlaceContext>;
}
