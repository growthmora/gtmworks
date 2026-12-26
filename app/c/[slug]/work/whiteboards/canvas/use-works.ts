import { useEffect } from 'react';
import { cardAddress } from '@/lib/card-address.mjs';
import { joinRead } from '@/lib/whiteboards/joins.mjs';
import type { Work as Read } from '@/lib/whiteboards/works.mjs';
import type { Loose, Work } from './store-loose';
import type { BoardMap } from './store';
import { useBoard } from './use-map';

const every = 8000;
/** How the work the nodes are joined to is going (#5053): all of it in one request every 8 seconds while the page is in sight and
 * there is any, at once when a node is joined, and nothing at all from a hidden tab. What came of a finished Task comes with it, once (#5243). */
export function useWorks(map: BoardMap) {
 const { slug, company } = useBoard();
 useEffect(() => {
  let over = false; let timer: ReturnType<typeof setTimeout> | undefined; let asking = false; let again = false; let knows = false; let had = '';
  const joins = () => [...new Set([...map.get().state.things.values()].flatMap(thing => typeof thing.data.join === 'string' ? [thing.data.join] : []))].sort();
  const ask = async () => {
   clearTimeout(timer); if (over || document.visibilityState === 'hidden') return;
   if (asking) { again = true; return; }
   const now = joins(); had = now.join(); const may = !knows && map.get().state.board.edits; if (!now.length && !may) return;
   asking = true;
   const read = await fetch('/api/whiteboards/works', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company, joins: now, may, held: heldOf(now, map.get().works) }), signal: AbortSignal.timeout(20000) }).then(async response => response.ok ? await response.json() as { works: Record<string, Read>, may?: Loose['may'] } : null, () => null);
   asking = false; if (over) return; if (read?.may) knows = true;
   // What could not be read says so, the last answer let go with it, but for whether it was finished and when: no Decision loses or gains a mark for that.
   const before = map.get().works; map.works(new Map(now.map(join => [join, workNow(read?.works[join] ?? { state: 'unread' }, before.get(join), address(slug, join))])), read?.may);
   if (again) { again = false; void ask(); return; }
   timer = setTimeout(() => void ask(), every);
  };
  const seen = () => { if (document.visibilityState === 'hidden') clearTimeout(timer); else void ask(); };
  const quiet = map.subscribe(() => { if (joins().join() !== had) { had = joins().join(); queueMicrotask(() => void ask()); } });
  map.asks(() => void ask()); document.addEventListener('visibilitychange', seen); void ask();
  return () => { over = true; clearTimeout(timer); quiet(); document.removeEventListener('visibilitychange', seen); };
 }, [map, slug, company]);
}
/** What the page holds already of what came of its Tasks, so it is not sent again. */
function heldOf(joins: string[], works: Loose['works']) { return Object.fromEntries(joins.flatMap(join => { const work = works.get(join); return work?.state === 'found' && work.came?.print ? [[join, work.came.print]] : []; })); }
function workNow(work: Read, had: Work | undefined, href: string): Work {
 if (work.state === 'unread') return had && 'done' in had && had.done ? { state: 'unread', done: true, at: had.at } : work;
 if (work.state !== 'found') return work; const { came, ...rest } = work; const held = had?.state === 'found' ? had.came : undefined;
 return { ...rest, href, ...came && (!('same' in came) ? { came } : held ? { came: held } : {}) };
}
/** Where a joined piece of work opens. */
function address(slug: string, join: string) { const read = joinRead(join); return read?.kind === 'task' ? cardAddress(slug, read.id, read.board === 'default' ? undefined : read.board) : `/c/${slug}/plan/c/${read?.id ?? ''}`; }
