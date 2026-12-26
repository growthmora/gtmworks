import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { agentEngine } from '@/lib/engine/handle.mjs';
import { eventAddress } from '@/lib/agent-events.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { logWebhookChange } from '@/lib/webhook-log.mjs';

// Incoming webhooks that wake one Agent (#3707 closing slice; design-reference-layout/app/agent-tools.js "Webhooks that
// wake it"): any Member who sees the Agent reads its webhooks; only an Administrator adds, toggles or removes
// one, and the Engine's own routes do the work (lib/engine/webhooks.mjs). No webhook is stored in gtmworks. Each webhook's
// address is the app's own public door (#4203, lib/agent-events.mjs), never the Engine's. Each act the Engine did is a line of the
// Activity log with the Administrator, the Agent and the webhook's name, never its secret (#5335, lib/webhook-log.mjs).
const file = 'app/api/agent-webhooks/route.ts';
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const refused: Record<string, [string, number]> = { older: ['agentsOlder', 409], refused: ['webhooksNotAllowed', 403], unreachable: ['webhooksFailed', 502], failed: ['webhooksFailed', 502], missing: ['webhooksAgentMissing', 404], gone: ['webhooksGone', 404], invalid: ['webhooksInvalid', 400], taken: ['webhooksNameTaken', 409], saved: ['', 200] };

async function engineOfAgent(db: Awaited<ReturnType<typeof supabase>>, company: string, agent: string) {
 const target = await agentEngine(db, { company, agent });
 if (target.state !== 'found') return { error: target.state === 'missing' ? 'webhooksAgentMissing' : 'webhooksFailed', status: target.state === 'missing' ? 404 : 502 };
 return { engine: target.engine };
}

export async function GET(request: NextRequest) {
 try {
  const db = await supabase(); const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'webhooksNotAllowed' }, 401);
  const query = request.nextUrl.searchParams; const company = query.get('company'), agent = query.get('agent');
  if (!isUuid(company) || !isUuid(agent)) return reply({ error: 'webhooksInvalid' }, 400);
  if (!await routeAllowed(db, file, 'GET', company, user.id)) return reply({ error: 'webhooksNotAllowed' }, 403);
  const found = await engineOfAgent(db, company, agent); if ('error' in found) return reply({ error: found.error }, found.status);
  const read = await found.engine.webhooks.read();
  if (read.state !== 'found') { const [error, status] = refused[read.state] ?? ['webhooksFailed', 502]; return reply({ error }, status); }
  return reply({ items: read.items!.map((item: { name: string }) => ({ ...item, url: eventAddress(agent, item.name) })) });
 } catch { return reply({ error: 'webhooksFailed' }, 502); }
}

export async function POST(request: NextRequest) {
 try {
  const db = await supabase(); const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'webhooksNotAllowed' }, 401);
  if (!request.headers.get('content-type')?.startsWith('application/json') || crossSiteWrite(request.headers)) return reply({ error: 'webhooksNotAllowed' }, 403);
  const raw = await request.text(); if (raw.length > 12000) return reply({ error: 'webhooksInvalid' }, 400);
  const body = JSON.parse(raw) as Record<string, unknown>;
  if (!isUuid(body.company) || !isUuid(body.agent)) return reply({ error: 'webhooksInvalid' }, 400);
  if (!await routeAllowed(db, file, 'POST', body.company as string, user.id)) return reply({ error: 'webhooksNotAllowed' }, 403);
  const found = await engineOfAgent(db, body.company as string, body.agent as string); if ('error' in found) return reply({ error: found.error }, found.status);
  const action = body.action;
  const log = async (did: 'made' | 'switched_off' | 'switched_on' | 'deleted', done: { state: string; kept?: boolean }) => {
   if (done.kept) await logWebhookChange(db, { company: body.company as string, agent: body.agent as string, did, webhook: String(body.name).trim().toLowerCase() });
  };
  if (action === 'create') {
   const done = await found.engine.webhooks.create({ name: body.name as string, events: Array.isArray(body.events) ? body.events as string[] : [], prompt: body.prompt as string });
   await log('made', done);
   return done.state === 'saved' ? reply({ ok: true, item: { ...done.item!, url: eventAddress(body.agent as string, done.item!.name) }, secret: done.secret }) : reply({ error: refused[done.state]?.[0] ?? 'webhooksFailed' }, refused[done.state]?.[1] ?? 502);
  }
  if (action === 'toggle') { const done = await found.engine.webhooks.toggle({ name: body.name as string, enabled: body.enabled === true }); await log(body.enabled === true ? 'switched_on' : 'switched_off', done); return done.state === 'saved' ? reply({ ok: true }) : reply({ error: refused[done.state]?.[0] ?? 'webhooksFailed' }, refused[done.state]?.[1] ?? 502); }
  if (action === 'remove') { const done = await found.engine.webhooks.remove(body.name as string); await log('deleted', done); return done.state === 'saved' ? reply({ ok: true }) : reply({ error: refused[done.state]?.[0] ?? 'webhooksFailed' }, refused[done.state]?.[1] ?? 502); }
  return reply({ error: 'webhooksInvalid' }, 400);
 } catch { return reply({ error: 'webhooksInvalid' }, 400); }
}
