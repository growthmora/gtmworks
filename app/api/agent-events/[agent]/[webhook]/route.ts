import type { NextRequest } from 'next/server';
import { agentEventIn } from '@/lib/agent-events.mjs';
import { senderAddress } from '@/lib/client-address.mjs';

// An outside system's signed event for one webhook of an Agent (#4203, ADR 0078). No session: the Agent's Engine checks
// the event's signature, and lib/agent-events.mjs holds everything the door itself decides.
export const dynamic = 'force-dynamic';
export async function POST(request: NextRequest, { params }: { params: Promise<{ agent: string; webhook: string }> }) {
  const { agent, webhook } = await params;
  return agentEventIn(request, { agent, name: webhook, sender: await senderAddress(request.headers) });
}
