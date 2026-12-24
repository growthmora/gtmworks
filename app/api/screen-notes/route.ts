import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { readWhole } from '@/lib/read-whole.mjs';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { bucket, noteColumns, noteOf, notePeople, noteRefusal, pagePathWithoutSlug, pictureOf, picturePath } from '@/lib/screen-notes.mjs';

// Screen notes (#4104, spec #4103, ADR 0077): a Member's own notes and an Administrator's Company's are read here, and
// a saved note is made here. The database's policies decide who reads which row and its state machine decides what may
// change; the picture goes into the private `screen-notes` bucket, and a failed picture leaves the note saved and says so.
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const refused = (error: { code?: string; message?: string } | null) => {
 const note = noteRefusal(error);
 return note ? reply({ error: note.reason }, note.status) : reply({ error: 'screenNoteFailed' }, 500);
};
async function caller(request: NextRequest, method: 'GET' | 'POST', company: string | null) {
 const db = await supabase();
 const { data: { user } } = await db.auth.getUser();
 if (!user) return { refused: reply({ error: 'signedOut' }, 401) } as const;
 if (!isUuid(company)) return { refused: reply({ error: 'screenNoteInvalid' }, 400) } as const;
 if (method === 'POST' && crossSiteWrite(request.headers)) return { refused: reply({ error: 'screenNoteNotAllowed' }, 403) } as const;
 const allowed = await routePermission(db, 'app/api/screen-notes/route.ts', method, company, user.id);
 if (allowed !== 'allowed') return { refused: reply({ error: allowed === 'failed' ? 'screenNoteFailed' : 'screenNoteNotAllowed' }, allowed === 'failed' ? 503 : 403) } as const;
 return { db, user, company } as const;
}
export async function GET(request: NextRequest) {
 try {
  const company = request.nextUrl.searchParams.get('company');
  const asked = await caller(request, 'GET', company);
  if ('refused' in asked) return asked.refused;
  const { db, company: c } = asked;
  const { error: idleError } = await db.rpc('screen_notes_send_idle', { c });
  if (idleError) logActionFailure('screenNotes', idleError);
  const session = request.nextUrl.searchParams.get('session');
  if (session && !isUuid(session)) return reply({ error: 'screenNoteInvalid' }, 400);
  const { data, error } = await readWhole(() => db.from('screen_notes').select(noteColumns).match({ company_id: c, ...(session ? { session_id: session } : {}) })
   .order('made_at', { ascending: false }).order('id', { ascending: false }));
  if (error) return refused(error);
  const notes = data ?? [];
  const people = await notePeople(db, notes);
  return reply({ notes: notes.map(row => noteOf(row, people)) });
 } catch { return reply({ error: 'screenNoteFailed' }, 500); }
}
export async function POST(request: NextRequest) {
 try {
  const body = await request.json().catch(() => null) as {
   company?: unknown; session?: unknown; words?: unknown; pagePath?: unknown; viewport?: unknown; version?: unknown; errors?: unknown; picture?: unknown; pictureFailed?: unknown; voiceError?: unknown;
   picked?: { kind?: unknown; name?: unknown; role?: unknown; markup?: unknown; box?: unknown };
  } | null;
  if (!body) return reply({ error: 'screenNoteInvalid' }, 400);
  const asked = await caller(request, 'POST', typeof body.company === 'string' ? body.company : null);
  if ('refused' in asked) return asked.refused;
  const { db, user, company } = asked;
  if (!isUuid(body.session)) return reply({ error: 'screenNoteInvalid' }, 400);
  const slugRow = await db.from('companies').select('slug').eq('id', company).maybeSingle();
  const slug = typeof slugRow.data?.slug === 'string' ? slugRow.data.slug : '';
  const pagePath = pagePathWithoutSlug(body.pagePath, slug);
  const picked = body.picked && typeof body.picked === 'object' ? body.picked : {};
  const errors = Array.isArray(body.errors) ? body.errors.filter((one: unknown): one is string => typeof one === 'string').slice(0, 10) : [];
  let picture: string | null = null;
  let pictureFailed = body.pictureFailed === true || body.picture === null && body.pictureFailed === true;
  if (typeof body.picture === 'string' && body.picture) {
   const bytes = pictureOf(body.picture);
   if (!bytes) pictureFailed = true;
   else {
    const path = picturePath(company, user.id, `${randomBytes(16).toString('hex')}.${bytes.ext}`);
    const uploaded = await db.storage.from(bucket).upload(path, bytes.bytes, { contentType: bytes.type, upsert: false });
    if (uploaded.error) { logActionFailure('screenNotes', uploaded.error); pictureFailed = true; }
    else picture = path;
   }
  }
  const { data, error } = await db.rpc('save_screen_note', {
   c: company, s: body.session, w: typeof body.words === 'string' ? body.words : '',
   kind: typeof picked.kind === 'string' ? picked.kind : '', name: typeof picked.name === 'string' ? picked.name : '',
   role: typeof picked.role === 'string' ? picked.role : null, markup: typeof picked.markup === 'string' ? picked.markup : null,
   box: picked.box ?? null, path: pagePath, viewport: body.viewport && typeof body.viewport === 'object' ? body.viewport : null,
   running_version: typeof body.version === 'string' ? body.version : 'unknown', page_errors: errors,
   picture_path: picture, picture_failed_flag: pictureFailed,
   voice_error_text: body.voiceError === 'no_words' || body.voiceError === 'failed' ? body.voiceError : null,
  });
  if (error) {
   if (picture) await db.storage.from(bucket).remove([picture]).catch(() => null);
   return refused(error);
  }
  const { data: row, error: readError } = await db.from('screen_notes').select(noteColumns).eq('id', data).maybeSingle();
  if (readError || !row) return reply({ id: data, saved: true }, 201);
  const people = await notePeople(db, [row]);
  return reply({ note: noteOf(row, people) }, 201);
 } catch { return reply({ error: 'screenNoteFailed' }, 500); }
}
