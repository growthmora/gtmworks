import type { NextRequest } from 'next/server';
import { agentRecallAnswer } from '@/lib/agent-recall.mjs';

// Which past sessions an Agent may recall in the chat it is in (ADR 0072, lib/agent-recall.mjs): reached from the Engine alone,
// by gtmworks's plugin, with its Company's one key and the profile the Agent runs in; no cookie and no person reach it
// (companyKey in lib/route-permissions.mjs).
export const dynamic='force-dynamic';
export async function POST(request:NextRequest) { return agentRecallAnswer(request); }
