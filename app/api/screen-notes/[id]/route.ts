import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { bucket, noteColumns, noteOf, notePeople, noteRefusal } from '@/lib/screen-notes.mjs';

// A saved Screen note is edited or deleted by its own person, until it is handed to an assistant (#4104).
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const file = 'app/api/screen-notes/[id]/route.ts';
async function caller(request: NextRequest, method: 'PATCH' | 'DELETE', id: string) {
 const db = await supabase();
 const { data: { user } } = await db.auth.getUser();
 if (!user) return { refused: reply({ error: 'signedOut' }, 401) } as const;
 if (!isUuid(id)) return { refused: reply({ error: 'screenNoteInvalid' }, 400) } as const;
 if (crossSiteWrite(request.headers)) return { refused: reply({ error: 'screenNoteNotAllowed' }, 403) } as const;
 let company: string | null = null;
 if (method === 'PATCH') {
  const body = await request.clone().json().catch(() => null) as { company?: unknown } | null;
  company = typeof body?.company === 'string' ? body.company : null;
 } else company = request.nextUrl.searchParams.get('company');
 if (!isUuid(company)) return { refused: reply({ error: 'screenNoteInvalid' }, 400) } as const;
 const allowed = await routePermission(db, file, method, company, user.id);
 if (allowed !== 'allowed') return { refused: reply({ error: allowed === 'failed' ? 'screenNoteFailed' : 'screenNoteNotAllowed' }, allowed === 'failed' ? 503 : 403) } as const;
 return { db, company } as const;
}
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
 try {
  const { id } = await params;
  const asked = await caller(request, 'PATCH', id);
  if ('refused' in asked) return asked.refused;
  const { db } = asked;
  const body = await request.json().catch(() => null) as { words?: unknown; voiceError?: unknown } | null;
  if (!body || typeof body.words !== 'string') return reply({ error: 'screenNoteInvalid' }, 400);
  const voiceError = body.voiceError === 'no_words' || body.voiceError === 'failed' ? body.voiceError : null;
  const { error } = await db.rpc('edit_screen_note', { n: id, w: body.words, voice_error_text: voiceError });
  if (error) {
   const note = noteRefusal(error);
   return reply({ error: note?.reason ?? 'screenNoteFailed' }, note?.status ?? 500);
  }
  const { data: row } = await db.from('screen_notes').select(noteColumns).eq('id', id).maybeSingle();
  if (!row) return reply({ saved: true });
  const people = await notePeople(db, [row]);
  return reply({ note: noteOf(row, people) });
 } catch { return reply({ error: 'screenNoteFailed' }, 500); }
}
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
 try {
  const { id } = await params;
  const asked = await caller(request, 'DELETE', id);
  if ('refused' in asked) return asked.refused;
  const { db } = asked;
  const { data: picture, error } = await db.rpc('delete_screen_note', { n: id });
  if (error) {
   const note = noteRefusal(error);
   return reply({ error: note?.reason ?? 'screenNoteFailed' }, note?.status ?? 500);
  }
  if (typeof picture === 'string' && picture) await db.storage.from(bucket).remove([picture]).catch(() => null);
  return reply({ deleted: true });
 } catch { return reply({ error: 'screenNoteFailed' }, 500); }
}
