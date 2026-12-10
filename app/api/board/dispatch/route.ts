import { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { nudgeCompanyDispatcher } from '@/lib/company-board-cards.mjs';
import { reply, writing } from '../guard';

// "Nudge dispatcher" on the board (spec #2118, #2156): POST asks the Company's Engine's dispatcher for one tick now, as the
// Engine's own Kanban page does, so a Task waiting for it starts without waiting for the next tick. An Owner, a Manager or
// a Contributor may; a Viewer is refused here, before anything reaches the Engine, and a person who is no Member finds no
// such board. The answer says only that it asked (the page reads the board again itself); no answer names the Engine, its address, its key or a profile.
const file='app/api/board/dispatch/route.ts';
const failures:Record<string,[string,number]>={invalid:['boardInvalid',400],noEngine:['boardNoEngine',503],unreachable:['boardUnreachable',503],failed:['boardUnreachable',503]};

export async function POST(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'POST',company,person)); if('answer' in who) return who.answer;
  const done=await nudgeCompanyDispatcher(who.db,{company:who.company});
  if(done.state==='asked') return reply({asked:true});
  const [error,status]=failures[done.state]; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}
