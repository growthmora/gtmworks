import { test, expect, freshSeed, laneRunAsync, type BrowserContext, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import type { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { secondWeb } from './second-web';
import { signIn } from './sign-in';

// #4494 (ADR 0081): two web servers of one install, the lane's own and a second beside it. While Agents work, the second
// takes over what the first holds, then the first takes it back, as going back to the version before does. The pages a
// person has open stay as they are: a reply being written is whole and drawn once, a permission request waits on the page
// and is answered once, what is being typed stays in the box, and the Screen, the board and the Team chat go on. No page
// loads again. Each journey's wait is read apart and written in the report; none is over 2 seconds.
const company='10000000-0000-0000-0000-000000000001', omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;
let second:Awaited<ReturnType<typeof secondWeb>>;
let published=0;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.defaultCredentials['openai-codex']='codex-token-playwright-takeover-0123';
 fake.settings.subscriptionModels['openai-codex']=['fake-model'];
 fake.settings.screens.set(profile,{running:true});
 await laneRunAsync(`do $$ begin
  update public.people set language='en' where id='${omar}';
  insert into public.agent_profiles(agent_id,company_id) values ('${agent}','${company}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
 fake.settings.chat.tools.set('publish',{approval:()=>({command:'post to the page',description:'Publish the post',pattern_key:`publish:${randomUUID()}`}),run:()=>{ published++; return {published:true}; }});
 second=await secondWeb();
});
test.afterAll(async()=>{ await second?.stop(); await fake?.close(); });
test.afterEach(()=>{ fake.settings.liveHold=false; fake.settings.writingHold=false; fake.settings.liveSteps=()=>[]; for(const run of fake.settings.runs) { fake.settings.releaseWriting(run.id); if(!run.released) fake.settings.release(run.id); } });

/** A new Conversation, opened, and its box. */
async function conversation(context:BrowserContext) {
 const id=randomUUID();
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${id}','${company}','${omar}','${agent}','Ads',null)`);
 const page=await context.newPage(); const live=await waits(page,'/api/conversation-live'); await page.goto(`/c/rs-learning/conversations/${id}`);
 const box=page.getByLabel('Message',{exact:true}); await expect(box).toBeVisible({timeout:20000});
 return {id,page,box,live,reply:page.locator('.msg[data-author=agent]'),send:async(text:string)=>{ await box.fill(text); await box.press('Enter'); }};
}
type LiveChat={stored:string,live:string};
const liveOf=(text:string)=>{ for(const [stored,session] of fake.settings.sessions as Map<string,{messages:{role:string,content:string}[]}>) if(session.messages.some(row=>row.role==='user'&&row.content===text)) return ([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.stored===stored); };
const timesSent=(text:string)=>[...(fake.settings.sessions as Map<string,{messages:{role:string,content:string}[]}>).values()].flatMap(session=>session.messages).filter(row=>row.role==='user'&&row.content===text).length;
// How long a page was without its live read, or its socket, across the takeover: a read from its last byte to the first of
// the next, on the page's own clock, so a page that waited before it asked again is caught; a socket from its close to the
// first word on the next one. Called before the page is loaded.
async function waits(page:Page,path:string) {
 let ended=0; let socketLongest=0; let sockets=0;
 page.on('websocket',socket=>{ if(new URL(socket.url()).pathname!==path) return; let first=true;
  socket.on('framereceived',()=>{ if(!first) return; first=false; sockets++; if(ended) { socketLongest=Math.max(socketLongest,performance.now()-ended); ended=0; } }); socket.on('close',()=>{ ended=performance.now(); }); });
 await page.addInitScript((read:string)=>{
  const kept={opened:0,ended:0,longest:0}; (window as {liveReads?:typeof kept}).liveReads=kept; const asked=window.fetch;
  window.fetch=async(...given)=>{
   const answer=await asked(...given);
   if(new URL(answer.url).pathname!==read||!answer.ok||!answer.body) return answer;
   let first=true;
   return new Response(answer.body.pipeThrough(new TransformStream({
    transform(chunk,to) { if(first) { first=false; kept.opened++; if(kept.ended) kept.longest=Math.max(kept.longest,performance.now()-kept.ended); } to.enqueue(chunk); },
    flush() { kept.ended=performance.now(); }})),{status:answer.status,headers:answer.headers});
  };
 },path);
 const reads=()=>page.evaluate(()=>(window as {liveReads?:{opened:number,longest:number}}).liveReads??{opened:0,longest:0});
 return {opened:async()=>sockets+(await reads()).opened,longest:async()=>Math.max(socketLongest,(await reads()).longest)};
}
const report=(journey:string,ms:number)=>{ test.info().annotations.push({type:'wait',description:`${journey}: ${Math.round(ms)} ms`}); console.log(`takeover wait, ${journey}: ${Math.round(ms)} ms`); expect(ms,`${journey} was measured`).toBeGreaterThan(0); expect(ms,`${journey} waited ${ms} ms`).toBeLessThan(2000); };
/** Marks a page's document, so a load of it, by whatever, is seen. */
const mark=(page:Page)=>page.evaluate(()=>{ (window as {sameDocument?:true}).sameDocument=true; });
const unloaded=async(page:Page)=>expect(await page.evaluate(()=>(window as {sameDocument?:true}).sameDocument)).toBe(true);

for(const [name,move] of [['the new web server takes over',()=>second.take()],['the one before takes it back',()=>second.giveBack()]] as const) {
 test(`${name}: replies, a permission request, a message on its way and a draft go on in the open pages`,async({page,context})=>{
  test.setTimeout(120000);
  await signIn(page,'omar@example.com','/c/rs-learning/conversations');
  const writing=await conversation(context), asking=await conversation(context), sending=await conversation(context);
  const tag=randomUUID().slice(0,6);
  const words=`PARTIAL The plan starts with the launch post, \nHOLD\nREPLY then two emails. ${tag}`;
  await writing.send(words);
  await expect(writing.page.locator('.transcript')).toContainText('The plan starts with the launch post,');
  await asking.send(`CALL publish {}\nREPLY It is out. ${tag}`);
  const allow=asking.page.getByRole('button',{name:'Allow once'}); await expect(allow).toBeVisible();
  // What the person types meanwhile.
  await writing.box.fill('And after that, a call with'); await writing.box.press('End');
  for(const each of [writing,asking,sending]) await mark(each.page);
  const before=published; const read=await Promise.all([writing,asking].map(each=>each.live.opened()));

  // A message is sent at the same moment.
  const during=`sent as it moves ${tag}\nREPLY Answered in time. ${tag}`;
  await sending.box.fill(during);
  const answered=sending.page.waitForResponse(response=>new URL(response.url()).pathname==='/api/conversations'&&response.request().method()==='POST');
  const pressed=performance.now();
  const [outcome]=await Promise.all([move(),sending.box.press('Enter')]);
  expect(outcome).toBe('took');
  expect((await answered).ok()).toBe(true); report('sending a message',performance.now()-pressed);
  await expect(sending.reply.last()).toContainText(`Answered in time. ${tag}`);
  expect(timesSent(during)).toBe(1);

  // Each page has read its Turn again, so its wait is over and measured.
  await expect.poll(async()=>(await Promise.all([writing,asking].map(each=>each.live.opened()))).every((count,at)=>count>read[at])).toBe(true);
  // The permission request is still there, never drawn as withdrawn, and one press runs the tool once.
  await expect(allow).toBeVisible(); report('a permission request on its page',await asking.live.longest());
  const allowed=performance.now(); await allow.click();
  await expect(allow).toBeHidden(); report('answering a permission request',performance.now()-allowed);
  await expect(asking.reply.last()).toContainText(`It is out. ${tag}`);
  expect(published).toBe(before+1);

  // The person goes on typing where they were, and the reply goes on.
  await writing.page.keyboard.type(' the team');
  await expect(writing.box).toHaveValue('And after that, a call with the team');
  await expect(writing.page.locator('.transcript')).toContainText('The plan starts with the launch post,');
  fake.settings.chat.release(liveOf(words)!.live);
  await expect(writing.reply.last()).toContainText(`The plan starts with the launch post, then two emails. ${tag}`);
  await expect(writing.page.locator('.transcript').getByText('then two emails.')).toHaveCount(1+1);
  report('reading a reply',await writing.live.longest());
  await expect(writing.box).toHaveValue('And after that, a call with the team');
  for(const each of [writing,asking,sending]) { await unloaded(each.page); await each.page.close(); }
 });
}

test('the Screen, the board and the Team chat go on in their open pages, and control of the Screen stays the person\'s',async({page,context})=>{
 test.setTimeout(120000);
 const screen=await waits(page,'/api/display/ws');
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${agent}`);
 await page.setViewportSize({width:1440,height:900});
 const details=page.getByRole('complementary',{name:'Details: Ads',exact:true});
 await details.locator('section.dp-sec').filter({has:page.getByRole('heading',{name:/^Agent’s screen/})}).getByRole('button',{name:'Watch',exact:true}).click();
 const view=page.getByRole('dialog',{name:'Ads’s screen'}); const picture=view.locator('.scr__live:not(.is-waiting) canvas');
 await expect(picture).toBeVisible();
 await view.getByRole('button',{name:'Take control'}).click(); await view.getByRole('button',{name:'Allow for this session'}).click();
 await expect(view.locator('.vw-mode b')).toHaveText('You have control');

 const card=fake.settings.kanban.task({title:'Moved across the takeover',status:'ready',assignee:profile});
 const board=await context.newPage(); const boards=await waits(board,'/api/board/events'); await board.goto('/c/rs-learning/work/kanban');
 const inColumn=(column:string)=>board.locator(`#board-cols .col[data-column="${column}"] [data-card="${card.id}"]`);
 await expect(inColumn('ready')).toBeVisible(); await expect.poll(boards.opened).toBeGreaterThan(0);

 fake.settings.liveHold=true; fake.settings.liveSteps=()=>[{tool:'skills_list'}]; fake.settings.reply=()=>'The team has it.';
 const team=await context.newPage(); const teamLive=await waits(team,'/api/team-chat-live'); await team.goto(`/c/rs-learning/team/${agent}`);
 const box=team.getByLabel('Message',{exact:true}); await box.fill('Hold this one'); await box.press('Enter');
 await expect.poll(teamLive.opened).toBeGreaterThan(0);
 await expect.poll(()=>fake.settings.chat.watch.watchers(fake.settings.botChats.get(profile)?.id)).toBe(1);
 const run=()=>fake.settings.runs.find(each=>String(each.input).includes('Hold this one')); await expect.poll(()=>!!run()).toBe(true);
 const plan=await context.newPage(); const planLive=await waits(plan,'/c/rs-learning/plan/addon/live'); await plan.goto('/c/rs-learning/plan');
 await expect.poll(planLive.opened,{timeout:20000}).toBeGreaterThan(0);
 for(const each of [page,board,team,plan]) await mark(each);

 const all=[screen,boards,teamLive,planLive]; const opened=await Promise.all(all.map(each=>each.opened()));
 expect(await second.take()).toBe('took');
 await expect.poll(async()=>(await Promise.all(all.map(each=>each.opened()))).every((count,at)=>count>opened[at])).toBe(true);
 // One watch on the Team chat, whichever process holds it.
 await expect.poll(()=>fake.settings.chat.watch.watchers(fake.settings.botChats.get(profile)?.id)).toBe(1);

 await expect(picture).toBeVisible();
 await expect(view.locator('.vw-mode b')).toHaveText('You have control');
 expect(fake.settings.screens.get(profile)?.holder).toBe('human');
 const inputs=fake.settings.screenInputs.length;
 await picture.click({position:{x:30,y:30}}); await expect.poll(()=>fake.settings.screenInputs.length).toBeGreaterThan(inputs);
 report('working a Screen',await screen.longest());

 const moved=performance.now(); fake.settings.kanban.move(card.id,'running');
 await expect(inColumn('running')).toBeVisible({timeout:2000}); report('a card moved on the board',performance.now()-moved);
 report('following a board',await boards.longest());

 fake.settings.liveHold=false; fake.settings.release(run()!.id);
 await expect(team.locator('.msg[data-author=agent] .bubble').last()).toContainText('The team has it.');
 await expect(team.locator('.msg[data-author=agent]').getByText('The team has it.')).toHaveCount(1);
 report('reading a Team chat',await teamLive.longest());
 report('following the Plan board',await planLive.longest());
 for(const each of [page,board,team,plan]) await unloaded(each);
 // The person ends their control at the very moment the first takes it back: the press is not lost.
 const [back]=await Promise.all([second.giveBack(),view.getByRole('button',{name:'Done',exact:true}).click()]);
 expect(back).toBe('took');
 expect(await second.phases()).toEqual(['holder','follower']);
 await expect(view.getByRole('button',{name:'Take control'})).toBeVisible(); await expect.poll(()=>fake.settings.screens.get(profile)?.holder).not.toBe('human');
});

// #4495: an open page holds one socket to the build that drew it, which is how a version kept beside a newer one knows it
// is still in use. It lasts as long as the page, and names the build of the page's own files.
test('an open page of a signed-in person holds one socket to its own build',async({page})=>{
 /** The sockets opened, by the build each names. */
 const opened:{build:string|null,closed:boolean}[]=[];
 page.on('websocket',socket=>{ const at=new URL(socket.url()); if(at.pathname!=='/api/page-open') return; const one={build:at.searchParams.get('dpl'),closed:false}; opened.push(one); socket.on('close',()=>{ one.closed=true; }); });
 await page.goto('/sign-in'); await expect(page.locator('html[data-wired=true]')).toBeAttached(); expect(opened).toEqual([]);
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await expect.poll(()=>opened.filter(one=>!one.closed).length).toBe(1);
 const own=await page.evaluate(()=>{ const file=document.querySelector<HTMLScriptElement>('script[src*="dpl="]'); return file?new URL(file.src).searchParams.get('dpl'):null; });
 expect(own).toMatch(/^g[0-9a-f]+$/); expect(opened.at(-1)?.build).toBe(own);
 // Going to another page inside the app is the same page to it.
 const before=opened.length; await page.locator('a[href="/c/rs-learning/numbers"]').first().click(); await expect(page).toHaveURL(/\/numbers$/); await expect(page.getByRole('heading',{name:'Numbers'}).first()).toBeVisible();
 expect(opened.length).toBe(before); expect(opened.at(-1)?.closed).toBe(false);
});
