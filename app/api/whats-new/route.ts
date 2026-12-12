import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { shippedWhatsNew } from '@/lib/whats-new.mjs';

// What's new as this build ships it (#2451), for any signed-in person: the Plan board's top bar draws it in its What's
// new menu, newest first, in the person's language, from the same entries Settings › About reads (lib/whats-new.mjs).
// It names no Company and says nothing of an update, which stays the install owner's (app/api/update/route.ts).
export const dynamic = 'force-dynamic';
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET() {
 try {
  const db = await supabase();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'signedOut' }, 401);
  const allowed = await routePermission(db, 'app/api/whats-new/route.ts', 'GET', null, user.id);
  if (allowed !== 'allowed') return reply({ error: 'notAllowed' }, allowed === 'failed' ? 503 : 403);
  return reply({ entries: shippedWhatsNew() });
 } catch { return reply({ error: 'failed' }, 502); }
}
