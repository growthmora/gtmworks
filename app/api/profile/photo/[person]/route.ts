import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// A person's photo (#3418), drawn wherever their initial was: read with the reader's own session, so it answers only for a
// person the reader may see (public.people's policies: themselves and the people of a Company they share) and only the
// file that person's row names now (the bucket's read policy). Anyone else, and a person with no photo, is told none. The
// address carries the photo's own file name (lib/person-profile.mjs photoHref), so the browser keeps it as long as it
// likes: a new photo is a new address.
const none = () => new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
const types: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

export async function GET(_request: NextRequest, { params }: { params: Promise<{ person: string }> }) {
 try {
  const { person } = await params;
  if (!isUuid(person)) return none();
  const db = await supabase();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return new NextResponse(null, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  if (await routePermission(db, 'app/api/profile/photo/[person]/route.ts', 'GET', null, user.id) !== 'allowed') return none();
  const { data: row } = await db.from('people').select('photo').eq('id', person).maybeSingle();
  const photo = typeof row?.photo === 'string' ? row.photo : null;
  if (!photo) return none();
  const { data: file, error } = await db.storage.from('profile-photos').download(photo);
  if (error || !file) return none();
  return new NextResponse(file.stream(), { headers: { 'Content-Type': types[photo.split('.').pop() ?? ''] ?? 'application/octet-stream',
   'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" } });
 } catch { return none(); }
}
