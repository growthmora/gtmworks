import type { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { caller, refused, reply } from '@/lib/whiteboards/caller';
import { mostWorks, worksOf } from '@/lib/whiteboards/works.mjs';

// How the Tasks and Plan cards the nodes of an open whiteboard are joined to are going (#5053, ADR 0092), all in one answer and
// each as the person may read it (lib/whiteboards/works.mjs). Which boards name them is not asked: the right is to the work.
const file = 'app/api/whiteboards/works/route.ts';
export async function POST(request: NextRequest) {
 try {
  const body = await request.json().catch(() => null) as { company?: unknown, joins?: unknown, may?: unknown } | null;
  const asked = await caller(request, body?.company, (db, company, person) => routePermission(db, file, 'POST', company, person));
  if ('refused' in asked) return asked.refused;
  const joins = body?.joins; if (!Array.isArray(joins) || joins.length > mostWorks || joins.some(join => typeof join !== 'string')) return reply({ error: 'whiteboardInvalid' }, 400);
  const works = await worksOf(asked.db, { company: asked.company, person: asked.person, joins, may: body?.may === true });
  return works ? reply(works) : reply({ error: 'whiteboardFailed' }, 503);
 } catch (error) { return refused(error); }
}
