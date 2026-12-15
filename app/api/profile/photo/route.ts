import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { longestPhoto, photoHref, photoOf } from '@/lib/person-profile.mjs';
import { logActionFailure } from '@/lib/diagnostics.mjs';

// A person's own photo (#3418, Settings › Your profile): PUT sends the photo the page cropped square, its bytes as the
// body; DELETE removes it, and the person's initial is drawn again. Both act on the caller's own photo alone: the file goes
// to their own folder of the private `profile-photos` bucket with their own session (the bucket's policy holds a write to
// that folder), and public.set_photo names it on their own row. Nobody changes another person's photo, an Administrator
// included. A photo over 2 MB, or one whose bytes are not a PNG, a JPEG or a WebP, is refused with why
// (lib/person-profile.mjs photoOf); the bucket refuses both again. `person` says whose page sent it: another tab may have
// signed someone else in since, and that page's photo is not theirs.
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const bucket = 'profile-photos';

/** The body as bytes, or null once it passes the largest photo by a byte, read chunk by chunk so a larger one is never held whole. */
async function boundedBytes(request: NextRequest) {
 if (Number(request.headers.get('content-length') ?? 0) > longestPhoto || !request.body) return request.body ? null : new Uint8Array(0);
 const reader = request.body.getReader();
 const parts: Uint8Array[] = [];
 let size = 0;
 for (;;) {
  const { done, value } = await reader.read();
  if (done) break;
  size += value.byteLength;
  if (size > longestPhoto) { await reader.cancel(); return null; }
  parts.push(value);
 }
 return new Uint8Array(Buffer.concat(parts));
}

async function caller(request: NextRequest, method: 'PUT' | 'DELETE') {
 const db = await supabase();
 const { data: { user } } = await db.auth.getUser();
 if (!user) return { refused: reply({ error: 'signedOut' }, 401) } as const;
 const allowed = await routePermission(db, 'app/api/profile/photo/route.ts', method, null, user.id);
 if (allowed !== 'allowed') return { refused: reply({ error: 'notAllowed' }, allowed === 'failed' ? 503 : 403) } as const;
 if (crossSiteWrite(request.headers)) return { refused: reply({ error: 'notAllowed' }, 403) } as const;
 if (request.nextUrl.searchParams.get('person') !== user.id) return { refused: reply({ error: 'profileOtherPerson' }, 409) } as const;
 return { db, person: user.id } as const;
}

/** The photo the row named before, removed from the bucket now that no row names it; a failure is logged, never answered. */
async function removeOld(db: Awaited<ReturnType<typeof supabase>>, before: unknown) {
 if (typeof before !== 'string' || !before) return;
 const { error } = await db.storage.from(bucket).remove([before]);
 if (error) logActionFailure('profilePhoto', error);
}

export async function PUT(request: NextRequest) {
 try {
  const asked = await caller(request, 'PUT');
  if ('refused' in asked) return asked.refused;
  const { db, person } = asked;
  const bytes = await boundedBytes(request);
  if (bytes === null) return reply({ error: 'photoTooLarge' }, 413);
  const kind = photoOf(bytes);
  if (!kind.ok) return reply({ error: kind.error }, kind.error === 'photoTooLarge' ? 413 : 400);
  const path = `${person}/${randomBytes(16).toString('hex')}.${kind.ext}`;
  const stored = await db.storage.from(bucket).upload(path, bytes, { contentType: kind.type, upsert: false });
  if (stored.error) { logActionFailure('profilePhoto', stored.error); return reply({ error: 'photoSaveFailed' }, 500); }
  const { data: before, error } = await db.rpc('set_photo', { chosen_photo: path });
  if (error) {
   await db.storage.from(bucket).remove([path]);
   logActionFailure('profilePhoto', error);
   return reply({ error: 'photoSaveFailed' }, 500);
  }
  await removeOld(db, before);
  return reply({ photo: photoHref(person, path) });
 } catch { return reply({ error: 'photoSaveFailed' }, 400); }
}

export async function DELETE(request: NextRequest) {
 try {
  const asked = await caller(request, 'DELETE');
  if ('refused' in asked) return asked.refused;
  const { db } = asked;
  const { data: before, error } = await db.rpc('set_photo', { chosen_photo: null });
  if (error) { logActionFailure('profilePhoto', error); return reply({ error: 'photoSaveFailed' }, 500); }
  await removeOld(db, before);
  return reply({ photo: null });
 } catch { return reply({ error: 'photoSaveFailed' }, 400); }
}
