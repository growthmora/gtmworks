import { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { passCard, sendBackCard } from '@/lib/company-card-review.mjs';
import { refusals, reply, withBoard, writing, cardTextWrite } from '../../guard';

// A review a person decides (spec #831, #839): `pass` completes a Card that waits on a review with its Agent's summary and
// a line naming the person; `sendBack` writes the reason as a comment under their name and sends the Card back to its
// Agent, whose next Run reads it. An Owner or a Manager; a Contributor and a Viewer are refused here, before anything
// reaches the Engine. The answer carries the board as it now reads; none names the Engine, its address, its key or a
// profile.
export async function POST(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,'app/api/board/card/review/route.ts','POST',company,person),cardTextWrite); if('answer' in who) return who.answer;
  const {action,card,reason}=who.sent;
  if(action!=='pass'&&action!=='sendBack') return reply({error:'cardInvalid'},400);
  const done=action==='pass'?await passCard(who.db,{company:who.company,person:who.person,card,board:who.board})
   :await sendBackCard(who.db,{company:who.company,person:who.person,card,reason,board:who.board});
  if(done.state==='passed'||done.state==='sentBack') return await withBoard(who,{[done.state]:card});
  const [error,status]=done.state==='notInReview'?['cardNotInReview',409]:done.state==='waits'?['cardMoveWaits',409]:refusals[done.state]; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}
