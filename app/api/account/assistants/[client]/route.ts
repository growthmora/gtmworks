import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { revokeOwnOutsideAssistant } from '@/lib/outside-assistant.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { logActionFailure } from '@/lib/diagnostics.mjs';

// Revoke one of the person's own Outside assistants, from the Plan board's Applications page (#2584, ADR 0051): the same
// call as the account page's Revoke (revokeOwnOutsideAssistant), so the assistant's sessions and refresh tokens are deleted
// and its very next /mcp call is refused. The client is the assistant's id in the address; Supabase Auth keeps the call to
// the signed-in person's own grants.
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ client: string }> }) {
 try {
  const db = await supabase();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'signedOut' }, 401);
  const allowed = await routePermission(db, 'app/api/account/assistants/[client]/route.ts', 'DELETE', null, user.id);
  if (allowed !== 'allowed') return reply({ error: 'notAllowed' }, allowed === 'failed' ? 503 : 403);
  if (crossSiteWrite(request.headers)) return reply({ error: 'notAllowed' }, 403);
  const { client } = await params;
  if (!isUuid(client)) return reply({ error: 'assistantRevokeFailed' }, 400);
  if (!await revokeOwnOutsideAssistant(db, client)) { logActionFailure('revokeOutsideAssistant', new Error('revoke refused')); return reply({ error: 'assistantRevokeFailed' }, 500); }
  return reply({ revoked: true });
 } catch { return reply({ error: 'assistantRevokeFailed' }, 500); }
}
