import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { createHash, randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { holdsPage } from './held-page';
import { signIn } from './sign-in';

// #1482: a reply read aloud. Read aloud under a reply asks gtmworks for one part at a time, naming the Conversation, the
// reply and the part; gtmworks reads the reply from the Engine's session and has the Engine's own speech route
// (POST /api/audio/speak on the Agent's profile) speak it. gtmworks supplies no key and keeps no sound. The browser's
// audio element is replaced by one the test ends by hand, so nothing waits a fixed time.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;
const objects=async()=>Number((await laneRowsAsync<{n:number}>(`select count(*)::int as n from storage.objects`))[0].n);

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`update public.people set language='en' where id='${omar}'`);
 await laneRunAsync(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });
test.afterEach(()=>{ fake.settings.speakRefusal=''; });

// The page's sounds: each one's source and state, ended by the test.
const soundsStub=()=>{
 const sounds:{src:string,state:string,end:()=>void}[]=[];
 (window as unknown as {sounds:typeof sounds}).sounds=sounds;
 class Sound extends EventTarget {
  src:string; state='new';
  constructor(src:string) { super(); this.src=src; sounds.push(this); }
  play() { this.state='playing'; return Promise.resolve(); }
  pause() { if(this.state==='playing') this.state='paused'; }
  removeAttribute() {}
  end() { this.state='ended'; this.dispatchEvent(new Event('ended')); }
 }
 (window as unknown as {Audio:unknown}).Audio=Sound;
};
const sounds=(page:Page)=>page.evaluate(()=>(window as unknown as {sounds:{src:string,state:string}[]}).sounds.map(({src,state})=>({src,state})));
const endSound=(page:Page)=>page.evaluate(()=>(window as unknown as {sounds:{state:string,end:()=>void}[]}).sounds.find(sound=>sound.state==='playing')?.end());
const speaks=()=>fake.settings.managementRequests.filter(request=>request.path===`/api/audio/speak?profile=${profile}`);

const reply='Here is the week-2 draft. It leads with the tasting.';
const interim='Let me look at last week first.';
const interimUid='interim-words';
// A message's id as gtmworks gives it (lib/conversation-messages.ts idOf).
const idOf=(uid:string)=>Number.parseInt(createHash('sha1').update(uid).digest('hex').slice(0,10),16);
const openConversation=async(page:Page)=>{
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead','${session}')`);
 // The Agent's interim words in the turn, before its reply: the thread does not show them, and they are never spoken.
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Draft the newsletter',timestamp:1},{role:'assistant',content:interim,message_uid:interimUid,timestamp:2},{role:'assistant',content:reply,finish_reason:'stop',timestamp:3}]});
 await page.addInitScript(soundsStub);
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(new RegExp(reply),{timeout:20000});
 return {conversation};
};

test('a reply is spoken by the Engine\'s speech route, Stop ends it at once, and nothing of it is kept',async({page})=>{
 test.setTimeout(120000);
 const {conversation}=await openConversation(page);
 const before=await objects(); const asked=speaks().length;
 const answer=page.waitForResponse('/api/conversation-speak');
 await page.getByRole('button',{name:'Read aloud'}).click();
 const spoken=await answer;
 expect(spoken.headers()['cache-control']).toBe('no-store');
 // The page named the Conversation, the reply and the part; the Engine was sent the reply's own words, from its session.
 expect(Object.keys(spoken.request().postDataJSON()).sort()).toEqual(['company','conversation','part','reply']);
 expect(spoken.request().postDataJSON().conversation).toBe(conversation);
 expect(speaks().slice(asked).map(request=>request.body)).toEqual([{text:reply}]);
 // It is played as the Engine answered it, and the status shows while it speaks.
 await expect.poll(()=>sounds(page)).toEqual([{src:fake.settings.speakDataUrl,state:'playing'}]);
 await expect(page.locator('.vbar')).toContainText('Reading aloud');
 await expect(page.locator('.turn--agent .read-tag')).toHaveText('Reading aloud');
 expect(await holdsPage(page),'a page that reads aloud does not load itself (#5814)').toBe(true);
 await page.locator('.vbar').getByRole('button',{name:'Stop'}).click();
 await expect.poll(()=>sounds(page)).toEqual([{src:fake.settings.speakDataUrl,state:'paused'}]);
 await expect(page.locator('.vbar')).toHaveCount(0);
 await expect(page.getByText('Stopped reading aloud')).toBeVisible();
 await expect.poll(()=>holdsPage(page)).toBe(false);
 await expect(page.getByRole('button',{name:'Read aloud'})).toBeFocused();
 // Read again, it ends by itself.
 await page.getByRole('button',{name:'Read aloud'}).click();
 await expect.poll(async()=>(await sounds(page)).filter(sound=>sound.state==='playing')).toHaveLength(1);
 await endSound(page);
 await expect(page.locator('.vbar')).toHaveCount(0);
 await expect(page.locator('.turn--agent .read-tag')).toHaveCount(0);
 expect(await objects(),'no sound is stored').toBe(before);
});

test('only the Conversation\'s own person hears its replies',async({page,browser})=>{
 test.setTimeout(120000);
 const {conversation}=await openConversation(page);
 const id=Number(await page.locator('[data-read-aloud]').getAttribute('data-read-aloud'));
 const body={company,conversation,reply:id,part:0};
 expect((await page.request.post('/api/conversation-speak',{data:body})).status()).toBe(200);
 expect((await page.request.post('/api/conversation-speak',{data:{...body,part:1}})).status(),'a part the reply does not have').toBe(404);
 expect((await page.request.post('/api/conversation-speak',{data:{...body,reply:id+1}})).status(),'a reply the session does not hold').toBe(404);
 expect((await page.request.post('/api/conversation-speak',{data:{...body,reply:idOf(interimUid)}})).status(),'the Agent\'s interim words, which the thread does not show').toBe(404);
 // A reply further back than the newest 1,000 messages is found as the thread finds it, page by page.
 const long=randomUUID(); const longSession=`gtmworks-${randomUUID()}`;
 const turns=Array.from({length:530},(_,n)=>[{role:'user',content:`Question ${n}`,message_uid:`q-${n}`,timestamp:10+2*n},{role:'assistant',content:`Answer ${n}.`,message_uid:`a-${n}`,finish_reason:'stop',timestamp:11+2*n}]).flat();
 fake.settings.sessions.set(longSession,{profile,messages:turns});
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${long}','${company}','${omar}','${lead}','Lead','${longSession}')`);
 const oldest=await page.request.post('/api/conversation-speak',{data:{company,conversation:long,reply:idOf('a-0'),part:0}});
 expect(oldest.status(),'the oldest reply of a session past 1,000 messages').toBe(200);
 expect(speaks().at(-1)?.body).toEqual({text:'Answer 0.'});
 for(const [email,status] of [['manager@example.com',404],['viewer@example.com',403]] as const) {
  const context=await browser.newContext(); const other=await context.newPage();
  await signIn(other,email,'/c/pq-learning/home');
  expect((await other.request.post('/api/conversation-speak',{data:body})).status(),email).toBe(status);
  await context.close();
 }
 const outside=await browser.newContext();
 expect((await outside.request.post(new URL('/api/conversation-speak',page.url()).toString(),{data:body})).status(),'signed out').toBe(401);
 await outside.close();
});

test('with no voice engine, Read aloud says who sets it up and where',async({page})=>{
 test.setTimeout(120000);
 await openConversation(page);
 // What the shipped image answers with no speech package installed.
 fake.settings.speakRefusal='TTS chunk 1 failed (edge): No TTS provider available.';
 await page.getByRole('button',{name:'Read aloud'}).click();
 const note=page.locator('[data-read-aloud-note]');
 await expect(note).toContainText('Reading aloud isn’t set up yet.');
 // Omar is the Company's Administrator: the line takes him to the Agent's Advanced settings.
 await expect(note.getByRole('link',{name:'Set it up in Settings'})).toHaveAttribute('href',`/c/pq-learning/agents/${lead}/settings?view=advanced`);
 expect(await sounds(page)).toEqual([]);
});

test('with Read replies aloud on, the next reply is spoken when it ends, and none already there',async({page})=>{
 test.setTimeout(180000);
 await openConversation(page);
 await page.locator('.composer .composer__btn[aria-haspopup=menu]').click();
 await page.getByRole('menuitemcheckbox',{name:/Read replies aloud/}).click();
 await expect(page.getByText('Replies are read aloud as they land',{exact:true})).toBeVisible();
 const asked=speaks().length;
 const box=page.getByLabel('Message',{exact:true});
 await box.fill('Add the two new shops'); await box.press('Enter');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Add the two new shops/,{timeout:30000});
 await expect.poll(()=>speaks().slice(asked).map(request=>request.body.text)).toEqual(['Reply to: Add the two new shops']);
 await expect.poll(async()=>(await sounds(page)).filter(sound=>sound.state==='playing')).toHaveLength(1);
 // A Turn that ends with nothing to say (#4679) says nothing: neither the Engine's marker nor the reply before it again.
 await endSound(page);
 const spoken=speaks().length;
 await box.fill('Thanks\nREPLY NO_REPLY'); await box.press('Enter');
 await expect(page.locator('.msg[data-author=person]').last()).toContainText('Thanks');
 await expect(page.locator('li[data-live]')).toHaveCount(0,{timeout:20000});
 await box.fill('And the map'); await box.press('Enter');
 await expect.poll(()=>speaks().slice(spoken).map(request=>request.body.text),{timeout:30000}).toEqual(['Reply to: And the map']);
 // The switch is kept for Omar after a reload.
 await page.reload();
 await expect(page.getByText('Replies are read aloud as they land',{exact:true})).toBeVisible({timeout:20000});
});
