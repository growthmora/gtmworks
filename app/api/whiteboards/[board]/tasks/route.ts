import type { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { sinceOf } from '@/lib/whiteboards/server.mjs';
import { makeNodeTask, type Made } from '@/lib/whiteboards/tasks.mjs';
import { refused } from '@/lib/whiteboards/caller';
import { reply, writing } from '../../../board/guard';

// One node of a whiteboard made into a Task that waits for those of others (#5149): the window that makes a whole branch asks for
// each in turn, so it can say how far it came and go on from there. The Kanban board is the one the address names, and the line, the
// board and the Role are checked by the guard and the reads that one Task's own form goes through (app/api/board/cards). The answer
// is what changed on the whiteboard, the node joined to its Task.
const file = 'app/api/whiteboards/[board]/tasks/route.ts';
const says: Record<Exclude<Made['state'], 'made' | 'joined' | 'refused'>, [string, number]> = { invalid: ['cardInvalid', 400], assigneeInvalid: ['cardAssigneeInvalid', 400], lineInvalid: ['cardLineInvalid', 400], parentInvalid: ['cardParentInvalid', 409], before: ['whiteboardTaskBefore', 409],
 gone: ['whiteboardNotFound', 404], readOnly: ['whiteboardReadOnly', 403], noEngine: ['boardNoEngine', 503], unreachable: ['boardUnreachable', 503], failed: ['boardUnreachable', 503], notKept: ['cardNotKept', 500], notJoined: ['whiteboardFailed', 500] };
// A Task's title and description at worst, each unit of them escaped as `\uXXXX`, and the ids of all it can wait for.
const limit = { raw: 220000, error: 'cardInvalid' };

export async function POST(request: NextRequest, { params }: { params: Promise<{ board: string }> }) {
 try {
  const { board } = await params;
  const who = await writing(request, ({ db, company, person }) => routePermission(db, file, 'POST', company, person), limit); if ('answer' in who) return who.answer;
  const { db, company, person, sent } = who;
  const made = await makeNodeTask(db, { company, person, board, kanban: who.board, node: sent.node, after: sent.after ?? [], title: sent.title, description: sent.description, assignee: sent.assignee, line: sent.line, since: sinceOf(sent.since) });
  if (made.state === 'refused') return refused(made.error);
  if (made.state === 'made' || made.state === 'joined') return reply({ [made.state]: true, changes: made.answer });
  const [error, status] = says[made.state]; return reply({ error }, status);
 } catch (error) { return refused(error); }
}
