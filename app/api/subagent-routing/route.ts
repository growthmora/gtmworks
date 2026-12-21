import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { companyEngine } from '@/lib/engine/handle.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// Settings › Providers' sub-agent routing list (#3707 closing slice; design-reference-layout/app/settings-engine.js
// "Send sub-tasks to"; docs/engine-probes/models.md M6): the Engine's own delegation route for the Company's main Agent
// profile, read-only. The pinned Engine ships only its default backend, so the screen lists what the Engine reports and
// says that routing to another model or profile is held (ADR 0074). Any Member who may read Settings reads it.
const file = 'app/api/subagent-routing/route.ts';
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(request: NextRequest) {
 try {
  const db = await supabase(); const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'routingNotAllowed' }, 401);
  const company = request.nextUrl.searchParams.get('company');
  if (!isUuid(company)) return reply({ error: 'routingInvalid' }, 400);
  if (!await routeAllowed(db, file, 'GET', company, user.id)) return reply({ error: 'routingNotAllowed' }, 403);
  const engine = await companyEngine(company, { reader: db });
  const profile = engine?.profile ? engine.on(engine.profile) : null;
  if (!profile) return reply({ error: 'routingNoEngine' }, 502);
  const read = await profile.models.routing();
  if (read.state !== 'found') return reply({ error: read.state === 'refused' ? 'routingNotAllowed' : 'routingFailed' }, read.state === 'refused' ? 403 : 502);
  return reply({ configured: read.configured, blockedReason: read.blockedReason, backends: read.backends });
 } catch { return reply({ error: 'routingFailed' }, 502); }
}
