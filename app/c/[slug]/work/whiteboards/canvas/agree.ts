import { toast } from '@/app/toast';
import type { Answer } from '@/lib/whiteboards/doc.mjs';
import { wordsOf } from '@/lib/whiteboards/agreement.mjs';
import type { Thing } from '@/lib/whiteboards/doc.mjs';
import { say, type Say } from '../words';
import { saved } from './make-tasks';
import type { BoardMap } from './store';

// What a person says of a node (#5241): agreed, kept, stopped, taken back, its owner and its day. Each is asked of the server alone,
// which says who and when, and shows once it is kept. None is among what Undo takes back: the toast offers that.
export type Said = 'agree' | 'keep' | 'stop';
const refusals: Record<string, Parameters<Say>[0]> = { whiteboardNodeChanged: 'agreeChanged', whiteboardArchived: 'refusedArchived', whiteboardReadOnly: 'refusedReadOnly' };
/** What each refusal of an Undo says: somebody answered after it. */
const kept: typeof refusals = { ...refusals, whiteboardNodeChanged: 'undoLate', whiteboardNotYours: 'undoLate' };
const answers = { agree: 'nowAgreed', keep: 'nowKept', stop: 'nowStopped' } as const;

async function ask(map: BoardMap, body: { node: string, do: Said | 'back' | 'own', [more: string]: unknown }): Promise<boolean> {
 const { board } = map.get().state; const at = `/api/whiteboards/${board.id}`;
 const response = await fetch(`${at}/marks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company: board.company, since: map.since(), ...body }), signal: AbortSignal.timeout(20000) }).catch(() => null);
 const said = await response?.json().catch(() => null) as { changes?: Answer, error?: string } | null | undefined;
 if (response?.ok && said?.changes) { map.receive(said.changes); return true; }
 toast(say((body.do === 'back' ? kept : refusals)[said?.error ?? ''] ?? 'failed'), { icon: 'x' });
 // It is not what the page showed: what it is now is shown.
 if (said?.error === 'whiteboardNodeChanged') { const now = await fetch(`${at}?company=${board.company}&since=${map.since()}`, { cache: 'no-store' }).then(answer => answer.ok ? answer.json() as Promise<Answer> : null, () => null); if (now?.board) map.receive(now); }
 return false;
}
/** The words are the ones the person has before them; those of their own that are still on their way are saved first. */
export async function mark(map: BoardMap, thing: Thing, what: Said, why = ''): Promise<boolean> {
 const saw = { ...wordsOf(thing.data), mark: thing.marks?.[0]?.id ?? null }; map.finish();
 if (!await saved(map)) { toast(say('failed'), { icon: 'x' }); return false; }
 if (!await ask(map, { node: thing.id, do: what, saw, today: map.get().today, ...what === 'stop' ? { why } : {} })) return false;
 const made = map.get().state.things.get(thing.id)?.marks?.[0]?.id;
 toast(say(answers[what]), { action: { label: say('undo'), run: () => { void ask(map, { node: thing.id, do: 'back', mark: made }).then(done => { if (done) toast(say('markUndone')); }); } } });
 return true;
}
export const own = (map: BoardMap, thing: Thing, { owner, look }: { owner?: string, look?: string }) => ask(map, { node: thing.id, do: 'own', mark: thing.marks?.[0]?.id, owner, look });
/** The people of the Company, any of whom may own a node; null when they could not be read. */
export async function ownersOf(map: BoardMap): Promise<{ id: string, name: string }[] | null> {
 const { board } = map.get().state; const response = await fetch(`/api/whiteboards/${board.id}/marks?company=${board.company}`, { cache: 'no-store', signal: AbortSignal.timeout(20000) }).catch(() => null);
 return response?.ok ? (await response.json().catch(() => null) as { people?: { id: string, name: string }[] } | null)?.people ?? null : null;
}
