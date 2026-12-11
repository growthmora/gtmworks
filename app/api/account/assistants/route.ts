import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { outsideAssistantGrants, outsideAssistantUses } from '@/lib/outside-assistant.mjs';

// The person's own Outside assistants, for the Plan board's Applications page (#2584, ADR 0051): each assistant they
// authorized, when, and when it last acted, which is also the one token it holds (its sign-in, kept 30 days and renewed
// by use): no second token system beside it. Read as the signed-in person; Supabase Auth lists only their own grants, and
// the last-use rows are theirs by their own policy. A last use that could not be read is said, never drawn as "never".
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET() {
 try {
  const db = await supabase();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'signedOut' }, 401);
  const allowed = await routePermission(db, 'app/api/account/assistants/route.ts', 'GET', null, user.id);
  if (allowed !== 'allowed') return reply({ error: 'notAllowed' }, allowed === 'failed' ? 503 : 403);
  const [grants, uses] = await Promise.all([outsideAssistantGrants(db), outsideAssistantUses(db, user.id)]);
  if (!grants) return reply({ error: 'assistantsReadFailed' }, 500);
  const assistants = grants.map(grant => ({ id: grant.client.id, name: grant.client.name, grantedAt: grant.granted_at, lastUsedAt: uses?.get(grant.client.id) ?? null }));
  return reply({ assistants, usesUnread: uses === null });
 } catch { return reply({ error: 'assistantsReadFailed' }, 500); }
}
