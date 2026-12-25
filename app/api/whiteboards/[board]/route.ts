import type { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { nudge } from '@/lib/whiteboards/nudge.mjs';
import { applyChange, readBoard, sinceOf } from '@/lib/whiteboards/server.mjs';
import { caller, refused, reply } from '@/lib/whiteboards/caller';

// One whiteboard (#5050, ADR 0090): what is on it, or came after the change a page holds (GET), a change of it (PATCH), what a
// person does with the whole board (POST: share, private, archive, restore, copy) and its end (DELETE).
const file = 'app/api/whiteboards/[board]/route.ts';
type At = { params: Promise<{ board: string }> };
const notFound = () => reply({ error: 'whiteboardNotFound' }, 404);
export async function GET(request: NextRequest, { params }: At) {
 try {
  const { board } = await params; if (!isUuid(board)) return notFound();
  const asked = await caller(request, request.nextUrl.searchParams.get('company'), (db, company, person) => routePermission(db, file, 'GET', company, person));
  if ('refused' in asked) return asked.refused;
  const read = await readBoard(asked.db, board, sinceOf(request.nextUrl.searchParams.get('since')));
  return 'error' in read ? refused(read.error) : reply(read.answer);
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
   const { data, error } = await asked.db.rpc('whiteboard_copy', { b: board, name: typeof body.name === 'string' ? body.name : '' });
   return error ? refused(error) : reply({ id: data }, 201);
  }
  const { error } = body?.do === 'share' || body?.do === 'private' ? await asked.db.rpc('whiteboard_share', { b: board, on_company: body.do === 'share' })
   : body?.do === 'archive' || body?.do === 'restore' ? await asked.db.rpc('whiteboard_archive', { b: board, away: body.do === 'archive' }) : { error: { code: '22023' } };
  if (error) return refused(error);
  nudge(board); return reply({ done: true });
 } catch (error) { return refused(error); }
}
export async function DELETE(request: NextRequest, { params }: At) {
 try {
  const { board } = await params; if (!isUuid(board)) return notFound();
  const asked = await caller(request, request.nextUrl.searchParams.get('company'), (db, company, person) => routePermission(db, file, 'DELETE', company, person));
  if ('refused' in asked) return asked.refused;
  const { error } = await asked.db.rpc('whiteboard_delete', { b: board });
  if (error) return refused(error);
  nudge(board); return reply({ done: true });
 } catch (error) { return refused(error); }
}
