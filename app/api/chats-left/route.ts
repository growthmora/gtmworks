import { NextRequest, NextResponse } from 'next/server';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { chatsLeft } from '@/lib/chats-left';
import { routePermission } from '@/lib/route-permissions.mjs';
import { supabase } from '@/lib/supabase';
import { isUuid } from '@/lib/uuid.mjs';

// The signed-in person's chats that ended on a question nobody answered (#5560). GET reads them from the Engine, and says it could not
// rather than leave any out; POST marks the reply a row showed as not needed. Whose each chat is, the database says.
const file = 'app/api/chats-left/route.ts';
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const refuse = (error: string, status: number) => reply({ error }, status);

async function reader(method: 'GET' | 'POST', company: unknown) {
 const db = await supabase(); const { data: { user } } = await db.auth.getUser();
 if (!user) return { refused: refuse('signedOut', 401) };
 if (!isUuid(company)) return { refused: refuse('chatsLeftInvalid', 400) };
 const allowed = await routePermission(db, file, method, company, user.id);
 if (allowed !== 'allowed') return { refused: allowed === 'failed' ? refuse('chatsLeftUnread', 503) : refuse('chatsLeftNotFound', 404) };
 return { db, company, person: user.id };
}

export async function GET(request: NextRequest) {
 try {
  const asked = await reader('GET', request.nextUrl.searchParams.get('company')); if ('refused' in asked) return asked.refused;
  const chats = await chatsLeft(asked.db, asked.company, asked.person);
  return chats ? reply({ chats }) : refuse('chatsLeftUnread', 503);
 } catch { return refuse('chatsLeftUnread', 503); }
}

export async function POST(request: NextRequest) {
 try {
  // A page of another site cannot answer in a person's name, as on every route that writes.
  if (crossSiteWrite(request.headers)) return refuse('chatsLeftNotFound', 403);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!isUuid(body?.chat) || !Number.isSafeInteger(body?.message) || (body?.message as number) < 0) return refuse('chatsLeftInvalid', 400);
  const asked = await reader('POST', body?.company); if ('refused' in asked) return asked.refused;
  // The page was drawn for one person: after another tab signed in as someone else it marks nothing in their name.
  if (body?.person !== asked.person) return refuse('readerChanged', 409);
  const { data, error } = await asked.db.rpc('chat_question_not_needed', { c: asked.company, chat: body.chat, message: body.message });
  return error ? refuse('chatsLeftFailed', 503) : data ? reply({ done: true }) : refuse('chatsLeftNotFound', 404);
 } catch { return refuse('chatsLeftFailed', 503); }
}
