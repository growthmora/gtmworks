import type { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { caller, refused, reply } from '@/lib/whiteboards/caller';
import { listBoards, makeBoard } from '@/lib/whiteboards/server.mjs';

// The whiteboards of a Company a person may see, and a new one (#5050, ADR 0091).
const file = 'app/api/whiteboards/route.ts';
export async function GET(request: NextRequest) {
 try {
  const asked = await caller(request, request.nextUrl.searchParams.get('company'), (db, company, person) => routePermission(db, file, 'GET', company, person));
  if ('refused' in asked) return asked.refused;
  const { data, error } = await listBoards(asked.db, asked.company);
  return error ? refused(error) : reply({ boards: data, person: asked.person });
 } catch (error) { return refused(error); }
}
export async function POST(request: NextRequest) {
 try {
  const body = await request.json().catch(() => null) as { company?: unknown } | null;
  const asked = await caller(request, body?.company, (db, company, person) => routePermission(db, file, 'POST', company, person));
  if ('refused' in asked) return asked.refused;
  const { data, error } = await makeBoard(asked.db, asked.company);
  return error ? refused(error) : reply({ id: data }, 201);
 } catch (error) { return refused(error); }
}
