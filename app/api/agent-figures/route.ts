import type { NextRequest } from 'next/server';
import { agentFiguresAnswer } from '@/lib/agent-figures.mjs';

// The Company's figures for an Agent's tool (#5940, lib/agent-figures.mjs): reached from the Engine alone, by gtmworks's plugin, with its
// Company's one key and the profile the Agent runs in; no cookie and no person reach it (companyKey in lib/route-permissions.mjs).
export const dynamic='force-dynamic';
export async function POST(request:NextRequest) { return agentFiguresAnswer(request); }
