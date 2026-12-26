import type { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { applyChange, changeWhole, copyBoard, readBoard, sinceOf } from '@/lib/whiteboards/server.mjs';
import { proposedIn } from '@/lib/whiteboards/doc.mjs';
import { copyBoardImages } from '@/lib/whiteboards/images.mjs';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { caller, refused, reply } from '@/lib/whiteboards/caller';

// One whiteboard (#5050, ADR 0091): what is on it, or came after the change a page holds (GET; `proposed`: only which of its nodes wait
// for a person's yes, for its card in a chat, #5242), a change of it (PATCH), what a
// person does with the whole board (POST: share, private, archive, restore, copy) and its end (DELETE).
const file = 'app/api/whiteboards/[board]/route.ts';
type At = { params: Promise<{ board: string }> };
const notFound = () => reply({ error: 'whiteboardNotFound' }, 404);
export async function GET(request: NextRequest, { params }: At) {
 try {
  const { board } = await params; if (!isUuid(board)) return notFound();
  const asked = await caller(request, request.nextUrl.searchParams.get('company'), (db, company, person) => routePermission(db, file, 'GET', company, person));
  if ('refused' in asked) return asked.refused;
  const waiting = request.nextUrl.searchParams.has('proposed');
  const read = await readBoard(asked.db, board, waiting ? 0 : sinceOf(request.nextUrl.searchParams.get('since')));
  if ('error' in read) return refused(read.error);
  return reply(waiting ? { board: read.answer.board, proposed: proposedIn(read.answer) } : { ...read.answer, person: asked.person });
 } catch (error) { return refused(error); }
}
export async function PATCH(request: NextRequest, { params }: At) {
 try {
  const { board } = await params; if (!isUuid(board)) return notFound();
  const body = await request.json().catch(() => null) as { company?: unknown, acts?: unknown, since?: unknown } | null;
  const asked = await caller(request, body?.company, (db, company, person) => routePermission(db, file, 'PATCH', company, person));
  if ('refused' in asked) return asked.refused;
  const done = await applyChange(asked.db, { board, acts: body?.acts, since: sinceOf(body?.since) });
  return 'error' in done ? refused(done.error) : reply(done.answer);
 } catch (error) { return refused(error); }
}
export async function POST(request: NextRequest, { params }: At) {
 try {
  const { board } = await params; if (!isUuid(board)) return notFound();
  const body = await request.json().catch(() => null) as { company?: unknown, do?: unknown, name?: unknown } | null;
  const asked = await caller(request, body?.company, (db, company, person) => routePermission(db, file, 'POST', company, person));
  if ('refused' in asked) return asked.refused;
  if (body?.do === 'copy') {
   const { data, error } = await copyBoard(asked.db, board, typeof body.name === 'string' ? body.name : '');
   if (error) return refused(error);
   // An image that could not come along is said so where it is; the copy is made.
   await copyBoardImages(asked.db, board, data).catch(failed => logActionFailure('whiteboard images', failed));
   return reply({ id: data }, 201);
  }
  // Its end has a method of its own.
  const { error } = await changeWhole(asked.db, board, body?.do === 'delete' ? null : body?.do);
  return error ? refused(error) : reply({ done: true });
 } catch (error) { return refused(error); }
}
export async function DELETE(request: NextRequest, { params }: At) {
 try {
  const { board } = await params; if (!isUuid(board)) return notFound();
  const asked = await caller(request, request.nextUrl.searchParams.get('company'), (db, company, person) => routePermission(db, file, 'DELETE', company, person));
  if ('refused' in asked) return asked.refused;
  const { error } = await changeWhole(asked.db, board, 'delete');
  return error ? refused(error) : reply({ done: true });
 } catch (error) { return refused(error); }
}
