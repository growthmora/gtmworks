import { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { archiveCompanyCards, readArchivedCards, readArchivedNames, restoreCompanyCards } from '@/lib/company-board-archive.mjs';
import { serviceDb } from '@/lib/company-engine.mjs';
import { reading, reply, withBoard, writing } from '../guard';

// The board's archive (spec #831, #842): GET is the first `count` archived Cards (`q` searches them), or with `every=1` the names of
// those of every board at once, which the search box finds them by (#5276), POST archives Cards and PATCH
// restores them, each on the Company's Engine with its own archived status, never its delete. Any Member reads the list;
// an Owner, a Manager or a Contributor archives and restores, and a Viewer is refused here, before anything reaches the
// Engine. A person who is no Member finds no such board. An archive of a Card an Agent works on, or one waiting on a
// person, answers 409 with what would stop until it is sent with `stop`. A write answers with the board as it now reads;
// no answer names the Engine, its address, its key or a profile.
const file='app/api/board/archive/route.ts';
const failures:Record<string,[string,number]>={invalid:['cardInvalid',400],noEngine:['boardNoEngine',503],refused:['boardUnreachable',503],unreachable:['boardUnreachable',503],failed:['boardUnreachable',503]};

export async function GET(request:NextRequest) {
 try {
  const who=await reading(request,({db,company,person})=>routePermission(db,file,'GET',company,person)); if('answer' in who) return who.answer;
  const params=request.nextUrl.searchParams;
  if(params.get('every')==='1') {
   const names=await readArchivedNames(who.db,{company:who.company,me:who.person});
   // A Company with no Engine to read has no board, so nothing archived either, as /api/board/every answers it.
   if(names.state==='found'||names.state==='noEngine') return reply({cards:names.state==='found'?names.cards:[]});
   const [error,status]=failures[names.state]; return reply({error},status);
  }
  const read=await readArchivedCards(who.db,{company:who.company,me:who.person,query:params.get('q')??'',count:params.get('count')??undefined,board:who.board});
  if(read.state==='found') return reply({cards:read.cards,total:read.total,next:read.next});
  const [error,status]=failures[read.state]; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}

export async function POST(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'POST',company,person)); if('answer' in who) return who.answer;
  const done=await archiveCompanyCards(who.db,{company:who.company,me:who.person,cards:who.sent.cards,stop:who.sent.stop,board:who.board},{store:serviceDb()});
  if(done.state==='archived') return await withBoard(who,{archived:done.archived,left:done.left,unlogged:done.unlogged});
  if(done.state==='stops') return reply({error:'cardsStop',stops:done.stops},409);
  const [error,status]=failures[done.state]; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}

export async function PATCH(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'PATCH',company,person)); if('answer' in who) return who.answer;
  const done=await restoreCompanyCards(who.db,{company:who.company,me:who.person,cards:who.sent.cards,undo:who.sent.undo,board:who.board},{store:serviceDb()});
  if(done.state==='restored') return await withBoard(who,{restored:done.restored,left:done.left,unlogged:done.unlogged});
  const [error,status]=failures[done.state]; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}
