import type { NextRequest } from 'next/server';
import { studioAgentAnswer } from '@/lib/studio/agent.mjs';

// An Agent's Studio tools (lab, lib/studio/agent.mjs): reached from the Engine with its Company's one key and the profile
// the tool runs in; no cookie and no person reach it ('app/api/studio/agent/[...tool]/route.ts', companyKey).
export const dynamic='force-dynamic';
async function answer(request:NextRequest,{params}:{params:Promise<{tool:string[]}>}) { return studioAgentAnswer(request,{tool:(await params).tool,search:request.nextUrl.searchParams}); }
export { answer as GET, answer as POST, answer as PATCH, answer as PUT };
