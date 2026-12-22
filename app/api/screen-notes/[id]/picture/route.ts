import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { noteRefusal } from '@/lib/screen-notes.mjs';

// A Screen note's picture (#4104, ADR 0077): the note's own row is read under its rules, then the private bucket's
// policy gives the same people its bytes: its person and the Company's Administrators, nobody else.
const empty = (status = 404) => new NextResponse(null, { status, headers: { 'Cache-Control': 'no-store' } });
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
 try {
  const { id } = await params;
  const db = await supabase();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return empty(401);
  if (!isUuid(id)) return empty(404);
  const company = request.nextUrl.searchParams.get('company');
  if (!isUuid(company)) return empty(404);
  const allowed = await routePermission(db, 'app/api/screen-notes/[id]/picture/route.ts', 'GET', company, user.id);
  if (allowed !== 'allowed') return empty(404);
  const { data: row, error } = await db.from('screen_notes').select('picture').eq('id', id).eq('company_id', company).maybeSingle();
  if (error || !row || typeof row.picture !== 'string') return empty(noteRefusal(error)?.status === 403 ? 403 : 404);
  const { data: file, error: fileError } = await db.storage.from('screen-notes').download(row.picture);
  if (fileError || !file) return empty(404);
  const ext = row.picture.split('.').pop();
  const type = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  return new NextResponse(file.stream(), { headers: { 'Content-Type': type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" } });
 } catch { return empty(404); }
}
