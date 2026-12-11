import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { profileOf } from '@/lib/person-profile.mjs';

// A person's username and bio (#2582): the Plan board's About form sends them here, and gtmworks keeps them on the
// person (public.people), never in the Plan board's schema. The request runs as the signed-in person, so the table's
// own policy (`person_edit_own`) decides whose row it writes; the table's checks and its unique index repeat the rules
// of lib/person-profile.mjs, so a caller that skips this route cannot store another shape or a username taken.
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
/** Postgres's unique violation, which PostgREST passes on as the error's code. */
const uniqueViolation = '23505';

export async function PUT(request: NextRequest) {
 try {
  const db = await supabase();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'signedOut' }, 401);
  const allowed = await routePermission(db, 'app/api/profile/route.ts', 'PUT', null, user.id);
  if (allowed !== 'allowed') return reply({ error: 'notAllowed' }, allowed === 'failed' ? 503 : 403);
  if (!request.headers.get('content-type')?.startsWith('application/json') || crossSiteWrite(request.headers)) return reply({ error: 'notAllowed' }, 403);
  const raw = await request.text();
  if (raw.length > 8000) return reply({ error: 'profileSaveFailed' }, 400);
  const sent = JSON.parse(raw);
  // The form says whose profile it showed: another tab may have signed someone else in since, and its draft is not theirs.
  if (sent?.person !== user.id) return reply({ error: 'profileOtherPerson' }, 409);
  const checked = profileOf(sent);
  if (!checked.ok) return reply({ error: checked.error }, 400);
  const { data, error } = await db.from('people').update({ username: checked.username, bio: checked.bio }).eq('id', user.id).select('username,bio');
  if (error) return error.code === uniqueViolation ? reply({ error: 'usernameTaken' }, 409) : reply({ error: 'profileSaveFailed' }, 500);
  if (!data?.length) return reply({ error: 'profileSaveFailed' }, 500);
  return reply({ username: checked.username, bio: checked.bio });
 } catch { return reply({ error: 'profileSaveFailed' }, 400); }
}
