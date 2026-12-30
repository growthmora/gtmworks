import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { markRead, marksAtMost } from '@/lib/conversation-read';
import { isUuid } from '@/lib/uuid.mjs';

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const file = 'app/api/conversation-read/route.ts';

// The read mark an open page makes by itself, as a Conversation is opened or left and as a reply lands in the open one
// (app/recent-chats.tsx). It is a route and not a server action (#5250): a page left open across an update knows only
// the actions of the build that drew it, which the running one refuses, while a route's address is the same in every
// build. `person` is the one the page was drawn for, so after another tab signed in as someone else it marks nothing.
export async function POST(request: NextRequest) {
 try {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({ error: 'conversationReadInvalid' }, 400);
  const db = await supabase(); const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'signedOut' }, 401);
  const { company, person, chats, shown } = body;
  if (!isUuid(company) || !isUuid(person)) return reply({ error: 'conversationReadInvalid' }, 400);
  if (person !== user.id) return reply({ error: 'readerChanged' }, 409);
  const permission = await routePermission(db, file, 'POST', company, user.id);
  if (permission === 'failed') return reply({ error: 'conversationReadUnavailable' }, 503);
  if (permission === 'refused') return reply({ error: 'conversationReadRefused' }, 404);
  if (!Array.isArray(chats) || !chats.length || chats.length > marksAtMost || !chats.every(isUuid)) return reply({ error: 'conversationReadInvalid' }, 400);
  const marked = await markRead(db, company, chats, true, shown);
  if ('error' in marked) { logActionFailure('conversation-read', marked.error); return reply({ error: 'conversationReadUnavailable' }, 503); }
  return reply(marked);
 } catch (error) { logActionFailure('conversation-read', error, { outcome: 'threw' }); return reply({ error: 'conversationReadUnavailable' }, 503); }
}
