import type { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { membersToldApart } from '@/lib/same-name.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { caller, refused, reply } from '@/lib/whiteboards/caller';
import { markNode, sinceOf } from '@/lib/whiteboards/server.mjs';

// Agreeing to a node of a whiteboard, keeping it, stopping it, taking that back, and its owner and day (#5241, ADR 0095). Who does
// it and when is the database's to say, so a request that names another person is answered as one that names none. GET: the people of
// the Company, any of whom may own a node.
const file = 'app/api/whiteboards/[board]/marks/route.ts';
type At = { params: Promise<{ board: string }> };
export async function GET(request: NextRequest, { params }: At) {
 try {
  const { board } = await params; if (!isUuid(board)) return reply({ error: 'whiteboardNotFound' }, 404);
  const asked = await caller(request, request.nextUrl.searchParams.get('company'), (db, company, person) => routePermission(db, file, 'GET', company, person));
  if ('refused' in asked) return asked.refused;
  const { data, error } = await asked.db.from('members').select('person_id,role,people(name,username)').eq('company_id', asked.company).is('removed_at', null); if (error) return refused(error);
  const nameOf = (people: unknown) => String((Array.isArray(people) ? people[0] : people as { name?: string } | null)?.name ?? '');
  return reply({ people: membersToldApart(data).map(one => ({ id: String(one.person_id), name: nameOf(one.people) })).filter(one => one.name).sort((a, b) => a.name.localeCompare(b.name)) });
 } catch (error) { return refused(error); }
}
export async function POST(request: NextRequest, { params }: At) {
 try {
  const { board } = await params; if (!isUuid(board)) return reply({ error: 'whiteboardNotFound' }, 404);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const asked = await caller(request, body?.company, (db, company, person) => routePermission(db, file, 'POST', company, person));
  if ('refused' in asked) return asked.refused;
  const { node, do: what, saw, why, today, mark, owner, look } = body ?? {};
  const said = await markNode(asked.db, { board, node, do: what, saw, why, today, mark, owner, look, since: sinceOf(body?.since) });
  return 'error' in said ? refused(said.error) : reply({ changes: said.answer });
 } catch (error) { return refused(error); }
}
