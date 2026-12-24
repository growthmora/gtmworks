import type { NextRequest } from 'next/server';
import { agentReportAnswer } from '@/lib/agent-reports.mjs';

// What a report an Agent is about to post on gtmworks's public repository must not tell (#4561, lib/agent-reports.mjs): reached
// from the Engine alone, by gtmworks's plugin, with its Company's one key and the profile the Agent runs in; no cookie and no
// person reach it (companyKey in lib/route-permissions.mjs).
export const dynamic='force-dynamic';
export async function POST(request:NextRequest) { return agentReportAnswer(request); }
