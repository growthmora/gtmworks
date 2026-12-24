import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { readCompanyBoard } from '@/lib/company-board.mjs';
import { boardSlugOf } from '@/lib/board-slug.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The board's Cards (spec #831, #834): the Company's Engine's own Kanban board, read after the page has drawn its frame
// (ADR 0030). Any Member reads it, a Viewer included; anyone else finds no such board, as the page answers them. The
// request runs as the signed-in person, so a Card of an Agent hidden from them is not in the answer, and no answer names
// the Engine, its address, its key or a profile.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function GET(request:NextRequest) {
 try {
  // When this read began, which the board's stream compares with what it may have missed (lib/board-stream.mjs, #4510).
  const at=Date.now();
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'boardNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company');
  const named=request.nextUrl.searchParams.get('board');
  const board=named===null||named===''?'default':boardSlugOf(named);
  if(!isUuid(company)||!board) return reply({error:'boardInvalid'},400);
  const allowed=await routePermission(db,'app/api/board/route.ts','GET',company,user.id);
  if(allowed==='failed') return reply({error:'boardUnreachable'},503);
  if(allowed!=='allowed') return reply({error:'boardNotFound'},404);
  // `week=1` asks for the agents' week's own reads (#3339): archived Tasks finished in the last 30 days (the two periods
  // Numbers counts, #3369) and each stopped Task's stop. The last seven days are the Agents' week's, the rest Numbers'
  // figures. Every Member may read them, as the board and its archive are the Company's own and the same hidden-Agent
  // rule filters both; the board and everything else that reads it pay for neither.
  const week=request.nextUrl.searchParams.get('week')==='1';
  const read=await readCompanyBoard(db,{company,me:user.id,board,week});
  if(read.state==='found') return reply({cards:read.cards,...(week?{archivedDone:read.archivedDone}:{}),main:read.main,orchestrator:read.orchestrator??null,lines:read.lines,columns:read.columns,manual:read.manual,at});
  return reply({error:read.state==='noEngine'?'boardNoEngine':'boardUnreachable'},503);
 } catch { return reply({error:'boardFailed'},500); }
}
