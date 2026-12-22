import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { bodyLengthRefused } from '@/lib/attachments.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { agentArchiveFormRoom, agentArchiveLimit, importAgentFile } from '@/lib/agent-copy.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// An Agent brought in from a file another Company exported (#3998): only an Administrator imports, and only as a new
// Agent of the Company. The file is untrusted: its size is checked before its bytes are read, and lib/agent-copy.mjs
// refuses any path outside the profile, link, special file, repeated name, oversized archive or setting gtmworks does
// not let an Administrator set. The Engine's temporary file and any half-made profile are removed whatever happens.
const file = 'app/api/agent-import/route.ts';
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: NextRequest) {
 try {
  const db = await supabase(); const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'agentImportNotAllowed' }, 401);
  if (!request.headers.get('content-type')?.startsWith('multipart/form-data') || crossSiteWrite(request.headers)) return reply({ error: 'agentImportNotAllowed' }, 403);
  if (bodyLengthRefused(request.headers.get('content-length'), agentArchiveLimit + agentArchiveFormRoom)) return reply({ error: 'agentImportTooLarge' }, 413);
  const form = await request.formData();
  const field = (name: string) => { const value = form.get(name); return typeof value === 'string' ? value : undefined; };
  const company = field('company');
  const chosen = form.get('file');
  if (!isUuid(company)) return reply({ error: 'agentImportInvalid' }, 400);
  if (!await routeAllowed(db, file, 'POST', company, user.id)) return reply({ error: 'agentImportNotAllowed' }, 403);
  if (!(chosen instanceof File) || !chosen.size) return reply({ error: 'agentImportInvalid' }, 400);
  if (chosen.size > agentArchiveLimit) return reply({ error: 'agentImportTooLarge' }, 413);
  const imported = await importAgentFile(db, { company, file: { body: new Uint8Array(await chosen.arrayBuffer()) } });
  if (imported.state === 'imported') return reply({ agent: imported.agent });
  return reply({ error: imported.error }, imported.status);
 } catch { return reply({ error: 'agentImportFailed' }, 500); }
}
