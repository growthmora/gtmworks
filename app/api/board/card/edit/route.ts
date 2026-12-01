import { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { changeCompanyCard, type CardChange } from '@/lib/company-card-edit.mjs';
import { notAllowed, reply, withBoard, writing } from '../../writer';

// A Card changed after it is made (spec #831, #837): one change a request, `{company, card, change}`, where `change` is a
// new title or description with the one it was changed from (`was`), a to-do ticked (`tick`), a column, a Card it waits
// for or no longer waits for, or its publishing date (lib/company-card-edit.mjs). An Owner, a Manager or a Contributor; a
// Viewer is refused here, before anything reaches the Engine, and a person who is no Member finds no such board. The
// request runs as the signed-in person, so the database checks the row's Role again (ADR 0004). A change answers with
// the board as it now reads; no answer names the Engine, its address, its key or a profile.
const file='app/api/board/card/edit/route.ts';
const failures:Record<string,[string,number]>={invalid:['cardInvalid',400],stale:['cardChanged',409],missing:['cardNotFound',404],noEngine:['boardNoEngine',503],
 unreachable:['boardUnreachable',503],failed:['boardUnreachable',503],notKept:['cardNotKept',500]};
// Why a move or a wait the Engine does not take was refused, in the words the board says it in.
const refusals:Record<string,string>={progress:'cardMoveProgress',waiting:'cardMoveWaiting',waits:'cardMoveWaits',link:'cardWaitRefused',engine:'cardMoveRefused'};

export async function PATCH(request:NextRequest) {
 try {
  const who=await writing(request); if('answer' in who) return who.answer;
  const refused=await notAllowed(who,await routePermission(who.db,file,'PATCH',who.company,who.person)); if(refused) return refused;
  const changed=await changeCompanyCard(who.db,{company:who.company,person:who.person,card:who.sent.card,change:who.sent.change as CardChange});
  if(changed.state==='changed') return await withBoard(who,{changed:who.sent.card});
  if(changed.state==='refused') return reply({error:refusals[changed.why]},409);
  const [error,status]=failures[changed.state]; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}
