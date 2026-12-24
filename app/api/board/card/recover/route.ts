import { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { reassignCard, reclaimCard, restartCard, terminateCardRun } from '@/lib/company-card-recovery.mjs';
import { serviceDb } from '@/lib/company-engine.mjs';
import { cardTextWrite, refusals, reply, withBoard, writing } from '../../guard';

// A Task recovered from its window (spec #2118, #2159): `reclaim` takes it back from its Agent, `reassign` gives it to
// another Agent the person sees (reclaiming its open Run first when asked), `terminate` ends one running Run and `restart`
// posts a note and starts a running Task again with it (#4908), saying how far it came when a step failed, each the
// Engine's own act and each one row of the Activity log under the person's name. An Owner, a Manager or a Contributor; a
// Viewer is refused here, before anything reaches the Engine. The answer carries the board as it now reads, and whether
// the Activity log kept the line; none names the Engine, its address, its key or a profile.
const file='app/api/board/card/recover/route.ts';
const failures:Record<string,[string,number]>={...refusals,assigneeInvalid:['cardAssigneeInvalid',400],ended:['cardRunEnded',409],idle:['cardNotRunning',409]};

export async function POST(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'POST',company,person),cardTextWrite); if('answer' in who) return who.answer;
  const {action,card,agent,reclaimFirst,run}=who.sent; const {db,company,person,board}=who;
  if(action!=='reclaim'&&action!=='reassign'&&action!=='terminate'&&action!=='restart') return reply({error:'cardInvalid'},400);
  const done=action==='reclaim'?await reclaimCard(db,{company,person,card,board},{store:serviceDb()})
   :action==='reassign'?await reassignCard(db,{company,person,card,agent,reclaimFirst,board},{store:serviceDb()})
   :action==='restart'?await restartCard(db,{company,person,card,note:who.sent.note,board},{store:serviceDb()})
   :await terminateCardRun(db,{company,person,card,run,board},{store:serviceDb()});
  if(done.state==='reclaimed'||done.state==='reassigned'||done.state==='terminated'||done.state==='restarted') return await withBoard(who,{done:done.state,logged:done.logged});
  if(done.state==='halfway') return reply({error:'cardRestartHalfway',at:done.at},502);
  if(done.state==='refused') return reply({error:'cardRecoverRefused'},409);
  const [error,status]=failures[done.state]; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}
