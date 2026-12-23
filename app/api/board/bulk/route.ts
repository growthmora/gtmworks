import { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { bulkCompanyCards, type BulkAct } from '@/lib/company-board-bulk.mjs';
import { serviceDb } from '@/lib/company-engine.mjs';
import { reply, withBoard, writing } from '../guard';

// The bulk bar's acts (spec #2118, #2160; the Engine's own page: BulkActionBar, POST /tasks/bulk): POST applies one act to
// the Tasks a person selected, `{company, cards, act}` where `act` is a status (the bar's → todo, → ready, Block, Unblock,
// Complete with its summary, or a drag of several selected Tasks into a column), an archive, a priority, or an Agent with
// "Stop running work first". The Engine's own bulk route does it, once for the whole selection (lib/company-board-bulk.mjs), and the
// answer says which Tasks changed and which were left, and why. An Owner, a Manager or a Contributor; a Viewer is refused
// here, before anything reaches the Engine, and a person who is no Member finds no such board. A write answers with the
// board as it now reads, so each Task is drawn where the Engine put it; no answer names the Engine, its address, its key or
// a profile.
const file='app/api/board/bulk/route.ts';
const failures:Record<string,[string,number]>={invalid:['cardInvalid',400],noEngine:['boardNoEngine',503],refused:['boardUnreachable',503],unreachable:['boardUnreachable',503],failed:['boardUnreachable',503]};

export async function POST(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'POST',company,person)); if('answer' in who) return who.answer;
  const done=await bulkCompanyCards(who.db,{company:who.company,person:who.person,cards:who.sent.cards,act:who.sent.act as BulkAct,board:who.board},{store:serviceDb()});
  if(done.state==='done') return await withBoard(who,{changed:done.changed,left:done.left,unnamed:done.unnamed});
  if(done.state==='stops') return reply({error:'cardsStop',stops:done.stops},409);
  const [error,status]=failures[done.state]; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}
