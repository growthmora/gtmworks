import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { companyEngine } from '@/lib/engine/handle.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// Settings › Engine logs and system (#3707 closing slice): the install owner reads the Engine's logs, its host stats and
// its configured hooks, and runs its doctor, security audit and prompt-size actions. Only an Administrator who is the
// install owner. Every call is the Engine's own management route and nothing is stored (ADR 0033, decision 0081).
const file = 'app/api/engine-ops/route.ts';
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const refused: Record<string, [string, number]> = {
 notAllowed: ['engineOpsNotAllowed', 403], noEngine: ['engineOpsNoEngine', 502], unreachable: ['engineOpsFailed', 502],
 failed: ['engineOpsFailed', 502], refused: ['engineOpsNotAllowed', 403], invalid: ['engineOpsInvalid', 400],
};

async function caller(db: Awaited<ReturnType<typeof supabase>>, company: unknown, method: 'GET' | 'POST', user: string) {
 if (!isUuid(company)) return { error: 'engineOpsInvalid', status: 400 };
 if (!await routeAllowed(db, file, method, company, user)) return { error: 'engineOpsNotAllowed', status: 403 };
 const { data } = await db.from('hermes_agents').select('profile').eq('company_id', company).eq('is_default', true).maybeSingle();
 const engine = await companyEngine(company as string, { reader: db });
 const profile = engine && typeof data?.profile === 'string' && data.profile ? engine.on(data.profile) : null;
 if (!profile) return { error: 'engineOpsNoEngine', status: 502 };
 return { profile };
}

export async function GET(request: NextRequest) {
 try {
  const db = await supabase(); const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'engineOpsNotAllowed' }, 401);
  const query = request.nextUrl.searchParams; const company = query.get('company');
  const who = await caller(db, company, 'GET', user.id);
  if ('error' in who) return reply({ error: who.error }, who.status);
  const what = query.get('what') ?? 'logs';
  if (what === 'system') {
   const read = await who.profile.ops.system();
   if (read.state !== 'found') {
    const [error, status] = refused[read.state] ?? ['engineOpsFailed', 502];
    return reply({ error }, status);
   }
   return reply({ system: read.system });
  }
  if (what === 'hooks') {
   const read = await who.profile.ops.hooks();
   if (read.state !== 'found') {
    const [error, status] = refused[read.state] ?? ['engineOpsFailed', 502];
    return reply({ error }, status);
   }
   return reply({ hooks: read.hooks, validEvents: read.validEvents });
  }
  if (what === 'logs') {
   const read = await who.profile.ops.logs({ file: query.get('file') ?? 'agent', level: query.get('level') ?? 'all', lines: 120 });
   if (read.state !== 'found') {
    const [error, status] = refused[read.state] ?? ['engineOpsFailed', 502];
    return reply({ error }, status);
   }
   return reply({ lines: read.lines, entries: read.entries, file: read.file, level: read.level });
  }
  return reply({ error: 'engineOpsInvalid' }, 400);
 } catch { return reply({ error: 'engineOpsFailed' }, 502); }
}

export async function POST(request: NextRequest) {
 try {
  const db = await supabase(); const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'engineOpsNotAllowed' }, 401);
  if (!request.headers.get('content-type')?.startsWith('application/json') || crossSiteWrite(request.headers)) return reply({ error: 'engineOpsNotAllowed' }, 403);
  const raw = await request.text(); if (raw.length > 2000) return reply({ error: 'engineOpsInvalid' }, 400);
  const body = JSON.parse(raw) as { company?: unknown; action?: unknown };
  if (!['doctor', 'audit', 'prompt'].includes(String(body.action))) return reply({ error: 'engineOpsInvalid' }, 400);
  const who = await caller(db, body.company, 'POST', user.id);
  if ('error' in who) return reply({ error: who.error }, who.status);
  const ran = await who.profile.ops.action(body.action as 'doctor' | 'audit' | 'prompt');
  if (ran.state === 'done' || ran.state === 'running') return reply({ state: ran.state, lines: ran.lines ?? [] });
  const [error, status] = refused[ran.state] ?? ['engineOpsFailed', 502];
  return reply({ error }, status);
 } catch { return reply({ error: 'engineOpsInvalid' }, 400); }
}
