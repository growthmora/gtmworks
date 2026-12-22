import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { noteRefusal } from '@/lib/screen-notes.mjs';

// Send one Screen notes session (#4104): the person's saved notes of that session become `sent` for an Administrator or
// `waiting` for anyone else; the database decides which from the person's Role in the Company.
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
export async function POST(request: NextRequest) {
 try {
  const db = await supabase();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'signedOut' }, 401);
  if (crossSiteWrite(request.headers)) return reply({ error: 'screenNoteNotAllowed' }, 403);
  const body = await request.json().catch(() => null) as { company?: unknown; session?: unknown } | null;
  const company = typeof body?.company === 'string' ? body.company : '';
  if (!isUuid(company) || !isUuid(body?.session)) return reply({ error: 'screenNoteInvalid' }, 400);
  const allowed = await routePermission(db, 'app/api/screen-notes/send/route.ts', 'POST', company, user.id);
  if (allowed !== 'allowed') return reply({ error: allowed === 'failed' ? 'screenNoteFailed' : 'screenNoteNotAllowed' }, allowed === 'failed' ? 503 : 403);
  const { data, error } = await db.rpc('send_screen_notes', { c: company, s: body.session });
  if (error) { const note = noteRefusal(error); return reply({ error: note?.reason ?? 'screenNoteFailed' }, note?.status ?? 500); }
  return reply({ sent: data ?? 0 });
 } catch { return reply({ error: 'screenNoteFailed' }, 500); }
}
