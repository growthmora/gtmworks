import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { exportAgentFile } from '@/lib/agent-copy.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// An Agent exported as a file for another Company (#3998): only an Administrator of the Company exports, and the file
// holds only the Agent's instructions, its own Skills and its settings. The Engine writes and gtmworks reads one
// profile archive in the Company's Engine, and the temporary file is removed whatever happens. Another Role, another
// Company or a Person with no Role is refused before anything reaches the Engine.
const file = 'app/api/agent-export/route.ts';
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const failures: Record<string, [string, number]> = {
 invalid: ['agentExportInvalid', 400], missing: ['agentExportNotFound', 404], notAllowed: ['agentExportNotAllowed', 403],
 noEngine: ['agentExportNoEngine', 503], refused: ['agentExportUnreachable', 503], unreachable: ['agentExportUnreachable', 503],
 failed: ['agentExportFailed', 500],
};

export async function POST(request: NextRequest) {
 try {
  const db = await supabase(); const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'agentExportNotAllowed' }, 401);
  if (!request.headers.get('content-type')?.startsWith('application/json') || crossSiteWrite(request.headers)) return reply({ error: 'agentExportNotAllowed' }, 403);
  const raw = await request.text();
  if (!raw.length || raw.length > 4000) return reply({ error: 'agentExportInvalid' }, 400);
  let body: { company?: unknown, agent?: unknown } | null = null;
  try { body = JSON.parse(raw) as { company?: unknown, agent?: unknown } | null; } catch { return reply({ error: 'agentExportInvalid' }, 400); }
  const company = body?.company, agent = body?.agent;
  if (!isUuid(company) || !isUuid(agent)) return reply({ error: 'agentExportInvalid' }, 400);
  if (!await routeAllowed(db, file, 'POST', company, user.id)) return reply({ error: 'agentExportNotAllowed' }, 403);
  const exported = await exportAgentFile(db, { company, agent });
  if (exported.state !== 'exported') {
   const [error, status] = failures[exported.state] ?? failures.failed;
   return reply({ error }, status);
  }
  return new Response(new Uint8Array(exported.body), { status: 200, headers: {
   'Content-Type': 'application/gzip',
   'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(exported.filename)}`,
   'Cache-Control': 'no-store',
  } });
 } catch { return reply({ error: 'agentExportFailed' }, 500); }
}
