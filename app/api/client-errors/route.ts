import { clientErrorResponse } from '@/lib/diagnostics.mjs';
import { senderAddress } from '@/lib/client-address.mjs';
import { supabase } from '@/lib/supabase';

// Errors the browser reports from its own pages, written to the container log (see lib/diagnostics.mjs). The limit counts
// per sender (#778): the signed-in person when the request carries a session, else the address it came from, which a
// caller cannot choose (#803, lib/client-address.mjs).
export const dynamic = 'force-dynamic';
async function sender(request: Request) {
  const address = await senderAddress(request.headers);
  if (!/(^|;\s*)sb-[^=]*-auth-token/.test(request.headers.get('cookie') || '')) return `address:${address}`;
  const { data } = await (await supabase()).auth.getClaims().catch(() => ({ data: null }));
  const person = data?.claims?.sub;
  return typeof person === 'string' ? `person:${person}` : `address:${address}`;
}
export async function POST(request: Request) {
  return clientErrorResponse(request, { sender: await sender(request) });
}
