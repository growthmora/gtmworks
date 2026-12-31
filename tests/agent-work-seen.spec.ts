import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { motionEnded } from './settled';

// #5811: an Agent's calls and thoughts are seen one after another as it works, with no press, and fold to one line as its Turn ends,
// and the reader's place holds through both: in a private Conversation (a Turn on the Engine's chat socket) and in a Team chat (a Run
// the Engine's watch tells). The card's height is the browser's own here, and so is where a transcript that grew shorter would put the
// reader; what the card draws is components/turn-work.test.tsx's. A Turn is held by the fake Engine and let go by the test.
// With DELIVERY_SHOTS set, the pictures of the delivery record are written to design/compare/5811.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 for(const name of ['web_search','read_file','terminal']) fake.settings.chat.tools.set(name,{run:()=>({results:[]})});
 await laneRunAsync(`update public.people set language='en' where id='${omar}'`);
 await laneRunAsync(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterEach(()=>{ letGo?.(); letGo=null; fake.settings.liveSteps=()=>[]; });
test.afterAll(async()=>{ if(fake) { for(const live of [...fake.settings.chat.held.keys()]) fake.settings.chat.release(live); await fake.close(); } });
let letGo:(()=>void)|null=null;

const sentence=(name:string,at:number)=>`${name} ${at}: post the class photos, answer the week's comments, and move what is left of the budget to the course that fills first.`;
const words=(name:string)=>Array.from({length:14},(_,at)=>sentence(name,at+1)).join('\n\n');
// Ten calls and two thoughts: more rows than a card shows unasked while the Agent works.
const calls:{tool:string,args:object,thought?:string}[]=[
 {tool:'web_search',args:{query:'evening courses near the river'},thought:'First what the other schools offer this spring.'},
 {tool:'read_file',args:{path:'plan.csv'}},{tool:'terminal',args:{command:'sort plan.csv'}},
 {tool:'read_file',args:{path:'budget.csv'},thought:'The second week is short of two posts, so the budget decides which course they are for.'},
 ...[1,2,3,4,5,6].map(at=>({tool:'read_file',args:{path:`week-${at}.csv`}}))];
const summary='Searched the web, read 8 files, ran a command';

const view=(page:Page)=>page.locator('.transcript');
const live=(page:Page)=>page.locator('li[data-live]');
const line=(page:Page)=>live(page).locator('.steps__toggle');
const shown=(page:Page)=>live(page).locator('.steps__list > li').evaluateAll(rows=>rows.filter(row=>row.getBoundingClientRect().height>1).length);
const fromEnd=(page:Page)=>view(page).evaluate(box=>box.scrollHeight-box.scrollTop-box.clientHeight);
const say=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };

/** The rows as they came, with no press: one line each, the newest, and not every one that was made. */
const seenAtWork=async(page:Page)=>{
 await expect(line(page)).toHaveAttribute('aria-expanded','true');
 await expect(live(page).locator('.steps__list')).toContainText('week-6.csv',{timeout:20000});
 expect(await shown(page)).toBeLessThanOrEqual(9);
 await expect(live(page).locator('.steps__toggle')).toHaveCount(1);
 await expect(live(page).locator('.steps__list')).toBeVisible();
};
/** At every size the chat takes from now on, as it is painted: how far from the end the reader is, and how far what they read is from
 * where it was. The page puts a reader back at the end in an observer of its own (scroll-place.ts), which runs before this one and
 * before the frame is painted; an animation frame's callback runs before both, and would read a place no reader sees. */
const watchPlace=(page:Page,read:string|null)=>page.evaluate(read=>{
 const box=document.querySelector<HTMLElement>('.transcript')!;
 const what=read?[...box.querySelectorAll<HTMLElement>('p, .bubble')].findLast(each=>each.textContent!.includes(read)&&each.getClientRects().length):null;
 if(read&&!what) throw new Error(`nothing reads ${read}`);
 const at=()=>what?.isConnected?what.getBoundingClientRect().top:NaN; const from=at();
 const seen={end:0,moved:0,lost:false,looks:0,look:()=>{ seen.looks++; seen.end=Math.max(seen.end,box.scrollHeight-box.scrollTop-box.clientHeight); if(!what) return; const moved=Math.abs(at()-from); if(Number.isNaN(moved)) seen.lost=true; else seen.moved=Math.max(seen.moved,moved); }};
 Object.assign(window,{place:seen});
 const watch=new ResizeObserver(seen.look); watch.observe(box.firstElementChild!); watch.observe(box);
},read);
type Seen={end:number,moved:number,lost:boolean,looks:number,look:()=>void};
const placeSeen=async(page:Page)=>{
 const seen=await page.evaluate(()=>{ const place=(window as unknown as {place:Seen}).place; place.look(); return {end:place.end,moved:place.moved,lost:place.lost,looks:place.looks}; });
 expect(seen.looks,'the chat was seen as it changed').toBeGreaterThan(2);
 return seen;
};
/** The reader scrolls up by the wheel to `up` from the end, with the mouse over the text. */
const scrollUp=async(page:Page,up:number)=>{
 const box=(await view(page).boundingBox())!; await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
 await page.mouse.wheel(0,await fromEnd(page)-up);
 await expect.poll(async()=>Math.abs(await fromEnd(page)-up)).toBeLessThan(3);
};
const folded=async(page:Page,said:string)=>{
 const reply=page.locator('.msg[data-author=agent]:not([data-live])').filter({hasText:said}).last();
 await expect(live(page)).toHaveCount(0,{timeout:20000}); await expect(page.locator('.composer__send.is-stop')).toHaveCount(0,{timeout:20000});
 await expect(reply.locator('.steps__toggle')).toHaveText(summary,{timeout:20000});
 await expect(reply.locator('.steps__toggle')).toHaveAttribute('aria-expanded','false');
 return reply;
};
const picture=async(page:Page,name:string)=>{
 mkdirSync('design/compare/5811',{recursive:true}); const size=page.viewportSize()!;
 for(const width of [1440,390]) for(const dir of ['ltr','rtl']) {
  await page.setViewportSize({width,height:width===390?844:900});
  await page.evaluate(dir=>{ document.documentElement.dir=dir; },dir);
  await view(page).evaluate(box=>{ box.scrollTop=box.scrollHeight; });
  await motionEnded(page.locator('.steps').last(),'the card and its line',{subtree:true});
  await page.screenshot({path:`design/compare/5811/${name}-${width}-${dir}.png`});
 }
 await page.setViewportSize(size); await page.evaluate(()=>{ document.documentElement.dir='ltr'; });
};

/** A chat an Agent works in: `begin` sends a message whose Turn makes the calls and is held with them on screen, `end` lets it reply. */
type Chat={path:()=>Promise<string>,begin:(page:Page,ask:string)=>Promise<void>,end:()=>Promise<void>};
type LiveChat={live:string,running:boolean};
const turn=()=>([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.running&&fake.settings.chat.held.has(chat.live));
const privately:Chat={
 path:async()=>{
  const conversation=randomUUID(); const session=randomUUID(); const at=Date.now()/1000-600;
  await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead','${session}')`);
  fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'What is the plan for spring?',timestamp:at},{role:'assistant',content:words('Week'),finish_reason:'stop',timestamp:at+20}]});
  return `/c/pq-learning/conversations/${conversation}`;
 },
 begin:async(page,ask)=>{
  await say(page,[ask,...calls.flatMap(({tool,args,thought})=>[...thought?[`THINK ${thought}`]:[],`CALL ${tool} ${JSON.stringify(args)}`]),'HOLD','REPLY The plan is ready.'].join('\n'));
  await expect.poll(()=>!!turn(),{timeout:20000}).toBe(true);
 },
 end:async()=>{ fake.settings.chat.release(turn()!.live); },
};
const team:Chat={
 path:async()=>`/c/pq-learning/team/${lead}`,
 begin:async(page,ask)=>{
  const held=new Promise<void>(done=>{ letGo=done; });
  fake.settings.liveSteps=()=>calls.map((call,at)=>at<calls.length-1?call:{...call,result:async()=>{ await held; return '{"success": true}'; }});
  fake.settings.reply=()=>'The plan is ready.';
  await say(page,ask);
 },
 end:async()=>{ letGo!(); letGo=null; },
};

for(const [name,chat] of [['a private Conversation',privately],['a Team chat',team]] as const) {
 test(`in ${name} an Agent's calls and thoughts are seen as they happen, through a reload, and fold to one line that a reader at the end stays under`,async({page})=>{
  test.setTimeout(120000);
  await page.setViewportSize({width:1440,height:900});
  await signIn(page,'omar@example.com',await chat.path());
  await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
  const ask=words('Course');
  await chat.begin(page,ask);
  await seenAtWork(page);
  // At the end since the message was sent, and kept there as the rows came.
  await expect.poll(()=>fromEnd(page)).toBeLessThan(2);
  // Loaded again while the Agent works, the rows are there with no press.
  await page.reload();
  await seenAtWork(page);
  await expect.poll(()=>fromEnd(page)).toBeLessThan(2);
  await watchPlace(page,null);
  await chat.end();
  const reply=await folded(page,'The plan is ready.');
  expect((await placeSeen(page)).end,'the reader at the end was never taken from it').toBeLessThan(2);
  await expect(reply.locator('.bubble--agent')).toBeInViewport();
  // The line opens to every call and thought, and closes the whole.
  await reply.locator('.steps__toggle').click();
  await expect(reply.locator('.steps__list > li')).toHaveCount(12);
  await expect(reply.locator('.steps__list')).toBeVisible();
  await reply.locator('.steps__toggle').click();
  await expect(reply.locator('.steps__list')).toBeHidden();
 });

 test(`in ${name} a reader who scrolled up keeps the same words at the same place as the rows fold`,async({page})=>{
  test.setTimeout(120000);
  await page.setViewportSize({width:1440,height:900});
  await signIn(page,'omar@example.com',await chat.path());
  await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
  await chat.begin(page,words('Course'));
  await seenAtWork(page);
  // Less far from the end than the rows are tall: once they fold, the chat ends above where the reader is.
  await scrollUp(page,150);
  await watchPlace(page,'Course 14');
  await chat.end();
  await folded(page,'The plan is ready.');
  const {moved,lost}=await placeSeen(page);
  expect(lost,'the words read stay the same element').toBe(false);
  expect(moved,'the words read never moved').toBeLessThan(2);
 });
}

test('a reader inside the words of a reply keeps them where they are as the rows above fold with the end of the Turn',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',await privately.path());
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 const reply=Array.from({length:40},(_,at)=>sentence('Post',at+1)).join(' ');
 await say(page,['Write the posts',...calls.map(({tool,args})=>`CALL ${tool} ${JSON.stringify(args)}`),'HOLD WRITTEN',`REPLY ${reply}`].join('\n'));
 await expect(live(page).locator('.bubble')).toContainText('Post 40',{timeout:30000});
 await expect.poll(()=>!!turn(),{timeout:20000}).toBe(true);
 // The words fill the screen, their rows out of view above.
 await scrollUp(page,200);
 await expect(live(page).locator('.steps__list')).not.toBeInViewport();
 const place=()=>page.locator('.msg[data-author=agent] .bubble').last().evaluate(bubble=>bubble.getBoundingClientRect().top);
 const before=await place();
 fake.settings.chat.release(turn()!.live);
 await folded(page,'Post 40');
 expect(Math.abs(await place()-before)).toBeLessThan(2);
});

// Defined only when asked for (DELIVERY_SHOTS=1), as no test is skipped from inside it.
if(process.env.DELIVERY_SHOTS) test('the delivery screenshots',async({browser})=>{
 test.setTimeout(240000);
 const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:2});
 for(const [name,chat] of [['private',privately],['team',team]] as const) {
  const path=await chat.path();
  if(name==='private') await signIn(page,'omar@example.com',path); else await page.goto(path);
  await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
  await chat.begin(page,words('Course')); await seenAtWork(page);
  await picture(page,`${name}-working`);
  await chat.end(); const reply=await folded(page,'The plan is ready.');
  await picture(page,`${name}-folded`);
  await reply.locator('.steps__toggle').click();
  await picture(page,`${name}-opened`);
 }
 await page.close();
});
