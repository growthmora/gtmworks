import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser } from '@playwright/test';
import { spawn } from 'node:child_process';
import { createServer, connect, type Socket } from 'node:net';
import { dbContainerOf, portOf } from './lane.mjs';
import { signIn } from './sign-in';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// #1628: a Plan board write that gtmworks's gate let through before an Administrator turned the Add-on off can no longer
// land after the Company's data is erased (addons/plan-board/db.mjs, erase): erase takes the Company's lock alone, every
// person's transaction takes it shared and goes on only while the Plan board is still on under the turn-on the gate let
// it through under. A write already holding it is waited for and erased with the rest; one that comes after is refused,
// even once the Plan board is installed again. Either way the Company's data is gone, and a reinstall starts empty.
const rsLearning='10000000-0000-0000-0000-000000000001', omar='20000000-0000-0000-0000-000000000001';
const addon='/c/rs-learning/plan/addon';
/** psql in the lane's database, its session named `name` in pg_stat_activity when given (session). */
const psql=(name?:string)=>['exec','-i',...(name?['-e',`PGAPPNAME=${name}`]:[]),dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1'];

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser) {
 const context=await browser.newContext();
 const page=await context.newPage();
 await signIn(page,'omar@example.com','/c/rs-learning/plan');
 const origin=new URL(page.url()).origin;
 const cookie=(await context.cookies()).map(one=>`${one.name}=${one.value}`).join('; ');
 // The page is left once signed in: its sidebar reads through the Add-on every few seconds, and such a read waits on the
 // Company's lock beside the writes these tests line up there (#1895).
 await page.goto('about:blank');
 return {context,request:page.request,origin,cookie};
}
/** One call of the Add-on's API through the gate. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),text:await answer.text()};
}
/**
 * A way to the lane's database that can be held: what the Add-on's store sends while it is held waits here, and goes on
 * when it is let go. A store connected through it is the Add-on's program after gtmworks's gate let a request through,
 * with the request held on its way to the database (the gate reads the whole body before it passes a request on, so a
 * request cannot be held inside the Add-on any other way).
 */
async function heldWay() {
 let held=false;
 const waiting:Array<()=>void>=[];
 const sockets=new Set<Socket>();
 const server=createServer(client=>{
  const database=connect(portOf('db'),'127.0.0.1');
  sockets.add(client).add(database);
  client.on('data',part=>{ if(held) { client.pause(); waiting.push(()=>{ database.write(part); client.resume(); }); } else database.write(part); });
  database.pipe(client);
  for(const end of [client,database]) end.on('error',()=>{ client.destroy(); database.destroy(); }).on('close',()=>{ client.destroy(); database.destroy(); });
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const {port}=server.address() as {port:number};
 return {
  url:`postgresql://plan_board:plan-board-local@127.0.0.1:${port}/postgres`,
  hold:()=>{ held=true; },
  letGo:()=>{ held=false; for(const go of waiting.splice(0)) go(); },
  close:()=>{ for(const socket of sockets) socket.destroy(); server.close(); },
 };
}
/** What the Company has in the Add-on's schema: its boards, its people's settings and its activity. */
const held=async ()=>(await laneRowsAsync(`select (select count(*) from plan_board.boards where company_id='${rsLearning}')::int as boards,
 (select count(*) from plan_board.person_settings where company_id='${rsLearning}')::int as settings,
 (select count(*) from plan_board.activity where company_id='${rsLearning}')::int as activity`))[0];
/** How many searches the Company's Administrator saved (#1865). */
const savedSearches=async ()=>(await query(`select count(*) from plan_board.saved_searches where company_id='${rsLearning}' and person_id='${omar}'`));
/** How many pieces of Automation feedback the Company has kept (#2595). */
const feedbackKept=async ()=>(await query(`select count(*) from plan_board.automation_feedback where company_id='${rsLearning}'`));
/** How many abuse reports the Company has kept (#2450), and how many cards people opened lately (#2451). */
const reportsKept=async ()=>(await query(`select count(*) from plan_board.abuse_reports where company_id='${rsLearning}'`));
const viewsKept=async ()=>(await query(`select count(*) from plan_board.card_views where company_id='${rsLearning}'`));
/** Statements run as the Company's Administrator, as the Add-ons page runs them with their own client. */
const asOmar=(sql:string)=>`set local role authenticated; select set_config('request.jwt.claim.sub','${omar}',true); ${sql}`;
const turnOff=`select public.remove_addon('${rsLearning}','plan-board')`;
const deleteData=`select public.delete_addon_data('${rsLearning}','plan-board','RS Learning')`;
/** The Plan board turned off for the Company, then its data asked to be deleted, each in its own transaction, as the Add-ons page does it. */
async function turnOffAndDelete() {
 await query(`begin; ${asOmar(turnOff)}; commit;`);
 await query(`begin; ${asOmar(deleteData)}; commit;`);
}
/**
 * A database session of its own, kept open and named `name` (its application_name): `send` runs statements in it, `said`
 * waits until it printed a word, `failed` until it stopped on an error that names one, and `close` ends it, rolling back
 * what it left open, whether the test passed or not.
 */
function session(name:string) {
 const child=spawn('docker',[...psql(name),'-At'],{stdio:['pipe','pipe','pipe']});
 let out='', errors='';
 child.stdout.setEncoding('utf8').on('data',part=>{ out+=part; });
 child.stderr.setEncoding('utf8').on('data',part=>{ errors+=part; process.stderr.write(part); });
 const ended=new Promise(resolve=>child.on('exit',resolve));
 return {
  send:(sql:string)=>{ child.stdin.write(`${sql}\n`); },
  said:(word:string)=>out.split('\n').includes(word),
  failed:(word:string)=>errors.includes(word),
  close:async()=>{ if(child.exitCode===null) { child.stdin.end('rollback;\n'); await ended; } },
 };
}
/**
 * How many sessions wait for the Company's lock, the key public.delete_addon_data takes alone and every person's
 * transaction in the Add-on takes shared (addons/plan-board/store/frame.mjs, companyLock): the session named `deleting`
 * (session), or the Add-on's own connections (`addon`). Only those, on that key: anything else waiting on an advisory
 * lock at the same moment would change a count of every waiter, and the order these tests prove with it (#1895).
 */
const waitingForCompany=async (who:'deleting'|'addon')=>Number((await query(`select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid
 where l.locktype='advisory' and l.objsubid=1 and not l.granted
  and ((l.classid::bigint<<32)|l.objid::bigint)=hashtextextended('plan_board company '||'${rsLearning}',0)
  and ${who==='deleting'?"a.application_name='deleting'":"a.usename='plan_board'"}`)));
/** Whether the Add-on has erased the Company's data (it looks every two seconds, scripts/web.sh). */
const erased=async ()=>(await query(`select erased_at is not null from public.addon_erasures where company_id='${rsLearning}' order by id desc limit 1`))==='t';
/** The Add-on's store (addons/plan-board/db.mjs), an ES module of the Add-on's own, read as one. */
const storeAt=async(url:string)=>(await import(pathToFileURL(resolve('addons/plan-board/db.mjs')).href) as typeof import('../addons/plan-board/db.mjs')).boardStore(url);
/** Installed again for the Company by its Administrator, as the Add-ons page does it. */
const turnOn=async ()=>(await query(`begin; ${asOmar(`select public.install_addon('${rsLearning}','plan-board')`)}; commit;`));

test('writes the gate let through before the Plan board was turned off, reaching the database after its data was erased, are refused and leave nothing, even once it is installed again; a reinstall starts empty',async({browser})=>{
 const at=await signedIn(browser);
 // Two ways to the database, held apart: one let go before the Plan board is installed again, one after.
 const [early,late]=[await heldWay(),await heldWay()];
 const [earlyStore,lateStore]=[await storeAt(early.url),await storeAt(late.url)];
 try {
  // A board with a list, and colour-blind mode on: the Company's data.
  const board=JSON.parse((await call(at.request,'POST','boards',{name:'Launch'})).text).id as string;
  expect((await call(at.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).status).toBe(201);
  expect((await call(at.request,'PUT','me/settings',{colourBlind:true})).status).toBe(200);
  // A search the Administrator saved (#1865): it goes with the rest.
  expect((await call(at.request,'POST','saved-searches',{query:'q=launch'})).status).toBe(201);
  expect((await savedSearches())).toBe('1');
  // Feedback an Admin sent from Automation (#2595) is the Company's data too.
  expect((await call(at.request,'POST',`boards/${board}/automation-feedback`,{text:'Sort by a Custom Field, please.'})).status).toBe(201);
  expect((await feedbackKept())).toBe('1');
  // A report sent from a board's menu (#2450) and a card opened (#2451) are the Company's data too.
  expect((await call(at.request,'POST',`boards/${board}/abuse-reports`,{reason:'spam',text:'Selling followers.'})).status).toBe(201);
  expect((await reportsKept())).toBe('1');
  const seen=JSON.parse((await call(at.request,'POST',`boards/${board}/lists`,{name:'Seen'})).text).id as string;
  const opened=JSON.parse((await call(at.request,'POST',`lists/${seen}/cards`,{name:'Opened'})).text).id as string;
  expect((await call(at.request,'POST',`cards/${opened}/viewed`)).status).toBe(200);
  expect((await viewsKept())).toBe('1');
  // Writes the gate let through while it is on, under the turn-on it read (contract.mjs onSince), held on their way
  // to the database: a new board, and colour-blind mode set again, on each way. Before #1628 they landed after the
  // erasure, dated after its request, and stayed.
  const by={person:omar,company:rsLearning,role:'owner',onSince:(await query(`select changed_at from public.company_addons where company_id='${rsLearning}' and addon='plan-board'`))};
  for(const way of [early,late]) way.hold();
  const writes=(store:typeof earlyStore)=>[store.make(by,'Late board').then(()=>'made',(error:unknown)=>error),store.changeSettings(by,{colourBlind:true}).then(()=>'set',(error:unknown)=>error)];
  const [earlyWrites,lateWrites]=[writes(earlyStore),writes(lateStore)];
  await turnOffAndDelete();
  await expect.poll(erased,{timeout:15000}).toBe(true);
  expect((await held())).toEqual({boards:0,settings:0,activity:0});
  expect((await savedSearches())).toBe('0');
  expect((await feedbackKept())).toBe('0');
  expect((await reportsKept())).toBe('0');
  expect((await viewsKept())).toBe('0');
  // The first reach the database now, after the erasure was acknowledged: each is refused as the gate now refuses it,
  // and neither leaves a board, a setting or an activity entry.
  early.letGo();
  for(const write of await Promise.all(earlyWrites)) expect(write).toMatchObject({status:404,reason:'notFound'});
  expect((await held())).toEqual({boards:0,settings:0,activity:0});
  // Installed again, the Plan board starts empty: no board, and no colour-blind setting (the store's defaults).
  await turnOn();
  expect(await (await at.request.get(`${addon}/`)).text()).toContain('No Plan boards yet.');
  // The others reach it only now, with the Plan board on again: they were let through under the turn-on before, so
  // they are refused all the same, and the reinstall stays empty.
  late.letGo();
  for(const write of await Promise.all(lateWrites)) expect(write).toMatchObject({status:404,reason:'notFound'});
  expect((await held())).toEqual({boards:0,settings:0,activity:0});
  expect(await lateStore.settings({...by,onSince:null})).toEqual({colourBlind:false,shortcuts:true,aiActs:true,aiAgent:null});
 } finally {
  for(const way of [early,late]) way.letGo();
  await Promise.all([earlyStore.end(),lateStore.end()]);
  for(const way of [early,late]) way.close();
  await at.context.close();
 }
});

test('a write already under way when its data is asked to be deleted is waited for, and erased with the rest; a reinstall starts empty',async({browser})=>{
 const at=await signedIn(browser);
 const holder=session('holder'), deleting=session('deleting');
 try {
  const board=JSON.parse((await call(at.request,'POST','boards',{name:'Launch'})).text).id as string;
  expect((await call(at.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).status).toBe(201);
  expect((await call(at.request,'PUT','me/settings',{colourBlind:false})).status).toBe(200);
  // The person's setting held by another transaction: the write below starts and waits on it, inside its own.
  holder.send(`begin; select 1 from plan_board.person_settings where company_id='${rsLearning}' and person_id='${omar}' for update; select 'held';`);
  await expect.poll(()=>holder.said('held')).toBe(true);
  const setting=at.request.fetch(`${addon}/api/me/settings`,{method:'PUT',headers:{'content-type':'application/json'},data:JSON.stringify({colourBlind:true})});
  const waiting=async ()=>Number((await query(`select count(*) from pg_stat_activity where usename='plan_board' and wait_event_type='Lock' and wait_event='transactionid'`)));
  await expect.poll(waiting).toBe(1);
  // Turned off, then its data asked to be deleted: the request waits for the write under way, and nothing is recorded
  // for the Add-on to erase until it is done.
  await query(`begin; ${asOmar(turnOff)}; commit;`);
  deleting.send(`begin; ${asOmar(deleteData)}; commit; select 'asked';`);
  await expect.poll(async ()=>(await waitingForCompany('deleting')),{timeout:10000}).toBe(1);
  expect((await query(`select count(*) from public.addon_erasures where company_id='${rsLearning}' and erased_at is null`))).toBe('0');
  holder.send('commit;');
  expect((await setting).status()).toBe(200);
  await expect.poll(()=>deleting.said('asked')).toBe(true);
  await expect.poll(erased,{timeout:15000}).toBe(true);
  expect((await held())).toEqual({boards:0,settings:0,activity:0});
  await turnOn();
  expect(await (await at.request.get(`${addon}/`)).text()).toContain('No Plan boards yet.');
  expect((await held())).toEqual({boards:0,settings:0,activity:0});
 } finally { await Promise.all([holder.close(),deleting.close()]); await at.context.close(); }
});

test('a mention of an Agent whose board was deleted before is erased with the rest, and one made after the request stays (#1384)',async()=>{
 const agent='a1384e00-0000-4000-8000-000000000001';
 await query(`insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${agent}','${rsLearning}','Nour',false,'ag-${agent.replaceAll('-','')}')`);
 // Mentions keep no board of their own to go with: one on a board deleted before the request, and one dated after it.
 const mention=(id:string,asked:string)=>`insert into public.plan_board_mentions(id,company_id,board_id,card_id,comment_id,agent_id,person_id,asked_at)
  values('${id}','${rsLearning}',gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'${agent}','${omar}',${asked})`;
 const before='b1384e00-0000-4000-8000-000000000001', after='b1384e00-0000-4000-8000-000000000002';
 await query(`${mention(before,"now()-interval '1 minute'")}; ${mention(after,"now()+interval '1 hour'")};`);
 try {
  await turnOffAndDelete();
  await expect.poll(erased,{timeout:15000}).toBe(true);
  expect((await query(`select string_agg(id::text,',' order by id) from public.plan_board_mentions where id in ('${before}','${after}')`))).toBe(after);
 } finally {
  await query(`delete from public.plan_board_mentions where id in ('${before}','${after}'); delete from public.hermes_agents where id='${agent}'`);
  await turnOn();
 }
});

test('a Create board with AI act, which names no board since the Drawer went, is erased with the rest, and one asked after the request stays (#3420)',async()=>{
 // A board act's proposal waits on no board (store/acts.mjs), so no board's deletion takes it: it goes by the request's cutoff.
 const act=(id:string,asked:string)=>`insert into plan_board.agent_acts(id,company_id,board_id,person_id,act,suggestion,suggested_at,asked_at)
  values('${id}','${rsLearning}',null,'${omar}','board','{"name":"Launch"}',${asked},${asked})`;
 const before='b3420e00-0000-4000-8000-000000000001', after='b3420e00-0000-4000-8000-000000000002';
 await query(`${act(before,"now()-interval '1 minute'")}; ${act(after,"now()+interval '1 hour'")};`);
 try {
  await turnOffAndDelete();
  await expect.poll(erased,{timeout:15000}).toBe(true);
  expect((await query(`select string_agg(id::text,',' order by id) from plan_board.agent_acts where id in ('${before}','${after}')`))).toBe(after);
 } finally {
  await query(`delete from plan_board.agent_acts where id in ('${before}','${after}')`);
  await turnOn();
 }
});

test('a person\'s choices made before the request are erased one by one, and one made after it stays with its row (#2893)',async()=>{
 // One row of choices: colour-blind mode and the card's AI acts chosen before the request, the AI acts chosen again
 // after it, which renews the row's own time. Before #2893 the whole row stayed, colour-blind mode with it.
 await query(`delete from plan_board.person_settings where company_id='${rsLearning}' and person_id='${omar}';
  insert into plan_board.person_settings(company_id,person_id,colour_blind,colour_blind_at,shortcuts,shortcuts_at,ai_acts,ai_acts_at,set_at)
  values('${rsLearning}','${omar}',true,now()-interval '1 minute',false,now()-interval '1 minute',false,now()+interval '1 hour',now()+interval '1 hour')`);
 try {
  await turnOffAndDelete();
  await expect.poll(erased,{timeout:15000}).toBe(true);
  expect((await laneRowsAsync(`select colour_blind as "colourBlind",colour_blind_at is null as "colourBlindGone",shortcuts,ai_acts as "aiActs",ai_acts_at>now() as "aiActsKept"
   from plan_board.person_settings where company_id='${rsLearning}' and person_id='${omar}'`))).toEqual([{colourBlind:false,colourBlindGone:true,shortcuts:true,aiActs:false,aiActsKept:true}]);
 } finally {
  await query(`delete from plan_board.person_settings where company_id='${rsLearning}' and person_id='${omar}'`);
  await turnOn();
 }
});

test('turned off and its data asked to be deleted in one transaction, writes made in between are erased too',async({browser})=>{
 const at=await signedIn(browser);
 const administrator=session('administrator');
 try {
  // One transaction turns the Plan board off; until it commits, the gate and the Add-on still see it on.
  administrator.send(`begin; ${asOmar(turnOff)}; select 'off';`);
  await expect.poll(()=>administrator.said('off')).toBe(true);
  // Writes made meanwhile, each committed: a board, and colour-blind mode, dated after that transaction began.
  expect((await call(at.request,'POST','boards',{name:'In between'})).status).toBe(201);
  expect((await call(at.request,'PUT','me/settings',{colourBlind:true})).status).toBe(200);
  // The same transaction asks for the data to be deleted, then commits: the request is dated after those writes, so the
  // Add-on erases them with the rest.
  administrator.send(`${deleteData}; commit; select 'asked';`);
  await expect.poll(()=>administrator.said('asked')).toBe(true);
  await expect.poll(erased,{timeout:15000}).toBe(true);
  expect((await held())).toEqual({boards:0,settings:0,activity:0});
  await turnOn();
  expect(await (await at.request.get(`${addon}/`)).text()).toContain('No Plan boards yet.');
 } finally { await administrator.close(); await at.context.close(); }
});

test('installed again while its data\'s deletion waits for a write under way, the request is refused and the new turn-on\'s writes stay',async({browser})=>{
 const at=await signedIn(browser);
 const holder=session('holder'), deleting=session('deleting');
 try {
  const before=Number((await query('select coalesce(max(id),0) from public.addon_erasures')));
  // A write under way for the Company: its lock, taken shared as every person's transaction in the Add-on takes it.
  holder.send(`begin; select pg_advisory_xact_lock_shared(hashtextextended('plan_board company '||'${rsLearning}',0)); select 'held';`);
  await expect.poll(()=>holder.said('held')).toBe(true);
  await query(`begin; ${asOmar(turnOff)}; commit;`);
  deleting.send(`begin; ${asOmar(deleteData)}; commit;`);
  await expect.poll(async ()=>(await waitingForCompany('deleting')),{timeout:10000}).toBe(1);
  // Installed again meanwhile, and a board made under the new turn-on: it waits behind the request for the lock.
  await turnOn();
  const made=call(at.request,'POST','boards',{name:'After the reinstall'});
  await expect.poll(async ()=>(await waitingForCompany('addon')),{timeout:10000}).toBe(1);
  expect((await waitingForCompany('deleting'))).toBe(1);
  holder.send('commit;');
  await expect.poll(()=>deleting.failed('addonStillOn')).toBe(true);
  expect((await made).status).toBe(201);
  // The Plan board is on again: no request to delete its data is recorded, and the new board stays.
  expect((await query(`select count(*) from public.addon_erasures where company_id='${rsLearning}' and id>${before}`))).toBe('0');
  expect((await held()).boards).toBe(1);
 } finally { await Promise.all([holder.close(),deleting.close()]); await at.context.close(); }
});
