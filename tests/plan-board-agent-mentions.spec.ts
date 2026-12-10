import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed, laneRows } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1384 (spec #1365, ADR 0045 item 4, ADR 0033 item 5): a Member mentions an Agent in a Plan card's comment. The mention
// list offers the board's people and the Agents picked for the Member; a Guest is offered none, and a Guest's mention
// starts nothing. Each mention starts one Run through the worker, whose three tools (the fake Engine plays the plugin's,
// tests/fake-hermes.mjs planTurn) read the card and comment on it through gtmworks's route for them, with the Run's grant:
// the card shows the Agent working, then its comment with its file under its name and face, or a plain line when it
// failed, and the comment opens the Run. The grant reaches only its board and card, only while the Run lasts, and no
// route lets it move, change, archive or join a card. First through the gate and the route, then in the browser, in
// English and in Arabic.
const people={omar:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003'};
const company='10000000-0000-0000-0000-000000000001';
const nour='a1384000-0000-4000-8000-000000000001', profile=`ag-${nour.replaceAll('-','')}`;
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const {en,ar}=cataloguesOf('addons/plan-board/messages');
const appEn=JSON.parse(readFileSync('lib/messages/en.json','utf8')) as Record<string,string>;
const appAr=JSON.parse(readFileSync('lib/messages/ar.json','utf8')) as Record<string,string>;
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
const password='guest-password-1384';

let fake:Awaited<ReturnType<typeof laneHermes>>;
test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.bundledPlugin=true;
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 // Nour is picked for the Contributor (مراجع) alone; the Manager (مدير) is not shown her.
 query(`insert into public.hermes_agents(id,company_id,name,speciality,is_default,profile) values ('${nour}','${company}','Nour','Writes the posts.',false,'${profile}');
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${people.reviewer}','${nour}');
  update public.agent_looks set picked_colour='slate' where agent_id='${nour}';`);
});
test.afterAll(async()=>{ await fake?.close(); });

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
/** One call of the route for an Agent's tools, as the plugin makes it from the Engine: with a grant and nothing else. */
async function tool(request:APIRequestContext,method:string,path:string,grant:string|null,body?:unknown) {
 const answer=await request.fetch(`/api/plan-board/agent/${path}`,{method,headers:{...(grant?{authorization:`Bearer ${grant}`}:{}),...(body===undefined?{}:{'content-type':'application/json'})},
  data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
/** An answer's JSON, or its text when it is none (the gate's missing page). */
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
const mentionOf=(comment:string)=>laneRows(`select id,started_at is not null as started,outcome,session from public.plan_board_mentions where comment_id='${comment}'`)[0] as {id:string,started:boolean,outcome:string|null,session:string|null}|undefined;
const grantOf=(session:string)=>fake.settings.planGrants.get(profile)?.get(session)?.grant??null;
const inside=(page:Page)=>page.frameLocator('iframe');
const secretOf=(link:string)=>/^\/join#code=([a-f0-9]{64})$/.exec(link)?.[1]??'';

test('through the gate and the tools\' route: the Agents picked for a Member are offered, one mention starts one Run, and its grant reaches its card alone while the Run lasts',async({browser,request})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 const owner=await signedIn(browser,'omar@example.com');
 const contexts=[admin.context,member.context,owner.context];
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Mentions',visibility:'private'})).body.id as string;
  const other=(await call(admin.request,'POST','boards',{name:'Elsewhere'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string;
  const otherCard=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Another'})).body.id as string;

  // The mention list: the Agents picked for each (ADR 0033 item 5), Nour for the Contributor and not for the Manager.
  expect((await call(admin.request,'GET','me/agents')).body).toContainEqual({id:nour,name:'Nour',colour:'slate'});
  expect((await call(member.request,'GET','me/agents')).body.map((one:{id:string})=>one.id)).not.toContain(nour);
  expect(await call(member.request,'POST',`cards/${card}/comments`,{body:`[@Nour](agent:${nour}) hi`})).toEqual({status:400,body:{error:'mentionInvalid'}});

  // A Guest is offered no Agent, and a mention a Guest writes starts nothing.
  const email='nadia.guest@example.com';
  const invited=await call(admin.request,'POST',`boards/${board}/guests`,{email,role:'member'});
  expect(invited.status).toBe(201);
  const guestContext=await browser.newContext();
  contexts.push(guestContext);
  const joined=await guestContext.request.post('/join/submit',{form:{code:secretOf(invited.body.link),name:'Nadia Guest',email,password,confirm:password,language:'en'},maxRedirects:0});
  expect(joined.status()).toBe(303);
  expect((await call(guestContext.request,'GET','me/agents')).body).toEqual([]);
  const guestSaid=await call(guestContext.request,'POST',`cards/${card}/comments`,{body:`[@Nour](agent:${nour}) please`});
  expect(guestSaid.status).toBe(201);
  expect(guestSaid.body.agents).toEqual([]);
  expect(mentionOf(guestSaid.body.id)).toBeUndefined();

  // The Manager follows the card: told of each comment on it.
  expect((await call(member.request,'PUT',`cards/${card}/watch`,{watching:true})).status).toBe(200);

  // The Contributor mentions Nour: one mention, one Run, its comment under Nour's name with its file, for the Contributor.
  const asked=await call(admin.request,'POST',`cards/${card}/comments`,{body:`Can you look at this, [@Nour](agent:${nour})?`});
  expect(asked.status).toBe(201);
  expect(asked.body.agents).toEqual([{id:nour,name:'Nour',colour:'slate'}]);
  await expect.poll(()=>mentionOf(asked.body.id)?.outcome??null,{timeout:45000}).toBe('completed');
  const mention=mentionOf(asked.body.id)!;
  expect(fake.settings.runs.filter(run=>run.profile===profile)).toHaveLength(1);
  const history=(await call(admin.request,'GET',`cards/${card}/history`)).body;
  const answered=history.comments.find((one:{agent:{id:string}|null})=>one.agent?.id===nour);
  expect({body:answered.body,person:answered.person.id,mention:answered.mention,files:answered.files.map((one:{name:string})=>one.name)})
   .toEqual({body:'Read “Launch post” in Ideas. My notes are attached.',person:people.reviewer,mention:mention.id,files:['notes.md']});
  expect(history.runs).toContainEqual(expect.objectContaining({id:mention.id,state:'completed',answered:true,agent:{id:nour,name:'Nour',colour:'slate'}}));
  // Its notifications name Nour, for the Contributor (#1846): who follows the card is told she commented; the Contributor,
  // who mentioned her, once that she answered, and nothing of their own comment.
  const nourActor={id:nour,agent:true,name:'Nour',colour:'slate',for:'مراجع'};
  const notesOf=async(request:APIRequestContext)=>(await call(request,'GET','notifications')).body.notifications as Array<{kind:string,actor:unknown,about:{comment?:string}}>;
  const about=(notes:Array<{kind:string,actor:unknown,about:{comment?:string}}>,comment:string)=>notes.filter(note=>note.about.comment===comment).map(({kind,actor})=>({kind,actor}));
  expect(about(await notesOf(member.request),answered.id)).toEqual([{kind:'commented',actor:nourActor}]);
  // The Contributor does not follow the card, and is told all the same.
  expect(laneRows(`select count(*)::int as n from (select person_id from plan_board.card_members where card_id='${card}'
   union select person_id from plan_board.card_watchers where card_id='${card}' union select person_id from plan_board.list_watchers where list_id='${list}'
   union select person_id from plan_board.board_watchers where board_id='${board}') f where f.person_id='${people.reviewer}'`)[0].n).toBe(0);
  expect(about(await notesOf(admin.request),answered.id)).toEqual([{kind:'agentAnswered',actor:nourActor}]);
  expect(about(await notesOf(admin.request),asked.body.id)).toEqual([]);
  expect(about(await notesOf(member.request),asked.body.id)).toEqual([{kind:'commented',actor:{id:people.reviewer,name:'مراجع'}}]);
  // Its file is read as the board's: by whoever reads the board.
  const file=await member.request.get(`${addon}/api/files/${answered.files[0].file}`);
  expect([file.status(),await file.text()]).toEqual([200,'# Launch post\n\nNotes.\n']);
  // People change no Agent's comment; an edit that keeps the mention starts no second Run.
  expect((await call(admin.request,'PATCH',`comments/${answered.id}`,{body:'mine now'})).body).toEqual({error:'notYourComment'});
  expect((await call(admin.request,'DELETE',`comments/${answered.id}`)).body).toEqual({error:'notYourComment'});
  expect((await call(admin.request,'PATCH',`comments/${asked.body.id}`,{body:`Please look at this, [@Nour](agent:${nour}).`})).status).toBe(200);
  // A new mention would be written with the edit itself, in its transaction: there is still the one, and its one Run.
  expect(laneRows(`select count(*)::int as n from public.plan_board_mentions where comment_id='${asked.body.id}'`)[0].n).toBe(1);
  expect(fake.settings.runs.filter(run=>run.profile===profile)).toHaveLength(1);
  // The grant was taken back from the plugin with the Run's end.
  expect(grantOf(mention.session!)).toBeNull();

  // A Run held working: its grant reads its card and board alone, and writes only a comment on its card.
  fake.settings.planHold=true;
  const held=await call(admin.request,'POST',`cards/${card}/comments`,{body:`And this, [@Nour](agent:${nour})`});
  await expect.poll(()=>fake.settings.planRelease!==null,{timeout:45000}).toBe(true);
  const heldMention=mentionOf(held.body.id)!;
  const grant=grantOf(heldMention.session!)!;
  expect(grant).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(laneRows(`select grant_hash from public.plan_board_mentions where id='${heldMention.id}'`)[0].grant_hash).not.toBe(grant);
  expect((await tool(request,'GET',`card?board=${board}`,grant)).body.card.name).toBe('Launch post');
  expect((await tool(request,'GET',`board?board=${board}`,grant)).body.id).toBe(board);
  expect(await tool(request,'GET',`card?board=${other}`,grant)).toEqual({status:403,body:{error:'otherBoard'}});
  expect(await tool(request,'GET',`board?board=${other}`,grant)).toEqual({status:403,body:{error:'otherBoard'}});
  expect(await tool(request,'POST','comments',grant,{body:'elsewhere',card:otherCard})).toEqual({status:403,body:{error:'otherCard'}});
  // A comment the Agent writes that mentions the Manager tells them Nour mentioned them (#1846), not that they were
  // commented to as well; the Contributor is told once that Nour answered.
  const mentioning=await tool(request,'POST','comments',grant,{body:`[@مدير](mention:${people.manager}) have a look`});
  expect(mentioning.status).toBe(201);
  expect(about(await notesOf(member.request),mentioning.body.id)).toEqual([{kind:'mentioned',actor:nourActor}]);
  expect(about(await notesOf(admin.request),mentioning.body.id)).toEqual([{kind:'agentAnswered',actor:nourActor}]);
  // No route of the tools moves, changes, archives or joins a card, and the Add-on's own routes are the missing page to it.
  for(const [method,path] of [['POST',`cards/${card}/move`],['POST',`cards/${card}/archive`],['POST',`cards/${card}/members`],['GET',`cards/${card}`],['POST',`lists/${list}/cards`]]) {
   expect((await tool(request,method,path,grant,{})).status,`${method} ${path}`).toBe(404);
  }
  expect((await request.fetch(`/api/plan-board/agent/card?board=${board}`,{method:'PATCH',headers:{authorization:`Bearer ${grant}`}})).status()).toBe(405);
  // A person reaches none of the tools' routes through the gate, and no grant, or another, reaches anything.
  expect((await call(admin.request,'GET',`agent/card?board=${board}`)).status).toBe(404);
  expect(await tool(request,'GET',`card?board=${board}`,null)).toEqual({status:401,body:{error:'noGrant'}});
  expect(await tool(request,'GET',`card?board=${board}`,'A'.repeat(43))).toEqual({status:403,body:{error:'runEnded'}});
  // The card shows the Agent working until the Run ends.
  expect((await call(admin.request,'GET',`cards/${card}/history`)).body.runs).toContainEqual(expect.objectContaining({id:heldMention.id,state:'working'}));
  fake.settings.planHold=false; fake.settings.planRelease!();
  await expect.poll(()=>mentionOf(held.body.id)?.outcome??null,{timeout:45000}).toBe('completed');
  // Once it ended, its grant reaches nothing.
  expect(await tool(request,'GET',`card?board=${board}`,grant)).toEqual({status:403,body:{error:'runEnded'}});
  expect(await tool(request,'POST','comments',grant,{body:'late'})).toEqual({status:403,body:{error:'runEnded'}});

  // A Run that fails leaves no comment: the card says so plainly.
  const failing=await call(admin.request,'POST',`cards/${card}/comments`,{body:`[@Nour](agent:${nour}) please fail`});
  await expect.poll(()=>mentionOf(failing.body.id)?.outcome??null,{timeout:45000}).toBe('failed');
  expect((await call(admin.request,'GET',`cards/${card}/history`)).body.runs).toContainEqual(expect.objectContaining({id:mentionOf(failing.body.id)!.id,state:'failed',answered:false}));

  // The comment opens its Run: for a Member to whom the Agent is shown, and the missing page for one it is not.
  const runPage=await admin.request.get(`/c/rs-learning/plan/runs/${mention.id}`);
  expect(runPage.status()).toBe(200);
  const html=await runPage.text();
  expect(html).toContain('gtmworks_plan_card');
  expect(html).toContain('gtmworks_plan_comment');
  expect((await owner.request.get(`/c/rs-learning/plan/runs/${mention.id}`)).status()).toBe(200);
  expect((await member.request.get(`/c/rs-learning/plan/runs/${mention.id}`)).status()).toBe(404);
  // Nor for a Member the Agent is shown to who does not read the card's private board.
  query(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${people.manager}','${nour}')`);
  expect((await member.request.get(`/c/rs-learning/plan/runs/${mention.id}`)).status()).toBe(200);
  expect((await call(admin.request,'DELETE',`boards/${board}/members/${people.manager}`)).status).toBe(200);
  expect((await member.request.get(`/c/rs-learning/plan/runs/${mention.id}`)).status()).toBe(404);
  query(`delete from public.member_agent_access where person_id='${people.manager}' and agent_id='${nour}'`);

  // Every tool call the Agent made reached gtmworks and was answered.
  expect(fake.settings.planCalls.filter(one=>one.status!==200&&one.status!==201)).toEqual([]);
 } finally { fake.settings.planHold=false; fake.settings.planRelease?.(); for(const context of contexts) await context.close(); }
});

test('a comment, Plan card or board deleted while its mention is open withdraws it: the worker refuses it and takes its grant back, and no Agent comments',async({browser,request})=>{
 test.setTimeout(150000);
 const admin=await signedIn(browser,'reviewer@example.com');
 const withdrawnOf=(mention:string)=>laneRows(`select withdrawn_at is not null as withdrawn from public.plan_board_mentions where id='${mention}'`)[0]?.withdrawn;
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Withdrawn',visibility:'private'})).body.id as string;
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Gone soon'})).body.id as string;
  const archivedCard=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Archived soon'})).body.id as string;
  const doneBefore=fake.settings.planCalls.length;
  /** A mention held working, then what deletes it: it is withdrawn, closed as refused, and its grant reaches nothing. */
  const withdrawnBy=async(on:string,remove:()=>Promise<number>)=>{
   fake.settings.planHold=true;
   const asked=await call(admin.request,'POST',`cards/${on}/comments`,{body:`[@Nour](agent:${nour}) look`});
   expect(asked.status).toBe(201);
   await expect.poll(()=>fake.settings.planRelease!==null,{timeout:45000}).toBe(true);
   const mention=mentionOf(asked.body.id)!;
   const grant=grantOf(mention.session!)!;
   expect(grant).toBeTruthy();
   expect(await remove()).toBe(200);
   expect(withdrawnOf(mention.id)).toBe(true);
   await expect.poll(()=>mentionOf(asked.body.id)?.outcome??null,{timeout:45000}).toBe('refused');
   // Closed first, so its grant reaches nothing here at once, then taken back from the plugin.
   expect(await tool(request,'GET',`card?board=${board}`,grant)).toEqual({status:403,body:{error:'runEnded'}});
   await expect.poll(()=>grantOf(mention.session!),{timeout:15000}).toBeNull();
   fake.settings.planHold=false; fake.settings.planRelease!();
   await expect.poll(()=>fake.settings.planCalls.at(-1)?.tool??null,{timeout:45000}).toBe('gtmworks_plan_comment');
   expect(laneRows(`select count(*)::int as n from plan_board.comments where agent_id is not null and card_id='${on}'`)[0].n).toBe(0);
  };
  await withdrawnBy(card,async()=>{
   const said=(await call(admin.request,'GET',`cards/${card}/history`)).body.comments.find((one:{agent:unknown})=>!one.agent);
   return (await call(admin.request,'DELETE',`comments/${said.id}`)).status;
  });
  await withdrawnBy(archivedCard,async()=>{
   expect((await call(admin.request,'PATCH',`cards/${archivedCard}`,{archived:true})).status).toBe(200);
   return (await call(admin.request,'DELETE',`cards/${archivedCard}`)).status;
  });
  await withdrawnBy(card,async()=>{
   expect((await call(admin.request,'PATCH',`boards/${board}`,{closed:true})).status).toBe(200);
   return (await call(admin.request,'DELETE',`boards/${board}`)).status;
  });
  // The Agent's comment each Run tried after its mention was withdrawn was refused: its grant had ended.
  expect(fake.settings.planCalls.slice(doneBefore).filter(one=>one.tool==='gtmworks_plan_comment').map(one=>one.status)).toEqual([403,403,403]);
  expect(laneRows(`select count(*)::int as n from public.plan_board_mentions where board_id='${board}' and outcome is distinct from 'refused'`)[0].n).toBe(0);
 } finally { fake.settings.planHold=false; fake.settings.planRelease?.(); await admin.context.close(); }
});

for(const language of ['en','ar'] as const) {
 test(`in the browser (${language}): @ offers the Agent beside the board's people, the card shows it working, then its comment under its face with its file, which opens the Run, or a plain line when it failed`,async({browser})=>{
  test.setTimeout(120000);
  const t=language==='ar'?ar:en, app=language==='ar'?appAr:appEn;
  query(`update public.people set language='${language}' where id in ('${people.reviewer}','${people.manager}')`);
  const author=await signedIn(browser,'reviewer@example.com');
  const follower=await signedIn(browser,'manager@example.com');
  try {
   const board=(await call(author.request,'POST','boards',{name:`Agents ${language}`})).body.id as string;
   expect((await call(author.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
   const list=(await call(author.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   const card=(await call(author.request,'POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string;
   expect((await call(follower.request,'PUT',`cards/${card}/watch`,{watching:true})).status).toBe(200);
   await author.page.goto(`${frame}/c/${card}`);
   const page=inside(author.page);
   await expect(page.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   const open=page.getByRole('dialog',{name:'Launch post'});
   await expect(open.getByRole('heading',{name:t.commentsActivity})).toBeVisible();

   // @ offers the board's people and Nour, with her face; she is picked like a person.
   fake.settings.planHold=true;
   await open.getByRole('button',{name:t.writeComment}).click();
   const box=open.getByRole('textbox',{name:t.writeComment});
   await box.click();
   await author.page.keyboard.type(language==='ar'?'شوف ده يا @No':'Have a look @No');
   const offered=open.getByRole('listbox',{name:t.mentionSomeone});
   const option=offered.getByRole('option',{name:new RegExp(`Nour.*${t.agentLabel}`)});
   await expect(option).toBeVisible();
   await expect(option.locator('.face.agent')).toBeVisible();
   await author.page.keyboard.type('u');
   await box.press('Enter');
   await expect(box).toHaveValue(language==='ar'?'شوف ده يا @Nour ':'Have a look @Nour ');
   await box.press('Control+Enter');
   await expect(box).toHaveValue('');
   const asking=open.locator('.history-item.comment').first();
   await expect(asking.locator('.mention.agent')).toHaveText('@Nour');

   // The card shows her working, then her comment under her name and face, with her file, which opens the Run.
   const working=open.locator('.history-item.run.working');
   await expect(working).toContainText(`Nour ${t.agentWorking}`,{timeout:45000});
   await expect(working.locator('.face.agent')).toBeVisible();
   fake.settings.planHold=false; fake.settings.planRelease?.();
   const answer=open.locator('.history-item.comment').filter({has:page.locator('.face.agent')}).first();
   await expect(answer).toContainText('Read “Launch post” in Ideas. My notes are attached.',{timeout:45000});
   await expect(answer.locator('.who')).toHaveText('Nour');
   await expect(answer).toContainText(fill(t.agentFor,'مراجع'));
   await expect(answer.getByRole('link',{name:'notes.md'})).toBeVisible();
   await expect(answer.getByRole('button',{name:t.edit,exact:true})).toHaveCount(0);
   await expect(working).toHaveCount(0);
   const run=answer.getByRole('link',{name:t.openRun});
   await expect(run).toHaveAttribute('target','_top');
   // Her comment can show before the worker wrote that her Run completed: the page is opened once it has.
   const ran=/\/runs\/([0-9a-f-]{36})$/.exec(await run.getAttribute('href')??'')?.[1]??'';
   await expect.poll(()=>laneRows(`select outcome from public.plan_board_mentions where id='${ran}'`)[0]?.outcome??null,{timeout:45000}).toBe('completed');
   await run.click();
   await expect(author.page).toHaveURL(/\/c\/rs-learning\/plan\/runs\/[0-9a-f-]{36}$/);
   await expect(author.page.getByRole('main').getByRole('heading',{name:fill(app.planRunTitle,'Nour')})).toBeVisible();
   await expect(author.page.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   await expect(author.page.getByText(app.planRunState_completed)).toBeVisible();
   await expect(author.page.getByRole('main').locator('code',{hasText:/^gtmworks_plan_comment$/})).toBeVisible();
   await author.page.getByRole('link',{name:app.planRunBack}).click();
   await expect(author.page).toHaveURL(new RegExp(`/c/rs-learning/plan/c/${card}#comment-`));

   // A Run that fails says so plainly, and opens the Run too.
   const again=inside(author.page).getByRole('dialog',{name:'Launch post'});
   await again.getByRole('button',{name:t.writeComment}).click();
   const box2=again.getByRole('textbox',{name:t.writeComment});
   await box2.click();
   await author.page.keyboard.type('please fail @Nou');
   await box2.press('Enter');
   await box2.press('Control+Enter');
   const failed=again.locator('.history-item.run.ended');
   await expect(failed).toContainText(`Nour ${t.agentFailed}`,{timeout:45000});
   await expect(failed.getByRole('link',{name:t.openRun})).toBeVisible();

   // The bell names Nour (#1846): to the Contributor, that she answered them; to who follows the card, that she
   // commented, for the Contributor.
   const bellOf=async(page:Page)=>{
    await page.goto(frame);
    const inner=inside(page);
    await inner.locator('#bell').click();
    return inner.getByRole('dialog',{name:t.notificationsTitle}).locator(`.bell-group[data-group="${card}"]`);
   };
   const mine=await bellOf(author.page);
   await expect(mine.locator('.bell-note-text')).toHaveText([fill(t.noteAgentAnswered,'Nour','Launch post')]);
   const theirs=await bellOf(follower.page);
   await expect(theirs.locator('.bell-note-text',{hasText:'Nour'})).toHaveText([fill(t.noteCommented,fill(t.noteAgentFor,'Nour','مراجع'),'Launch post')]);
  } finally {
   fake.settings.planHold=false; fake.settings.planRelease?.();
   query(`update public.people set language='en' where id in ('${people.reviewer}','${people.manager}')`);
   await author.context.close(); await follower.context.close();
  }
 });
}
