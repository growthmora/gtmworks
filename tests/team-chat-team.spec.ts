import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { moveServerClockOn } from './server-time';
import { framesDrawn } from './page-quiet';
import { kanbanWake } from './fake-hermes.mjs';

// #1028 (spec #1017, ADR 0037): the team chat for a whole team. Who reads and writes in it follows the Role and whether
// the Member is shown the Agent; two people's messages sent at the same moment are answered one after the other, each
// turn whole, as the Engine queues them; the sidebar's entry is marked when the chat's last message is newer than when the
// Member last opened it; a Member who left keeps their name over what they wrote; and nobody archives, renames or deletes
// it. The fake Engine plays the Bot Chat as the probe measured it (tests/fake-hermes.mjs), its Runs on one session queued
// one behind the other.
const query=(sql:string)=>laneRunAsync(sql);
const rows=(sql:string)=>laneRowsAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const mainProfile=`co-${company.replaceAll('-','')}`;
const profileOf=(id:string)=>id===lead?mainProfile:`ag-${id.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
let lead='';
let hidden='';
const chatOf=()=>fake.settings.botChats.get(profileOf(lead))!;
const runsIn=()=>fake.settings.runs.filter(run=>run.session===chatOf()?.id);

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 await query(`update public.people set name=case id when '${omar}' then 'Omar' when '${manager}' then 'Nour' else name end,language='en' where id in ('${omar}','${manager}')`);
 await query(`update public.hermes_agents set is_default=false where company_id='${company}' and is_default`);
 await query(`insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-${company.replaceAll('-','')}',true)
  on conflict (company_id) do update set tools_confirmed=true,tools_pending=false`);
 // Mona is the Company's default Agent, shown to every Member; Sami is shown to the Owner only.
 lead=randomUUID(); hidden=randomUUID();
 await query(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${hidden}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','${randomUUID()}','Mona',true,'${profileOf(lead)}'),
   ('${hidden}','${company}','${randomUUID()}','Sami',false,'${profileOf(hidden)}');
 end $$;`);
 for(const id of [lead,hidden]) fake.settings.profiles.set(profileOf(id),{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.reply=(input:string)=>{ const said=/^Message from ([^:]+): ([\s\S]*)$/.exec(input); return said?`Got it, ${said[1]}: ${said[2]}`:'Got it.'; };
});
test.afterAll(async()=>{ await fake?.close(); });
test.afterEach(()=>{
 fake.settings.liveHold=false;
 for(const run of fake.settings.runs) if(!run.released) fake.settings.release(run.id);
});
const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
// An Agent's face in the sidebar opens its Team chat and carries its new-arrival mark (#2080).
const entry=(page:Page,name:string)=>page.locator('.sidebar .agent-tile').filter({hasText:name});

test('a Member who is not shown the Agent finds no team chat for it, on the page and on its routes',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'manager@example.com','/c/rs-learning/chat');
 await expect(entry(page,'Mona')).toBeVisible();
 await expect(entry(page,'Sami')).toHaveCount(0);
 const opened=await page.goto(`/c/rs-learning/team/${hidden}`);
 expect(opened?.status()).toBe(404);
 const read=await page.request.get(`/api/team-chat?company=${company}&agent=${hidden}`);
 expect(read.status()).toBe(404);
 const sent=await page.request.post('/api/team-chat',{data:{company,agent:hidden,message:'Hello Sami',sendKey:randomUUID()}});
 expect(sent.status()).toBe(404);
 // No chat was made for them, no Run started, and no open was kept for them.
 expect(fake.settings.botChats.has(profileOf(hidden))).toBe(false);
 expect(fake.settings.runs.some(run=>String(run.input).includes('Hello Sami'))).toBe(false);
 expect(await rows(`select 1 from public.team_chat_opens where agent_id='${hidden}'`)).toHaveLength(0);
 // The Owner, who is shown Sami, has its team chat.
 const owner=await page.context().browser()!.newPage();
 await signIn(owner,'omar@example.com',`/c/rs-learning/team/${hidden}`);
 await expect(owner.locator('main .chat__h').filter({hasText:'Team chat with Sami'})).toBeVisible();
 await owner.close();
});

test('two messages sent at the same moment are answered one after the other, each turn whole',async({page,browser})=>{
 test.setTimeout(120000);
 fake.settings.liveHold=true;
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 const second=await browser.newPage();
 await signIn(second,'manager@example.com',`/c/rs-learning/team/${lead}`);
 // A third Member only reads the chat: no Run of theirs, so the page knows an open turn only by the chat's own last message.
 // Their page's live read is let through only once the first turn ended, as a page opened last on a loaded machine reads
 // the second turn alone: the first one's reply, which it never held while a turn was drawn live, is still drawn (#2695).
 const reader=await browser.newPage();
 let letLiveGo=()=>{}; const liveHeld=new Promise<void>(resolve=>{ letLiveGo=resolve; });
 await reader.route(/\/api\/team-chat-live\?/,async route=>{ await liveHeld; await route.continue(); });
 await signIn(reader,'viewer@example.com',`/c/rs-learning/team/${lead}`);
 await Promise.all([send(page,'Plan the launch'),send(second,'Write the ad')]);
 // Each sender sees their own message at once, before its turn starts.
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Plan the launch'})).toBeVisible();
 await expect(second.locator('.msg[data-author=person]').filter({hasText:'Write the ad'})).toBeVisible();
 await expect.poll(()=>runsIn().length,{timeout:15000}).toBe(2);
 // The Engine works one turn and queues the other behind it.
 await expect.poll(()=>runsIn().filter(run=>run.turnStarted).length).toBe(1);
 const first=runsIn().find(run=>run.turnStarted)!;
 const next=runsIn().find(run=>run!==first)!;
 expect(next.turnStarted).toBeFalsy();
 fake.settings.release(first.id);
 // Only once the first turn ended does the second start.
 await expect.poll(()=>next.turnStarted===true,{timeout:15000}).toBe(true);
 expect(first.liveEnded).toBe(true);
 letLiveGo();
 // The second turn is still open, and the first one's reply is drawn once on every page: its live words go when the session
 // holds the reply, whatever turn is queued behind it, so no page draws that reply twice (a bubble of the live words is
 // marked `data-writing`).
 const firstWords=first.input.includes('Omar')?'Got it, Omar: Plan the launch':'Got it, Nour: Write the ad';
 for(const each of [page,second,reader]) {
  await expect(each.locator('.msg[data-author=agent] .bubble:not([data-writing])').filter({hasText:firstWords})).toBeVisible({timeout:15000});
  await expect(each.locator('.msg[data-author=agent] .bubble').filter({hasText:firstWords})).toHaveCount(1);
 }
 fake.settings.release(next.id);
 await expect.poll(()=>next.liveEnded===true,{timeout:15000}).toBe(true);
 // Each sender sees their own reply when its turn ended, each with its own words, and the other's message too.
 await expect(page.locator('.msg[data-author=agent] .bubble').filter({hasText:'Got it, Omar: Plan the launch'})).toBeVisible({timeout:15000});
 await expect(second.locator('.msg[data-author=agent] .bubble').filter({hasText:'Got it, Nour: Write the ad'})).toBeVisible({timeout:15000});
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Write the ad'})).toBeVisible({timeout:15000});
 await expect(second.locator('.msg[data-author=person]').filter({hasText:'Plan the launch'})).toBeVisible({timeout:15000});
 // The session holds each turn whole: a message, then its own reply, then the other message and its reply.
 const held=fake.settings.sessions.get(chatOf().id)!.messages.slice(-4).map(message=>`${message.role}:${String(message.content)}`);
 const [a,b]=first.input.includes('Omar')?['Omar: Plan the launch','Nour: Write the ad']:['Nour: Write the ad','Omar: Plan the launch'];
 expect(held).toEqual([`user:Message from ${a}`,`assistant:Got it, ${a}`,`user:Message from ${b}`,`assistant:Got it, ${b}`]);
 // On a reload each page draws both, each name over its own message.
 await page.reload();
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Write the ad'}).locator('.sender--user')).toHaveText('Nour');
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Plan the launch'}).locator('.sender--user')).toHaveText('Omar');
 await second.close(); await reader.close();
});

test('the entry is marked when another Member wrote since the reader last opened the chat, and the mark goes when they open it',async({page,browser})=>{
 test.setTimeout(150000);
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 await expect(page.locator('main .chat__h').filter({hasText:'Team chat with Mona'})).toBeVisible();
 // The chat open now is never marked.
 await expect(entry(page,'Mona').locator('[data-new]')).toHaveCount(0);
 await page.locator('.sb-icons a[href="/c/rs-learning/chat"]').click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/chat$/);
 // gtmworks keeps when Omar opened it, and no text or session of the chat.
 expect(await rows(`select person_id from public.team_chat_opens where agent_id='${lead}' and person_id='${omar}'`)).toHaveLength(1);
 const second=await browser.newPage();
 await signIn(second,'manager@example.com',`/c/rs-learning/team/${lead}`);
 await send(second,'News for the team');
 await expect(second.locator('.msg[data-author=agent] .bubble').filter({hasText:'News for the team'})).toBeVisible({timeout:15000});
 // The sidebar's own reads bring the mark: the writer, who has the chat open, is not marked.
 await expect(entry(page,'Mona').locator('[data-new]')).toHaveCount(1,{timeout:45000});
 await expect(entry(page,'Mona')).toHaveAccessibleName(/ · New messages · /);
 await expect(entry(second,'Mona').locator('[data-new]')).toHaveCount(0);
 // Pointing at the entry prefetches the chat; that is no open, and the mark stays.
 const openedOf=async()=>String((await rows(`select opened_at from public.team_chat_opens where agent_id='${lead}' and person_id='${omar}'`))[0]?.opened_at);
 const before=await openedOf();
 // The router may hold the chat from the open above and fetch nothing: whatever the pointing asks for has ended once two
 // frames have drawn and every request for the chat that began has finished.
 const chatRequests={started:0,ended:0};
 const isChat=(request:{url:()=>string})=>new URL(request.url()).pathname===`/c/rs-learning/team/${lead}`;
 page.on('request',request=>{ if(isChat(request)) chatRequests.started++; });
 const ended=(request:{url:()=>string})=>{ if(isChat(request)) chatRequests.ended++; };
 page.on('requestfinished',ended); page.on('requestfailed',ended);
 await entry(page,'Mona').hover();
 await entry(page,'Mona').focus();
 await framesDrawn(page);
 await expect.poll(()=>chatRequests.started-chatRequests.ended,{message:'the pointing\'s requests ended'}).toBe(0);
 expect(await openedOf()).toBe(before);
 await expect(entry(page,'Mona').locator('[data-new]')).toHaveCount(1);
 // Opening it takes the mark away, and it stays away after Omar leaves.
 await entry(page,'Mona').click();
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'News for the team'})).toBeVisible();
 await expect(entry(page,'Mona').locator('[data-new]')).toHaveCount(0);
 await page.locator('.sb-icons a[href="/c/rs-learning/chat"]').click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/chat$/);
 // Two of the sidebar's polls and a fresh read of the Engine's list later, the mark has not come back: the server's
 // clock moves past the list's freshness, and the next poll starts the read the one after it draws.
 await moveServerClockOn(16000);
 const polled=()=>page.waitForResponse(response=>new URL(response.url()).pathname==='/api/sidebar');
 await polled();
 await polled();
 await expect(entry(page,'Mona').locator('[data-new]')).toHaveCount(0);
 await page.reload();
 await expect(entry(page,'Mona')).toBeVisible();
 await expect(entry(page,'Mona').locator('[data-new]')).toHaveCount(0);
 await second.close();
});

test('the team chat offers no archive, rename or delete',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 await expect(page.locator('main .chat__h').filter({hasText:'Team chat with Mona'})).toBeVisible();
 // The sidebar's face has no menu, as a Conversation's row does, and the page has no such control.
 await expect(entry(page,'Mona').locator('xpath=..').locator('.thread-more')).toHaveCount(0);
 await expect(page.locator('main').getByRole('button',{name:/archive|rename|delete/i})).toHaveCount(0);
 await expect(page.locator('main').getByRole('menuitem')).toHaveCount(0);
 // Nor is it one of the person's Conversations, where those controls are.
 await page.goto('/c/rs-learning/conversations');
 await expect(page.locator('main')).toBeVisible();
 await expect(page.locator('main').getByText('Bot Chat')).toHaveCount(0);
});

// #4651: what the Agent made in the shared chat is under its reply with the way to it, as in a private Conversation, and each
// person who reads the chat sees only what they may.
test('what the Agent made in the chat is under its reply for each reader as they may see it: Administrator, Manager and Viewer',async({page,browser})=>{
 test.setTimeout(150000);
 const at=Date.now()/1000; const call=(id:string,name:string,args:object,answer:object,n:number)=>[
  {role:'assistant',content:'',tool_calls:[{id,type:'function',function:{name,arguments:JSON.stringify(args)}}],finish_reason:'tool_calls',timestamp:at+n},
  {role:'tool',tool_call_id:id,tool_name:name,content:JSON.stringify(answer),timestamp:at+n+1}];
 const made=profileOf(hidden);
 fake.settings.sessions.get(chatOf().id)!.messages.push(
  {role:'user',content:'Message from Omar: Send me the numbers every Monday, and have Sami draft the ad',timestamp:at},
  ...call('m1','cronjob_manage',{action:'create',name:'Monday numbers',schedule:'0 9 * * 1',prompt:'Send the numbers'},{success:true,job_id:'cc00000000c1',name:'Monday numbers',schedule:'0 9 * * 1'},1),
  ...call('m2','gtmworks_make_agent',{name:'Sami',speciality:'Ads'},{success:true,profile:made,name:'Sami',apps:[]},3),
  ...call('m3','kanban_create',{title:'Draft the ad',assignee:made},{ok:true,task_id:'t_4651'},5),
  {role:'assistant',content:'Both are set up.',finish_reason:'stop',timestamp:at+8},
  {role:'user',content:kanbanWake({id:'t_4651',title:'Draft the ad',assignee:made},'completed'),display_kind:'internal_notification',timestamp:at+60},
  {role:'assistant',content:'The ad is ready.',finish_reason:'stop',timestamp:at+64});
 const read=async(each:Page,email:string)=>{
  const answers:string[]=[]; each.on('response',async answer=>{ if(answer.url().includes('/team/')||answer.url().includes('/api/team-chat')) answers.push(await answer.text().catch(()=>'')); });
  await signIn(each,email,`/c/rs-learning/team/${lead}`);
  await expect(each.locator('.msg[data-author=agent] .bubble').filter({hasText:'Both are set up.'})).toBeVisible({timeout:20000});
  await expect(each.locator('.msg[data-author=agent] .bubble').filter({hasText:'The ad is ready.'})).toBeVisible();
  await expect(each.locator('.turns')).not.toContainText('[kanban]');
  // The Routine is this Agent's own, so everyone who reads the chat sees it.
  await expect(each.locator('.turns .note[data-kind=routine]')).toContainText('Routine created: Monday numbers');
  return answers;
 };
 await read(page,'omar@example.com');
 // Its way to the Routine opens the Agent's details beside the chat, which list this Agent's Routines.
 await page.locator('#btn-details').click();
 await expect(page.locator('#details')).toBeHidden();
 await page.locator('.turns .note[data-kind=routine]').getByRole('button',{name:'See it in details'}).click();
 await expect(page.locator('#details')).toBeVisible();
 const card=page.locator('.turns .ac-card').filter({hasText:'Sami'});
 await expect(card.getByRole('link',{name:'Open Sami'})).toHaveAttribute('href',`/c/rs-learning/chat/${hidden}`);
 const task=page.locator('.turns .note[data-kind=card]');
 await expect(task).toContainText('Draft the ad');
 await expect(task.getByRole('link')).toHaveAttribute('href','/c/rs-learning/work/kanban?card=t_4651');
 // What became of the Task is one line, with the way to it (#4787).
 const news=page.locator('.turns [data-kind=notice]');
 await expect(news).toContainText('Draft the ad'); await expect(news).toContainText('is done');
 await expect(news.getByRole('link',{name:'Draft the ad'})).toHaveAttribute('href','/c/rs-learning/work/kanban?card=t_4651');
 for(const email of ['manager@example.com','viewer@example.com']) {
  const reader=await browser.newPage(); const answers=await read(reader,email);
  await expect(reader.locator('.turns [data-kind=notice]')).toHaveCount(0);
  await expect(reader.locator('.turns .ac-card')).toHaveCount(0);
  await expect(reader.locator('.turns .note[data-kind=card]')).toHaveCount(0);
  // Nothing they were not shown is in what the server sent, either: not the Task given to Sami, nor whose profile it is.
  const sent=[await reader.content(),...answers].join('\n');
  expect(sent).not.toContain('t_4651'); expect(sent).not.toContain(made);
  await reader.close();
 }
});

test('a Member removed from the Company still has their name over their earlier messages',async({page})=>{
 test.setTimeout(120000);
 await query(`update public.members set removed_at=now() where company_id='${company}' and person_id='${manager}'`);
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 const theirs=page.locator('.msg[data-author=person]').filter({hasText:'News for the team'});
 await expect(theirs).toBeVisible();
 await expect(theirs.locator('.sender--user')).toHaveText('Nour');
 await expect(page.locator('.msg[data-author=person]').filter({hasText:'Write the ad'}).locator('.sender--user')).toHaveText('Nour');
});

// #3418: a name changed on Your profile is the name over the person's messages at once, as it is in the sidebar, and the
// old one is over none of them: the chat names its writers as the database names them now.
test('a name changed on Your profile shows in the sidebar and over the person\'s earlier messages at once',async({page})=>{
 test.setTimeout(120000);
 try {
  await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
  const mine=page.locator('.msg[data-author=person]').filter({hasText:'Plan the launch'});
  await expect(mine.locator('.sender--user')).toHaveText('Omar');
  await page.locator('.shell-rail #btn-settings').click();
  const settings=page.getByRole('main',{name:'Settings'});
  await settings.locator('#sov-nav-profile').click();
  await settings.getByLabel('Name',{exact:true}).fill('  Omar Said  ');
  await settings.getByRole('button',{name:'Save profile'}).click();
  await expect(page.getByText('Your profile is saved.')).toBeVisible();
  await expect(settings.getByLabel('Name',{exact:true})).toHaveValue('Omar Said');
  // Settings are a page (#3812): Back returns to the Team chat.
  await page.goBack();
  await expect(settings).toHaveCount(0);
  // The rail's You names the person as they are now (#3701).
  await expect(page.locator('#btn-you')).toHaveAccessibleName(/^You: Omar Said, /);
  await expect(mine.locator('.sender--user')).toHaveText('Omar Said');
  await expect(page.locator('.sender--user').filter({hasText:/^Omar$/})).toHaveCount(0);
 } finally { await query(`update public.people set name='Omar' where id='${omar}'`); }
});
