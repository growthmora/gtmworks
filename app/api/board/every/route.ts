import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { readCompanyCards } from '@/lib/company-board.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// Every board of the Company's Engine at once (#3338): the Cards of all of them as the signed-in person may see them,
// each naming its board, for what waits on the reader (the menu's count, Waiting on you, Home, Numbers) and the Agents'
// week, which are the Company's and not the one board this browser chose. Any Member reads it, a Viewer included; a
// Card of an Agent hidden from them is not in the answer, and no answer names the Engine, its address, its key or a
// profile. The search text the board page reads is left out: these screens draw none of it.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function GET(request:NextRequest) {
 try {
  // When this read began, which the board's stream compares with what it may have missed (lib/board-stream.mjs, #4510).
  const at=Date.now();
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'boardNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company');
  if(!isUuid(company)) return reply({error:'boardInvalid'},400);
  const allowed=await routePermission(db,'app/api/board/every/route.ts','GET',company,user.id);
  if(allowed==='failed') return reply({error:'boardUnreachable'},503);
  if(allowed!=='allowed') return reply({error:'boardNotFound'},404);
  // `week=1` asks for the agents' week's own reads of every board (#3339): archived Tasks finished in the last 30 days
  // (the two periods Numbers counts, #3369) and each stopped Task's stop. The last seven days are the Agents' week's
  // own, the rest Numbers' figures. Every Member may read them, as the board and its archive are the Company's own and
  // the same hidden-Agent rule filters both; the menu, Waiting on you and Home ask for neither.
  const week=request.nextUrl.searchParams.get('week')==='1';
  const read=await readCompanyCards(db,{company,me:user.id,week});
  // The search text the board page reads is left out: these screens draw none of it.
  const shown=(card:{description?:unknown,result?:unknown,summary?:unknown})=>{ const kept={...card}; delete kept.description; delete kept.result; delete kept.summary; return kept; };
  if(read.state==='found') return reply({cards:read.cards.map(shown),...(week?{archivedDone:(read.archivedDone??[]).map(shown)}:{}),boards:read.boards,lines:read.lines,columns:read.columns,manual:read.manual,at});
  // A Company with no Engine to read has no board and no Card on one, so nothing waits on the reader: a read that is
  // known empty, never a read that failed, so the screens can tell "nothing" from "not known" (#3338).
  if(read.state==='noEngine') return reply({cards:[],boards:[]});
  return reply({error:'boardUnreachable'},503);
 } catch { return reply({error:'boardFailed'},500); }
}
