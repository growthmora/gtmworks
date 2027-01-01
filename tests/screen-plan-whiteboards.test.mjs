import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { rpcAnswers, withNoEngine } from './engine-records.mjs';
import { companyAsked } from './screen-asked.mjs';

// #5789: the Plan board's place, a mention's Run, the list of Whiteboards and a Whiteboard are each drawn from one read, which
// its page calls and GET /api/screens/<screen> answers. The gate is the real one, over a fake Add-on.
const {GET:planGET}=await import('../app/api/screens/plan/route.ts');
const {GET:runGET}=await import('../app/api/screens/plan-run/route.ts');
const {GET:boardsGET}=await import('../app/api/screens/whiteboards/route.ts');
const {GET:boardGET}=await import('../app/api/screens/whiteboard/route.ts');
const {GET:conversationsGET}=await import('../app/api/screens/conversations/route.ts');
const {planScreen}=await import('../app/c/[slug]/plan/[[...path]]/screen-read.ts');
const {planRunScreen}=await import('../app/c/[slug]/plan/runs/[mention]/screen-read.ts');
const {whiteboardsScreen}=await import('../app/c/[slug]/work/whiteboards/screen-read.ts');
const {whiteboardScreen}=await import('../app/c/[slug]/work/whiteboards/[board]/screen-read.ts');
const {routePermissions}=await import('../lib/route-permissions.mjs');
const {contractHash}=await import('../addons/plan-board/contract-hash.mjs');

const place=await companyAsked(); const {company,agent,profile,people,rows,functions,down,engine}=place;
const roles=['owner','manager','contributor','viewer'], since='2026-01-01T00:00:00+00:00';
const id=(/** @type {string[]} */ ...names)=>/** @type {Record<string,string>} */(Object.fromEntries(names.map(name=>[name,randomUUID()])));

// The Add-on: the Guest is on one board with one card, anyone reads the public one, and every Member but the Contributor
// reads the boards a Run was asked on. `status` is what it answers everything with while it is not well.
const plan=id('theirs','theirCard','other','public','run','runCard'), addonSays={status:0};
const addon=createServer((request,response)=>{
 const person=request.headers['x-gtmworks-person'], role=request.headers['x-gtmworks-role'], path=request.url??'';
 const open=path===`/b/${plan.public}`||role==='guest'&&person===people.guest&&[`/b/${plan.theirs}`,`/c/${plan.theirCard}`].includes(path)
  ||[`/api/boards/${plan.run}/members`,`/api/cards/${plan.runCard}/history`].includes(path)&&role!=='guest'&&person!==people.contributor;
 request.resume();
 if(path==='/contract') response.end(contractHash);
 else { response.writeHead(addonSays.status||(open?200:404)); response.end(); }
});
await new Promise(done=>addon.listen(0,'127.0.0.1',()=>done(null)));
process.env.PLAN_BOARD_ADDRESS=`http://127.0.0.1:${/** @type {any} */(addon.address()).port}`;
process.env.PLAN_BOARD_KEY=randomBytes(32).toString('hex');
after(()=>{ engine.close(); addon.closeAllConnections(); addon.close(); });

let on=true;
const member=(/** @type {string|null} */ person)=>rows.members.some(row=>row.company_id===company&&row.person_id===person);
const mayRead=(/** @type {string|null} */ person)=>member(person)||person===people.guest;
Object.assign(functions,{
 addons_on:(/** @type {any} */ {c},/** @type {string|null} */ person)=>c===company&&on&&mayRead(person)?['plan-board']:[],
 plan_board_turned_on:(/** @type {any} */ {c},/** @type {string|null} */ person)=>c===company&&on&&mayRead(person)?since:null,
 guest_companies:(/** @type {any} */ _,/** @type {string|null} */ person)=>person===people.guest?[{id:company,slug:'saltmarsh',name:'Saltmarsh'}]:[],
 is_company_guest:(/** @type {any} */ {c},/** @type {string|null} */ person)=>c===company&&person===people.guest,
 company_ai_on:()=>true,
});
rpcAnswers.set('plan_board_visited',({s})=>s==='saltmarsh'&&on?company:null);
Object.assign(/** @type {any} */(rows.people.find(row=>row.id===people.manager)),{reduce_motion:true,show_suggestions:false});
Object.assign(rows.hermes_agents[0],{profile});

/** @param {(request:any)=>Promise<Response>} route @param {string|null} who @param {Record<string,string>} asked */
const ask=(route,who,asked)=>place.ask(route,who,`?${new URLSearchParams({slug:'saltmarsh',...asked})}`);
const said=(/** @type {unknown} */ body)=>({status:200,cache:'no-store',body}), missing=said({kind:'missing'}), go=(/** @type {string} */ to)=>said({kind:'go',to});
const signIn=(/** @type {string} */ back)=>go(`/sign-in?next=${encodeURIComponent(back)}`);
const unread={status:503,cache:'no-store',body:{error:'screenUnread'}};
/** While each named read fails, the screen is 503 to `who`. @param {any} t @param {string[]} names @param {()=>Promise<unknown>} asking */
async function unreadWhile(t,names,asking) {
 t.mock.method(console,'error',()=>{});
 for(const name of names) { down.add(name); try { assert.deepEqual(await asking(),unread,name); } finally { down.delete(name); } }
}
/** Every value of a read is one JSON carries unchanged, whoever asks. @param {()=>Promise<unknown>} read */
async function carried(read) {
 for(const who of [...roles,'left','stranger','guest',null]) { const given=await place.as(who,read); assert.deepStrictEqual(JSON.parse(JSON.stringify(given)),given,String(who)); }
}
const board=(/** @type {string} */ at)=>({path:`b/${at}`}), planAsked=(/** @type {string|null} */ who,/** @type {Record<string,string>} */ asked={})=>ask(planGET,who,asked);
const drawn=(/** @type {string} */ person,/** @type {string} */ page,/** @type {string} */ reader,/** @type {unknown} */ choices=null)=>said({kind:'screen',person,data:{page,reader,choices},
 // Its page has no Company's frame around it for one who is no Member.
 ...(reader==='member'?{}:{alone:true})});

test('the four routes are in the permission table',()=>{
 for(const screen of ['plan','plan-run','whiteboards','whiteboard']) assert.deepEqual(/** @type {Record<string,unknown>} */(routePermissions)[`app/api/screens/${screen}/route.ts`],{GET:'public'},screen);
});

test('plan: each Role is answered the page its address names, with its own choices',async()=>{
 for(const role of roles) {
  const choices=role==='manager'?{reduceMotion:true,suggestions:false}:{reduceMotion:false,suggestions:true};
  assert.deepEqual(await planAsked(role),drawn(people[role],'','member',choices),role);
  // Which board a Member reads is the Add-on's to say, inside the frame.
  assert.deepEqual(await planAsked(role,{path:`c/${plan.runCard}`,query:'comment=x&q=a+b'}),drawn(people[role],`/c/${plan.runCard}?comment=x&q=a+b`,'member',choices),role);
 }
});

test('plan: a page that left the Plan board leads a Member to its place now, and a Guest to the board\'s Home',async()=>{
 assert.deepEqual(await planAsked('viewer',{path:'planner'}),go('/c/saltmarsh/plan'));
 assert.deepEqual(await planAsked('viewer',{path:'labs'}),go('/c/saltmarsh/settings?section=account'));
 assert.deepEqual(await planAsked('guest',{path:'labs'}),go('/c/saltmarsh/plan'));
 assert.deepEqual(await planAsked('stranger',{path:'labs'}),missing);
});

test('plan: a signed-out reader is sent to sign in, with the way back to the page they asked for',async()=>{
 assert.deepEqual(await planAsked(null),signIn('/c/saltmarsh/plan'));
 assert.deepEqual(await planAsked(null,{...board(plan.other),query:'view=table'}),signIn(`/c/saltmarsh/plan/b/${plan.other}?view=table`));
});

test('plan: a public board is a visitor\'s, signed out or a Member of another Company, with nothing of the Company',async()=>{
 for(const [who,person] of /** @type {const} */([[null,''],['stranger',people.stranger],['left',people.left]])) assert.deepEqual(await planAsked(who,board(plan.public)),drawn(person,`/b/${plan.public}`,'visitor'),String(who));
});

test('plan: a removed Member is told so at its root alone',async()=>{
 assert.deepEqual(await planAsked('left'),go('/no-company?removed=Saltmarsh'));
 assert.deepEqual(await planAsked('left',board(plan.other)),missing);
});

test('plan: a person of another Company, an address of none, and a Company it is off for are "not found"',async()=>{
 for(const asked of [{},board(plan.other),{path:'search'},{slug:'nowhere'},{slug:''}]) assert.deepEqual(await planAsked('stranger',asked),missing,JSON.stringify(asked));
 on=false;
 try { for(const who of ['owner','guest']) assert.deepEqual(await planAsked(who),missing,who); } finally { on=true; }
 const address=process.env.PLAN_BOARD_ADDRESS; delete process.env.PLAN_BOARD_ADDRESS;
 try { for(const who of ['owner','guest']) assert.deepEqual(await planAsked(who),missing,who); } finally { process.env.PLAN_BOARD_ADDRESS=address; }
});

test('a Guest reads the Plan boards they are a guest on, and nothing else of the Company',async()=>{
 for(const path of ['','search','views','cards','activity',`b/${plan.theirs}`,`c/${plan.theirCard}`]) assert.deepEqual(await planAsked('guest',{path}),drawn(people.guest,path&&`/${path}`,'guest'),path);
 for(const path of [`b/${plan.other}`,`c/${plan.runCard}`,'guests','import','cards/more',`b/${plan.theirs}/more`]) assert.deepEqual(await planAsked('guest',{path}),missing,path);
 for(const [route,asked] of /** @type {const} */([[runGET,{mention}],[boardsGET,{}],[boardGET,{board:whiteboard}],[conversationsGET,{}]])) assert.deepEqual(await ask(route,'guest',asked),missing,JSON.stringify(asked));
});

test('plan: a read that failed is 503, and never signed out or "not found"',async t=>{
 await unreadWhile(t,['session_person','companies','members','addons_on'],()=>planAsked('owner'));
 // Which Companies a person is a Guest of, and whether a board is one of theirs.
 await unreadWhile(t,['guest_companies','addons_on'],()=>planAsked('guest'));
 await unreadWhile(t,['plan_board_turned_on','is_company_guest'],()=>planAsked('guest',board(plan.theirs)));
 addonSays.status=500;
 try {
  for(const [who,at] of [['guest',plan.theirs],['stranger',plan.public]]) assert.deepEqual(await planAsked(who,board(at)),unread,who);
  assert.deepEqual(await planAsked(null,board(plan.public)),signIn(`/c/saltmarsh/plan/b/${plan.public}`));
 } finally { addonSays.status=0; }
});

test('plan: every value of the read is one JSON carries unchanged',async()=>{
 for(const path of [[],['b',plan.theirs],['b',plan.public],['labs']]) await carried(()=>planScreen({slug:'saltmarsh',path,query:'q=x'}));
});

const mention=randomUUID(), comment=randomUUID();
/** The Run as public.plan_board_mention_read answers it. @type {any} */
const run={agent_id:agent,person_id:people.owner,board_id:plan.run,card_id:plan.runCard,comment_id:comment,session:'s-run',profile:null,started_at:since,outcome:'completed'};
let answered=true;
rpcAnswers.set('plan_board_mention_read',({c,asked,person})=>answered?c===company&&asked===mention&&member(person)?[run]:[]:undefined);
engine.settings.sessions.set('s-run',{profile,messages:[{id:1,role:'user',content:'What is left here?',timestamp:1000},
 {id:2,role:'assistant',content:'Two things.',tool_calls:[{function:{name:'gtmworks_plan_card'}}],timestamp:1001}]});
const runAsked=(/** @type {string|null} */ who,/** @type {Record<string,string>} */ asked={})=>ask(runGET,who,{mention,...asked});
/** The read while the Run is another. @param {object} change */
const runAs=async change=>{ const was={...run}; Object.assign(run,change); try { return (await runAsked('owner')).body.data; } finally { Object.assign(run,was); } };

test('plan-run: each Role that reads both boards is answered the Run, and one that does not is "not found"',async()=>{
 const steps=[{kind:'asked',text:'What is left here?'},{kind:'said',text:'Two things.'},{kind:'tool',text:'gtmworks_plan_card'}];
 for(const role of roles) assert.deepEqual(await runAsked(role),role==='contributor'?missing:said({kind:'screen',person:people[role],
  data:{agent:{id:agent,name:'Mira'},asked:{name:'Nour Adel'},state:'completed',comment:{card:plan.runCard,id:comment},steps}}),role);
});

test('plan-run: a Run not started, one going on, one a rule asked for and an Engine that does not answer are each said',async()=>{
 const waiting=await runAs({session:null,started_at:null,outcome:null}); assert.deepEqual([waiting.state,waiting.steps],['waiting',[]]);
 assert.equal((await runAs({outcome:null})).state,'working');
 assert.equal((await runAs({person_id:null})).asked,null);
 assert.deepEqual((await runAs({person_id:people.left})).asked,{name:null});
 await withNoEngine(company,async()=>assert.equal((await runAs({})).steps,null));
});

test('plan-run: signed out, removed, of another Company, and no Run at the address',async()=>{
 assert.deepEqual(await runAsked(null),signIn(`/c/saltmarsh/plan/runs/${mention}`));
 assert.deepEqual(await runAsked('left'),go('/no-company?removed=Saltmarsh'));
 assert.deepEqual(await runAsked('stranger'),missing);
 for(const other of [randomUUID(),'not-one','']) assert.deepEqual(await runAsked('owner',{mention:other}),missing,other);
 rows.hermes_agents[0].company_id=null;
 try { assert.deepEqual(await runAsked('owner'),missing); } finally { rows.hermes_agents[0].company_id=company; }
});

test('plan-run: a read that failed is 503, the Add-on\'s answer about the boards included',async t=>{
 await unreadWhile(t,['session_person','companies','members','hermes_agents','plan_board_turned_on'],()=>runAsked('owner'));
 answered=false; try { assert.deepEqual(await runAsked('owner'),unread); } finally { answered=true; }
 addonSays.status=500; try { assert.deepEqual(await runAsked('owner'),unread); } finally { addonSays.status=0; }
});

test('plan-run: every value of the read is one JSON carries unchanged',()=>carried(()=>planRunScreen({slug:'saltmarsh',mention})));

const whiteboard=randomUUID(), elsewhere=randomUUID();
const listed=[{id:whiteboard,title:null,topic:'Spring launch',shared:true,archived:false,mine:false,maker:'Nour Adel',changed:since,nodes:3,deletes:false}];
const answerOf=(/** @type {string} */ at,/** @type {string} */ of)=>({board:{id:at,company:of,title:null,topic:'Spring launch',seq:4,agents:null},items:[{id:at,seq:1,kind:'topic',parent:null,data:{title:'Spring launch'}}]});
/** What the database answers a read of a board, an error in place of its data. @type {any} */ let boardError=null;
functions.whiteboard_list=({c},person)=>c===company&&member(person)?listed:[];
functions.whiteboard_changes=({b})=>b===whiteboard?answerOf(whiteboard,company):answerOf(elsewhere,randomUUID());
const boardsAsked=(/** @type {string|null} */ who,/** @type {Record<string,string>} */ asked={})=>ask(boardsGET,who,asked);
const boardAsked=(/** @type {string|null} */ who,/** @type {Record<string,string>} */ asked={})=>ask(boardGET,who,{board:whiteboard,...asked});

test('whiteboards: each Role is answered the list, and a Viewer makes none',async()=>{
 for(const role of roles) assert.deepEqual(await boardsAsked(role),said({kind:'screen',person:people[role],data:{company,plan:true,makes:role!=='viewer',first:listed}}),role);
 on=false; try { assert.equal((await boardsAsked('owner')).body.data.plan,false); } finally { on=true; }
});

test('whiteboard: each Role is answered the board as the database gives it',async()=>{
 for(const role of roles) assert.deepEqual(await boardAsked(role),said({kind:'screen',person:people[role],data:{company,plan:true,first:answerOf(whiteboard,company)}}),role);
 assert.equal((await boardAsked('owner',{board:whiteboard.toUpperCase()})).body.data.first.board.id,whiteboard);
});

test('whiteboards and whiteboard: signed out, removed, and of another Company',async()=>{
 assert.deepEqual(await boardsAsked(null),signIn('/c/saltmarsh/work/whiteboards'));
 assert.deepEqual(await boardAsked(null),signIn(`/c/saltmarsh/work/whiteboards/${whiteboard}`));
 for(const asked of [boardsAsked,boardAsked]) {
  assert.deepEqual(await asked('left'),go('/no-company?removed=Saltmarsh'));
  for(const slug of ['saltmarsh','nowhere','']) assert.deepEqual(await asked('stranger',{slug}),missing,slug);
 }
});

test('whiteboard: an address of no board, one of another Company and one not shared with the reader are "not found"',async t=>{
 for(const board of ['not-one','',elsewhere]) assert.deepEqual(await boardAsked('owner',{board}),missing,board);
 const world=/** @type {any} */(globalThis);
 // The database's own refusal, as public.whiteboard_of raises it, and any other error of it.
 const refusing=async()=>place.as('owner',async()=>{ const client=world.__screen.client; world.__screen={client:()=>{ const real=client(); return {...real,rpc:(/** @type {string} */ name,/** @type {any} */ given)=>name==='whiteboard_changes'?Promise.resolve({data:null,error:boardError}):real.rpc(name,given)}; }}; return whiteboardScreen({slug:'saltmarsh',board:whiteboard}); });
 boardError={code:'P0002',message:'whiteboardNotFound'}; assert.deepEqual(await refusing(),{kind:'missing'});
 t.mock.method(console,'error',()=>{});
 boardError={code:'57014',message:'timeout'}; await assert.rejects(refusing(),{name:'ReadFailed'});
});

test('whiteboards and whiteboard: a read that failed is 503; the list alone unread is the screen\'s own to say',async t=>{
 await unreadWhile(t,['session_person','companies','members'],()=>boardsAsked('owner'));
 await unreadWhile(t,['session_person','companies','members','whiteboard_changes'],()=>boardAsked('owner'));
 down.add('whiteboard_list');
 try { const {status,body}=await boardsAsked('owner'); assert.deepEqual([status,body.kind,body.data.first],[200,'screen',null]); } finally { down.delete('whiteboard_list'); }
});

test('whiteboards and whiteboard: every value of the read is one JSON carries unchanged',async()=>{
 await carried(()=>whiteboardsScreen({slug:'saltmarsh'})); await carried(()=>whiteboardScreen({slug:'saltmarsh',board:whiteboard}));
});
