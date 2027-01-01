import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { holdManaged } from './hold-managed';
import { signIn } from './sign-in';
import { moveClockOn } from './clock';

// #875: a Conversation opens on its last messages, read from its Agent's Engine session. The page draws its frame, its
// Agent and its composer from the database; the messages are a request of their own, last 50 first and 50 more as the
// person scrolls back, with compacted words still the person's and the Engine's summary marked as the Engine's. A reply's
// steps are the tool calls its own turn holds beside it, never matched by time. The fake Engine serves the session's
// messages as the pinned release's management listener does (tests/fake-hermes.mjs).
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
const hidden=randomUUID();
const hiddenProfile=`ag-${hidden.replaceAll('-','')}`;
const manager='20000000-0000-0000-0000-000000000002';
let fake:Awaited<ReturnType<typeof fakeHermes>>;
let stopped=false;
const stopFake=async()=>{ if(!stopped&&fake) { stopped=true; await fake.close(); } };

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`update public.people set language='en' where id in ('${omar}','${manager}')`);
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${hidden}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${hidden}','${company}','${randomUUID()}','Hidden',false,'${hiddenProfile}');
 end $$;`);
});
test.afterAll(async()=>{ await stopFake(); });

// A Conversation of `person`'s with the main Agent, on its own Engine session, with the messages the fake Engine holds.
async function talkFor(person:string,messages:Record<string,unknown>[]) {
 const conversation=randomUUID(); const session=`session-${conversation.slice(0,8)}`;
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${person}','${lead}','Lead','${session}')`);
 fake.settings.sessions.set(session,{profile,messages});
 // Made on the Engine's socket, as every Conversation's session is since #1511: opening it resumes it with no row of the
 // Engine's own added (a session made by a Run before the move gets one `session_meta` row, probe 7.6).
 fake.settings.chat.made.add(session);
 return {conversation,session};
}
// A Conversation of Omar's on its own Engine session, with the messages the fake Engine holds for it.
const talk=(messages:Record<string,unknown>[])=>talkFor(omar,messages);
const open=(page:Page,conversation:string)=>page.goto(`/c/pq-learning/conversations/${conversation}`,{waitUntil:'commit'});
const user=(timestamp:number,content:string,more:object={})=>({role:'user',content,timestamp,...more});
const replied=(timestamp:number,content:string)=>({role:'assistant',content,timestamp});

test('a Conversation of 2 000 messages opens on its last 50, and scrolling back reads 50 more each time until the first',async({page})=>{
 // 39 older pages over a growing 2,000-message DOM: each page draws only the 50 it adds (#4308), so the walk ends
 // well under its first 300 s limit (#4029).
 test.setTimeout(300000);
 const messages:Record<string,unknown>[]=[];
 for(let n=0;n<1000;n++) messages.push(user(n*2+1,`Message ${n*2}`),replied(n*2+2,`Reply ${n*2}`));
 const {conversation}=await talk(messages);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await open(page,conversation);
 const rows=page.locator('.msg');
 await expect(rows).toHaveCount(50,{timeout:20000});
 await expect(rows.last()).toContainText('Reply 1998');
 await expect(page.getByRole('list',{name:'Messages'}).getByText('Message 1950')).toBeVisible();
 // The last 50 come in the page's HTML before its code runs (#3028); a scroll back reads on once the transcript is live.
 await expect(page.locator('.transcript:not(.sk-hold):not(.transcript--first)')).toHaveAttribute('aria-busy','false',{timeout:20000});
 // The 50 before, then the 50 before that, and on until the first: each page starts where the last one ended.
 for(let count=100;count<=2000;count+=50) {
  // Setting the top and dispatching the scroll makes the read start even when the element was already at the top.
  await page.locator('.transcript:not(.sk-hold):not(.transcript--first)').evaluate(element=>{ element.scrollTop=0; element.dispatchEvent(new Event('scroll')); });
  await expect(rows).toHaveCount(count,{timeout:20000});
 }
 await expect(page.getByRole('list',{name:'Messages'}).getByText('Message 0',{exact:true})).toBeVisible();
});

// #3891: a long Conversation opens at its last message in the first frame that draws a message, and no frame shows its
// messages away from the end while the browser's own read replaces the page the server drew, on an open and a reload.
test('a long Conversation draws at its last message in every frame of an open and a reload, while the browser read replaces the server page',async({page})=>{
 test.setTimeout(180000);
 const messages:Record<string,unknown>[]=[];
 for(let n=0;n<60;n++) messages.push(
  user(n*2+1,`Message ${n+1}`),
  replied(n*2+2,Array.from({length:20},(_,line)=>`Paragraph ${line+1} of reply ${n+1} with a few words so the transcript is long.`).join('\n\n')));
 const {conversation}=await talk(messages);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await page.addInitScript(()=>{
  const store=window as unknown as {__frames:{turns:number,fromEnd:number}[]};
  store.__frames=[];
  const frames=store.__frames;
  const sample=()=>{
   const views=[...document.querySelectorAll<HTMLElement>('.transcript')].filter(view=>view.offsetParent!==null&&view.querySelector('.turns > *'));
   if(views.length) { const view=views[0]; frames.push({turns:view.querySelectorAll('.turns > *').length,fromEnd:Math.round(view.scrollHeight-view.scrollTop-view.clientHeight)}); }
   requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
 });
 const frames=()=>page.evaluate(()=>(window as unknown as {__frames:{turns:number,fromEnd:number}[]}).__frames);
 const settled=async()=>{
  await expect(page.locator('.transcript:not(.sk-hold):not(.transcript--first)')).toHaveAttribute('aria-busy','false',{timeout:20000});
  await expect(page.locator('.transcript:not(.sk-hold):not(.transcript--first) .msg')).toHaveCount(50,{timeout:20000});
  await page.evaluate(()=>new Promise(requestAnimationFrame));
 };
 const checked=async()=>{
  const sampled=await frames();
  const withMessages=sampled.filter(frame=>frame.turns>0);
  expect(withMessages.length,'some frame drew messages').toBeGreaterThan(0);
  for(const frame of withMessages) expect(frame.fromEnd,`frame away from the end: ${JSON.stringify(frame)}`).toBeLessThan(40);
 };
 await open(page,conversation);
 await settled();
 await checked();
 await page.reload();
 await settled();
 await checked();
});

test('the frame, the Agent and the composer are in the first response; the messages arrive on a request of their own',async({page})=>{
 test.setTimeout(120000);
 const {conversation}=await talk([user(1,'Plan the launch'),replied(2,'Here is the plan.')]);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 fake.settings.sessionDelay=4000;
 try {
  await open(page,conversation);
  // The Engine's read is held four seconds; the composer is drawn while it is still on its way.
  await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:3000});
  expect(await page.locator('.msg').count(),'the messages are not in the first content').toBe(0);
  await expect(page.locator('.msg')).toHaveCount(2,{timeout:12000});
  await expect(page.locator('.msg[data-author=agent]')).toContainText('Here is the plan.');
 } finally { fake.settings.sessionDelay=0; }
});

test('a compacted session shows the person\'s older words as theirs and the Engine\'s summary marked as the Engine\'s',async({page})=>{
 test.setTimeout(120000);
 const summary='[CONTEXT COMPACTION — REFERENCE ONLY] Earlier turns were compacted for this session.';
 const {conversation}=await talk([
  user(1,'Long message 0. words words words',{compacted:1}),replied(2,'Reply 0.'),
  user(3,'Long message 1. words words words',{compacted:1}),replied(4,'Reply 1.'),
  user(5,summary),replied(6,'Something from before the summary.'),
  user(7,'What next?'),replied(8,'Next.')]);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await open(page,conversation);
 const people=page.locator('.msg[data-author=person]');
 await expect(people).toHaveCount(3);
 await expect(people.first()).toContainText('Long message 0. words words words');
 await expect(people.nth(1)).toContainText('Long message 1. words words words');
 const engine=page.locator('[data-author=engine][data-kind=summary]');
 await expect(engine).toHaveCount(1);
 await expect(engine).toContainText('The Engine’s summary of earlier messages');
 // The summary is written for the model, so its text shows only once its folded line is opened (#2142).
 await expect(engine).not.toContainText('Earlier turns were compacted for this session.');
 await engine.getByRole('button').click();
 await expect(engine).toContainText('Earlier turns were compacted for this session.');
 await expect(people.filter({hasText:'CONTEXT COMPACTION'})).toHaveCount(0);
});

test('each reply lists the tool calls its own turn holds, with no matching by time',async({page})=>{
 test.setTimeout(120000);
 const call=(id:string,name:string,args:object)=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});
 const {conversation}=await talk([
  user(100,'Plan the ads'),
  {role:'assistant',content:'Let me check.',tool_calls:[call('call_1','web_search',{query:'accounting courses Cairo'})],timestamp:101},
  {role:'tool',tool_call_id:'call_1',tool_name:'web_search',content:'{"results":[]}',timestamp:102},
  // The reply's own stamp is before its turn began: it is still the reply of the turn its session order puts it after.
  replied(90,'Here is the plan.\n\n```gtmworks-tool\n{"name":"hand_to_agent","arguments":{"agent":"Ads","goal":"Audit the ads"}}\n```\n\nMEDIA:/work/co-pq-learning/plan.pdf'),
  user(200,'And the budget?'),replied(201,'15,000 a month.')]);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await open(page,conversation);
 const replies=page.locator('.msg[data-author=agent]');
 await expect(replies).toHaveCount(2);
 await expect(replies.first().locator('.bubble--agent')).toHaveText('Here is the plan.');
 await expect(page.getByText('Let me check.')).toHaveCount(0);
 await expect(page.getByText('gtmworks-tool')).toHaveCount(0);
 await expect(page.getByText(/MEDIA:|\/work\//)).toHaveCount(0);
 await expect(replies.first().locator('.steps__toggle')).toHaveText('Searched the web');
 await expect(replies.nth(1).locator('.steps__toggle')).toHaveCount(0);
 await replies.first().locator('.steps__toggle').click();
 await expect(replies.first().locator('.steps__list .step')).toHaveText(['Searched the web accounting courses Cairo']);
});

// #1477: Copy puts the reply's words as written on the clipboard, its Markdown source; "Copy full response" puts every
// part of the Turn's words in order, the narration beside its steps first and the steps' labels left out. A reply in one
// part has Copy alone, and a person's message has Copy too.
test('Copy takes the reply as written, and "Copy full response" every part of its Turn in order',async({page})=>{
 test.setTimeout(120000);
 const call=(id:string,name:string,args:object)=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});
 const plan='## The plan\n\n- **Monday:** the teaser\n- [The post](https://example.com/post)';
 const {conversation}=await talk([
  user(100,'Plan the *launch*'),
  {role:'assistant',content:'Let me check last year first.',tool_calls:[call('call_1','web_search',{query:'launch week'})],timestamp:101},
  {role:'tool',tool_call_id:'call_1',tool_name:'web_search',content:'{"results":[]}',timestamp:102},
  {role:'assistant',content:'Up 12% then. Now the plan.',tool_calls:[call('call_2','web_search',{query:'teaser'})],timestamp:103},
  {role:'tool',tool_call_id:'call_2',tool_name:'web_search',content:'{"results":[]}',timestamp:104},
  replied(105,plan),
  user(200,'And the budget?'),replied(201,'15,000 a month.'),
  // Words beside a step, then a reply that is a file alone: those words are still copied.
  user(300,'Send the report'),
  {role:'assistant',content:'Here is the report.',tool_calls:[call('call_3','web_search',{query:'report'})],timestamp:301},
  {role:'tool',tool_call_id:'call_3',tool_name:'web_search',content:'{"results":[]}',timestamp:302},
  replied(303,'MEDIA:/work/co-pq-learning/report.pdf')]);
 await page.context().grantPermissions(['clipboard-read','clipboard-write']);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await open(page,conversation);
 const clipboard=()=>page.evaluate(()=>navigator.clipboard.readText());
 // What a document takes of it (#5307).
 const html=()=>page.evaluate(async()=>(await (await navigator.clipboard.read())[0].getType('text/html')).text());
 const replies=page.locator('.msg[data-author=agent]');
 await expect(replies).toHaveCount(3);
 const first=replies.first().getByRole('toolbar');
 await first.getByRole('button',{name:'Copy full response'}).click();
 await expect(first.getByRole('button',{name:'Full response copied'})).toBeVisible();
 expect(await clipboard()).toBe(`Let me check last year first.\n\nUp 12% then. Now the plan.\n\n${plan}`);
 await first.getByRole('button',{name:'Copy the last part'}).click();
 await expect(first.getByRole('button',{name:'Copied'})).toBeVisible();
 await expect.poll(clipboard).toBe(plan);
 const drawn=/<h2[^>]*>The plan<\/h2>.*<li[^>]*><strong[^>]*>Monday:<\/strong> the teaser<\/li>.*<a href="https:\/\/example\.com\/post">The post<\/a>/;
 expect(await html()).toMatch(drawn);
 // Selected and copied by hand, the same words go out the same, with nothing of the page's look.
 await replies.first().getByRole('heading',{name:'The plan'}).evaluate(heading=>getSelection()!.selectAllChildren(heading.closest('.bubble')!));
 await page.keyboard.press('ControlOrMeta+c');
 await expect.poll(clipboard).toMatch(/^The plan\s+Monday: the teaser\s+The post$/);
 expect(await html()).toMatch(drawn); expect(await html()).not.toMatch(/style=|class=/);
 await expect(replies.nth(1).getByRole('button',{name:'Copy full response'})).toHaveCount(0);
 await replies.nth(1).getByRole('button',{name:'Copy'}).click();
 await expect.poll(clipboard).toBe('15,000 a month.');
 await page.locator('.msg[data-author=person]').first().getByRole('button',{name:'Copy'}).click();
 await expect.poll(clipboard).toBe('Plan the *launch*');
 await replies.nth(2).getByRole('button',{name:'Copy full response'}).click();
 await expect.poll(clipboard).toBe('Here is the report.');
});

test('a newest page of only tool calls loads the messages before it, and a page with nothing to draw is passed over',async({page})=>{
 test.setTimeout(120000);
 const call=(id:string)=>({id,type:'function',function:{name:'web_search',arguments:JSON.stringify({query:id})}});
 const messages:Record<string,unknown>[]=[user(1,'The older message'),replied(2,'The older reply')];
 for(let n=0;n<60;n++) messages.push({role:'assistant',content:'',tool_calls:[call(`tool_${n}`)],timestamp:10+n});
 const {conversation}=await talk(messages);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await open(page,conversation);
 // The newest 50 are tool calls alone, so the first page has nothing to draw and no scrollbar: the read goes on to the
 // page that holds the person's message and the reply, without the person scrolling.
 const drawn=page.getByRole('list',{name:'Messages'});
 await expect(drawn.getByText('The older message')).toBeVisible({timeout:15000});
 await expect(drawn.getByText('The older reply')).toBeVisible();
});

test('a Card step of an Agent hidden from the reader names no Card',async({page})=>{
 test.setTimeout(120000);
 const call={id:'call_card',type:'function',function:{name:'kanban_create',arguments:JSON.stringify({title:'Secret card',assignee:hiddenProfile})}};
 const {conversation}=await talkFor(manager,[
  user(1,'Plan the ads'),
  {role:'assistant',content:'',tool_calls:[call],timestamp:2},
  {role:'tool',tool_call_id:'call_card',tool_name:'kanban_create',content:JSON.stringify({ok:true,task_id:'t_12345678'}),timestamp:3},
  replied(4,'Here is the plan.')]);
 await signIn(page,'manager@example.com','/c/pq-learning/home');
 await open(page,conversation);
 await expect(page.locator('.msg[data-author=agent]')).toContainText('Here is the plan.');
 // The Card was given to an Agent the Manager does not see: the tool step is there, its Card's title is not.
 await expect(page.getByText('Secret card')).toHaveCount(0);
 const toggle=page.locator('.msg[data-author=agent] .steps__toggle');
 await expect(toggle).toHaveText('Worked on the Kanban board');
 await toggle.click();
 await expect(page.locator('.steps__list .step')).toContainText('Worked on the Kanban board');
});

test('a long Conversation left partway up opens there again by its tab, by its row and by Back, and at its end once answered since',async({page})=>{
 test.setTimeout(180000);
 const messages:Record<string,unknown>[]=[];
 for(let n=1;n<=60;n++) messages.push(user(n*2,`Message ${n}`),replied(n*2+1,`Reply ${n}\n\nWith a second paragraph.`));
 const {conversation,session}=await talk(messages); const {conversation:other}=await talk([user(1,'Only this'),replied(2,'And its answer')]);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await open(page,other); await expect(page.locator('.chat-tab')).toHaveCount(1,{timeout:20000}); await open(page,conversation);
 const view=page.locator('.transcript:not(.sk-hold):not(.transcript--first)'); const settled=()=>expect(view).toHaveAttribute('aria-busy','false',{timeout:20000});
 const fromEnd=()=>view.evaluate(box=>Math.round(box.scrollHeight-box.scrollTop-box.clientHeight));
 // The message at the top of the view, and how far its top is from the view's.
 const at=()=>view.evaluate(box=>{ const top=box.getBoundingClientRect().top; const turn=[...box.querySelectorAll('.turns > li')].find(each=>each.getBoundingClientRect().bottom>top)!; return [turn.getAttribute('data-prompt')??turn.getAttribute('data-reply'),Math.round(turn.getBoundingClientRect().top-top)]; });
 const tab=(chat:string)=>page.locator(`.chat-tab a[href$="${chat}"]`);
 const away=async()=>{ await tab(other).click(); await expect(view.getByText('And its answer')).toBeVisible(); await settled(); };
 const came=async()=>{ await expect(view.getByText('Reply 60')).toBeAttached(); await settled(); };
 await settled(); await expect.poll(fromEnd).toBeLessThan(2);
 // Past the 50 messages it opens with: the page before them is read on the way back too.
 await view.evaluate(box=>{ box.scrollTop=0; }); await expect.poll(()=>view.locator('.msg').count()).toBeGreaterThan(50); await settled();
 await view.evaluate(box=>{ box.scrollTop-=300; }); await expect(page.getByRole('button',{name:'Scroll to bottom'})).toBeVisible(); const left=await at(); expect(await fromEnd()).toBeGreaterThan(2000);
 const ways:[string,()=>Promise<unknown>][]=[['its tab',()=>tab(conversation).click()],
  ['its row',()=>page.locator(`.sidebar a[href$="${conversation}"]`).first().click()],['Back',()=>page.goBack()]];
 for(const [way,back] of ways) { await away(); await back(); await came(); await expect.poll(at,`by ${way}`).toEqual(left); }
 // Answered while they were away: it opens at its end, whether or not its tab has heard of it yet (the list is read again every 15 seconds).
 // Pushed to the session's current list: the Engine's resume of the chat replaced the array it was given (#5712).
 await away(); const now=Date.now()/1000+60; fake.settings.sessions.get(session)!.messages.push(user(now,'One more'),replied(now+1,'Said while they were away'));
 await tab(conversation).click(); await expect(view.getByText('Said while they were away')).toBeVisible({timeout:20000}); await expect.poll(fromEnd).toBeLessThan(2);
});

test('a tab that comes back keeps the pages the person scrolled back through',async({page})=>{
 test.setTimeout(120000);
 const messages:Record<string,unknown>[]=[];
 for(let n=0;n<100;n++) messages.push(user(n*2+1,`Message ${n*2}`),replied(n*2+2,`Reply ${n*2}`));
 const {conversation}=await talk(messages);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await open(page,conversation);
 const rows=page.locator('.msg');
 await expect(rows).toHaveCount(50,{timeout:20000});
 // The last 50 come in the page's HTML before its code runs (#3028); a scroll back reads on once the transcript is live.
 await expect(page.locator('.transcript:not(.sk-hold):not(.transcript--first)')).toHaveAttribute('aria-busy','false',{timeout:20000});
 await page.locator('.transcript:not(.sk-hold):not(.transcript--first)').evaluate(element=>{ element.scrollTop=0; element.dispatchEvent(new Event('scroll')); });
 await expect(rows).toHaveCount(100,{timeout:20000});
 await expect(page.getByRole('list',{name:'Messages'}).getByText('Message 100')).toBeVisible();
 // Past the debounce, a tab that comes back reads the newest page again. It merges into what is drawn: the page the
 // person scrolled back to stays, and so does its place.
 await moveClockOn(page,1100);
 await page.evaluate(()=>{ window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
 await expect(rows).toHaveCount(100,{timeout:15000});
 await expect(page.getByRole('list',{name:'Messages'}).getByText('Message 100')).toBeVisible();
});

test('a reply split across the page boundary is drawn once',async({page})=>{
 test.setTimeout(120000);
 const messages:Record<string,unknown>[]=[];
 for(let n=0;n<30;n++) messages.push(user(n*2+1,`Older ${n*2}`),replied(n*2+2,`Older ${n*2+1}`));
 const call={id:'call_1',type:'function',function:{name:'web_search',arguments:JSON.stringify({query:'ads'})}};
 messages.push(user(1000,'Plan the ads'));
 messages.push({role:'assistant',content:'Let me check.',timestamp:1001});
 messages.push({role:'assistant',content:'',tool_calls:[call],finish_reason:'tool_calls',timestamp:1002});
 messages.push({role:'tool',tool_call_id:'call_1',tool_name:'web_search',content:'{"results":[]}',timestamp:1003});
 messages.push({role:'assistant',content:'Here is the plan.',finish_reason:'stop',timestamp:1004});
 for(let n=0;n<24;n++) messages.push(user(2000+n*2,`Newer ${n*2}`),replied(2001+n*2,`Newer ${n*2+1}`));
 messages.push(user(2100,'Newer last'));
 const {conversation}=await talk(messages);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await open(page,conversation);
 await expect(page.getByText('Here is the plan.')).toBeVisible();
 await expect(page.locator('.transcript:not(.sk-hold):not(.transcript--first)'),'the transcript is live, not the page\'s HTML (#3028)').toHaveAttribute('aria-busy','false',{timeout:20000});
 // The older page holds the interim words beside the call, but its reply is in the page already drawn: the interim is
 // no reply, and the one reply is not drawn twice.
 await page.locator('.transcript:not(.sk-hold):not(.transcript--first)').evaluate(element=>{ element.scrollTop=0; element.dispatchEvent(new Event('scroll')); });
 await expect(page.getByText('Older 14',{exact:true})).toBeVisible({timeout:20000});
 await expect(page.getByText('Let me check.')).toHaveCount(0);
 await expect(page.getByText('Here is the plan.')).toBeVisible();
});

test('a tab that comes back after more than a page replaces the window, never leaving a gap',async({page})=>{
 test.setTimeout(120000);
 const messages:Record<string,unknown>[]=[];
 for(let n=0;n<100;n++) messages.push(user(n*2+1,`Message ${n*2}`),replied(n*2+2,`Reply ${n*2}`));
 const {conversation,session}=await talk(messages);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await open(page,conversation);
 // The tab is away: hidden, so the sidebar's poll and the page's own return read ask nothing for this whole test. A read
 // asked before the push could otherwise land after it and replace the window with the newest page, and the scroll would
 // then read the page before a window the person never saw (#2208).
 await page.evaluate(()=>{ Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'}); document.dispatchEvent(new Event('visibilitychange')); });
 await expect(page.locator('.msg')).toHaveCount(50,{timeout:20000});
 await expect(page.getByRole('list',{name:'Messages'}).getByText('Message 150',{exact:true})).toBeVisible();
 // That page came in the page's HTML (#3028): the transcript's own read of it lands before the tab is pushed past it.
 await expect(page.locator('.transcript:not(.sk-hold):not(.transcript--first)')).toHaveAttribute('aria-busy','false',{timeout:20000});
 // Sixty raw messages arrive while the tab is away: the newest page no longer overlaps what was drawn, so that page is
 // replaced rather than joined to it with a gap (ADR 0030's last read still holds when the Engine does not answer).
 for(let n=0;n<30;n++) fake.settings.sessions.get(session)!.messages.push(user(5000+n*2,`New ${n*2}`),replied(5001+n*2,`New ${n*2+1}`));
 // Scrolling back first reads a window shifted by the new messages: the newer tail is not prepended, the older page
 // before the drawn one is.
 await page.locator('.transcript:not(.sk-hold):not(.transcript--first)').evaluate(element=>{ element.scrollTop=0; element.dispatchEvent(new Event('scroll')); });
 await expect(page.getByRole('list',{name:'Messages'}).getByText('Message 112',{exact:true})).toBeVisible({timeout:20000});
 await expect(page.getByText('New 10',{exact:true})).toHaveCount(0);
 await moveClockOn(page,1100);
 await page.evaluate(()=>{ Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'visible'}); window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
 await expect(page.getByText('New 10',{exact:true})).toBeVisible({timeout:15000});
 await expect(page.getByRole('list',{name:'Messages'}).getByText('Message 150',{exact:true})).toHaveCount(0);
});

// #3078: the newest page is the session's own read, and the Engine's whole profile list (#1058's presence read) is asked
// only when that read finds nothing, to tell an Agent whose profile is gone from a session that is. Before, every first
// page waited on that list, a walk of every profile on the Engine, and on a busy Engine its 5 s deadline was the wait.
const isProfileList=(method:string,path:string)=>method==='GET'&&/^\/api\/profiles(\?|$)/.test(path);
const readOf=(page:Page,conversation:string)=>page.request.get(`/api/conversations?company=${company}&conversation=${conversation}&intent=read&offset=0&limit=50`);

test('a read that finds the session draws it without asking the Engine its profile list',async({page})=>{
 test.setTimeout(60000);
 const {conversation}=await talk([user(1,'Plan the launch'),replied(2,'Here is the plan.')]);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await page.goto('about:blank');
 // The list no longer names the Agent's profile while the session still answers: a read that consulted the list would say
 // the Agent is missing. Two reads go at once, as a page open's do.
 const kept=fake.settings.profiles.get(profile)!;
 fake.settings.profiles.delete(profile);
 try {
  const [one,two]=await Promise.all([readOf(page,conversation),readOf(page,conversation)]);
  for(const answer of [one,two]) {
   expect(answer.status()).toBe(200);
   const body=await answer.json();
   expect(body.state).toBe('found');
   expect(body.messages.map((message:{body:string})=>message.body)).toEqual(['Plan the launch','Here is the plan.']);
  }
 } finally { fake.settings.profiles.set(profile,kept); }
 // A session the Engine does not hold still asks the list, so an Agent whose profile is gone is still told apart (#1058).
 const gone=await talk([]);
 fake.settings.sessions.delete(gone.session);
 const before=fake.settings.managed.length;
 const missing=await readOf(page,gone.conversation);
 expect(missing.status()).toBe(200);
 expect((await missing.json()).state).toBe('missing');
 expect(fake.settings.managed.slice(before).some(asked=>isProfileList(asked.method??'',asked.path??''))).toBe(true);
});

test('with the profile list held, two overlapping reads draw the newest messages, an older answer landing late replaces nothing, and a failed read keeps them',async({page})=>{
 test.setTimeout(120000);
 const {conversation,session}=await talk([user(1,'Plan the launch'),replied(2,'Here is the plan.')]);
 // The Engine's profile list never answers while this runs, as a busy Engine's: the Agent's details beside the chat wait
 // on it, the messages do not.
 const profileList=holdManaged(fake,isProfileList);
 try {
  await signIn(page,'omar@example.com','/c/pq-learning/home');
  // The page's open asks its first page twice at once. The first read is answered by the Engine at once, before a newer
  // message arrives, and its answer is held in the browser's network until a read asked after that message has landed:
  // the two land out of order.
  let reads=0; let pushed=false; let olderFetched=false; let olderHeld=true; let newerLanded=()=>{};
  const landed=new Promise<void>(resolve=>{ newerLanded=resolve; });
  await page.route(/\/api\/conversations\?.*intent=read.*offset=0/,async route=>{
   reads+=1; const first=reads===1; const newer=pushed;
   const response=await route.fetch();
   if(first) { olderFetched=true; await landed; await route.fulfill({response}); olderHeld=false; return; }
   await route.fulfill({response});
   if(newer) newerLanded();
  });
  await open(page,conversation);
  // The Engine has answered the first read before the newer message arrives, so its answer is the older page.
  await expect.poll(()=>olderFetched).toBe(true);
  fake.settings.sessions.get(session)!.messages.push(user(3,'Add the newer step'),replied(4,'Added it.'));
  pushed=true;
  // The tab comes back: another read, asked while the first is still on its way.
  await moveClockOn(page,1100);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  const list=page.getByRole('list',{name:'Messages'});
  await expect(list.getByText('Added it.',{exact:true})).toBeVisible();
  // The first read's older answer lands now and replaces nothing: each message is drawn once, the newest kept.
  await expect.poll(()=>olderHeld).toBe(false);
  await expect(list.getByText('Added it.',{exact:true})).toHaveCount(1);
  for(const words of ['Plan the launch','Here is the plan.','Add the newer step']) await expect(list.getByText(words,{exact:true})).toHaveCount(1);
  // A read that fails keeps what was drawn and says so; the next good read draws the same messages, none lost or twice.
  fake.settings.messagesFail=offset=>offset===0;
  await moveClockOn(page,1100);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(page.locator('[data-refresh]')).toContainText('Couldn’t refresh. Showing what was last read.');
  await expect(list.getByText('Added it.',{exact:true})).toHaveCount(1);
  fake.settings.messagesFail=()=>false;
  await moveClockOn(page,1100);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(page.locator('[data-refresh]')).toHaveCount(0);
  for(const words of ['Plan the launch','Here is the plan.','Add the newer step','Added it.']) await expect(list.getByText(words,{exact:true})).toHaveCount(1);
 } finally {
  // The page keeps reading on its own after the last step: its reads still in the route at the test's end are let go
  // rather than failed into the next test.
  await page.unrouteAll({behavior:'ignoreErrors'});
  fake.settings.messagesFail=()=>false; profileList.release();
 }
});

// #5419: on paper a chat is all of its drawn messages, without the app round it.
test('a Conversation printed holds every message drawn, running on past the screen, and none of the app round it',async({page})=>{
 const messages:Record<string,unknown>[]=[];
 for(let n=0;n<20;n++) messages.push(user(n*2+1,`Message ${n+1}`),replied(n*2+2,`Reply ${n+1}`));
 const {conversation}=await talk(messages);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await open(page,conversation);
 await expect(page.locator('.msg')).toHaveCount(40,{timeout:20000});
 const transcript=page.locator('.transcript:not(.sk-hold):not(.transcript--first)');
 await expect(transcript).toHaveAttribute('aria-busy','false',{timeout:20000});
 const hidden=()=>transcript.evaluate(element=>element.scrollHeight-element.clientHeight);
 expect(await hidden(),'on screen the messages scroll inside the chat').toBeGreaterThan(100);
 await page.emulateMedia({media:'print'});
 await expect.poll(hidden).toBeLessThanOrEqual(1);
 for(const words of ['Message 1','Reply 20']) await expect(page.getByRole('list',{name:'Messages'}).getByText(words,{exact:true})).toBeVisible();
 for(const round of ['.shell-rail','.sidebar','.composer-area']) await expect(page.locator(round).first(),round).toBeHidden();
});

// #5826: one missed read is a moment on the network. The line is looked for on every change of the page, not only at the end.
test('one read missed over a drawn page is said nowhere, and a third in a row is said with Try again',async({page})=>{
 test.setTimeout(120000);
 const {conversation}=await talk([user(1,'Plan the launch'),replied(2,'Here is the plan.')]);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await page.addInitScript(()=>{
  const seen=window as unknown as {__said:number}; seen.__said=0;
  new MutationObserver(()=>{ if(document.querySelector('[data-refresh]')) seen.__said++; }).observe(document,{childList:true,subtree:true});
 });
 await open(page,conversation);
 const transcript=page.locator('.transcript:not(.sk-hold):not(.transcript--first)');
 await expect(transcript).toHaveAttribute('data-answered','true',{timeout:20000});
 await expect(transcript).toHaveAttribute('aria-busy','false');
 const said=()=>page.evaluate(()=>(window as unknown as {__said:number}).__said);
 // The page's own newest reads, answered from here on as the test says, one answer after another.
 let missing=0; let reads=0;
 await page.route(/\/api\/conversations\?.*intent=read.*offset=0/,async route=>{
  const miss=missing>0; if(miss) missing-=1;
  if(miss) await route.fulfill({json:{state:'unreachable'}}); else await route.fallback();
  reads+=1;
 });
 const back=async()=>{ await moveClockOn(page,1100); await page.evaluate(()=>window.dispatchEvent(new Event('focus'))); };
 try {
  missing=1; await back();
  // The missed read, then the good one the page asked for by itself.
  await expect.poll(()=>reads,{timeout:10000}).toBe(2);
  await expect(transcript).toHaveAttribute('aria-busy','false');
  expect(await said()).toBe(0);
  await expect(page.locator('.msg[data-author=agent]')).toContainText('Here is the plan.');
  // The Engine stays silent: the third in a row says so, and the next good read takes the line away.
  missing=3; await back();
  await expect(page.locator('[data-refresh]')).toContainText('Couldn’t refresh. Showing what was last read.',{timeout:10000});
  expect(reads).toBe(5);
  await expect(page.locator('[data-refresh]').getByRole('button',{name:'Try again'})).toBeVisible();
  await expect(page.locator('.msg[data-author=agent]')).toContainText('Here is the plan.');
  await expect(page.locator('[data-refresh]')).toHaveCount(0,{timeout:15000});
 } finally { await page.unrouteAll({behavior:'ignoreErrors'}); }
});

test('an opening read that failed over a kept page is asked again until one lands, with no focus and no press',async({page})=>{
 test.setTimeout(120000);
 const {conversation,session}=await talk([user(1,'Plan the launch'),replied(2,'Here is the plan.')]);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 // No tab comes back in this test: neither event reaches the page.
 await page.addInitScript(()=>{ for(const [on,name] of [[window,'focus'],[document,'visibilitychange']] as const) on.addEventListener(name,event=>event.stopImmediatePropagation(),true); });
 await open(page,conversation);
 const transcript=page.locator('.transcript:not(.sk-hold):not(.transcript--first)');
 await expect(transcript).toHaveAttribute('data-answered','true',{timeout:20000});
 await expect(transcript).toHaveAttribute('aria-busy','false');
 let failed=0;
 fake.settings.messagesFail=offset=>{ if(offset===0) failed+=1; return offset===0; };
 try {
  fake.settings.sessions.get(session)!.messages.push(user(3,'Add the newer step'),replied(4,'Added it.'));
  await open(page,conversation);
  const list=page.getByRole('list',{name:'Messages'});
  await expect(list.getByText('Here is the plan.',{exact:true})).toBeVisible({timeout:20000});
  // The server's own read as it drew the page, then the browser's.
  await expect.poll(()=>failed,{timeout:20000}).toBeGreaterThan(1);
  await expect(transcript).not.toHaveAttribute('data-answered');
  fake.settings.messagesFail=()=>false;
  await expect(list.getByText('Added it.',{exact:true})).toBeVisible({timeout:20000});
  await expect(page.locator('[data-refresh]')).toHaveCount(0);
 } finally { fake.settings.messagesFail=()=>false; }
});

test('with the Engine stopped after one good read, the Conversation keeps what it last read and says it could not refresh',async({page})=>{
 test.setTimeout(120000);
 const {conversation}=await talk([user(1,'Plan the launch'),replied(2,'Here is the plan.')]);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await open(page,conversation);
 await expect(page.locator('.msg[data-author=agent]')).toContainText('Here is the plan.');
 // The page's HTML drew it first (#3028); the good read this tab keeps is its own, landed once the transcript settles.
 await expect(page.locator('.transcript:not(.sk-hold):not(.transcript--first)')).toHaveAttribute('aria-busy','false',{timeout:20000});
 await stopFake();
 // The page opens again: the last good read is still drawn, and the read that asks the Engine again says it failed.
 await open(page,conversation);
 await expect(page.locator('.msg[data-author=agent]')).toContainText('Here is the plan.',{timeout:10000});
 await expect(page.locator('[data-refresh]')).toContainText('Couldn’t refresh. Showing what was last read.');
});
