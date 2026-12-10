import { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { triageCard } from '@/lib/company-card-recovery.mjs';
import { refusals, reply, withBoard, writing } from '../../guard';

// Specify and Decompose on a Task in Triage (spec #2118, #2159): the Engine's own auxiliary model fleshes a rough idea out
// into a Task (`specify`) or breaks it up into several (`decompose`), with the person's name as its author. A model that
// does not answer well leaves the Task in Triage and says why, which the answer carries (`declined`) and the window
// shows. An Owner, a Manager or a Contributor; a Viewer is refused here, before anything reaches the Engine. The answer
// carries the board as it now reads, with the new Tasks drawn; none names the Engine, its address, its key or a profile.
const file='app/api/board/card/triage/route.ts';

export async function POST(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'POST',company,person)); if('answer' in who) return who.answer;
  const {action,card}=who.sent;
  if(action!=='specify'&&action!=='decompose') return reply({error:'cardInvalid'},400);
  const done=await triageCard(who.db,{company:who.company,person:who.person,card,act:action,board:who.board});
  if(done.state==='done') return await withBoard(who,{done:true,title:done.title,children:done.children});
  if(done.state==='declined') return await withBoard(who,{declined:true,reason:done.reason});
  const [error,status]=done.state==='notTriage'?['cardNotTriage',409]:refusals[done.state]; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}
