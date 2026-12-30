import type { Answer } from '@/lib/whiteboards/doc.mjs';
import type { BoardMap } from './store';

// The Tasks of a branch made one after another (#5149), each by a request of its own, so the window can say how far it came and go on
// from there. The server makes a node's Task once, however often it is asked (lib/whiteboards/tasks.mjs), so an answer that did not
// come is asked for again.
export type Job = { node: string, after: string[], title: string, description: string, assignee: string, line: string | null };
/** Why one Task was not made: by the server's word, or `before` when what it waits for was not made, `by`. */
export type Why = { why: 'agent' | 'line' | 'parent' | 'gone' | 'other' } | { why: 'before', by: string };
/** How the making ended. `lost`: no answer came; `engine`: gtmworks answered that the Agents' Engine does not; `unsaved`: the whiteboard itself was not saved first; `refused`: the person may not any more. */
export type End = 'done' | 'stopped' | 'lost' | 'engine' | 'unsaved' | 'refused';
type On = { map: BoardMap, company: string, kanban: string, stopped: () => boolean, begins: (node: string) => void, made: (job: Job) => void, had: (job: Job) => void, not: (node: string, why: Why) => void, again?: number[] };

const reasons: Record<string, Exclude<Why, { by: string }>['why']> = { cardAssigneeInvalid: 'agent', cardLineInvalid: 'line', cardParentInvalid: 'parent', whiteboardTaskBefore: 'parent', whiteboardNotFound: 'gone' };
const wait = (ms: number) => new Promise(done => { setTimeout(done, ms); });
/** Whether what the person did on the board has reached the server, which reads the nodes there. */
export const saved = (map: BoardMap, stopped: () => boolean = () => false) => new Promise<boolean>(done => {
 const look = () => { const { saving } = map.get(); if (saving === 'saving' && !stopped()) return; quiet(); clearInterval(clock); done(saving === 'saved'); };
 const clock = setInterval(look, 200); const quiet = map.subscribe(look); void map.flush(); look();
});

export async function makeTasks(jobs: Job[], { map, company, kanban, stopped, begins, made, had, not, again = [1000, 3000] }: On): Promise<End> {
 if (!await saved(map, stopped)) return stopped() ? 'stopped' : 'unsaved';
 const board = map.get().state.board.id; const without = new Set<string>();
 const leave = (node: string, why: Why) => { without.add(node); not(node, why); };
 for (const job of jobs) {
  if (stopped()) return 'stopped';
  // A Task is never made without what it waits for.
  const by = job.after.find(node => without.has(node)); if (by) { leave(job.node, { why: 'before', by }); continue; }
  begins(job.node);
  for (let tries = 0; ; tries += 1) {
   const answer = await fetch(`/api/whiteboards/${board}/tasks?board=${encodeURIComponent(kanban)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company, since: map.since(), ...job }), signal: AbortSignal.timeout(60000) }).catch(() => null);
   const said = await answer?.json().catch(() => null) as { joined?: true, changes?: Answer, error?: string } | null | undefined;
   if (answer?.ok && said?.changes) {
    map.receive(said.changes); // Joined before the first time it was asked: somebody else made it. After an answer was lost it is this press's own.
    if (said.joined && !tries) had(job); else made(job); break;
   }
   if (answer && (answer.status === 401 || answer.status === 403 || said?.error === 'whiteboardArchived')) return 'refused';
   if (answer && said && answer.status < 500 && answer.status !== 429) { leave(job.node, { why: reasons[said.error ?? ''] ?? 'other' }); break; }
   if (tries >= again.length) return said?.error === 'boardNoEngine' || said?.error === 'boardUnreachable' ? 'engine' : 'lost';
   if (stopped()) return 'stopped';
   await wait(again[tries]);
  }
 }
 return 'done';
}
