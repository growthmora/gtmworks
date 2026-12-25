import type { NextRequest } from 'next/server';
import { agentWhiteboardAnswer } from '@/lib/whiteboards/agent.mjs';

// The whiteboard tools of an Agent (#5051, ADR 0092, lib/whiteboards/agent.mjs): reached from the Engine alone, by gtmworks's plugin,
// with its Company's one key and the profile the Agent runs in; no cookie and no person reach it (companyKey in
// lib/route-permissions.mjs).
export const dynamic = 'force-dynamic';
export async function POST(request: NextRequest) { return agentWhiteboardAnswer(request); }
