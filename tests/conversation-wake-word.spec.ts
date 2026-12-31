import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import type { WebSocketRoute } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { holdsPage } from './held-page';
import { signIn } from './sign-in';
import { engineName } from './ui-words.mjs';

// #1506: the wake word. The ear in a Conversation's head is off whenever the page opens; on, the page's
// microphone is fed to the Engine's own listener through gtmworks's wake socket, the status says it listens, and when the
// Engine hears the phrase the live voice conversation starts. The microphone is a tone the test turns up; the fake
// Engine's listener is the pinned Engine's wake.* methods, and the test makes it hear the phrase. Nothing waits a fixed
// time: every step waits on what the page or the fake Engine shows.
test.use({permissions:['microphone'],launchOptions:{args:['--autoplay-policy=no-user-gesture-required']}});
const query=(sql:string)=>laneRunAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await giveSharedSpace(fake,company);
 await query(`update public.people set language='en' where id in ('${omar}','${manager}')`);
 await query(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });
test.beforeEach(()=>{ Object.assign(fake.settings.wake,{available:true,phrase:'hey hermes',owner:null,paused:false,fed:[],starts:0,stops:0}); });

// The microphone: a tone through the browser's own audio, silent until the test talks; or a browser that refuses it.
const stubs=(refuse:boolean)=>{
 type Voice={talk:()=>void,unplug:()=>void,opened:number};
 const voice:Voice={talk:()=>{},unplug:()=>{},opened:0};
 (window as unknown as {voice:Voice}).voice=voice;
 navigator.mediaDevices.getUserMedia=async()=>{
  if(refuse) throw new DOMException('Permission denied','NotAllowedError');
  const context=new AudioContext(); await context.resume();
  const tone=context.createOscillator(); const gain=context.createGain(); gain.gain.value=0;
  const out=context.createMediaStreamDestination(); tone.connect(gain).connect(out); tone.start();
  voice.talk=()=>{ gain.gain.value=0.6; }; voice.opened+=1;
  voice.unplug=()=>{ for(const track of out.stream.getAudioTracks()) { track.stop(); track.dispatchEvent(new Event('ended')); } };
  return out.stream;
 };
 // The live voice conversation's sounds, which this spec never plays to the end.
 (window as unknown as {Audio:unknown}).Audio=class extends EventTarget { play() { return Promise.resolve(); } pause() {} removeAttribute() {} };
};
const talk=(page:Page)=>page.evaluate(()=>(window as unknown as {voice:{talk:()=>void}}).voice.talk());
const fed=()=>fake.settings.wake.fed.reduce((sum,bytes)=>sum+bytes,0);

const openConversation=async(page:Page,{as='omar',person=omar,refuse=false}:{as?:string,person?:string,refuse?:boolean}={})=>{
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${person}','${lead}','Lead','${session}')`);
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Plan the week',timestamp:1},{role:'assistant',content:'Here is the week.',finish_reason:'stop',timestamp:2}]});
 await page.addInitScript(stubs,refuse);
 await signIn(page,`${as}@example.com`,`/c/pq-learning/conversations/${conversation}`);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Here is the week\./,{timeout:20000});
 return {conversation};
};
const ear=(page:Page)=>page.getByRole('button',{name:/wake word/i});
// Everything a person can read or hear on the page (as tests/engine-name.spec.ts reads it): the Engine's name is never in it.
const readable=(page:Page)=>page.evaluate(()=>[document.title,document.body.innerText,
 ...[...document.querySelectorAll('[aria-label],[placeholder],[title],[alt]')].flatMap(element=>['aria-label','placeholder','title','alt'].map(name=>element.getAttribute(name)||''))].join('\n'));
const earStatus=(page:Page)=>page.locator('.ear-pill');
const panel=(page:Page)=>page.getByRole('region',{name:'Live voice conversation with Lead'});

test('with the ear on and the page open, saying the phrase starts the voice conversation, and the status says it listens',async({page})=>{
 test.setTimeout(120000);
 // What passes on the page's wake socket, in order: the page's frames, and what the server says.
 const passed:string[]=[];
 await page.routeWebSocket(/\/api\/wake\/ws/,socket=>{
  const server=socket.connectToServer();
  socket.onMessage(message=>{ if(typeof message!=='string') passed.push('pcm'); server.send(message); });
  server.onMessage(message=>{ if(typeof message==='string') passed.push(Object.keys(JSON.parse(message))[0]??''); socket.send(message); });
 });
 await openConversation(page);
 // Off whenever the page opens: nothing listens and nothing reaches the Engine.
 await expect(ear(page)).toHaveAccessibleName('Listen for the wake word');
 await expect(ear(page)).toHaveAttribute('aria-pressed','false');
 await expect(earStatus(page)).toHaveCount(0);
 await expect.poll(()=>holdsPage(page)).toBe(false);
 expect(fake.settings.wake.starts).toBe(0);

 await ear(page).click();
 await expect(earStatus(page)).toHaveText('Listening for the wake word',{timeout:20000});
 await expect(ear(page)).toHaveAttribute('aria-pressed','true');
 await expect(ear(page)).toHaveAccessibleName('Stop listening for the wake word');
 expect(await holdsPage(page),'a page whose ear is on does not load itself (#5814)').toBe(true);
 expect(fake.settings.wake.starts).toBe(1);
 // The Engine's phrase, its bundled "hey hermes", names the Engine, which no page shows (#286): the ear says "the wake word".
 expect(await readable(page)).not.toMatch(engineName);
 // What the microphone hears reaches the Engine's listener.
 await talk(page);
 await expect.poll(fed,{timeout:20000}).toBeGreaterThan(0);

 // The Engine hears the phrase: the live voice conversation starts, saying what started it.
 expect(fake.settings.wake.hear()).toBe(true);
 await expect(panel(page)).toBeVisible({timeout:20000});
 await expect(panel(page).getByText('Heard the wake word')).toBeVisible();
 expect(await readable(page)).not.toMatch(engineName);
 await expect(panel(page).getByText('Listening',{exact:true})).toBeVisible({timeout:20000});
 // The ear makes way while the conversation runs.
 await expect(ear(page)).toHaveCount(0);
 const during=fed();
 const live=passed.length;

 // The conversation ends: the ear listens again, and what the microphone hears reaches the Engine again.
 await panel(page).getByRole('button',{name:'End',exact:true}).click();
 await expect(earStatus(page)).toHaveText('Listening for the wake word',{timeout:20000});
 await expect.poll(()=>fake.settings.wake.paused).toBe(false);
 await expect.poll(fed,{timeout:20000}).toBeGreaterThan(during);
 // The microphone's tone stayed up the whole time, yet from the live conversation's start until the Engine listened
 // again the page sent nothing.
 const again=passed.indexOf('listening',live);
 expect(again).toBeGreaterThan(-1);
 expect(passed.slice(live,again)).not.toContain('pcm');

 // Pressed again, it is off: the Engine's listener is let go.
 await ear(page).click();
 await expect(ear(page)).toHaveAttribute('aria-pressed','false');
 await expect(earStatus(page)).toHaveCount(0);
 await expect.poll(()=>fake.settings.wake.owner).toBeNull();
});

test('a phrase that does not name the Engine is shown as the Engine says it',async({page})=>{
 fake.settings.wake.phrase='hey lead';
 await openConversation(page);
 await ear(page).click();
 await expect(earStatus(page)).toHaveText('Listening for “hey lead”',{timeout:20000});
 await expect(ear(page)).toHaveAccessibleName('Wake word: Stop listening for “hey lead”');
 expect(fake.settings.wake.hear()).toBe(true);
 await expect(panel(page).getByText('Heard “hey lead”')).toBeVisible({timeout:20000});
 await panel(page).getByRole('button',{name:'End',exact:true}).click();
 await expect(earStatus(page)).toHaveText('Listening for “hey lead”',{timeout:20000});
 await ear(page).click();
 await expect.poll(()=>fake.settings.wake.owner).toBeNull();
});

test('the phrase heard in what was sent before the box began dictating starts nothing, and the ear listens again',async({page})=>{
 test.setTimeout(120000);
 await openConversation(page);
 await ear(page).click();
 await expect(earStatus(page)).toHaveText('Listening for the wake word',{timeout:20000});
 await page.getByRole('button',{name:/^Voice dictation/}).click();
 await expect(page.locator('.composer.is-rec')).toBeVisible();
 await expect(earStatus(page)).toHaveText('Paused while you dictate');
 // The Engine hears the phrase late, in audio sent before the dictation began.
 expect(fake.settings.wake.hear()).toBe(true);
 await expect.poll(()=>fake.settings.wake.paused,{timeout:20000}).toBe(false);
 await expect(page.locator('.composer.is-rec')).toBeVisible();
 await expect(panel(page)).toHaveCount(0);
 await expect(earStatus(page)).toHaveText('Paused while you dictate');
 await page.keyboard.press('Escape');
 await expect(page.locator('.composer.is-rec')).toHaveCount(0);
 await expect(earStatus(page)).toHaveText('Listening for the wake word');
});

test('a wake socket closed because the session\'s token ran out is opened again once a read refreshed it, and the ear stays on',async({page})=>{
 test.setTimeout(120000);
 // The page's sockets pass through; the test closes one as the server does when the access token runs out (4401).
 const sockets:{page:WebSocketRoute,server:ReturnType<WebSocketRoute['connectToServer']>}[]=[];
 await page.routeWebSocket(/\/api\/wake\/ws/,socket=>{ const server=socket.connectToServer(); sockets.push({page:socket,server}); });
 await openConversation(page);
 await ear(page).click();
 await expect(earStatus(page)).toHaveText('Listening for the wake word',{timeout:20000});
 expect(sockets).toHaveLength(1);

 const refreshed=page.waitForRequest(request=>request.url().includes('/api/live-voice?'));
 await sockets[0].server.close();
 await sockets[0].page.close({code:4401,reason:'signed out'});
 await refreshed;
 await expect.poll(()=>sockets.length,{timeout:20000}).toBe(2);
 await expect.poll(()=>fake.settings.wake.starts,{timeout:20000}).toBe(2);
 await expect(earStatus(page)).toHaveText('Listening for the wake word');
 await expect(ear(page)).toHaveAttribute('aria-pressed','true');
 // What the microphone hears reaches the Engine through the new socket.
 await talk(page);
 await expect.poll(fed,{timeout:20000}).toBeGreaterThan(0);
 await ear(page).click();
 await expect.poll(()=>fake.settings.wake.owner).toBeNull();
});

test('the ear is each person\'s own, and stops when the page closes',async({page,browser})=>{
 test.setTimeout(120000);
 await openConversation(page);
 await ear(page).click();
 await expect(earStatus(page)).toHaveText('Listening for the wake word',{timeout:20000});

 // Another person turning theirs on is told the Engine's one listener is in use; theirs stays off.
 const other=await (await browser.newContext({permissions:['microphone']})).newPage();
 await openConversation(other,{as:'manager',person:manager});
 await expect(ear(other)).toHaveAttribute('aria-pressed','false');
 await ear(other).click();
 await expect(other.getByText('Someone else is using the wake word. Only one person can at a time.').first()).toBeVisible({timeout:20000});
 await expect(ear(other)).toHaveAttribute('aria-pressed','false');
 await other.context().close();

 // The first page closes: the Engine's listener is let go.
 expect(fake.settings.wake.owner).not.toBeNull();
 await page.close();
 await expect.poll(()=>fake.settings.wake.owner,{timeout:20000}).toBeNull();
});

test('a microphone that goes away turns the ear off with a line that says so, and the Engine is let go',async({page})=>{
 await openConversation(page);
 await ear(page).click();
 await expect(earStatus(page)).toHaveAttribute('data-ear','on',{timeout:20000});
 await page.evaluate(()=>(window as unknown as {voice:{unplug:()=>void}}).voice.unplug());
 await expect(ear(page)).toHaveAttribute('aria-pressed','false');
 await expect(page.getByText('The wake word stopped listening. Turn it on again.').first()).toBeVisible();
 await expect.poll(()=>fake.settings.wake.owner).toBe(null);
});

test('a browser that refuses the microphone gets a line that says so, and the Engine is never asked',async({page})=>{
 await openConversation(page,{refuse:true});
 await ear(page).click();
 await expect(page.getByText('Allow the microphone in the browser, then try again.').first()).toBeVisible({timeout:20000});
 await expect(ear(page)).toHaveAttribute('aria-pressed','false');
 expect(fake.settings.wake.starts).toBe(0);
});

test('an Engine that cannot run the wake word says so',async({page})=>{
 fake.settings.wake.available=false;
 await openConversation(page);
 await ear(page).click();
 await expect(page.getByText('The wake word can’t run on this Company’s Engine yet.').first()).toBeVisible({timeout:20000});
 await expect(ear(page)).toHaveAttribute('aria-pressed','false');
});
