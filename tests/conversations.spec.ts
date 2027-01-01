import { test, expect, laneRowsAsync, laneRunAsync, type Page, type Request, type Route } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { opensNotFound } from './doors';
import { openApps, openMore, showPanel, signIn } from './sign-in';
import { framesDrawn } from './page-quiet';
import { boxOf } from './box-of';
import { idle } from './navigation-measure';
import { watchPlaceholders, wholePages } from './slow-reads';

const query=(sql:string)=>laneRunAsync(sql);
const rows=(sql:string)=>laneRowsAsync(sql);
// Omar signs in as the Owner of PQ Learning, who connects and attaches its agents.
async function ownerSignIn(page:Page) {
 await query(`update public.people set language='en' where id='20000000-0000-0000-0000-000000000001'`);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
}

const company='10000000-0000-0000-0000-000000000001';
const other='10000000-0000-0000-0000-000000000002';
const manager='20000000-0000-0000-0000-000000000002';

// Two agents, each on its own profile of the lane's fake Hermes, the install's one Hermes (#342): Mona is the company's default.
// The Company's own profile, confirmed: the Engine handle serves a Company's Agents once it has one (company_app_agents).
// Each test that reads an Agent writes it on its own lane, as the file's tests run in parallel on the lanes (#1870).
const companyProfile=()=>query(`insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-${company.replaceAll('-','')}',true)
  on conflict (company_id) do update set tools_confirmed=true,tools_pending=false`);
async function attachAgents(fake:Awaited<ReturnType<typeof laneHermes>>) {
 const agents:Record<string,{id:string,profile:string,connection:string}>={};
 await query(`update public.hermes_agents set is_default=false where company_id='${company}' and is_default`);
 await companyProfile();
 for(const [name,makeDefault] of [['Mona',true],['Nour',false]] as const) {
  const id=randomUUID(), connection=randomUUID(), profile=makeDefault?`co-${company.replaceAll('-','')}`:`ag-${id.replaceAll('-','')}`;
  // The main Agent on the Company's profile; every other on its own profile, confirmed, as the worker leaves one it made (#121).
  await query(`do $$ begin
   ${makeDefault?'':`insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${id}','${company}',true);`}
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${id}','${company}','${connection}','${name}',${makeDefault},'${profile}');
  end $$;`);
  agents[name]={id,profile,connection};
  // Each Agent's own profile is one the lane's Engine serves, so a message is a Turn there (#883, #1511).
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 }
 return agents;
}
async function detach(agents:Record<string,{id:string,connection:string}>) {
 const list=(key:'id'|'connection')=>Object.values(agents).map(agent=>`'${agent[key]}'`).join(',');
 if(!Object.keys(agents).length) return;
 await query(`delete from public.hermes_agents where id in (${list('id')})`);
}
// A stuck click fails with its locator instead of running into the test timeout.
test.use({actionTimeout:15000});
// Five minutes of tests in one file held one worker of one shard, longer than any other shard's tests (#653): each test
// signs in, attaches Agents of its own and detaches them, on its lane's own stack, so they spread over the shard's workers.
test.describe.configure({mode:'parallel'});
const send=(page:Page,data:object)=>page.request.post('/api/conversations',{data:{company,...data}});
// The Engine session a Conversation's row names (#883).
const sessionOf=async(conversation:string)=>(await rows(`select hermes_session_id from public.conversations where id='${conversation}'`))[0]?.hermes_session_id as string;
type Fake=Awaited<ReturnType<typeof laneHermes>>;
// Every private Conversation's message is a Turn on the Engine's chat socket (#1511): the live session the fake Engine
// holds for a Conversation's stored one names the profile its Turns run on.
const liveOf=async(fake:Fake,conversation:string)=>{ const stored=await sessionOf(conversation); return [...fake.settings.chat.live.values()].find(chat=>chat.stored===stored) as {profile:string,stored:string}|undefined; };
// A message with a `DELAY` line holds its Turn until the test lets it go (tests/fake-hermes-socket.mjs), so its Agent is
// seen at work; once the Turn is held, it is let go.
const held='\nDELAY 60';
const letGo=async(fake:Fake)=>{
 await expect.poll(()=>fake.settings.chat.held.size,{timeout:20000}).toBeGreaterThan(0);
 for(const live of [...fake.settings.chat.held.keys()]) fake.settings.chat.release(live);
};
// The details beside the chat read their Agent's usage from the Engine on their own (#3996): held until the test lets it
// go, so that read outlasts every placeholder's hold, as a slow Engine's does (#4011).
const holdUsage=async(page:Page)=>{
 let release!:()=>void; const usageHeld=new Promise<void>(resolve=>{ release=resolve; });
 await page.route(url=>url.pathname==='/api/settings-parts'&&url.searchParams.get('part')==='agentUsage',async route=>{ await usageHeld; await route.continue().catch(()=>{}); });
 return release;
};
const letAllGo=(fake:Fake)=>{ for(const live of [...fake.settings.chat.held.keys()]) fake.settings.chat.release(live); };

test('The Owner starts a private conversation from the board and from Home, and the reply arrives without a reload',async({page})=>{
 test.setTimeout(120000);
 const fake=await laneHermes();
 // The message's Turn is held until its Agent is seen thinking, on the Conversation's own session (#883, #1511).
 let agents={};
 const responses:Promise<string>[]=[];
 const placeholders=await watchPlaceholders(page);
 const letUsageGo=await holdUsage(page);
 await wholePages(page,url=>url.pathname.startsWith('/c/pq-learning/conversations/'));
 try {
  await ownerSignIn(page); agents=await attachAgents(fake);
  const {Nour,Mona}=agents as Record<string,{profile:string}>;
  // Only finished requests: a still-open stream (the dev server's or a prefetch) has no complete body to read.
  const record=(request:Request)=>{responses.push(request.response().then(response=>response?response.text():'').catch(()=>''));};
  page.on('requestfinished',record);
  await page.goto('/c/pq-learning/work/kanban');
  await showPanel(page);
  // Starting a Conversation with an Agent from the sidebar: the pen on its tile leads to its empty Conversation (#2080).
  await page.locator('.sidebar').getByRole('link',{name:'New private conversation with Nour'}).click();
  await expect(page).toHaveURL(/\/c\/pq-learning\/chat\/[0-9a-f-]{36}$/);
  await expect(page.locator('.chat .empty-chat h2')).toHaveText('Nour');
  const text=`Plan the launch week Launch plan ${Date.now()}`;
  await page.getByLabel('Message',{exact:true}).fill(`${text}${held}`);
  await page.evaluate(()=>{(window as unknown as {stayed:boolean}).stayed=true;});
  // The chat just started holds only the message sent, drawn at once: its first read, held here until the message is
  // drawn, shows no placeholder before it lands (#1072).
  const reads=(url:URL)=>url.pathname==='/api/conversations'&&url.searchParams.get('intent')==='read';
  let drawn!:()=>void; const sentDrawn=new Promise<void>(resolve=>{ drawn=resolve; });
  const lateRead=async(route:Route)=>{ await sentDrawn; await route.continue().catch(()=>{}); };
  await page.route(reads,lateRead);
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page).toHaveURL(/\/c\/pq-learning\/conversations\/[0-9a-f-]{36}$/);
  const conversation=page.url().split('/').pop()!;
  await expect(page.locator('.msg[data-author=person]')).toHaveText(new RegExp(text));
  drawn();
  await page.unroute(reads,lateRead);
  // While the Turn runs its Agent's tile thinks; when it ends the face is done for a moment, then idle, its dot too
  // (#184, #697).
  const face=page.locator('.sidebar .agent-tile').filter({hasText:'Nour'}).locator('.fw');
  await expect(face.locator('.face')).toHaveAttribute('data-state','thinking');
  await expect(face.locator('.dot')).toHaveClass('dot dot--thinking');
  await letGo(fake);
  await expect(face.locator('.face')).toHaveAttribute('data-state','done');
  await expect(face.locator('.face')).toHaveAttribute('data-state','idle');
  await expect(face.locator('.dot')).toHaveClass('dot dot--idle');
  await expect(page.locator('.msg[data-author=person]')).toHaveText(new RegExp(text));
  await expect(page.locator('.msg[data-author=agent]')).toContainText(`Reply to: ${text}`);
  expect(await page.evaluate(()=>(window as unknown as {stayed?:boolean}).stayed)).toBe(true);
  // The message is a Turn on Nour's own profile, on the Conversation's own session, and no Run (#1511).
  expect(fake.settings.chat.prompts).toEqual([`${text}${held}`]);
  expect((await liveOf(fake,conversation))?.profile,'the Turn is on the Conversation\'s own session, on Nour\'s profile').toBe(Nour.profile);
  expect(fake.settings.runs).toHaveLength(0);
  // A chat that arrives whole shows no placeholder (#172): opened, or reached from the sidebar. Opened again, its
  // messages are this browser's last read, drawn once the page's code runs (#875): until then the server's placeholder
  // waits unseen however late that code arrives (#1072), here held until the page has drawn two frames without it.
  let served!:()=>void; const codeLet=new Promise<void>(resolve=>{ served=resolve; });
  let heldChunks=0;
  const late=async(route:Route)=>{ heldChunks++; await codeLet; await route.continue().catch(()=>{}); };
  // Only its scripts: Turbopack writes the page's stylesheets beside them (#2886), and a held stylesheet would hold
  // every frame.
  const code=/\/_next\/static\/(chunks|device)\/[^?]*\.js(\?|$)/;
  await page.route(code,late);
  await page.reload({waitUntil:'commit'});
  await expect.poll(()=>heldChunks,{message:'the page\'s code is held'}).toBeGreaterThan(0);
  await framesDrawn(page);
  served();
  await expect(page.locator('.msg[data-author=agent]')).toContainText(`Reply to: ${text}`);
  await page.unroute(code,late);
  await page.locator('.shell-rail [data-place="work"]').click();
  // On a computer the Plan board's page draws the Work page's head row, its tabs first, inside its frame (#3704).
  await page.frameLocator('iframe[name="gw-plan"]').getByRole('navigation',{name:'Work'}).getByRole('link',{name:'Kanban'}).click();
  await expect(page.locator('.board')).toBeVisible();
  await page.locator(`#sb-recent a[href="/c/pq-learning/conversations/${conversation}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/conversations/${conversation}$`));
  await expect(page.locator('.msg[data-author=agent]')).toContainText(`Reply to: ${text}`);

  await page.goto('/c/pq-learning/home');
  // Connect apps is an item of the rail's More (#3701).
  await openMore(page);
  await expect(page.locator('#btn-apps')).toHaveAttribute('aria-haspopup','dialog');
  await expect(page.locator('#btn-apps'),'Connect apps opens its sheet (#201)').not.toHaveAttribute('aria-disabled');
  await page.keyboard.press('Escape');
  // New chat opens the main Agent (Mona is this company's default).
  await page.locator('.sidebar').getByRole('link',{name:'New chat',exact:true}).click();
  await expect(page.locator('.chat .empty-chat h2')).toContainText('Mona');
  await page.getByLabel('Message',{exact:true}).fill('From Home');
  await page.getByLabel('Message',{exact:true}).press('Enter');
  await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]{36}$/);
  await expect(page.locator('.msg[data-author=person]')).toContainText('From Home');
  await expect(page.locator('.msg[data-author=agent]')).toContainText('Reply to: From Home');
  expect(fake.settings.chat.prompts.at(-1)).toBe('From Home');
  expect((await liveOf(fake,page.url().split('/').pop()!))?.profile).toBe(Mona.profile);
  await expect.poll(placeholders.waiting).toBe(0);
  expect(placeholders.seen()).toEqual([]);
  // The usage beside the chat was still being read (#4011); it lands before the responses are read for the key.
  const usage=page.locator('#details .agent-use');
  await expect(usage).toHaveAttribute('aria-busy','true');
  letUsageGo();
  await expect(usage).not.toHaveAttribute('aria-busy');
  // The Hermes key never reaches the browser: no response while sending carries it.
  page.off('requestfinished',record);
  const bodies=await Promise.all(responses);
  expect(bodies.length).toBeGreaterThan(5);
  expect(bodies.filter(body=>body.includes(fake.settings.key))).toEqual([]);
 } finally { letUsageGo(); await detach(agents); await fake.close(); }
});

// Connect apps, in the rail's More (#3701), opens the apps as a sheet over the page (#201); each way out gives the keyboard
// back to More, which opened it. The account menu's item went with the menu (#3418).
test('Connect apps opens its sheet from the rail\'s More, and its close button, Escape and the backdrop each close it back to More',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await ownerSignIn(page);
 const sheet=page.locator('dialog.apps-sheet');
 const opened=async(open:()=>Promise<void>)=>{ await open(); await expect(sheet).toBeVisible(); await expect(sheet.locator('#apps-q')).toBeFocused(); };
 const closedTo=async(opener:string)=>{ await expect(sheet).toBeHidden(); await expect(page.locator(opener)).toBeFocused(); };
 const fromSidebar=()=>openApps(page);
 await opened(fromSidebar);
 await sheet.locator('#apps-close').click();
 await closedTo('#btn-more');
 await opened(fromSidebar);
 await page.keyboard.press('Escape');
 await closedTo('#btn-more');
 // The backdrop is the window the sheet leaves uncovered, at the inline start.
 await opened(fromSidebar);
 await page.mouse.click(20,450);
 await closedTo('#btn-more');
 await expect(page).toHaveURL(/\/c\/pq-learning\/home$/);
});

test('isolation: another company and a Member below Administrator get not found, while an Administrator reads and writes in another person\'s Conversation',async({page,browser})=>{
 test.setTimeout(120000);
 const fake=await laneHermes(); let agents={};
 try {
  await ownerSignIn(page); agents=await attachAgents(fake);
  const conversation=randomUUID();
  expect((await send(page,{conversation,message:'Private plan',sendKey:randomUUID()})).status()).toBe(200);
  const messages=`intent=read&offset=0&limit=50`;
  expect((await page.request.get(`/api/conversations?company=${company}&conversation=${conversation}&${messages}`)).status(),'its own person reads its messages').toBe(200);
  expect((await page.request.get(`/api/conversations?company=${other}&conversation=${conversation}&${messages}`)).status()).toBe(404);
  await opensNotFound(page,`/c/pq-consultations/conversations/${conversation}`);
  expect((await send(page,{company:other,conversation,message:'Elsewhere',sendKey:randomUUID()})).status()).toBe(404);
  await query(`update public.members set role='owner' where company_id='${company}' and person_id='${manager}'`);
  const context=await browser.newContext(); const owner=await context.newPage();
  try {
   await signIn(owner,'manager@example.com','/c/pq-learning/home');
   expect((await owner.request.get(`/api/conversations?company=${company}&conversation=${conversation}&${messages}`)).status(),'an Administrator reads another Member\'s Conversation (#3902)').toBe(200);
   expect((await owner.goto(`/c/pq-learning/conversations/${conversation}`))!.status()).toBe(200);
   const sent=await send(owner,{conversation,message:'Hello',sendKey:randomUUID()});
   expect(sent.status()).toBe(200);
   expect((await sent.json()).run).toBeTruthy();
  } finally { await context.close(); await query(`update public.members set role='manager' where company_id='${company}' and person_id='${manager}'`); }
  // Both the Conversation's own person and its Administrator wrote Turns on the Engine (#1511, #3903).
  expect(fake.settings.chat.prompts).toEqual(['Private plan','Hello']);
  expect(fake.settings.runs).toHaveLength(0);
 } finally { await detach(agents); await fake.close(); }
});

// #287: a Contributor talks to the company's agent, whose Connection the company's Owner attached.
test('A Contributor starts a conversation and gets the reply; nobody else reads it',async({page,browser})=>{
 test.setTimeout(120000);
 const fake=await laneHermes(); let agents={};
 const contributor='20000000-0000-0000-0000-000000000005';
 await query(`update public.members set role='contributor' where company_id='${company}' and person_id='${contributor}'`);
 try {
  await ownerSignIn(page); agents=await attachAgents(fake);
  const {Mona}=agents as Record<string,{profile:string}>;
  const context=await browser.newContext(); const member=await context.newPage();
  try {
   await signIn(member,'multi@example.com','/c/pq-learning/home');
   await member.locator('.sidebar').getByRole('link',{name:'New chat',exact:true}).click();
   await expect(member.locator('.chat .empty-chat h2')).toContainText('Mona');
   const text=`Draft the course teaser ${Date.now()}`;
   await member.getByLabel('Message',{exact:true}).fill(text);
   await member.getByRole('button',{name:'Send',exact:true}).click();
   await expect(member).toHaveURL(/\/c\/pq-learning\/conversations\/[0-9a-f-]{36}$/);
   const conversation=member.url().split('/').pop()!;
   await expect(member.locator('.msg[data-author=person]')).toContainText(text);
   await expect(member.locator('.msg[data-author=agent]:not([data-live])').filter({hasText:`Reply to: ${text}`})).toBeVisible();
   await expect(member.getByLabel('Message',{exact:true})).toBeVisible();
   // A Turn on Mona's profile, on the Conversation's own session (#1511).
   expect(fake.settings.chat.prompts).toEqual([text]);
   expect((await liveOf(fake,conversation))?.profile).toBe(Mona.profile);
   // The company's Owner (Omar here), an Administrator, reads it (#3902).
   expect((await page.goto(`/c/pq-learning/conversations/${conversation}`))!.status()).toBe(200);
  } finally { await context.close(); }
 } finally { await query(`update public.members set role='contributor' where company_id='${company}' and person_id='${contributor}'`); await detach(agents); await fake.close(); }
});

test('A Viewer has no composer and the server refuses their message',async({page,browser})=>{
 test.setTimeout(120000);
 const fake=await laneHermes(); let agents={};
 try {
  await ownerSignIn(page); agents=await attachAgents(fake);
  const context=await browser.newContext(); const viewer=await context.newPage();
  try {
   await signIn(viewer,'viewer@example.com','/c/pq-learning/home');
   // No New chat is offered them (#4185); its address still opens, and says why there is no box.
   await expect(viewer.locator('.sidebar').getByRole('heading',{name:'Chats',exact:true})).toBeVisible();
   await expect(viewer.locator('.sidebar').getByRole('link',{name:'New chat',exact:true})).toHaveCount(0);
   await viewer.goto('/c/pq-learning/chat');
   const chat=viewer.locator('.chat');
   await expect(chat.locator('.ro-line')).toHaveText('Your account is view-only.');
   await expect(chat.getByLabel('Message',{exact:true})).toHaveCount(0);
   await expect(chat.getByRole('button',{name:'Send',exact:true})).toHaveCount(0);
   const refused=await send(viewer,{conversation:randomUUID(),message:'Hello',sendKey:randomUUID()});
   expect(refused.status()).toBe(403); expect((await refused.json()).error).toBe('conversationNotAllowed');
  } finally { await context.close(); }
  expect(fake.settings.chat.prompts).toHaveLength(0);
  expect(fake.settings.runs).toHaveLength(0);
 } finally { await detach(agents); await fake.close(); }
});

// Omar's Conversation with Ads, six turns long, on its Engine session (#883), whose read the fake Engine holds (#172).
const omar='20000000-0000-0000-0000-000000000001';
// Found and measured in one task of the page's: the page's own placeholder takes the loading one's place in between, and a
// box asked of the one just replaced is none (#4182, tests/box-of.ts).
const where=async(page:Page,selector:string)=>{ const box=await boxOf(page,selector); return {x:Math.round(box.x),y:Math.round(box.y),width:Math.round(box.width),height:Math.round(box.height)}; };

test('a Conversation whose messages are slow shows the placeholder in its transcript, under its title and over its composer, then its messages at the newest',async({page})=>{
 const fake=await laneHermes();
 const placeholders=await watchPlaceholders(page);
 const letUsageGo=await holdUsage(page);
 const [agent,conversation]=[randomUUID(),randomUUID()]; const profile=`ag-${agent.replaceAll('-','')}`; const session=`gtmworks-${conversation}`;
 const path=`/c/pq-learning/conversations/${conversation}`;
 const start=Math.floor(Date.now()/1000)-3600;
 await companyProfile();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.sessions.set(session,{profile,messages:Array.from({length:6},(_,at)=>[
  {role:'user',content:`Turn ${at+1}\n${'About the launch week. '.repeat(30)}`,timestamp:start+at*120},
  {role:'assistant',content:`Turn ${at+1}\n${'About the launch week. '.repeat(30)}`,finish_reason:'stop',timestamp:start+at*120+60}]).flat()});
 await query(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${agent}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,profile) values ('${agent}','${company}','${randomUUID()}','Ads','${profile}');
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads','${session}');
 end $$;`);
 try {
  await ownerSignIn(page);
  const link=page.locator(`#sb-recent a[href="${path}"]`);
  await expect(link).toBeVisible({timeout:15000});
  fake.settings.sessionDelay=3000;
  await link.click();
  const placeholder=page.locator('.chat .transcript[aria-busy="true"]');
  await expect(placeholder).toBeVisible();
  await expect(placeholder).toHaveText('Loading the chat');
  await expect(placeholder.locator('.sk-msg')).toHaveCount(3);
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await expect(page.locator('.sidebar')).toBeVisible();
  await expect(page.locator('.chat .head-pill__title')).toHaveText(/^Turn 1\b/);
  await expect(page.locator('.chat .composer-area').getByLabel('Message',{exact:true})).toBeVisible();
  const frame=[await where(page,'.chat .transcript'),await where(page,'.chat .composer-area')];
  const messages=page.locator('.chat .msg');
  await expect(messages).toHaveCount(12,{timeout:15000});
  await expect(placeholder).toHaveCount(0);
  expect([await where(page,'.chat .transcript'),await where(page,'.chat .composer-area')],'the transcript and the composer keep their places').toEqual(frame);
  const transcript=page.locator('.chat .transcript');
  expect(await transcript.evaluate(box=>box.scrollHeight>box.clientHeight),'the messages are taller than the transcript').toBe(true);
  await expect.poll(()=>transcript.evaluate(box=>box.scrollHeight-box.scrollTop-box.clientHeight)).toBeLessThan(2);
  await expect(messages.last()).toBeInViewport();
  expect(placeholders.seen()).toEqual(['Loading the chat']);
  // Beside the chat, the usage still being read is its own section's to say (#4011).
  await expect(page.locator('#details .agent-use')).toHaveAttribute('aria-busy','true');
 } finally {
  letUsageGo();
  // The page leaves first: open while its Agent and Conversation are deleted, the sidebar's poll would redraw it onto a
  // Conversation that is gone (#2886).
  await page.goto('about:blank').catch(()=>{});
  fake.settings.sessionDelay=0; await fake.close();
  await query(`do $$ begin delete from public.conversations where id='${conversation}'; delete from public.hermes_agents where id='${agent}'; end $$;`);
 }
});

// An Agent's face is alive (#133, #697): a pressed tile's face hops on the page it opens, a hovered tile and the chat
// head lift their face, and while the Turn is held the chat head's face and the details' face think, then are done (#1511).
test('An Agent face hops when its tile is pressed, lifts on hover, and shows its Turn thinking and then done',async({page})=>{
 test.setTimeout(120000);
 const fake=await laneHermes();
 let agents={};
 try {
  await ownerSignIn(page); agents=await attachAgents(fake);
  // From a page that each door opens in the document it is in, so that a press is watched from one page to the next.
  await page.goto('/c/pq-learning/conversations');
  await showPanel(page);
  const tile=page.locator('.sidebar .agent-tile').filter({hasText:'Nour'});
  const tileFace=tile.locator('.face');
  // The Team chat a hovered tile leads to is prepared before the press, as navigation.spec.ts opens its pages. The hop carries
  // to that page however long it takes to draw (#529), so a busy runner changes nothing here.
  await tile.hover(); await idle(page);
  // Each hop as it starts, with where its face is; a face that hops twice for one press is counted. A batch of records
  // can hold several changes of one face (a greeting the hop then replaces, #700): each record's new value is the next
  // record's old value for that face, and the face's own value after its last.
  await page.evaluate(()=>{ const hops:string[]=[]; (window as unknown as {hops:string[]}).hops=hops;
   const seen=new Map<Element,number>(); (window as unknown as {twice:()=>number}).twice=()=>[...seen.values()].filter(count=>count>1).length;
   new MutationObserver(records=>{ for(const [index,record] of records.entries()) { const face=record.target as HTMLElement;
    const next=records.slice(index+1).find(later=>later.target===face), value=next?next.oldValue:face.getAttribute('data-moment');
    if(value!=='press'||record.oldValue==='press') continue;
    seen.set(face,(seen.get(face)??0)+1);
    hops.push(face.closest('.agent-tile')?'tile':face.closest('.empty-chat')?'chat':face.closest('.head-pill')?'pill':face.closest('#details')?'details':'other'); } })
    .observe(document.body,{subtree:true,attributes:true,attributeFilter:['data-moment'],attributeOldValue:true}); });
  await tile.click();
  await expect(page).toHaveURL(/\/c\/pq-learning\/team\/[0-9a-f-]{36}$/);
  // The tile's face hops as the press opens the Agent's Team chat (#2080), once, and the same Agent's 72px face in the details
  // panel that page opens beside the chat (#4171) hops once too, as DESIGN.md says of a pressed face; each hop is over after
  // 620ms. The Team chat head draws the Agent's face at 18px, the approved prototype's size (#3796), and a face under 24px
  // moves nothing (ADR 0027), so it is drawn still and takes no hop (#3834). A live copy drawn on the opened page hopping once
  // too is tests/components/face-life.test.tsx's "a pressed link carries its hop to the page it opens however long that takes".
  const hops=()=>page.evaluate(()=>(window as unknown as {hops:string[]}).hops);
  await expect(page.locator('.chat .head-pill .face')).toHaveClass(/\bface--still\b/);
  await expect.poll(hops).toEqual(['tile','details']);
  await expect(page.locator('.face[data-moment]')).toHaveCount(0);
  expect(await hops()).toEqual(['tile','details']);
  expect(await page.evaluate(()=>(window as unknown as {twice:()=>number}).twice())).toBe(0);
  // The pen on its face then opens a new private Conversation with it, which the rest of the test works in.
  await page.locator('.sidebar').getByRole('link',{name:'New private conversation with Nour'}).click();
  await expect(page).toHaveURL(/\/c\/pq-learning\/chat\/[0-9a-f-]{36}$/);
  // Hovering a tile lifts its face 2px, after its 180ms transition.
  expect(await tileFace.evaluate(element=>getComputedStyle(element).transition)).toContain('transform 0.18s cubic-bezier(0.16, 1, 0.3, 1)');
  await page.locator('.sidebar .agent-tile').filter({hasText:'Mona'}).hover();
  await expect.poll(()=>page.locator('.sidebar .agent-tile').filter({hasText:'Mona'}).locator('.face').evaluate(element=>getComputedStyle(element).transform)).toBe('matrix(1, 0, 0, 1, 0, -2)');
  // The Turn held: the chat head's face and the details' face think, their light swirling.
  const text=`Alive ${Date.now()}`;
  await page.getByLabel('Message',{exact:true}).fill(`${text}${held}`);
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page).toHaveURL(/\/c\/pq-learning\/conversations\/[0-9a-f-]{36}$/);
  const pill=page.locator('.chat .head-pill');
  await expect(pill.locator('.face')).toHaveAttribute('data-state','thinking');
  await pill.hover();
  await expect.poll(()=>pill.locator('.face').evaluate(element=>getComputedStyle(element).transform)).toBe('matrix(1, 0, 0, 1, 0, -1)');
  if(await pill.getAttribute('aria-expanded')!=='true') await pill.click();
  const face=page.locator('#details .fw--lg .face');
  await expect(face).toHaveAttribute('data-state','thinking');
  await expect(page.locator('#details .fw--lg > .dot')).toHaveClass(/\bdot--thinking\b/);
  expect(await face.locator('.f-swirl').evaluate(element=>{ const style=getComputedStyle(element); return [style.animationName,style.animationDuration,style.animationIterationCount].join(' '); })).toBe('gw-face-swirl 3.4s infinite');
  await expect.poll(()=>page.locator('#details .dp-id__state').textContent()).toBeTruthy();
  // The Turn ends: the face is done for 1600ms, its eyes smiling and a hop. The page writes both down as they happen, as the
  // hop is over in 620ms and a busy machine asks later than that. That it is never longer is held on a clock of its own
  // (tests/components/agent-face.test.tsx, "done lasts its 1600ms from the frame that shows it"): here a late frame is the
  // machine's (#4182).
  await page.evaluate(()=>{ const done={at:0,over:0,hopped:false}; (window as unknown as {done:typeof done}).done=done; const face=document.querySelector<HTMLElement>('#details .fw--lg .face')!;
   new MutationObserver(()=>{ const shown=face.dataset.state==='done';
    if(shown&&!done.at) done.at=performance.now();
    if(face.dataset.moment==='done') done.hopped=true;
    if(!shown&&done.at&&!done.over) done.over=performance.now(); }).observe(face,{attributes:true,attributeFilter:['data-state','data-moment']}); });
  await letGo(fake);
  const done=()=>page.evaluate(()=>(window as unknown as {done:{at:number,over:number,hopped:boolean}}).done);
  await expect.poll(async()=>(await done()).over,{message:'the face was done, and is over',timeout:20000}).toBeGreaterThan(0);
  const {at,over,hopped}=await done();
  expect(hopped,'it hopped').toBe(true);
  expect(over-at).toBeGreaterThanOrEqual(1550);
  await expect(face).not.toHaveAttribute('data-state','done');
  await expect(page.locator('.msg[data-author=agent]')).toContainText(`Reply to: ${text}`);
 } finally { letAllGo(fake); await detach(agents as Record<string,{id:string,connection:string}>); await fake.close(); }
});

test('With reduced motion an Agent at work still shows its state and its end, and no face moves',async({page})=>{
 test.setTimeout(120000);
 const fake=await laneHermes();
 let agents={};
 try {
  await page.emulateMedia({reducedMotion:'reduce'});
  await ownerSignIn(page); agents=await attachAgents(fake);
  await page.goto('/c/pq-learning/work/kanban');
  await showPanel(page);
  const tile=page.locator('.sidebar .agent-tile').filter({hasText:'Nour'});
  await page.locator('.sidebar').getByRole('link',{name:'New private conversation with Nour'}).click();
  await expect(page).toHaveURL(/\/c\/pq-learning\/chat\/[0-9a-f-]{36}$/);
  await tile.hover();
  expect(await tile.locator('.face').evaluate(element=>getComputedStyle(element).transform)).toBe('none');
  await page.getByLabel('Message',{exact:true}).fill(`Still ${Date.now()}${held}`);
  await page.getByRole('button',{name:'Send',exact:true}).click();
  const pill=page.locator('.chat .head-pill');
  await expect(pill.locator('.face')).toHaveAttribute('data-state','thinking');
  if(await pill.getAttribute('aria-expanded')!=='true') await pill.click();
  const face=page.locator('#details .fw--lg .face');
  await expect(face).toHaveAttribute('data-state','thinking');
  // Nothing of any face moves: no animation runs on it, and the dot sends no ring.
  const still=await page.evaluate(()=>[...document.querySelectorAll('.face')].every(face=>face.getAnimations({subtree:true}).every(animation=>animation.playState!=='running'))
   &&[...document.querySelectorAll('.face *')].every(element=>getComputedStyle(element).animationName==='none'));
  expect(still).toBe(true);
  await letGo(fake);
  await expect(face).toHaveAttribute('data-state','done',{timeout:20000});
 } finally { letAllGo(fake); await detach(agents as Record<string,{id:string,connection:string}>); await fake.close(); }
});
