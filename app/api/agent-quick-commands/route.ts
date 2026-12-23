import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { agentEngine } from '@/lib/engine/handle.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// An Agent's quick commands (#3707 closing slice; design-reference-layout/app/agent-settings.js "Quick commands"): any
// Member who sees the Agent reads its alias quick commands; only an Administrator adds or removes one, on the Agent's
// own Engine profile through gtmworks's plugin route (lib/engine/quick-commands.mjs). A shell quick command is never
// written or shown (ADR 0018); gtmworks stores none of them.
const file = 'app/api/agent-quick-commands/route.ts';
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const refused: Record<string, [string, number]> = {
 invalid: ['quickCommandsInvalid', 400], exists: ['quickCommandsExists', 409],
 missing: ['quickCommandsMissing', 404], refused: ['quickCommandsNotAllowed', 403],
 older: ['agentsOlder', 409], unreachable: ['quickCommandsFailed', 502], failed: ['quickCommandsFailed', 502],
};

async function targetOf(db: Awaited<ReturnType<typeof supabase>>, company: string, agent: string) {
 const target = await agentEngine(db, { company, agent });
 if (target.state === 'noEngine') return { error: 'quickCommandsNoEngine', status: 502 };
 if (target.state !== 'found') return { error: 'quickCommandsMissing', status: target.state === 'missing' ? 404 : 502 };
 return { engine: target.engine };
}

export async function GET(request: NextRequest) {
 try {
  const db = await supabase(); const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'quickCommandsNotAllowed' }, 401);
  const query = request.nextUrl.searchParams; const company = query.get('company'), agent = query.get('agent');
  if (!isUuid(company) || !isUuid(agent)) return reply({ error: 'quickCommandsInvalid' }, 400);
  if (!await routeAllowed(db, file, 'GET', company, user.id)) return reply({ error: 'quickCommandsNotAllowed' }, 403);
  const found = await targetOf(db, company, agent); if ('error' in found) return reply({ error: found.error }, found.status);
  const read = await found.engine.quickCommands.read();
  if (read.state !== 'found') { const [error, status] = refused[read.state] ?? ['quickCommandsFailed', 502]; return reply({ error }, status); }
  return reply({ commands: read.commands });
 } catch { return reply({ error: 'quickCommandsFailed' }, 502); }
}

export async function POST(request: NextRequest) {
 try {
  const db = await supabase(); const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'quickCommandsNotAllowed' }, 401);
  if (!request.headers.get('content-type')?.startsWith('application/json') || crossSiteWrite(request.headers)) return reply({ error: 'quickCommandsNotAllowed' }, 403);
  const raw = await request.text(); if (raw.length > 4000) return reply({ error: 'quickCommandsInvalid' }, 400);
  const body = JSON.parse(raw) as { company?: unknown; agent?: unknown; action?: unknown; name?: unknown; target?: unknown };
  if (!isUuid(body.company) || !isUuid(body.agent)) return reply({ error: 'quickCommandsInvalid' }, 400);
  if (!await routeAllowed(db, file, 'POST', body.company, user.id)) return reply({ error: 'quickCommandsNotAllowed' }, 403);
  const found = await targetOf(db, body.company, body.agent); if ('error' in found) return reply({ error: found.error }, found.status);
  const done = body.action === 'create' ? await found.engine.quickCommands.add({ name: body.name as string, target: body.target as string })
   : body.action === 'remove' ? await found.engine.quickCommands.remove(body.name as string)
   : null;
  if (!done) return reply({ error: 'quickCommandsInvalid' }, 400);
  if (done.state === 'saved') return reply({ ok: true, commands: done.commands });
  const [error, status] = refused[done.state] ?? ['quickCommandsFailed', 502];
  return reply({ error }, status);
 } catch { return reply({ error: 'quickCommandsInvalid' }, 400); }
}
