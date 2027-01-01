import { createServer } from 'node:http';
import { holdingDoor, holdingUpgrades } from '../lib/holding-door.mjs';
import { follows, phase, untilMoved } from '../lib/holding.mjs';
import { handBack, limits, startsAs } from '../lib/takeover.mjs';
import { planBoardAt } from '../lib/plan-board-gate.mjs';
import { takenSend } from '../lib/conversation-start.mjs';
import { turnLines } from '../lib/conversation-live.mjs';
import { teamChatLines } from '../lib/team-chat-live.mjs';
import { withBeat } from '../lib/live-beat.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { chooseTurn, openTurn, rerunTurn, runSide, steerTurn, stopTurn } from '../lib/engine/turns.mjs';
import { held } from '../lib/open-turns.mjs';
import { guardUpgrades, webUpgrade } from '../scripts/web-requests.mjs';
import { webUpgrades } from '../lib/web-upgrades.mjs';
import { teller } from '../lib/engine/turns/told.mjs';
import { followTeamRun, following, tellWith } from '../lib/team-chat-told.mjs';
import { isLooking, looks } from '../lib/looking.mjs';
import { screenStreamPath, screenStreams } from '../lib/screen-stream.mjs';
import { boardStreamPath, boardStreams } from '../lib/board-stream.mjs';
import { pageOpenPath, pagesOpen } from '../lib/page-open.mjs';

// One web process of gtmworks for the takeover's proof (#4494, tests/takeover.test.mjs), started twice as two processes
// of the machine: the door, the takeover, the Turns' holder and the streams are the app's own, wired as
// scripts/web-server.mjs wires them. Its routes stand for the app's, without the person's sign-in and the pages, which
// tests/takeover.spec.ts proves through two whole web servers. `{act}` on /kill ends it as a crash does.
// With GTMWORKS_WEB_PLACE it takes up the place it had, as a container Docker starts again does (#4495).
Object.assign(limits,JSON.parse(process.env.TAKEOVER_LIMITS??'{}'));
const role=await startsAs(); if(role) process.env.GTMWORKS_WEB_ROLE=role;
/** @type {Map<string,{at:number,answer:Promise<any>}>} */
const sends=/** @type {any} */(globalThis)[Symbol.for('gtmworks.turnSends')]??=new Map();
const lines=(/** @type {import('node:http').ServerResponse} */ response,/** @type {AsyncIterable<unknown>} */ source)=>{
 response.writeHead(200,{'content-type':'application/x-ndjson'});
 void (async()=>{ for await(const line of source) response.write(`${JSON.stringify(line)}\n`); response.end(); })();
};
// Who is told that an Agent answered (#5081), said in this process's output in place of the push.
const tells=async(/** @type {any} */ what)=>{ if(!isLooking(what.person,what.conversation??what.agent)) console.log(`told ${JSON.stringify(what)}`); return 1; };
teller.tell=tells; tellWith(tells); following.every=50;
const engineAt=async(/** @type {any} */ at)=>/** @type {any} */((await companyEngine(at.company))?.on(at.profile));
async function send(/** @type {any} */ body) {
 const {company,agent,conversation,session=null,text,key,idle=false,person}=body;
 const kept=takenSend(conversation,key); if(kept) return {...await kept,again:true};
 const answer=(async()=>{
  const engine=await engineAt(body);
  const opened=await engine.turns.open({conversation,session,of:{company,agent}});
  if(opened.state!=='open') return opened;
  const writer={company,conversation,sendKey:key,person:'00000000-0000-4000-8000-000000000001'};
  const sent=await engine.turns.send({conversation,text,key,idle,person,onRow:Object.assign(()=>{},{writer})});
  return {...sent,session:opened.session};
 })();
 sends.set(`${conversation}:${key}`,{at:Date.now(),answer});
 return answer;
}
/** A Team chat's message, as lib/team-chat.ts sendTeamChat sends it and follows its Run. @param {any} body */
async function team({company,agent,profile,person,text,key}) {
 const engine=await engineAt({company,profile}); const {session}=await engine.botChat.open({name:'Lead'});
 const run=await engine.botChat.send({session,input:text,idempotencyKey:`team-chat:${key}`});
 followTeamRun({run,company,agent,profile,person});
 return {run,session};
}
const looking=async(/** @type {any} */ word)=>{ looks(word); return {}; };
const acts=/** @type {Record<string,(body:any)=>Promise<unknown>>} */({send,rerun:rerunTurn,steer:steerTurn,stop:stopTurn,side:runSide,choose:chooseTurn,team,looking});
const server=createServer(holdingDoor(async(request,response)=>{
 const url=new URL(request.url??'/','http://web'); const query=Object.fromEntries(url.searchParams);
 const gone=new AbortController(); response.once('close',()=>gone.abort());
 const answer=(/** @type {unknown} */ body)=>{ response.writeHead(200,{'content-type':'application/json'}); response.end(JSON.stringify(body)); };
 if(url.pathname==='/kill') { process.kill(process.pid,'SIGKILL'); return; }
 // How many connections this process's web server holds, as scripts/pages-switch.mjs `open` counts them, but the one that asks.
 if(url.pathname==='/open') { server.getConnections((_error,open)=>answer({open:open-1})); return; }
 if(url.pathname==='/seen') return answer({phase:phase(),turn:query.conversation?openTurn(query.conversation):null,watches:held.watches?.size??0,memory:held.chats.get(query.conversation)?.events.map((/** @type {any} */ event)=>event.kind==='delta'?event.text:event.kind)??null,ends:held.chats.get(query.conversation)?.events.filter((/** @type {any} */ event)=>event.kind==='end')??[],fields:Object.keys(held.chats.get(query.conversation)??{})});
 if(['/api/who','/api/screens/conversations','/api/actions/archiveConversations'].includes(url.pathname)) return answer({by:phase()});
 if(url.pathname==='/api/conversation-live') {
  await (await engineAt(query))?.turns.recover({conversation:query.conversation,session:query.session,of:{company:query.company,agent:query.agent}});
  return lines(response,untilMoved(withBeat(turnLines(query.conversation,gone.signal,['once','deny'],{sends:true}))));
 }
 if(url.pathname==='/api/team-chat-live') {
  const watch=(await engineAt(query)).teamChat.watch({agent:query.agent,company:query.company}); gone.signal.addEventListener('abort',()=>watch.leave(),{once:true});
  return lines(response,untilMoved(withBeat(teamChatLines(query.agent,gone.signal,[],query.following==='1'))));
 }
 // A Server Action: answered by the process its page came from, whichever holds.
 if(url.pathname==='/action-stop') return answer(await stopTurn({conversation:query.conversation}));
 // The Plan board's gate: which process answered, and which Add-on it reaches.
 if(/^\/c\/[a-z]+\/plan\/addon\//.test(url.pathname)) return answer({by:phase(),addon:planBoardAt()?.origin??null});
 const act=/^\/api\/conversation-(\w+)$/.exec(url.pathname)?.[1]??'';
 if(request.method!=='POST'||!Object.hasOwn(acts,act)) { response.writeHead(404); response.end(); return; }
 let raw=''; for await(const part of request) raw+=part;
 // A send whose answer the page never got: done, and its connection dropped.
 const done=await acts[act](JSON.parse(raw));
 if(url.searchParams.get('lose')) { response.destroy(); return; }
 answer(done);
}));
const person={access:async()=>'member'};
const watcher=(/** @type {string} */ name)=>({db:{},person:name,expiresAt:Date.now()+3600000});
const upgrade=webUpgrades({dev:false,page:()=>!follows(),streams:{
 [screenStreamPath]:screenStreams({people:{admit:async(_request,query)=>({...watcher(query.get('person')??''),company:query.get('company')??'',agent:'agent',profile:query.get('profile')??''}),access:async at=>({level:'control',name:at.person}),logged:async(_at,row)=>{ console.log(`log ${row}`); }}}),
 [boardStreamPath]:boardStreams({people:{admit:async(_request,query)=>({...watcher('p'),company:query.get('company')??'',board:'default'}),...person}}),
}});
// Node hands an upgrade to a server that listens for one, as Next's does.
server.on('upgrade',()=>{});
const joined=holdingUpgrades(upgrade), pageOpen=pagesOpen({person:async()=>/** @type {any} */(watcher('p'))});
guardUpgrades(server,webUpgrade({upgrade:(url,request,socket,head)=>url.pathname===pageOpenPath?(void pageOpen(request,socket,head),true):joined(url,request,socket,head)}));
server.listen(Number(process.env.TAKEOVER_PORT??0),'127.0.0.1',()=>console.log(`listening ${/** @type {any} */(server.address()).port}`));
process.on('SIGTERM',()=>{ void handBack().then(()=>process.exit(0)); });
