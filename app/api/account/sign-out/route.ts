import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { logActionFailure } from '@/lib/diagnostics.mjs';

// Signing out, for the Plan board's Switch accounts page (#2583): `{"all":false}` ends this browser's session alone (Add
// another account, which then opens gtmworks's sign-in), `{"all":true}` ends every session of the person on every device
// (Log out of all accounts), so another browser signed in as them is signed out on its next request. The auth service
// does both; the cookies of this browser are cleared with the answer.
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: NextRequest) {
 try {
  const db = await supabase();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'signedOut' }, 401);
  const allowed = await routePermission(db, 'app/api/account/sign-out/route.ts', 'POST', null, user.id);
  if (allowed !== 'allowed') return reply({ error: 'notAllowed' }, allowed === 'failed' ? 503 : 403);
  if (!request.headers.get('content-type')?.startsWith('application/json') || crossSiteWrite(request.headers)) return reply({ error: 'notAllowed' }, 403);
  const sent = await request.json().catch(() => null);
  const { error } = await db.auth.signOut({ scope: sent?.all === true ? 'global' : 'local' });
  if (error) { logActionFailure('signOut', error); return reply({ error: 'signOutFailed' }, 500); }
  return reply({ signedOut: true, all: sent?.all === true });
 } catch { return reply({ error: 'signOutFailed' }, 500); }
}
