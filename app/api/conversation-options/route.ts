import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { readableConversation, conversationForAct } from '@/lib/conversation-access';
import { agentEngine } from '@/lib/engine/handle.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import type { Offered } from '@/lib/engine/models.mjs';
import { choosesModel } from '@/lib/conversation-choice';
import { offeredModels, readModelAccess } from '@/lib/provider-models.mjs';

// A Conversation's own options and context gauge (#3707 closing slice), and the choice of its model and thinking level (#5604, ADR
// 0111). Any Member who may read the Conversation reads its gauge and whether its reasoning shows, and one who may write changes the
// last. Its model, Provider, thinking level and fast mode, and with `models=1` the models a pick may name, are read and changed by
// the Conversation's own person alone, while a Manager or an Administrator (lib/conversation-choice.ts). `choice=1` reads only what
// the control beside the box draws, from the stored session, so opening a Conversation opens no session. Each change is the Engine's
// session's alone (config.set), never the Agent's profile's. Nothing is stored in gtmworks.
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

// The models the Company's switched-on Providers offer, of those the Engine lists; null when that could not be read.
function offeredTo(db: Awaited<ReturnType<typeof supabase>>, company: string): Offered {
 const access = readModelAccess(db, { company }).catch(() => null);
 return async rows => { const read = await access; return read && offeredModels(rows, read); };
}
// What a person who may not pick the model reads of the options and the use.
const shownOnly = (options: object) => ({ showReasoning: (options as { showReasoning?: boolean }).showReasoning === true });
function withoutModel(usage: object) { const kept: Record<string, unknown> = { ...usage }; delete kept.model; return kept; }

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
  const chooses = await choosesModel(db, { company, person: user.id, owner: found.row.person_id });
  const session = found.row.hermes_session_id, of = { company, agent: found.row.agent_id! }, listed = query.get('models') === '1' && chooses;
  if (query.get('choice') === '1') {
   if (!chooses) return reply({ error: 'chatChoiceNotAllowed' }, 403);
   // The list open, a pick comes next: the session is opened meanwhile, as its agent takes seconds to build.
   if (listed) void target.engine.turns.open({ conversation, session, resumeOnly: true, of }).catch(() => null);
   const [now, models] = await Promise.all([target.engine.turns.choice({ conversation, session, agent: listed, tell: true }), listed ? target.engine.models.offered(offeredTo(db, company)) : null]);
   if (now.state === 'found') return reply({ state: 'found', choice: now.choice, ...(now.moved ? { moved: now.moved } : {}), ...(listed ? { models } : {}) });
   return now.state === 'notOpen' ? reply({ state: 'notOpen' }) : reply({ error: 'chatOptionFailed' }, 502);
  }
  const read = await target.engine.turns.options({ conversation, session, of, models: listed, ...(listed ? { offered: offeredTo(db, company) } : {}) });
  if (read.state === 'found') return reply({ state: 'found', options: chooses ? read.options : shownOnly(read.options), usage: chooses ? read.usage : withoutModel(read.usage), models: read.models });
  if (read.state === 'notOpen') return reply({ state: 'notOpen' });
  return reply({ error: read.state === 'refused' ? 'chatOptionNotAllowed' : 'chatOptionFailed' }, read.state === 'refused' ? 403 : 502);
 } catch { return reply({ error: 'chatOptionFailed' }, 502); }
}

const keys = ['model', 'effort', 'default', 'fast', 'reasoning'] as const;
const errors: Record<string, [string, number]> = {
 invalid: ['chatOptionInvalid', 400], notOffered: ['chatOptionNotOffered', 400], levelNotOffered: ['chatChoiceLevelNotOffered', 400],
 running: ['chatChoiceRunning', 409], notOpen: ['chatOptionNotOpen', 409], refused: ['chatOptionRefused', 422],
};
// `why`: the Engine's own words for its refusal.
const refused = (state: string, why?: string) => { const [error, status] = errors[state] ?? ['chatOptionFailed', 502]; return reply({ error, ...(why ? { why } : {}) }, status); };

export async function POST(request: NextRequest) {
 try {
  const db = await supabase(); const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'conversationNotAllowed' }, 401);
  if (!request.headers.get('content-type')?.startsWith('application/json') || crossSiteWrite(request.headers)) return reply({ error: 'chatOptionNotAllowed' }, 403);
  const raw = await request.text(); if (raw.length > 2000) return reply({ error: 'chatOptionInvalid' }, 400);
  const body = JSON.parse(raw) as { company?: unknown; conversation?: unknown; key?: unknown; value?: unknown };
  if (!isUuid(body.company) || !isUuid(body.conversation)) return reply({ error: 'chatOptionInvalid' }, 400);
  const key = keys.find(one => one === body.key);
  if (!key) return reply({ error: 'chatOptionInvalid' }, 400);
  if (!await routeAllowed(db, file, 'POST', body.company, user.id)) return reply({ error: 'chatOptionNotAllowed' }, 403);
  const found = await conversationForAct<{ id: string; agent_id: string | null; hermes_session_id: string | null; person_id?: string }>(db, { company: body.company, person: user.id, conversation: body.conversation, columns: rowColumns });
  if (found.state === 'failed') return reply({ error: 'chatOptionFailed' }, 502);
  if (found.state === 'missing') return reply({ error: 'conversationNotFound' }, 404);
  // Its model, fast mode and thinking level cost money on every Turn: its own person's, from Manager up.
  const chooses = await choosesModel(db, { company: body.company, person: user.id, owner: found.row.person_id });
  if (key !== 'reasoning' && !chooses) return reply({ error: 'chatChoiceNotAllowed' }, 403);
  if (!found.row.hermes_session_id) return reply({ error: 'chatOptionNotOpen' }, 409);
  const target = await engineAt(db, body.company, found.row.agent_id);
  if ('error' in target) return reply({ error: target.error }, target.status);
  const at = { conversation: body.conversation, session: found.row.hermes_session_id, of: { company: body.company, agent: found.row.agent_id! } };
  if (key === 'fast' || key === 'reasoning') {
   const done = await target.engine.turns.option({ ...at, key, value: body.value });
   return done.state === 'saved' ? reply({ state: 'saved', options: chooses ? done.options : shownOnly(done.options) }) : refused(done.state);
  }
  const done = await target.engine.turns.choose({ ...at, key, value: body.value, offered: offeredTo(db, body.company) });
  return done.state === 'saved' ? reply({ state: 'saved', choice: done.choice, options: done.options }) : refused(done.state, 'why' in done ? done.why : undefined);
 } catch { return reply({ error: 'chatOptionInvalid' }, 400); }
}
