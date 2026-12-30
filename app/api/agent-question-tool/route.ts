import type { NextRequest } from 'next/server';
import { agentQuestionAnswer } from '@/lib/agent-questions/agent.mjs';

// The tool an Agent leaves a question for a person with (#5559, ADR 0102, lib/agent-questions/agent.mjs): reached from the Engine
// alone, by gtmworks's plugin, with its Company's one key and the profile the Agent runs in; no cookie and no person reach it
// (companyKey in lib/route-permissions.mjs). A person's own route is app/api/agent-questions.
export const dynamic = 'force-dynamic';
export async function POST(request: NextRequest) { return agentQuestionAnswer(request); }
