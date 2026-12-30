import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { readableConversation, conversationForAct } from '@/lib/conversation-access';
import { agentEngine } from '@/lib/engine/handle.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// A Conversation's own options and context gauge (#3707 closing slice): its session's model, how much it thinks, fast mode,
// whether its reasoning shows, the Engine's own context count and, asked with `models=1` as the open options are, the models its Agent
// may run on. Any Member who may read the
// Conversation reads them; only a Member who may write changes them, on the Engine's session alone (config.set), never
// on the Agent's profile. Nothing is stored in gtmworks.
const file = 'app/api/conversation-options/route.ts';
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const rowColumns = 'id,agent_id,agent_name,hermes_session_id,person_id';

async function engineAt(db: Awaited<ReturnType<typeof supabase>>, company: string, agent: string | null) {
 if (!agent) return { error: 'chatOptionNoEngine', status: 502 };
 const target = await agentEngine(db, { company, agent });
 if (target.state === 'noEngine') return { error: 'chatOptionNoEngine', status: 502 };
 if (target.state !== 'found') return { error: 'conversationNotFound', status: target.state === 'missing' ? 404 : 502 };
 return { engine: target.engine };
}

export async function GET(request: NextRequest) {
 try {
  const db = await supabase(); const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'conversationNotAllowed' }, 401);
  const query = request.nextUrl.searchParams; const company = query.get('company'), conversation = query.get('conversation');
  if (!isUuid(company) || !isUuid(conversation)) return reply({ error: 'conversationFailed' }, 400);
  if (!await routeAllowed(db, file, 'GET', company, user.id)) return reply({ error: 'conversationNotAllowed' }, 403);
  const found = await readableConversation<{ id: string; agent_id: string | null; hermes_session_id: string | null }>(db, { company, person: user.id, conversation, columns: rowColumns });
  if (found.state === 'failed') return reply({ error: 'conversationUnread' }, 503);
  if (found.state === 'missing') return reply({ error: 'conversationNotFound' }, 404);
  if (!found.row.hermes_session_id) return reply({ state: 'notOpen' });
  const target = await engineAt(db, company, found.row.agent_id);
  if ('error' in target) return reply({ error: target.error }, target.status);
  const read = await target.engine.turns.options({ conversation, session: found.row.hermes_session_id, of: { company, agent: found.row.agent_id! }, models: query.get('models') === '1' });
  if (read.state === 'found') return reply({ state: 'found', options: read.options, usage: read.usage, models: read.models });
  if (read.state === 'notOpen') return reply({ state: 'notOpen' });
  return reply({ error: read.state === 'refused' ? 'chatOptionNotAllowed' : 'chatOptionFailed' }, read.state === 'refused' ? 403 : 502);
 } catch { return reply({ error: 'chatOptionFailed' }, 502); }
}

export async function POST(request: NextRequest) {
 try {
  const db = await supabase(); const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'conversationNotAllowed' }, 401);
  if (!request.headers.get('content-type')?.startsWith('application/json') || crossSiteWrite(request.headers)) return reply({ error: 'chatOptionNotAllowed' }, 403);
  const raw = await request.text(); if (raw.length > 2000) return reply({ error: 'chatOptionInvalid' }, 400);
  const body = JSON.parse(raw) as { company?: unknown; conversation?: unknown; key?: unknown; value?: unknown };
  if (!isUuid(body.company) || !isUuid(body.conversation)) return reply({ error: 'chatOptionInvalid' }, 400);
  if (!['model', 'effort', 'fast', 'reasoning'].includes(String(body.key))) return reply({ error: 'chatOptionInvalid' }, 400);
  if (!await routeAllowed(db, file, 'POST', body.company, user.id)) return reply({ error: 'chatOptionNotAllowed' }, 403);
  const found = await conversationForAct<{ id: string; agent_id: string | null; hermes_session_id: string | null }>(db, { company: body.company, person: user.id, conversation: body.conversation, columns: rowColumns });
  if (found.state === 'failed') return reply({ error: 'chatOptionFailed' }, 502);
  if (found.state === 'missing') return reply({ error: 'conversationNotFound' }, 404);
  if (!found.row.hermes_session_id) return reply({ error: 'chatOptionNotOpen' }, 409);
  const target = await engineAt(db, body.company, found.row.agent_id);
  if ('error' in target) return reply({ error: target.error }, target.status);
  const done = await target.engine.turns.option({ conversation: body.conversation as string, session: found.row.hermes_session_id, of: { company: body.company, agent: found.row.agent_id! }, key: body.key as 'model' | 'effort' | 'fast' | 'reasoning', value: body.value });
  if (done.state === 'saved') return reply({ state: 'saved', options: done.options });
  const errors: Record<string, [string, number]> = {
   invalid: ['chatOptionInvalid', 400], notOffered: ['chatOptionNotOffered', 400],
   notOpen: ['chatOptionNotOpen', 409], refused: ['chatOptionNotAllowed', 403],
   unreachable: ['chatOptionFailed', 502],
  };
  const [error, status] = errors[done.state] ?? ['chatOptionFailed', 502];
  return reply({ error }, status);
 } catch { return reply({ error: 'chatOptionInvalid' }, 400); }
}
