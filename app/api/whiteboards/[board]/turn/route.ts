import type { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { caller, refused, reply } from '@/lib/whiteboards/caller';
import { turnDone, turnOf } from '@/lib/whiteboards/server.mjs';

// What an Agent did to a whiteboard in one turn (#5051, ADR 0092): change by change, for the page to take it back (GET), and
// that it has been taken back (POST).
const file = 'app/api/whiteboards/[board]/turn/route.ts';
type At = { params: Promise<{ board: string }> };
export async function GET(request: NextRequest, { params }: At) {
 try {
  const { board } = await params; const turn = request.nextUrl.searchParams.get('turn'); if (!isUuid(board) || !turn) return reply({ error: 'whiteboardNotFound' }, 404);
  const asked = await caller(request, request.nextUrl.searchParams.get('company'), (db, company, person) => routePermission(db, file, 'GET', company, person));
  if ('refused' in asked) return asked.refused;
  const { data, error } = await turnOf(asked.db, board, turn); return error ? refused(error) : reply({ deeds: data });
 } catch (error) { return refused(error); }
}
export async function POST(request: NextRequest, { params }: At) {
 try {
  const { board } = await params; if (!isUuid(board)) return reply({ error: 'whiteboardNotFound' }, 404);
  const body = await request.json().catch(() => null) as { company?: unknown, turn?: unknown } | null;
  const asked = await caller(request, body?.company, (db, company, person) => routePermission(db, file, 'POST', company, person));
  if ('refused' in asked) return asked.refused;
  if (typeof body?.turn !== 'string') return reply({ error: 'whiteboardInvalid' }, 400);
  const { error } = await turnDone(asked.db, board, body.turn); return error ? refused(error) : reply({ done: true });
 } catch (error) { return refused(error); }
}
