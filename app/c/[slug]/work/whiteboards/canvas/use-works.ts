import { useEffect } from 'react';
import { cardAddress } from '@/lib/card-address';
import { joinRead } from '@/lib/whiteboards/joins.mjs';
import type { Loose, Work } from './store-loose';
import type { BoardMap } from './store';
import { useBoard } from './use-map';

const every = 8000;
/** How the work the nodes are joined to is going (#5053): all of it in one request every 8 seconds while the page is in sight and
 * there is any, at once when a node is joined, and nothing at all from a hidden tab. */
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
   const read = await fetch('/api/whiteboards/works', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company, joins: now, may }), signal: AbortSignal.timeout(20000) }).then(async response => response.ok ? await response.json() as { works: Record<string, Work>, may?: Loose['may'] } : null, () => null);
   asking = false; if (over) return; if (read?.may) knows = true;
   // What could not be read says so, but for what was read a moment ago and is being asked for again.
   const kept = map.get().works; map.works(new Map(now.map(join => { const work = read?.works[join] ?? kept.get(join) ?? { state: 'unread' as const }; return [join, work.state === 'found' ? { ...work, href: address(slug, join) } : work]; })), read?.may);
   if (again) { again = false; void ask(); return; }
   timer = setTimeout(() => void ask(), every);
  };
  const seen = () => { if (document.visibilityState === 'hidden') clearTimeout(timer); else void ask(); };
  const quiet = map.subscribe(() => { if (joins().join() !== had) { had = joins().join(); queueMicrotask(() => void ask()); } });
  map.asks(() => void ask()); document.addEventListener('visibilitychange', seen); void ask();
  return () => { over = true; clearTimeout(timer); quiet(); document.removeEventListener('visibilitychange', seen); };
 }, [map, slug, company]);
}
/** Where a joined piece of work opens. */
export function address(slug: string, join: string) { const read = joinRead(join); return read?.kind === 'task' ? cardAddress(slug, read.id, read.board === 'default' ? undefined : read.board) : `/c/${slug}/plan/c/${read?.id ?? ''}`; }
