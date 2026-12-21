import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

// A person's own snooze of their Conversations until a time (#3909): kept on each Conversation's own row
// (public.conversations.snoozed_until, snoozed_at, public.snooze_conversations), so their laptop and phone show the
// same. `until` null unsnoozes. Read and written as the signed-in person, whose rows alone the function touches: a
// Conversation another person owns is refused, and `person` is the one the asking page was drawn for, so after another
// tab signed in as someone else this page changes nothing.
const file = 'app/api/conversation-snooze/route.ts';
async function allowed(company: unknown, person: unknown) {
 const db = await supabase(); const { data: { user } } = await db.auth.getUser();
 if (!user) return { refused: reply({ error: 'signedOut' }, 401) };
 if (!isUuid(company) || !isUuid(person)) return { refused: reply({ error: 'conversationSnoozeInvalid' }, 400) };
 if (person !== user.id) return { refused: reply({ error: 'readerChanged' }, 409) };
 const permission = await routePermission(db, file, 'POST', company, user.id);
 if (permission === 'failed') return { refused: reply({ error: 'conversationSnoozeUnavailable' }, 503) };
 if (permission === 'refused') return { refused: reply({ error: 'conversationSnoozeRefused' }, 404) };
 return { db, company };
}

export async function POST(request: NextRequest) {
 try {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({ error: 'conversationSnoozeInvalid' }, 400);
  const checked = await allowed(body.company, body.person);
  if ('refused' in checked) return checked.refused;
  const { db, company } = checked;
  const chats = Array.isArray(body.chats) ? body.chats : null;
  if (!chats || !chats.length || chats.length > 500 || !chats.every(isUuid)) return reply({ error: 'conversationSnoozeInvalid' }, 400);
  let until: string | null = null;
  if (body.until !== null && body.until !== undefined) {
   if (typeof body.until !== 'string') return reply({ error: 'conversationSnoozeInvalid' }, 400);
   const time = Date.parse(body.until);
   if (!Number.isFinite(time)) return reply({ error: 'conversationSnoozeInvalid' }, 400);
   until = new Date(time).toISOString();
  }
  const { data, error } = await db.rpc('snooze_conversations', { c: company, chats, until });
  if (error) return reply({ error: 'conversationSnoozeUnavailable' }, 503);
  const done = ((data || []) as unknown[]).filter((id): id is string => typeof id === 'string');
  return reply({ done });
 } catch { return reply({ error: 'conversationSnoozeUnavailable' }, 503); }
}
