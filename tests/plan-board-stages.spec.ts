import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed, laneHeld, laneRowsAsync, laneRunAsync as query, laneWaits } from './fresh-seed';
import type { APIRequestContext, Browser } from '@playwright/test';
import { portOf } from './lane.mjs';
import { laneHermes } from './lane-hermes';
import { settled } from './settled';
import { signIn } from './sign-in';

// #5657: a board that runs content through stages. A card button names the lists it shows in, and a press on a card that
// has left them is refused; and a rule hears the reviewer's answer, each answer its own trigger, once, and only while what
// was answered still stands. Through gtmworks's gate and the member tools' route on the real database, then in the browser
// at 1440 and 390 px by keyboard, with a long list name in Arabic and English. Screenshots for the delivery record are
// written to design/compare/5657 when DELIVERY_SHOTS is set.
const people={manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003'};
const company='10000000-0000-0000-0000-000000000001';
const nour={id:'a5657000-0000-4000-8000-000000000001',name:'Nour',profile:'ag-a5657000000040008000000000000001'};
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const {en}=cataloguesOf('addons/plan-board/messages');
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
const longName='مراجعة محتوى حملة الربيع لكل القنوات قبل النشر Spring campaign review for every channel before it goes out';
const button={kind:'button',on:'card',icon:'check',zone:'UTC'};
type Rule={id:string,name:string,enabled:boolean,trigger:Record<string,unknown>,maker:{id:string}};
type Run={rule:string,card:string|null,outcome:string,severity:string,why:string|null,did:string[]};

let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(nour.profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${nour.id}','${company}','${nour.name}',false,'${nour.profile}') on conflict (id) do nothing;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${people.manager}','${nour.id}') on conflict do nothing;`);
});
test.afterAll(async()=>{ await fake?.close(); });

async function signedIn(browser:Browser,email:string,viewport={width:1440,height:900}) {
 const context=await browser.newContext({viewport,deviceScaleFactor:2});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page,request:page.request,inner:page.frameLocator('iframe[name="gw-plan"]')};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
/** One call of the Add-on's API through the gate, as a person's page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body),maxRedirects:0});
 return {status:answer.status(),body:read(await answer.text())};
}
/** One call of the member tools' route, as the plugin makes it from the Engine. */
async function tool(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`/api/plan-board/member/${path}`,{method,headers:{authorization:`Bearer ${fake.settings.key}`,'x-gtmworks-profile':nour.profile,...(body===undefined?{}:{'content-type':'application/json'})},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
/** A private board of the Manager's with these lists in order, `reviewer` its Member and its content reviewer. */
async function boardWith(admin:APIRequestContext,name:string,names:string[]) {
 const board=(await call(admin,'POST','boards',{name,visibility:'private'})).body.id as string;
 expect((await call(admin,'POST',`boards/${board}/members`,{person:people.reviewer,role:'member'})).status).toBe(201);
 expect((await call(admin,'PUT',`boards/${board}/content-reviewer`,{person:people.reviewer})).status).toBe(200);
 const lists:string[]=[];
 for(const one of names) lists.push((await call(admin,'POST',`boards/${board}/lists`,{name:one})).body.id as string);
 return {board,lists};
}
const cardIn=async(request:APIRequestContext,list:string,name:string)=>(await call(request,'POST',`lists/${list}/cards`,{name})).body.id as string;
const moved=async(request:APIRequestContext,card:string,list:string)=>expect((await call(request,'PATCH',`cards/${card}`,{list,position:1})).status).toBe(200);
const standing=async(request:APIRequestContext,card:string)=>{ const now=(await call(request,'GET',`cards/${card}`)).body; return {list:now.list.id as string,start:now.start as string|null,due:now.due as string|null,complete:now.complete as boolean,labels:now.labels as string[]}; };
const logOf=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/rules/log`)).body as Run[];
/** A card's content submitted, and its newest submission's id. */
async function submitted(request:APIRequestContext,card:string,text='Ready',attachments:string[]=[]) {
 const made=await call(request,'POST',`cards/${card}/content`,{channels:[{name:'Instagram',text,attachments}],checkedBy:'Sami'});
 expect(made.status,JSON.stringify(made.body)).toBe(201);
 return made.body.submissions[0].id as string;
}
const answered=async(request:APIRequestContext,submission:string,answer:string)=>expect((await call(request,'POST',`content/${submission}/answer`,{answer})).status).toBe(200);
/** The lock a run of a rule on a card takes first: held, the run waits before it reads anything. */
const runLock=(rule:string,card:string)=>`select pg_advisory_xact_lock(hashtext('plan_board.rule_run'),hashtext('${rule}:${card}'))`;
const waitingRuns=async(pid:string)=>Number((await laneRowsAsync<{n:number}>(`select count(*)::int as n from pg_locks w join pg_locks h on h.locktype='advisory' and w.locktype='advisory' and h.classid=w.classid and h.objid=w.objid and h.objsubid=w.objsubid
 where h.pid=${pid} and h.granted and not w.granted`))[0].n);

test('through the gate, a card button for two lists is pressed on their cards alone, a card that left them is refused under the lock, and one whose lists are gone never becomes a button for every list (#5657)',async({browser})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com'), member=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,lists:[draft,review,done]}=await boardWith(admin.request,'Stages',['Draft','Review','Done']), away=await boardWith(admin.request,'Away',['Elsewhere']);
  const make=(name:string,lists?:unknown)=>call(admin.request,'POST',`boards/${board}/rules`,{name,trigger:{...button,...(lists===undefined?{}:{lists})},actions:[{do:'complete',on:true}]});
  const press=(rule:string,card:string)=>call(member.request,'POST',`rules/${rule}/press`,{card});
  const again=(card:string)=>call(admin.request,'PATCH',`cards/${card}`,{complete:false});
  const triggerOf=async(rule:string)=>((await call(admin.request,'GET',`boards/${board}/rules`)).body.rules as Rule[]).find(one=>one.id===rule)!.trigger;

  // A list of another board, one that is archived, or what is no list is refused.
  const shut=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Shut'})).body.id as string;
  expect((await call(admin.request,'PATCH',`lists/${shut}`,{archived:true})).status).toBe(200);
  for(const wrong of [[draft,away.lists[0]],[shut],['x'],draft]) expect(await make('Wrong',wrong),JSON.stringify(wrong)).toEqual({status:400,body:{error:'listInvalid'}});

  // With no list it is the button it was, one saved before this among them, and is pressed on a card of any list.
  const every=await make('Everywhere'), none=await make('None chosen',[]);
  for(const one of [every,none]) expect([one.status,one.body.trigger]).toEqual([201,button]);
  const card=await cardIn(admin.request,done,'Post');
  expect((await press(every.body.id,card)).body).toEqual({outcome:'done',why:null,did:['complete']});
  await again(card);

  // With two, it is pressed in each and refused in the third: nothing is changed and no run is logged.
  const two=(await make('Two',[review,draft])).body as Rule;
  expect(new Set(two.trigger.lists as string[])).toEqual(new Set([draft,review]));
  const runs=(await logOf(admin.request,board)).length;
  expect(await press(two.id,card)).toEqual({status:409,body:{error:'buttonCardMoved'}});
  expect([(await standing(admin.request,card)).complete,(await logOf(admin.request,board)).length]).toEqual([false,runs]);
  for(const list of [draft,review]) {
   await moved(admin.request,card,list);
   expect((await press(two.id,card)).body).toMatchObject({outcome:'done'});
   await again(card);
  }
  // Let in while the card was in Review, moved before its run: read again under the lock, and refused.
  expect(await laneWaits(`select id from plan_board.rules where id='${two.id}' for update`,()=>press(two.id,card),run=>run(`update plan_board.cards set list_id='${done}' where id='${card}'`))).toEqual({status:409,body:{error:'buttonCardMoved'}});
  expect(await standing(admin.request,card)).toMatchObject({list:done,complete:false});

  // One list archived and the other moved to another board: it names them still, so it is for no card of the board, renamed,
  // turned off and on, or saved again as its editor holds it; a list that never was its own is refused as before.
  expect((await call(admin.request,'PATCH',`lists/${draft}`,{archived:true})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`lists/${review}`,{board:away.board,position:1})).status).toBe(200);
  const was=await triggerOf(two.id);
  for(const change of [{name:'Renamed'},{enabled:false},{enabled:true},{trigger:was,actions:[{do:'complete',on:true},{do:'join'}]}]) expect((await call(admin.request,'PATCH',`rules/${two.id}`,change)).status,JSON.stringify(change)).toBe(200);
  expect(await triggerOf(two.id)).toEqual(was);
  expect(await press(two.id,card)).toEqual({status:409,body:{error:'buttonCardMoved'}});
  expect(await call(admin.request,'PATCH',`rules/${two.id}`,{trigger:{...was,lists:[...was.lists as string[],away.lists[0]]},actions:[{do:'complete',on:true}]})).toEqual({status:400,body:{error:'listInvalid'}});
  // Restored, its list is one of its own again.
  expect((await call(admin.request,'PATCH',`lists/${draft}`,{archived:false})).status).toBe(200);
  await moved(admin.request,card,draft);
  expect((await press(two.id,card)).body).toMatchObject({outcome:'done'});
 } finally { await admin.context.close(); await member.context.close(); }
});

test('through the gate, each answer sets off its own rule once and neither of the others, however often it is sent and however many passes meet it, and with no such rule moves and schedules nothing (#5657)',async({browser})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,lists:[review,accepted,changes,rejected]}=await boardWith(admin.request,'Answers',['Review','Approved','To redo','Dropped']);
  const next:Record<string,string>={accepted,changes,rejected}, events:Record<string,string>={accepted:'contentAccepted',changes:'contentChanges',rejected:'contentRejected'};
  const dates={start:'2026-12-01T09:00:00.000Z',due:'2026-12-05T09:00:00.000Z',repeat:null,reminder:null};
  // No rule for answers: a card's list and dates are the same before and after each.
  for(const given of Object.keys(next)) {
   const card=await cardIn(admin.request,review,`Quiet ${given}`);
   expect((await call(admin.request,'PATCH',`cards/${card}`,{dates})).status).toBe(200);
   const piece=await submitted(admin.request,card), before=await standing(admin.request,card);
   expect(before).toMatchObject({list:review,start:dates.start,due:dates.due});
   await answered(reviewer.request,piece,given);
   expect(await standing(admin.request,card),given).toEqual(before);
  }

  const rules:Record<string,string>={};
  for(const given of Object.keys(next)) {
   const made=await call(admin.request,'POST',`boards/${board}/rules`,{name:given,trigger:{kind:'card',event:events[given],list:given==='accepted'?review:null},actions:[{do:'move',list:next[given],at:'bottom'}]});
   expect(made.status,JSON.stringify(made.body)).toBe(201);
   rules[given]=made.body.id;
  }
  // Neither a rule nor a button is given an act that records an answer, one of the reviewer's own making among them.
  expect((await call(admin.request,'PATCH',`boards/${board}/members/${people.reviewer}`,{role:'admin'})).status).toBe(200);
  for(const trigger of [button,{kind:'card',event:'contentRejected',list:null}]) for(const act of [{do:'content',answer:'accepted'},{do:'contentAnswer',answer:'accepted'},{do:'contentAccepted'}])
   expect(await call(reviewer.request,'POST',`boards/${board}/rules`,{name:'Accept it',trigger,actions:[act]}),JSON.stringify(act)).toEqual({status:400,body:{error:'actionInvalid'}});

  // Each answer, sent twice, moves its card by its own rule alone, within seconds. The rules made now heard none of the answers before them.
  const cards:Record<string,string>={};
  for(const given of Object.keys(next)) {
   const card=cards[given]=await cardIn(admin.request,review,given), piece=await submitted(admin.request,card);
   await answered(reviewer.request,piece,given); await answered(reviewer.request,piece,given);
  }
  for(const given of Object.keys(next)) await expect.poll(async()=>(await standing(admin.request,cards[given])).list,{timeout:20000}).toBe(next[given]);
  // In one list: accepted in another, the rule for Review does not hear it.
  const elsewhere=await cardIn(admin.request,changes,'Elsewhere'), there=await submitted(admin.request,elsewhere);
  await answered(reviewer.request,there,'accepted');

  // Two passes at once, the Add-on's own clock and a second process of it, both waiting to run the rule on one answer: it runs once.
  const raced=await cardIn(admin.request,review,'Raced'), race=await submitted(admin.request,raced);
  let ended:Promise<number|null>=Promise.resolve(null);
  await laneHeld(runLock(rules.accepted,raced),async({pid})=>{
   await answered(reviewer.request,race,'accepted');
   await expect.poll(()=>waitingRuns(pid),{timeout:20000}).toBe(1);
   const child=spawn(process.execPath,['--input-type=module','-e',"const {boardStore}=await import('./addons/plan-board/db.mjs'); const store=boardStore(process.argv[1]); await store.automate(); await store.end();",
    `postgresql://plan_board:plan-board-local@127.0.0.1:${portOf('db')}/postgres`],{stdio:['ignore','ignore','inherit']});
   ended=new Promise(done=>child.once('exit',done));
   await expect.poll(()=>waitingRuns(pid),{timeout:20000}).toBe(2);
  });
  expect(await ended).toBe(0);
  await expect.poll(async()=>(await standing(admin.request,raced)).list,{timeout:20000}).toBe(accepted);
  const log=await logOf(admin.request,board);
  expect(log.map(run=>[run.rule,run.card,run.outcome,run.did.join()]).sort()).toEqual([...Object.keys(next).map(given=>[rules[given],cards[given],'done','move']),[rules.accepted,raced,'done','move']].sort());
  expect((await standing(admin.request,elsewhere)).list).toBe(changes);
 } finally { await admin.context.close(); await reviewer.context.close(); }
});

test('through the gate, a rule changes nothing for an answer that no longer stands: a newer submission, a changed description or a submitted attachment gone before it ran, and its log says why (#5657)',async({browser})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,lists:[review,redo]}=await boardWith(admin.request,'Stands',['Review','To redo']);
  const rule=(await call(admin.request,'POST',`boards/${board}/rules`,{name:'Redo',trigger:{kind:'card',event:'contentChanges',list:null},actions:[{do:'complete',on:true},{do:'move',list:redo,at:'top'}]})).body.id as string;
  const picture=async(card:string)=>{
   const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
   expect((await admin.request.fetch(`${addon}/api/cards/${card}/attachments`,{method:'POST',headers:{'content-type':'image/png','x-plan-board-upload':'one.png'},data:png})).status()).toBe(201);
   return (await call(admin.request,'GET',`cards/${card}`)).body.attachments[0].id as string;
  };
  const cases:[string,string,(card:string,file:string)=>Promise<unknown>][]=[
   ['a newer submission','answerReplaced',card=>submitted(admin.request,card,'Second try')],
   ['a changed description','answerChanged',async card=>expect((await call(admin.request,'PATCH',`cards/${card}`,{description:'Rewritten'})).status).toBe(200)],
   ['a submitted attachment gone','answerChanged',async(_card,file)=>expect((await call(admin.request,'DELETE',`attachments/${file}`)).status).toBe(200)],
  ];
  for(const [what,why,meanwhile] of cases) {
   const card=await cardIn(admin.request,review,what), file=await picture(card), piece=await submitted(admin.request,card,'Ready',[file]);
   await laneHeld(runLock(rule,card),async({pid})=>{
    await answered(reviewer.request,piece,'changes');
    await expect.poll(()=>waitingRuns(pid),{timeout:20000}).toBe(1);
    await meanwhile(card,file);
   });
   await expect.poll(async()=>(await logOf(admin.request,board)).filter(run=>run.card===card).map(run=>[run.outcome,run.severity,run.why,run.did]),{timeout:20000}).toEqual([['failed','warning',why,[]]]);
   expect(await standing(admin.request,card),what).toMatchObject({list:review,complete:false});
  }
  // The next answer, which stands, is acted on.
  const card=await cardIn(admin.request,review,'Stands');
  await answered(reviewer.request,await submitted(admin.request,card),'changes');
  await expect.poll(async()=>await standing(admin.request,card),{timeout:20000}).toMatchObject({list:redo,complete:true});
 } finally { await admin.context.close(); await reviewer.context.close(); }
});

test('an Agent that manages the board makes a button for chosen lists and a rule for an answer, which run as it, and neither names a list of another board (#5657)',async({browser,request})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,lists:[review,approved]}=await boardWith(admin.request,'The Agent\'s',['Review','Approved']), other=await boardWith(admin.request,'Another',['Inbox']);
  for(const one of [board,other.board]) expect((await call(admin.request,'POST',`boards/${one}/members`,{agent:nour.id,role:'member'})).status).toBe(201);
  const asks=[{name:'Send on',trigger:{...button,lists:[review]},actions:[{do:'complete',on:true}]},{name:'Approved',trigger:{kind:'card',event:'contentAccepted',list:review},actions:[{do:'move',list:approved,at:'top'}]}];
  // Not without the permission.
  for(const ask of asks) expect(await tool(request,'POST',`boards/${board}/rules`,ask)).toEqual({status:403,body:{error:'agentNotManager'}});
  for(const one of [board,other.board]) expect((await call(admin.request,'PUT',`boards/${one}/members/${nour.id}/manages`,{on:true})).status).toBe(200);
  // It manages the other board too, and still names none of its lists here.
  for(const trigger of [{...button,lists:[review,other.lists[0]]},{kind:'card',event:'contentAccepted',list:other.lists[0]}])
   expect(await tool(request,'POST',`boards/${board}/rules`,{name:'Away',trigger,actions:[{do:'complete',on:true}]})).toEqual({status:400,body:{error:'listInvalid'}});
  const made=[];
  for(const ask of asks) made.push(await tool(request,'POST',`boards/${board}/rules`,ask));
  expect(made.map(one=>[one.status,one.body.maker.id])).toEqual([[201,nour.id],[201,nour.id]]);
  const card=await cardIn(admin.request,review,'Post');
  expect((await call(reviewer.request,'POST',`rules/${made[0].body.id}/press`,{card})).body).toMatchObject({outcome:'done'});
  await answered(reviewer.request,await submitted(admin.request,card),'accepted');
  await expect.poll(async()=>(await standing(admin.request,card)).list,{timeout:20000}).toBe(approved);
  expect(await call(reviewer.request,'POST',`rules/${made[0].body.id}/press`,{card})).toEqual({status:409,body:{error:'buttonCardMoved'}});
 } finally { await admin.context.close(); await reviewer.context.close(); }
});

for(const viewport of [{width:1440,height:900},{width:390,height:844}]) test(`at ${viewport.width} px an Admin chooses a button's lists by keyboard, it follows the open card between lists, says why it shows nowhere, and the reviewer's answer moves the card on (#5657)`,async({browser})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com',viewport), reviewer=await signedIn(browser,'reviewer@example.com',viewport);
 const {page,inner}=admin;
 const shot=async(name:string,of=page)=>{
  const path=`design/compare/5657/${name}-${viewport.width}.png`;
  if(process.env.DELIVERY_SHOTS) mkdirSync('design/compare/5657',{recursive:true});
  await of.screenshot({animations:'disabled',...(process.env.DELIVERY_SHOTS?{path}:{path:test.info().outputPath(`${name}.png`)})});
 };
 try {
  const {board,lists:[draft,review,done]}=await boardWith(admin.request,'Spring campaign',['Draft',longName,'Published']);
  const card=await cardIn(admin.request,draft,'منشور إطلاق حملة الربيع Spring launch post');
  await page.goto(`${frame}/b/${board}?automation=cardBtns`);
  const panel=inner.locator('#automation-panel');
  await panel.locator('#rule-new').press('Enter');
  await panel.locator('#button-template').selectOption('0');
  await panel.locator('#rule-name').fill('Send on');
  // Every open list is offered by its name; none chosen is every card, and the words under them follow each choice.
  const lists=panel.getByRole('group',{name:en.buttonLists});
  await expect(lists.locator('.button-list')).toHaveText(['Draft',longName,'Published']);
  await expect(lists.locator('#button-lists-said')).toHaveText(en.buttonListsEvery);
  await lists.getByRole('checkbox',{name:'Draft'}).press('Space');
  await page.keyboard.press('Tab');
  await expect(lists.getByRole('checkbox',{name:longName})).toBeFocused();
  await page.keyboard.press('Space');
  await expect(lists.locator('#button-lists-said')).toHaveText(en.buttonListsSome);
  // The long name wraps inside the editor, which nothing pushes wider than the page.
  expect(await panel.locator('#automation-main').evaluate(main=>main.scrollWidth-main.clientWidth)).toBeLessThanOrEqual(0);
  if(viewport.width===390) for(const row of await lists.locator('.button-list').all()) expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await lists.scrollIntoViewIfNeeded();
  await shot('button-lists');
  await panel.locator('#rule-save').press('Enter');
  await expect(panel.getByText(en.ruleMadeRunning)).toBeVisible();
  await expect(panel.locator('.rule-says')).toContainText(fill(en.ruleCardButtonInSaid,`Draft${en.ruleJoiner}${longName}`));

  // On the open card and in its Automation popover, it follows the card another window moves, and what is said when none is for its list.
  await page.goto(`${frame}/c/${card}`);
  const onCard=inner.locator('.card-buttons .automation-button'), popover=inner.locator('.popover'), inPopover=popover.locator('.automation-button');
  await expect(onCard).toHaveText(['Send on']);
  await inner.locator('[data-focus="nav-auto"]').press('Enter');
  await expect(inPopover).toHaveText(['Send on']);
  await shot('button-shown');
  await moved(reviewer.request,card,done);
  await expect(inPopover).toHaveCount(0);
  await expect(onCard).toHaveCount(0);
  await expect(popover).toContainText(en.buttonsCardNoneHere);
  await shot('button-not-here');
  // One with no list, made meanwhile, shows here and in every list, as a button did before it could name any.
  const everywhere=(await call(admin.request,'POST',`boards/${board}/rules`,{name:'Everywhere',trigger:button,actions:[{do:'join'}]})).body.id as string;
  for(const list of [done,draft,review]) {
   await moved(reviewer.request,card,list);
   for(const shown of [onCard,inPopover]) await expect(shown).toHaveText(list===done?['Everywhere']:['Send on','Everywhere']);
  }
  expect((await call(admin.request,'DELETE',`rules/${everywhere}`)).status).toBe(200);
  await expect(inPopover).toHaveText(['Send on']);
  await expect(onCard).toHaveText(['Send on']);
  await page.keyboard.press('Escape');

  // A Member's page that missed the move: the press is refused in words, and the page then shows the card where it is.
  let deaf=false;
  await reviewer.page.routeWebSocket(/\/addon\//,socket=>{ const server=socket.connectToServer(); server.onMessage(message=>{ if(!deaf) socket.send(message); }); });
  await reviewer.page.goto(`${frame}/c/${card}`);
  const stale=reviewer.inner.locator('.card-buttons');
  await expect(stale.locator('.automation-button')).toHaveText(['Send on']);
  await settled(reviewer.inner.locator('.card-window'),'the open card');
  deaf=true;
  await moved(admin.request,card,done);
  await stale.locator('.automation-button').press('Enter');
  await expect(stale.locator('.button-said')).toContainText(en.buttonCardMoved);
  await expect(stale.locator('.automation-button')).toHaveCount(0);
  await settled(reviewer.inner.locator('.card-window'),'the open card');
  await stale.scrollIntoViewIfNeeded();
  await shot('press-refused',reviewer.page);
  expect((await standing(admin.request,card)).complete).toBe(false);

  // Both its lists gone as the panel is open: it says why at once, and shows on no card.
  await page.goto(`${frame}/b/${board}?automation=cardBtns`);
  const row=panel.locator('.rule');
  await expect(row).toHaveCount(1);
  await expect(row.locator('[data-warns]')).toHaveCount(0);
  expect((await call(reviewer.request,'PATCH',`lists/${draft}`,{archived:true})).status).toBe(200);
  // With one left it shows there still, and a copy of it names that one.
  await expect(row.locator('.rule-says')).toContainText(fill(en.ruleCardButtonInSaid,longName));
  await expect(row.locator('.rule-says')).not.toContainText('Draft');
  await row.getByRole('button',{name:en.ruleCopy}).press('Enter');
  await expect(row).toHaveCount(2);
  const rules=async()=>(await call(admin.request,'GET',`boards/${board}/rules`)).body.rules as Rule[];
  const copy=(await rules())[1];
  expect(copy.trigger.lists).toEqual([review]);
  expect((await call(admin.request,'DELETE',`rules/${copy.id}`)).status).toBe(200);
  await expect(row).toHaveCount(1);
  expect((await call(reviewer.request,'PATCH',`lists/${review}`,{archived:true})).status).toBe(200);
  await expect(row.locator('[data-warns]')).toHaveText(en.buttonListsGoneSaid);
  // With none left there is nothing to copy: said, and no button for every list is made.
  await row.getByRole('button',{name:en.ruleCopy}).press('Enter');
  await expect(panel.locator('.au-said')).toHaveText(en.buttonListsGoneSaid);
  expect(await rules()).toHaveLength(1);
  await shot('button-nowhere');
  // Its editor keeps them as chosen, so saving it as it is leaves it nowhere, not everywhere.
  await row.getByRole('button',{name:en.ruleEdit}).press('Enter');
  await expect(lists.getByRole('checkbox',{name:fill(en.buttonListsGone,'2')})).toBeChecked();
  await expect(lists.locator('#button-lists-said')).toHaveText(en.buttonListsGoneSaid);
  await panel.locator('#rule-save').press('Enter');
  await expect(row.locator('[data-warns]')).toHaveText(en.buttonListsGoneSaid);
  await page.goto(`${frame}/c/${card}`);
  await expect(inner.locator('.card-buttons')).toBeVisible();
  await expect(onCard).toHaveCount(0);

  // The three answers are offered beside a card's other events; a rule on one moves the card on by itself.
  for(const list of [draft,review]) expect((await call(admin.request,'PATCH',`lists/${list}`,{archived:false})).status).toBe(200);
  await moved(admin.request,card,review);
  await page.goto(`${frame}/b/${board}?automation=rules`);
  await panel.locator('#rule-new').press('Enter');
  const event=panel.locator('#pick-trigger-event');
  await expect(event.locator('option').filter({hasText:/content/})).toHaveText([en.ruleEv_contentAccepted,en.ruleEv_contentChanges,en.ruleEv_contentRejected]);
  await event.press('End'); await event.press('ArrowUp'); await event.press('ArrowUp');
  await expect(event).toHaveValue('contentAccepted');
  const inList=panel.locator('#pick-trigger-list');
  await inList.press('ArrowDown'); await inList.press('ArrowDown');
  await expect(inList).toHaveValue(review);
  await panel.locator('.au-trigger .go').press('Enter');
  await panel.locator('#rule-add-action').press('Enter');
  await panel.locator('#pick-action-0-list').press('End');
  await expect(panel.locator('#pick-action-0-list')).toHaveValue(done);
  await panel.locator('.rule-action .go').first().press('Enter');
  // The long name's select stays inside its sentence, clear of the row's own button.
  for(const select of await panel.locator('.au-sent select').all()) expect(await select.evaluate(one=>one.getBoundingClientRect().right-one.closest('.words')!.getBoundingClientRect().right)).toBeLessThanOrEqual(1);
  expect(await panel.locator('#automation-main').evaluate(main=>main.scrollWidth-main.clientWidth)).toBeLessThanOrEqual(0);
  await shot('answer-rule');
  await panel.locator('#rule-save').press('Enter');
  await expect(panel.getByText(en.ruleMadeRunning)).toBeVisible();
  await expect(panel.locator('.rule-says')).toContainText(fill(en.ruleEventInList,fill(en.ruleWhenCardEvent,en.ruleEv_contentAccepted),longName));
  await page.goto(`${frame}/c/${card}`);
  await expect(inner.locator('.card-list-name')).toHaveText(longName);
  await answered(reviewer.request,await submitted(admin.request,card),'accepted');
  await expect(inner.locator('.card-list-name')).toHaveText('Published',{timeout:20000});
 } finally { await admin.context.close(); await reviewer.context.close(); }
});
