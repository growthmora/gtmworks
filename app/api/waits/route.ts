import { senderAddress } from '@/lib/client-address.mjs';
import { waitResponse } from '@/lib/diagnostics.mjs';

// What a person waited for in a Conversation, as their browser measured it (#762, lib/diagnostics.mjs waitLine): one line
// in the container log, rate-limited per sender as a client error is (#778), by an address a caller cannot choose (#803).
// Ids and whole milliseconds only, never a message.
export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
  const address = await senderAddress(request.headers);
  return waitResponse(request, { sender: `address:${address}` });
}
