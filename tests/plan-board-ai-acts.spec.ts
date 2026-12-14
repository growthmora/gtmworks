import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { laneHermes } from './lane-hermes';
import { noProviderError } from './fake-hermes.mjs';
import { signIn } from './sign-in';

// #1385 (spec #1365, ADR 0045 item 5): the AI acts on a Plan card (summarise it, suggest a checklist, make a cover image,
// make a card from an image) are done by the Company's main Agent and offered as suggestions. Each act starts one Run of
// the main Agent through the worker, on its own profile with the Engine's own sign-in; the fake Engine plays the plugin's
// tools (tests/fake-hermes.mjs planTurn): it reads the card (or the list and the image) and hands its suggestion through
// gtmworks's route for the tools, with the Run's grant. The suggestion is offered to the person who asked alone; adding it
// is their own change, recorded under their name, and dismissing it changes nothing. With no model sign-in the act says
// what is missing and where an Administrator adds it. First through the gate and the route, then in the browser, in
// English and in Arabic.
const people={omar:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003'};
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const {en,ar}=cataloguesOf('addons/plan-board/messages');
// A 1×1 PNG: the image a card is made from.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');

let fake:Awaited<ReturnType<typeof laneHermes>>;
let profile='';
test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 // The Company's main Agent, made as first run makes it when the seed has none yet.
 await query(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile)
  select 'a1385000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Lead',true,'co-10000000000000000000000000000001'
  where not exists(select 1 from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default)`);
 profile=String((await laneRowsAsync(`select profile from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default`))[0].profile);
 if(!fake.settings.profiles.has(profile)) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
});
test.afterAll(async()=>{ await fake?.close(); });
/** Every Run answers again after a test that took the Engine's model sign-in away. */
const signedInEngine=()=>{ fake.settings.ending='completed'; fake.settings.failure=undefined; };

async function signedIn(browser:Browser,email:string,path=frame) {
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page,request:page.request};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
/** One call of the route for the Agent's tools, as the plugin makes it from the Engine: with a grant and nothing else. */
async function tool(request:APIRequestContext,method:string,path:string,grant:string,body?:unknown) {
 const answer=await request.fetch(`/api/plan-board/agent/${path}`,{method,headers:{authorization:`Bearer ${grant}`,...(body===undefined?{}:{'content-type':'application/json'})},
  data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
const actOf=async (id:string)=>(await laneRowsAsync(`select n.outcome,n.session,n.agent_id as agent,n.profile,x.decision,x.suggestion is null as cleared from public.plan_board_acts n
 join plan_board.agent_acts x on x.id=n.id where n.id='${id}'`))[0] as {outcome:string|null,session:string|null,agent:string|null,profile:string|null,decision:string|null,cleared:boolean}|undefined;
const ended=(id:string)=>expect.poll(async ()=>(await actOf(id))?.outcome??null,{timeout:45000});
const grantOf=(session:string)=>fake.settings.planGrants.get(profile)?.get(session)?.grant??null;
const inside=(page:Page)=>page.frameLocator('iframe');
const mainRuns=()=>fake.settings.runs.filter(run=>run.profile===profile).length;

test('through the gate and the tools\' route: each act starts one Run of the main Agent, its suggestion is offered to the person alone, added under their name or dismissed with nothing changed',async({browser,request})=>{
 test.setTimeout(240000);
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  signedInEngine();
  const board=(await call(admin.request,'POST','boards',{name:'AI acts',visibility:'company'})).body.id as string;
  const other=(await call(admin.request,'POST','boards',{name:'Elsewhere'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string;
  const mainAgent=String((await laneRowsAsync(`select id from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default`))[0].id);
  const runsBefore=mainRuns();

  // Summarise: one Run of the main Agent, on its own profile; the summary is offered to the person who asked, alone.
  // Held while it is asked again, so the first is still open when the second asks.
  fake.settings.planHold=true;
  const summary=await call(admin.request,'POST',`cards/${card}/acts`,{act:'summary'});
  expect(summary.status).toBe(201);
  expect(summary.body).toMatchObject({act:'summary',card,state:'waiting',suggestion:null});
  // Asked again while it works, the same act answers.
  expect((await call(admin.request,'POST',`cards/${card}/acts`,{act:'summary'})).body.id).toBe(summary.body.id);
  await expect.poll(()=>fake.settings.planRelease!==null,{timeout:45000}).toBe(true);
  fake.settings.planHold=false; fake.settings.planRelease!();
  await ended(summary.body.id).toBe('completed');
  expect((await actOf(summary.body.id))).toMatchObject({agent:mainAgent,profile});
  expect(mainRuns()).toBe(runsBefore+1);
  const offered=(await call(admin.request,'GET',`boards/${board}/acts`)).body;
  expect(offered.acts).toEqual([expect.objectContaining({id:summary.body.id,state:'completed',suggestion:{text:'“Launch post” is in Ideas: the draft is written and waits for review.'}})]);
  expect((await call(member.request,'GET',`boards/${board}/acts`)).body).toEqual({acts:[],administrator:false});
  // An Administrator of the Company is the one told where a missing model sign-in is added.
  const owner=await signedIn(browser,'omar@example.com');
  expect((await call(owner.request,'GET',`boards/${board}/acts`)).body).toEqual({acts:[],administrator:true});
  await owner.context.close();
  expect((await call(member.request,'POST',`acts/${summary.body.id}/add`)).status).toBe(404);
  // The card is not changed until the person adds it; then it is their comment, recorded under their name.
  expect((await call(admin.request,'GET',`cards/${card}/history`)).body.comments).toEqual([]);
  expect((await call(admin.request,'POST',`acts/${summary.body.id}/add`)).status).toBe(200);
  const comments=(await call(admin.request,'GET',`cards/${card}/history`)).body.comments;
  expect(comments.map((one:{body:string,person:{id:string},agent:unknown})=>({body:one.body,person:one.person.id,agent:one.agent})))
   .toEqual([{body:'“Launch post” is in Ideas: the draft is written and waits for review.',person:people.reviewer,agent:null}]);
  expect((await laneRowsAsync(`select person_id,agent_id from plan_board.activity where card_id='${card}' and kind='comment.added'`))).toEqual([{person_id:people.reviewer,agent_id:null}]);
  expect((await actOf(summary.body.id))).toMatchObject({decision:'added',cleared:true});
  expect((await call(admin.request,'GET',`boards/${board}/acts`)).body.acts).toEqual([]);
  expect((await call(admin.request,'POST',`acts/${summary.body.id}/add`)).status).toBe(404);

  // Suggest a checklist: added as the person's checklist.
  const checklist=await call(admin.request,'POST',`cards/${card}/acts`,{act:'checklist'});
  await ended(checklist.body.id).toBe('completed');
  expect((await call(admin.request,'POST',`acts/${checklist.body.id}/add`)).status).toBe(200);
  expect((await laneRowsAsync(`select k.name,array_agg(i.name order by i.position) as items,k.created_by from plan_board.checklists k join plan_board.checklist_items i on i.checklist_id=k.id where k.card_id='${card}' group by k.id`)))
   .toEqual([{name:'Steps to finish',items:['Write the draft','Review it','Publish it'],created_by:people.reviewer}]);
  expect((await laneRowsAsync(`select person_id,agent_id from plan_board.activity where card_id='${card}' and kind='checklist.added'`))).toEqual([{person_id:people.reviewer,agent_id:null}]);

  // Make a cover image: offered as its image, added as the card's cover, attached under the person's name.
  const cover=await call(admin.request,'POST',`cards/${card}/acts`,{act:'cover',prompt:'  A sunrise   over the city '});
  await ended(cover.body.id).toBe('completed');
  // What the person described goes with the words the main Agent is asked; a summary takes none.
  const coverAct=(await actOf(cover.body.id))!;
  expect(fake.settings.runs.find(run=>[run.session,run.sessionId].includes(coverAct.session!))?.input).toContain('They described what they want: A sunrise over the city');
  expect(await call(admin.request,'POST',`cards/${card}/acts`,{act:'summary',prompt:'x'})).toEqual({status:400,body:{error:'actInvalid'}});
  expect((await call(admin.request,'POST',`cards/${card}/acts`,{act:'checklist',prompt:'x'.repeat(1001)})).body).toEqual({error:'promptTooLong'});
  const image=await admin.request.get(`${addon}/api/acts/${cover.body.id}/suggested`);
  expect([image.status(),image.headers()['content-type']]).toEqual([200,'image/png']);
  expect((await member.request.get(`${addon}/api/acts/${cover.body.id}/suggested`)).status()).toBe(404);
  expect((await call(admin.request,'POST',`acts/${cover.body.id}/add`)).status).toBe(200);
  expect((await laneRowsAsync(`select a.name,a.type,a.created_by,c.cover_attachment=a.id as cover from plan_board.attachments a join plan_board.cards c on c.id=a.card_id where c.id='${card}'`)))
   .toEqual([{name:'cover.png',type:'image/png',created_by:people.reviewer,cover:true}]);

  // Dismissed: nothing on the board changes.
  const activityBefore=(await laneRowsAsync(`select count(*)::int as n from plan_board.activity where board_id='${board}'`))[0].n;
  const dismissed=await call(admin.request,'POST',`cards/${card}/acts`,{act:'checklist'});
  await ended(dismissed.body.id).toBe('completed');
  expect((await call(admin.request,'POST',`acts/${dismissed.body.id}/dismiss`)).status).toBe(200);
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.activity where board_id='${board}'`))[0].n).toBe(activityBefore);
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.checklists where card_id='${card}'`))[0].n).toBe(1);
  expect((await actOf(dismissed.body.id))).toMatchObject({decision:'dismissed',cleared:true});

  // Make a card from an image: the image is sent in a list, read by the Agent, and the card added with it as its cover.
  // A PNG, JPG or WebP image smaller than 2 MB, as the REA reading records.
  const gif=Buffer.from('R0lGODlhAQABAAAAACw=','base64');
  expect((await admin.request.fetch(`${addon}/api/lists/${list}/acts`,{method:'POST',headers:{'content-type':'image/gif','x-plan-board-upload':'x.gif'},data:gif})).status()).toBe(400);
  const large=Buffer.concat([png,Buffer.alloc(2*1024*1024)]);
  const tooLarge=await admin.request.fetch(`${addon}/api/lists/${list}/acts`,{method:'POST',headers:{'content-type':'image/png','x-plan-board-upload':'large.png'},data:large});
  expect([tooLarge.status(),await tooLarge.json()]).toEqual([400,{error:'cardImageTooLarge'}]);
  const sent=await admin.request.fetch(`${addon}/api/lists/${list}/acts`,{method:'POST',headers:{'content-type':'image/png','x-plan-board-upload':'poster.png'},data:png});
  expect(sent.status()).toBe(201);
  const fromImage=await sent.json();
  expect(fromImage).toMatchObject({act:'card',list,card:null,sentImage:true});
  await ended(fromImage.id).toBe('completed');
  expect(fake.settings.planCalls.filter(one=>one.tool==='gtmworks_plan_card image').map(one=>one.status)).toEqual([200]);
  expect((await admin.request.get(`${addon}/api/acts/${fromImage.id}/sent`)).status()).toBe(200);
  expect((await call(admin.request,'POST',`acts/${fromImage.id}/add`)).status).toBe(200);
  expect((await laneRowsAsync(`select c.name,c.description,c.created_by,a.name as cover from plan_board.cards c join plan_board.attachments a on a.id=c.cover_attachment where c.list_id='${list}' and c.name='Launch poster'`)))
   .toEqual([{name:'Launch poster',description:'Made from the image sent to Ideas.',created_by:people.reviewer,cover:'image.png'}]);
  expect((await laneRowsAsync(`select person_id,agent_id from plan_board.activity where list_id='${list}' and kind='card.created' and after->>'name'='Launch poster'`))).toEqual([{person_id:people.reviewer,agent_id:null}]);

  // A Viewer asks nothing; a held Run's grant reads its card and board alone, hands its suggestion alone, and nothing once it ended.
  expect((await call(viewer.request,'POST',`cards/${card}/acts`,{act:'summary'})).status).toBe(403);
  fake.settings.planHold=true;
  const heldAct=await call(admin.request,'POST',`cards/${card}/acts`,{act:'summary'});
  await expect.poll(()=>fake.settings.planRelease!==null,{timeout:45000}).toBe(true);
  const grant=grantOf((await actOf(heldAct.body.id))!.session!)!;
  expect(grant).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect((await tool(request,'GET',`card?board=${board}`,grant)).body).toMatchObject({act:'summary',card:{id:card,name:'Launch post'}});
  expect((await tool(request,'GET',`board?board=${board}`,grant)).body.id).toBe(board);
  expect(await tool(request,'GET',`card?board=${other}`,grant)).toEqual({status:403,body:{error:'otherBoard'}});
  expect(await tool(request,'POST','suggestion',grant,{checklist:{name:'x',items:['y']}})).toEqual({status:400,body:{error:'summaryMissing'}});
  // It writes no comment, and no route that moves, changes, archives or joins a card is the Agent's.
  expect((await tool(request,'POST','comments',grant,{body:'mine',card})).status).toBe(404);
  for(const [method,path] of [['POST',`cards/${card}/move`],['POST',`cards/${card}/archive`],['POST',`lists/${list}/cards`],['POST',`acts/${heldAct.body.id}/add`]]) {
   expect((await tool(request,method,path,grant,{})).status,`${method} ${path}`).toBe(404);
  }
  fake.settings.planHold=false; fake.settings.planRelease!();
  await ended(heldAct.body.id).toBe('completed');
  expect(await tool(request,'POST','suggestion',grant,{summary:'late'})).toEqual({status:403,body:{error:'runEnded'}});
  await expect.poll(async ()=>grantOf((await actOf(heldAct.body.id))!.session!),{timeout:15000}).toBeNull();
  expect((await call(admin.request,'POST',`acts/${heldAct.body.id}/dismiss`)).status).toBe(200);

  // A Run that fails says so; with no model sign-in on the Engine, the act says what is missing.
  const failing=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'please fail'})).body.id as string;
  const failed=await call(admin.request,'POST',`cards/${failing}/acts`,{act:'summary'});
  await ended(failed.body.id).toBe('failed');
  fake.settings.ending='failed'; fake.settings.failure=noProviderError;
  const unsigned=await call(admin.request,'POST',`cards/${card}/acts`,{act:'cover'});
  await ended(unsigned.body.id).toBe('noModel');
  signedInEngine();
  expect((await call(admin.request,'GET',`boards/${board}/acts`)).body).toEqual({administrator:false,acts:[
   expect.objectContaining({id:failed.body.id,state:'failed',suggestion:null}),expect.objectContaining({id:unsigned.body.id,state:'noModel',suggestion:null})]});

  // Every tool call the Agent made reached gtmworks and was answered.
  expect(fake.settings.planCalls.filter(one=>one.status!==200&&one.status!==201)).toEqual([]);
 } finally { signedInEngine(); fake.settings.planHold=false; fake.settings.planRelease?.(); for(const context of [admin.context,member.context,viewer.context]) await context.close(); }
});

test('a Plan card deleted, or moved to another board, while its act works withdraws it: the worker refuses it and takes its grant back',async({browser,request})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'reviewer@example.com');
 try {
  signedInEngine();
  const board=(await call(admin.request,'POST','boards',{name:'Withdrawn acts'})).body.id as string;
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Gone soon'})).body.id as string;
  fake.settings.planHold=true;
  const asked=await call(admin.request,'POST',`cards/${card}/acts`,{act:'checklist'});
  await expect.poll(()=>fake.settings.planRelease!==null,{timeout:45000}).toBe(true);
  const grant=grantOf((await actOf(asked.body.id))!.session!)!;
  expect((await call(admin.request,'PATCH',`cards/${card}`,{archived:true})).status).toBe(200);
  expect((await call(admin.request,'DELETE',`cards/${card}`)).status).toBe(200);
  await expect.poll(async ()=>(await laneRowsAsync(`select outcome from public.plan_board_acts where id='${asked.body.id}'`))[0]?.outcome??null,{timeout:45000}).toBe('refused');
  expect(await tool(request,'GET',`card?board=${board}`,grant)).toEqual({status:403,body:{error:'runEnded'}});
  fake.settings.planHold=false; fake.settings.planRelease!();
  // The act went with its card: nothing is left to offer.
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.agent_acts where id='${asked.body.id}'`))[0].n).toBe(0);
  // A card moved to another board takes its act's grant out of reach: the act is withdrawn and refused.
  const elsewhere=(await call(admin.request,'POST','boards',{name:'Moved to'})).body.id as string;
  const there=(await call(admin.request,'POST',`boards/${elsewhere}/lists`,{name:'There'})).body.id as string;
  const moving=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Moving'})).body.id as string;
  fake.settings.planHold=true;
  const movingAct=await call(admin.request,'POST',`cards/${moving}/acts`,{act:'summary'});
  await expect.poll(()=>fake.settings.planRelease!==null,{timeout:45000}).toBe(true);
  expect((await call(admin.request,'PATCH',`cards/${moving}`,{board:elsewhere,list:there,position:1})).status).toBe(200);
  await expect.poll(async ()=>(await laneRowsAsync(`select outcome from public.plan_board_acts where id='${movingAct.body.id}'`))[0]?.outcome??null,{timeout:45000}).toBe('refused');
  fake.settings.planHold=false; fake.settings.planRelease!();
  // Refused, it offers nothing to add, whatever its Run handed before the move.
  expect((await call(admin.request,'GET',`boards/${elsewhere}/acts`)).body.acts).toEqual([expect.objectContaining({id:movingAct.body.id,suggestion:null,suggestedImage:false})]);
  expect(await call(admin.request,'POST',`acts/${movingAct.body.id}/add`)).toEqual({status:409,body:{error:'nothingSuggested'}});
  // The worker read the act before the move and closed its Run as completed after it: withdrawn, it still offers nothing.
  await query(`update public.plan_board_acts set outcome='completed' where id='${movingAct.body.id}';
   update plan_board.agent_acts set suggestion='{"text":"Handed before the move"}' where id='${movingAct.body.id}'`);
  expect((await call(admin.request,'GET',`boards/${elsewhere}/acts`)).body.acts).toEqual([expect.objectContaining({id:movingAct.body.id,suggestion:null})]);
  expect(await call(admin.request,'POST',`acts/${movingAct.body.id}/add`)).toEqual({status:409,body:{error:'nothingSuggested'}});

  // A suggestion handed while the worker closes the Run waits for the close and is refused: what the person is offered
  // is what the Run had handed when it ended, never a replacement written after.
  const racing=(await call(admin.request,'POST',`lists/${there}/cards`,{name:'Racing'})).body.id as string;
  fake.settings.planHold=true;
  const racingAct=await call(admin.request,'POST',`cards/${racing}/acts`,{act:'summary'});
  await expect.poll(()=>fake.settings.planRelease!==null,{timeout:45000}).toBe(true);
  const racingGrant=grantOf((await actOf(racingAct.body.id))!.session!)!;
  expect((await tool(request,'POST','suggestion',racingGrant,{summary:'First'})).status).toBe(201);
  const closing=spawn('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',
   `begin; update public.plan_board_acts set ended_at=now(),outcome='completed' where id='${racingAct.body.id}'; select pg_sleep(3); commit;`]);
  const closed=new Promise(done=>closing.on('exit',done));
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from pg_stat_activity where query like '%pg_sleep(3)%' and wait_event='PgSleep'`))[0].n,{timeout:5000}).toBeGreaterThan(0);
  expect(await tool(request,'POST','suggestion',racingGrant,{summary:'Replacement'})).toEqual({status:403,body:{error:'runEnded'}});
  expect(await closed).toBe(0);
  fake.settings.planHold=false; fake.settings.planRelease!();
  expect((await call(admin.request,'GET',`boards/${elsewhere}/acts`)).body.acts).toEqual(expect.arrayContaining([expect.objectContaining({id:racingAct.body.id,suggestion:{text:'First'}})]));

  // A summary is added as a comment: on a board where the person may not comment, it is refused when asked, not when added.
  const quiet=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'No comments here'})).body.id as string;
  expect((await call(admin.request,'PATCH',`boards/${board}`,{commenting:'disabled'})).status).toBe(200);
  expect(await call(admin.request,'POST',`cards/${quiet}/acts`,{act:'summary'})).toEqual({status:403,body:{error:'commentRefused'}});
  expect((await call(admin.request,'PATCH',`boards/${board}`,{commenting:'members'})).status).toBe(200);

  // A withdrawn act that has not ended yet is not the one waiting: asked again, a new act is written and its Run queued.
  fake.settings.planHold=true;
  const withdrawing=(await call(admin.request,'POST',`cards/${quiet}/acts`,{act:'summary'})).body.id as string;
  await expect.poll(()=>fake.settings.planRelease!==null,{timeout:45000}).toBe(true);
  await query(`update public.plan_board_acts set withdrawn_at=now() where id='${withdrawing}'`);
  fake.settings.planHold=false;
  const askedAgain=(await call(admin.request,'POST',`cards/${quiet}/acts`,{act:'summary'})).body.id as string;
  expect(askedAgain).not.toBe(withdrawing);
  fake.settings.planRelease!();
  await ended(askedAgain).toBe('completed');

  // Every path locks the Run's row before the act's own (a suggestion, a dismissal, a move), so none waits on another
  // for ever: while the Run's row is held, a dismissal and a move wait without holding the act's row.
  for(const [name,meanwhile] of [['dismiss',(id:string)=>call(admin.request,'POST',`acts/${id}/dismiss`)],
   ['move',(id:string,card:string)=>call(admin.request,'PATCH',`cards/${card}`,{board,list,position:1})]] as const) {
   const ordered=(await call(admin.request,'POST',`lists/${there}/cards`,{name:`Locked for ${name}`})).body.id as string;
   fake.settings.planHold=true;
   const act=(await call(admin.request,'POST',`cards/${ordered}/acts`,{act:'summary'})).body.id as string;
   await expect.poll(()=>fake.settings.planRelease!==null,{timeout:45000}).toBe(true);
   const holding=spawn('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',
    `begin; select 1 from public.plan_board_acts where id='${act}' for update; select pg_sleep(3); commit;`]);
   const held=new Promise(done=>holding.on('exit',done));
   await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from pg_stat_activity where query like '%pg_sleep(3)%' and wait_event='PgSleep'`))[0].n,{timeout:5000}).toBeGreaterThan(0);
   const waiting=meanwhile(act,ordered);
   await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from pg_stat_activity where wait_event_type='Lock' and query like '%plan_board_acts%'`))[0].n,{timeout:5000}).toBeGreaterThan(0);
   await expect(query(`begin; select 1 from plan_board.agent_acts where id='${act}' for update nowait; rollback;`),`${name} holds no act row while it waits`).resolves.toBeDefined();
   expect(await held).toBe(0);
   expect((await waiting).status,name).toBe(200);
   fake.settings.planHold=false; fake.settings.planRelease!();
  }
  // Adding a completed act locks its board first, as a move does before the Run's row and the act's: while the board is
  // held, Add waits without holding the act's row, so a move under way never waits on it in turn.
  const finished=(await call(admin.request,'POST',`lists/${there}/cards`,{name:'Added while moving'})).body.id as string;
  const done=(await call(admin.request,'POST',`cards/${finished}/acts`,{act:'summary'})).body.id as string;
  await ended(done).toBe('completed');
  const boardHeld=spawn('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',
   `begin; select 1 from plan_board.boards where id='${elsewhere}' for update; select pg_sleep(3); commit;`]);
  const released=new Promise(done=>boardHeld.on('exit',done));
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from pg_stat_activity where query like '%pg_sleep(3)%' and wait_event='PgSleep'`))[0].n,{timeout:5000}).toBeGreaterThan(0);
  const adding=call(admin.request,'POST',`acts/${done}/add`);
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from pg_stat_activity where wait_event_type='Lock' and query like '%plan_board.boards%'`))[0].n,{timeout:5000}).toBeGreaterThan(0);
  await expect(query(`begin; select 1 from plan_board.agent_acts where id='${done}' for update nowait; rollback;`),'Add holds no act row while it waits for the board').resolves.toBeDefined();
  expect(await released).toBe(0);
  expect((await adding).status).toBe(200);
 } finally { fake.settings.planHold=false; fake.settings.planRelease?.(); await admin.context.close(); }
});

for(const language of ['en','ar'] as const) {
 test(`in the browser (${language}): each act shows the main Agent working, then its suggestion to add or dismiss, and says plainly when no model is signed in`,async({browser})=>{
  test.setTimeout(180000);
  const t=language==='ar'?ar:en;
  signedInEngine();
  await query(`update public.people set language='${language}' where id='${people.reviewer}'`);
  const author=await signedIn(browser,'reviewer@example.com');
  try {
   const board=(await call(author.request,'POST','boards',{name:`Acts ${language}`})).body.id as string;
   const list=(await call(author.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   const card=(await call(author.request,'POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string;
   await author.page.goto(`${frame}/c/${card}`);
   const page=inside(author.page);
   await expect(page.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   const open=page.getByRole('dialog',{name:'Launch post'});
   const acts=open.getByRole('region',{name:t.actsHeading});
   await expect(acts).toBeVisible();

   // Summarise: the main Agent works, then its summary is offered; added, it is the person's comment.
   fake.settings.planHold=true;
   await acts.getByRole('button',{name:t.actSummary}).click();
   await expect(acts.getByText(t.actSummaryWorking)).toBeVisible({timeout:45000});
   await expect(acts.getByRole('button',{name:t.actSummary})).toBeDisabled();
   // What the person types for another act meanwhile is kept when the card is drawn again with the summary's answer.
   await open.locator('[data-focus="cover-action"]').click();
   const typing=open.getByRole('dialog',{name:t.cover,exact:true});
   await typing.getByLabel(t.actPromptCover).fill('Kept while it works');
   fake.settings.planHold=false; fake.settings.planRelease?.();
   const summary=acts.locator('.act.suggested');
   await expect(summary.getByText(t.actSummarySuggested)).toBeVisible({timeout:45000});
   await expect(typing.getByLabel(t.actPromptCover)).toHaveValue('Kept while it works');
   await author.page.keyboard.press('Escape');
   await expect(typing).toHaveCount(0);
   await expect(page.locator('body')).toHaveCSS('direction',language==='ar'?'rtl':'ltr');
   await expect(summary).toContainText('“Launch post” is in Ideas');
   await summary.getByRole('button',{name:t.actAdd}).click();
   await expect(acts.locator('.act')).toHaveCount(0);
   const added=open.locator('.history-item.comment').filter({hasText:'“Launch post” is in Ideas'});
   await expect(added).toHaveCount(1,{timeout:15000});
   await expect(added.locator('.meta .who')).toHaveText('مراجع');

   // Suggest a checklist, from Add checklist, with what the person describes; then dismiss it: the card has no checklist.
   await open.locator('[data-focus="checklist-action"]').click();
   const checklistPopover=open.getByRole('dialog',{name:t.addChecklist,exact:true});
   await checklistPopover.getByLabel(t.actPromptChecklist).fill('The steps to publish');
   await checklistPopover.getByRole('button',{name:t.actChecklist}).click();
   await expect(checklistPopover).toHaveCount(0);
   const suggested=acts.locator('.act.suggested');
   await expect(suggested.getByText(t.actChecklistSuggested)).toBeVisible({timeout:45000});
   await expect(suggested.getByRole('listitem')).toHaveText(['Write the draft','Review it','Publish it']);
   await suggested.getByRole('button',{name:t.actDismiss}).click();
   await expect(acts.locator('.act')).toHaveCount(0);
   await expect(open.getByText('Steps to finish')).toHaveCount(0);

   // Make a cover image, from Cover: its image is offered, and added as the card's cover.
   await open.locator('[data-focus="cover-action"]').click();
   const coverPopover=open.getByRole('dialog',{name:t.cover,exact:true});
   await coverPopover.getByLabel(t.actPromptCover).fill('A sunrise over the city');
   await coverPopover.getByRole('button',{name:t.actCover}).click();
   await expect(coverPopover).toHaveCount(0);
   const coverAct=acts.locator('.act.suggested');
   await expect(coverAct.getByRole('img',{name:t.actCoverAlt})).toBeVisible({timeout:45000});
   await coverAct.getByRole('button',{name:t.actAdd}).click();
   await expect(open.locator('.card-window-cover.image img')).toBeVisible({timeout:15000});

   // With no model sign-in on the Engine, the act says what is missing and that an Administrator adds it.
   fake.settings.ending='failed'; fake.settings.failure=noProviderError;
   await acts.getByRole('button',{name:t.actSummary}).click();
   const missing=acts.locator('.act.no-model');
   await expect(missing).toContainText(t.actNoModel,{timeout:45000});
   await expect(missing).toContainText(t.actNoModelAsk);
   signedInEngine();
   await missing.getByRole('button',{name:t.actDismiss}).click();
   await expect(acts.locator('.act')).toHaveCount(0);

   // Make a card from an image, from the list's card composer: the card is offered under the list, and added there.
   await author.page.goto(`${frame}/b/${board}`);
   const boardPage=inside(author.page);
   const listItem=boardPage.locator(`[data-list="${list}"]`);
   await listItem.getByRole('button',{name:`+ ${t.addCard}`}).click();
   const chooser=author.page.waitForEvent('filechooser');
   await listItem.locator('.composer').getByRole('button',{name:t.actCardFromImage}).click();
   await (await chooser).setFiles({name:'poster.png',mimeType:'image/png',buffer:png});
   const made=listItem.locator('.list-acts .act.suggested');
   await expect(made.getByText(t.actCardSuggested)).toBeVisible({timeout:45000});
   await expect(made).toContainText('Launch poster');
   await made.getByRole('button',{name:t.actAdd}).click();
   await expect(listItem.locator('.card').filter({hasText:'Launch poster'})).toBeVisible({timeout:15000});
   await expect(listItem.locator('.list-acts')).toHaveCount(0);
  } finally { signedInEngine(); fake.settings.planHold=false; fake.settings.planRelease?.(); await query(`update public.people set language='en' where id='${people.reviewer}'`); await author.context.close(); }
 });
}

// #2326: a card drawn again while a popover is open (an act's answer landing, a live change) must leave the focus on the
// control in hand. The search box of a popover used to take it back on every redraw, wherever the person was: a control
// they had just pressed lost its focus, and a word being put into another field went into the search box instead.
test('a redraw while a popover is open keeps the focus on the control in hand, never on its search box (#2326)',async({browser})=>{
 const author=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(author.request,'POST','boards',{name:'Focus'})).body.id as string;
  const list=(await call(author.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(author.request,'POST',`lists/${list}/cards`,{name:'Focus card'})).body.id as string;
  expect((await call(author.request,'POST',`boards/${board}/labels`,{name:'Video',colour:'green'})).status).toBe(201);
  await author.page.goto(`${frame}/c/${card}`);
  const page=inside(author.page);
  const open=page.getByRole('dialog',{name:'Focus card'});
  await expect(open).toBeVisible();
  await open.locator('[data-focus="labels-action"]').click();
  const labels=open.getByRole('dialog',{name:en.labels});
  const search=labels.getByRole('searchbox',{name:en.searchLabels});
  await search.fill('vid');
  const checkbox=labels.getByRole('checkbox',{name:'Video'});
  await search.press('Tab');
  await expect(checkbox).toBeFocused();
  // Putting the label on the card draws the card again: the checkbox keeps the focus, and the search box does not take it.
  await author.page.keyboard.press('Space');
  await expect(labels.getByRole('checkbox',{name:'Video'})).toBeFocused();
  await expect(labels.getByRole('checkbox',{name:'Video'})).toBeChecked();
 } finally { await author.context.close(); }
});
