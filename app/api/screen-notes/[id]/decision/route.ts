import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { noteRefusal } from '@/lib/screen-notes.mjs';

// An Administrator approves or drops a waiting Screen note (#4104): approval sends it on, dropping closes it with why.
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
 try {
  const { id } = await params;
  const db = await supabase();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'signedOut' }, 401);
  if (crossSiteWrite(request.headers)) return reply({ error: 'screenNoteNotAllowed' }, 403);
  if (!isUuid(id)) return reply({ error: 'screenNoteInvalid' }, 400);
  const body = await request.json().catch(() => null) as { company?: unknown; action?: unknown; reason?: unknown } | null;
  const company = typeof body?.company === 'string' ? body.company : '';
  if (!isUuid(company) || (body?.action !== 'approve' && body?.action !== 'drop')) return reply({ error: 'screenNoteInvalid' }, 400);
  const allowed = await routePermission(db, 'app/api/screen-notes/[id]/decision/route.ts', 'POST', company, user.id);
  if (allowed !== 'allowed') return reply({ error: allowed === 'failed' ? 'screenNoteFailed' : 'screenNoteNotAllowed' }, allowed === 'failed' ? 503 : 403);
  const { error } = await db.rpc('decide_screen_note', { n: id, approve: body.action === 'approve', why: typeof body.reason === 'string' ? body.reason : null });
  if (error) { const note = noteRefusal(error); return reply({ error: note?.reason ?? 'screenNoteFailed' }, note?.status ?? 500); }
  return reply({ state: body.action === 'approve' ? 'sent' : 'closed' });
 } catch { return reply({ error: 'screenNoteFailed' }, 500); }
}
