import { NextRequest } from 'next/server';
import { isTaskId } from '@/lib/task-id.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { cardChannels, setCardChannel } from '@/lib/company-card-recovery.mjs';
import { reading, refusals, reply, writing } from '../../guard';

// A Task's notification toggles (spec #2118, #2159): GET lists the messaging platforms the Engine has connected, each with
// whether the Task is subscribed to it; POST subscribes the Task to a platform's home channel, or unsubscribes it
// (`on`), on the Engine. A Member who may write; a Viewer has no toggles and is refused here, before anything reaches the
// Engine. A platform's name and the home channel's name are all that is returned: never its chat, the Engine's address
// or its key.
const file='app/api/board/card/notify/route.ts';

export async function GET(request:NextRequest) {
 try {
  const who=await reading(request,({db,company,person})=>routePermission(db,file,'GET',company,person)); if('answer' in who) return who.answer;
  const card=request.nextUrl.searchParams.get('card');
  if(!isTaskId(card)) return reply({error:'cardInvalid'},400);
  const read=await cardChannels(who.db,{company:who.company,person:who.person,card,board:who.board});
  if(read.state==='found') return reply({channels:read.channels});
  const [error,status]=refusals[read.state]; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}

export async function POST(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'POST',company,person)); if('answer' in who) return who.answer;
  const {card,platform,on}=who.sent;
  const done=await setCardChannel(who.db,{company:who.company,person:who.person,card,platform,on,board:who.board});
  if(done.state==='set') return reply({set:true});
  const [error,status]=done.state==='noHome'?['cardNoHomeChannel',404]:refusals[done.state]; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}
