import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { serverLogOf } from './lane.mjs';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { holdsPage } from './held-page';
import { signIn } from './sign-in';

// #1496: a live voice conversation with an Agent. "Talk with Lead" starts it in the person's own Conversation; the page
// holds the microphone, the Engine's speech-to-text turns each turn into words, the words go as the Conversation's own
// message and the reply is said by the Engine's voice. The microphone is a tone the test turns up and down, and the
// browser's audio element one the test ends by hand, so nothing waits a fixed time: every step waits on what the page,
// the fake Engine or the database shows. Each message is a Turn on the Engine's socket (#1511): a message's `DELAY` line
// holds it until the test lets it go (tests/fake-hermes-socket.mjs).
test.use({permissions:['microphone'],launchOptions:{args:['--autoplay-policy=no-user-gesture-required']}});
const query=(sql:string)=>laneRunAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
// The Company's shared space, whose mode is the Company's own GPT-Live switch.
const space=`cs-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await giveSharedSpace(fake,company);
 await query(`update public.people set language='en',voice_turn_end=null,voice_thinking_sound=null where id='${omar}'`);
 await query(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

// The microphone: a tone through the browser's own audio, silent until the test talks. The page's sounds: each one's
// state, ended by the test.
const stubs=()=>{
 type Voice={talk:()=>void,quiet:()=>void,unplug:()=>void,opened:number};
 const voice:Voice={talk:()=>{},quiet:()=>{},unplug:()=>{},opened:0};
 (window as unknown as {voice:Voice}).voice=voice;
 navigator.mediaDevices.getUserMedia=async()=>{
  const context=new AudioContext(); await context.resume();
  const tone=context.createOscillator(); const gain=context.createGain(); gain.gain.value=0;
  const out=context.createMediaStreamDestination(); tone.connect(gain).connect(out); tone.start();
  voice.talk=()=>{ gain.gain.value=0.6; }; voice.quiet=()=>{ gain.gain.value=0; }; voice.opened+=1;
  // Unplugged, its track ends and says so, as the browser's own does.
  voice.unplug=()=>{ for(const track of out.stream.getAudioTracks()) { track.stop(); track.dispatchEvent(new Event('ended')); } };
  return out.stream;
 };
 const sounds:{state:string,end:()=>void}[]=[];
 (window as unknown as {sounds:typeof sounds}).sounds=sounds;
 class Sound extends EventTarget {
  state='new'; src:string; srcObject:unknown=null; autoplay=false;
  constructor(src='') { super(); this.src=src; sounds.push(this); }
  play() { this.state='playing'; return Promise.resolve(); }
  pause() { if(this.state==='playing') this.state='paused'; }
  removeAttribute() {}
  end() { this.state='ended'; this.dispatchEvent(new Event('ended')); }
 }
 (window as unknown as {Audio:unknown}).Audio=Sound;
 // Every recorder the page makes, in order, to see which are recording.
 const recorders:MediaRecorder[]=[];
 (window as unknown as {recorders:typeof recorders}).recorders=recorders;
 const Recorder=window.MediaRecorder;
 window.MediaRecorder=class extends Recorder { at=performance.now(); constructor(...made:ConstructorParameters<typeof MediaRecorder>) { super(...made); recorders.push(this); } } as typeof MediaRecorder;
};
const talk=(page:Page)=>page.evaluate(()=>(window as unknown as {voice:{talk:()=>void}}).voice.talk());
const quiet=(page:Page)=>page.evaluate(()=>(window as unknown as {voice:{quiet:()=>void}}).voice.quiet());
const unplug=(page:Page)=>page.evaluate(()=>(window as unknown as {voice:{unplug:()=>void}}).voice.unplug());
const playing=(page:Page)=>page.evaluate(()=>(window as unknown as {sounds:{state:string}[]}).sounds.filter(sound=>sound.state==='playing').length);
const endSound=(page:Page)=>page.evaluate(()=>(window as unknown as {sounds:{state:string,end:()=>void}[]}).sounds.find(sound=>sound.state==='playing')?.end());
// The recorders recording now, by the order they were made.
const recording=(page:Page)=>page.evaluate(()=>(window as unknown as {recorders:MediaRecorder[]}).recorders.flatMap((made,at)=>made.state==='recording'?[at]:[]));
// When the recorder recording now was made, on the page's clock, and the page's clock now.
const keptSince=(page:Page)=>page.evaluate(()=>{ const kept=(window as unknown as {recorders:(MediaRecorder&{at:number})[]}).recorders.filter(made=>made.state==='recording'); return kept.length===1?performance.now()-kept[0].at:null; });
// Whether one or two recorders record now (they roll and the page keeps the two newest, so how many depends on when the
// test looks, #1722), all made at or after the recorder numbered `first`: nothing heard before it is kept.
const recordsOnlyFrom=(page:Page,first:number)=>recording(page).then(list=>list.length>=1&&list.length<=2&&list.every(at=>at>=first));
const made=(page:Page)=>page.evaluate(()=>(window as unknown as {recorders:MediaRecorder[]}).recorders.length);
const transcribed=()=>fake.settings.transcriptions.length;
const voiceOf=(voice:Record<string,unknown>)=>{ fake.settings.profiles.get(profile)!.config={stt:{provider:'groq'},voice}; };
const companyMode=(mode:'gpt-live'|'chained')=>{ fake.settings.profiles.get(space)!.config={voice:{voice_chat_mode:mode}}; };

const openConversation=async(page:Page)=>{
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead','${session}')`);
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Plan the week',timestamp:1},{role:'assistant',content:'Here is the week.',finish_reason:'stop',timestamp:2}]});
 await page.addInitScript(stubs);
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Here is the week\./,{timeout:20000});
 return {conversation,session};
};
// The Turns the Engine was sent these exact words for, and the Conversation's held Turn let go.
const turnsOf=(text:string)=>fake.settings.chat.prompts.filter((prompt:string)=>prompt===text).length;
type LiveChat={live:string,stored:string,running:boolean};
const runningOn=(session:string)=>([...fake.settings.chat.live.values()] as LiveChat[]).some(chat=>chat.stored===session&&chat.running);
const release=(session:string)=>fake.settings.chat.release(([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.stored===session)?.live??'');
const releaseAll=()=>{ for(const chat of [...fake.settings.chat.live.values()] as LiveChat[]) fake.settings.chat.release(chat.live); };
const panel=(page:Page)=>page.getByRole('region',{name:'Live voice conversation with Lead'});
const startTalking=async(page:Page)=>{
 await page.getByRole('button',{name:'Talk with Lead'}).click();
 await expect(panel(page).getByRole('status').first()).toHaveText('Listening',{timeout:20000});
};

test('a spoken request is answered in voice, and both sides are in the Conversation as text',async({page})=>{
 test.setTimeout(180000);
 voiceOf({silence_duration:0.5});
 await openConversation(page);
 fake.settings.transcriptionTranscript='Move the reel to Wednesday';
 const asked=transcribed();
 await page.getByRole('button',{name:'Talk with Lead'}).click();
 // It takes the box's place, and only End works while it connects.
 await expect(panel(page)).toBeVisible();
 await expect(page.getByRole('textbox',{name:'Message'})).toHaveCount(0);
 await expect(panel(page).getByText('Listening',{exact:true})).toBeVisible({timeout:20000});
 await expect(panel(page).getByText('Talk. Lead answers when you pause.')).toBeVisible();
 expect(await holdsPage(page),'a page that talks does not load itself (#5814)').toBe(true);
 // The person talks, then pauses: their turn ends, and its words go as the Conversation's message.
 await talk(page);
 await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
 await quiet(page);
 await expect.poll(transcribed).toBe(asked+1);
 await expect(page.locator('.msg[data-author=person]').last()).toHaveText(/Move the reel to Wednesday/,{timeout:20000});
 // The reply is said with the Agent's voice, and shown in the panel while it is.
 await expect.poll(()=>playing(page),{timeout:30000}).toBe(1);
 await expect(panel(page).getByText('Speaking · talk to interrupt')).toBeVisible();
 await expect(panel(page).locator('.lv__said').last()).toHaveText('Reply to: Move the reel to Wednesday');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Move the reel to Wednesday/);
 await endSound(page);
 await expect(panel(page).getByText('Listening',{exact:true})).toBeVisible();
 // End: the box comes back, with the line over what was said in voice; both sides stay in the thread as text.
 await panel(page).getByRole('button',{name:'End',exact:true}).click();
 await expect(panel(page)).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Talk with Lead'})).toBeFocused();
 await expect.poll(()=>holdsPage(page)).toBe(false);
 await expect(page.locator('[data-voice-line]')).toContainText(/Voice conversation · \d+:\d\d/);
 const order=await page.locator('.turns > li').evaluateAll(items=>items.map(item=>item.hasAttribute('data-voice-line')?'line':item.getAttribute('data-author')));
 expect(order.slice(order.indexOf('line'))).toEqual(['line','person','agent']);
});

test('Mute, Stop listening and send, End and a stop phrase each do what they say; talking over the reply stops it',async({page})=>{
 test.setTimeout(180000);
 // A long pause, so only Stop listening and send ends a turn here.
 voiceOf({silence_duration:10});
 await openConversation(page);
 await startTalking(page);
 // Muted, nothing is heard.
 await panel(page).getByRole('button',{name:'Mute'}).click();
 await expect(panel(page).getByRole('button',{name:'Unmute'})).toHaveAttribute('aria-pressed','true');
 await expect(panel(page).getByText('Muted · Lead can’t hear you')).toBeVisible();
 await expect(panel(page).getByText('Lead hears nothing until you unmute.')).toBeVisible();
 await talk(page);
 await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeDisabled();
 await quiet(page);
 await panel(page).getByRole('button',{name:'Unmute'}).click();
 await expect(panel(page).getByText('Listening',{exact:true})).toBeVisible();
 // Stop listening and send ends the turn at once.
 fake.settings.transcriptionTranscript='Draft the newsletter';
 const asked=transcribed();
 await talk(page);
 const send=panel(page).getByRole('button',{name:'Stop listening and send'});
 await expect(send).toBeEnabled();
 await quiet(page);
 await send.click();
 await expect.poll(transcribed).toBe(asked+1);
 await expect(page.locator('.msg[data-author=person]').last()).toHaveText(/Draft the newsletter/,{timeout:20000});
 // Talking over the reply stops it, and the Agent listens.
 await expect.poll(()=>playing(page),{timeout:30000}).toBe(1);
 await talk(page);
 await expect.poll(()=>playing(page)).toBe(0);
 await expect(panel(page).getByText('Listening',{exact:true})).toBeVisible();
 // A stop phrase alone ends the conversation, and is sent nowhere.
 fake.settings.transcriptionTranscript='Stop.';
 await expect(send).toBeEnabled();
 await quiet(page);
 const people=await page.locator('.msg[data-author=person]').count();
 await send.click();
 await expect(panel(page)).toHaveCount(0);
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(people);
 // End ends one at once.
 await startTalking(page);
 await panel(page).getByRole('button',{name:'End',exact:true}).click();
 await expect(panel(page)).toHaveCount(0);
 await expect(page.getByRole('textbox',{name:'Message'})).toBeVisible();
});

test('GPT-Live is opened only where an Administrator switched it on, with the Company\'s own key',async({page,browser})=>{
 test.setTimeout(120000);
 voiceOf({silence_duration:0.5});
 const {conversation}=await openConversation(page);
 const at=new URLSearchParams({company,conversation});
 const offer={company,conversation,sdp:'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n'};
 const before=fake.settings.liveSessions.length;
 // Off: the conversation runs on Hermes's chained loop, and an offer is refused before anything reaches the Engine.
 expect((await (await page.request.get(`/api/live-voice?${at}`)).json()).live).toBe(false);
 const refused=await page.request.post('/api/live-voice',{data:offer});
 expect([refused.status(),await refused.json()]).toEqual([403,{state:'off'}]);
 expect(fake.settings.liveSessions.length).toBe(before);
 // The Agent's own profile on GPT-Live while the Company is off (a profile the switch missed, or the Agent changed
 // itself), even with a key: refused, since the Company's own switch holds.
 voiceOf({silence_duration:0.5,voice_chat_mode:'gpt-live'});
 fake.settings.profiles.get(profile)!.env={OPENAI_API_KEY:'sk-test-only-0000000000'};
 expect((await (await page.request.get(`/api/live-voice?${at}`)).json()).live).toBe(false);
 expect([(await page.request.post('/api/live-voice',{data:offer})).status(),fake.settings.liveSessions.length]).toEqual([403,before]);
 delete fake.settings.profiles.get(profile)!.env;
 // Switched on (Settings → Voice writes voice.voice_chat_mode on every profile), but no OpenAI key: still refused.
 companyMode('gpt-live');
 expect((await page.request.post('/api/live-voice',{data:offer})).status()).toBe(403);
 // With the Company's own key the Engine opens it, seeded with the Conversation's two messages, and the page gets only
 // the session's answer.
 fake.settings.profiles.get(profile)!.env={OPENAI_API_KEY:'sk-test-only-0000000000'};
 expect((await (await page.request.get(`/api/live-voice?${at}`)).json()).live).toBe(true);
 const opened=await page.request.post('/api/live-voice',{data:offer});
 expect(opened.status()).toBe(200);
 expect(Object.keys(await opened.json())).toEqual(['sdp']);
 expect(fake.settings.liveSessions.slice(before)).toEqual([{profile,history:2}]);
 // Switched off while a session opens: the Company is read again once the Engine answers, and the page gets no answer.
 fake.settings.liveOpening=()=>companyMode('chained');
 try {
  const raced=await page.request.post('/api/live-voice',{data:offer});
  expect([raced.status(),await raced.json()]).toEqual([403,{state:'off'}]);
 } finally { fake.settings.liveOpening=null; }
 companyMode('gpt-live');
 // Only the Conversation's own person opens one.
 for(const [email,status] of [['manager@example.com',404],['viewer@example.com',403]] as const) {
  const context=await browser.newContext(); const other=await context.newPage();
  await signIn(other,email,'/c/pq-learning/home');
  expect((await other.request.post('/api/live-voice',{data:offer})).status(),email).toBe(status);
  await context.close();
 }
 expect(fake.settings.liveSessions.length).toBe(before+2);
 // An offer made while Settings → Voice's Off is being written waits for that switch, then reads the Company as it left
 // it: the two routes share the Company's one queue in the built app, so the Engine is never asked for a session.
 voiceOf({silence_duration:0.5,voice_chat_mode:'gpt-live'});
 let release=()=>{}; let writing=false;
 fake.settings.configWriting=written=>{ if(written!==space) return null; writing=true; return new Promise<void>(resolve=>{ release=resolve; }); };
 try {
  const off=page.request.post('/api/voice-settings',{data:{company,live:false}});
  await expect.poll(()=>writing,{timeout:20000}).toBe(true);
  const read=fake.settings.configReads.length;
  const logged=(await readFile(serverLogOf(),'utf8').catch(()=>'')).length;
  const held=async()=>(await readFile(serverLogOf(),'utf8').catch(()=>'')).slice(logged).split('\n').some(line=>line.includes('"live_voice_held"')&&line.includes(company));
  let answered=false;
  const opening=page.request.post('/api/live-voice',{data:offer}).then(answer=>{ answered=true; return answer; });
  // The offer is in the queue, waiting on the switch (the server's live_voice_held line), and while Off is held it is
  // still unanswered, has not read the Company, and has asked the Engine for no session.
  await expect.poll(held,{timeout:20000}).toBe(true);
  expect([answered,fake.settings.configReads.slice(read).includes(space),fake.settings.liveSessions.length]).toEqual([false,false,before+2]);
  release();
  expect((await off).status()).toBe(200);
  expect([(await opening).status(),fake.settings.liveSessions.length]).toEqual([403,before+2]);
 } finally { fake.settings.configWriting=null; release(); }
 delete fake.settings.profiles.get(profile)!.env;
 companyMode('chained');
});

test('a turn that ends with a question, not a reply to say, leaves the conversation listening again',async({page})=>{
 test.setTimeout(180000);
 voiceOf({silence_duration:0.5});
 await openConversation(page);
 // The fake Engine asks on `CALL clarify` (#1511).
 fake.settings.transcriptionTranscript='Which reel first\nCALL clarify {"question":"Which of the two reels?","choices":["Monday","Wednesday"]}';
 try {
  await startTalking(page);
  await talk(page);
  await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
  await quiet(page);
  await expect(page.locator('.ask1__q',{hasText:'Which of the two reels?'})).toBeVisible({timeout:30000});
  // Nothing is said, and the panel does not wait for a reply that never comes.
  await expect(panel(page).getByText('Listening',{exact:true})).toBeVisible({timeout:20000});
  expect(await playing(page)).toBe(0);
 } finally { releaseAll(); }
});

// #4679: the Agent answered with nothing to say, as after a reaction: the call says nothing and listens again.
test('a turn the Agent ends with nothing to say leaves the conversation listening again, and the marker is never spoken',async({page})=>{
 test.setTimeout(180000);
 voiceOf({silence_duration:0.5});
 await openConversation(page);
 const speaks=()=>fake.settings.managementRequests.filter(request=>request.path?.startsWith('/api/audio/speak')).length; const before=speaks();
 fake.settings.transcriptionTranscript='Thanks, that is all\nREPLY NO_REPLY';
 await startTalking(page);
 await talk(page);
 await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
 await quiet(page);
 await expect(page.locator('.msg[data-author=person]').last()).toContainText('Thanks, that is all',{timeout:30000});
 await expect(panel(page).getByText('Listening',{exact:true})).toBeVisible({timeout:20000});
 await expect(page.locator('.msg[data-author=agent]')).toHaveCount(1);
 expect([await playing(page),speaks()]).toEqual([0,before]);
});

test('a reply to a message typed before the call is not said as the call\'s answer, even in the same words; its own reply is',async({page})=>{
 test.setTimeout(180000);
 voiceOf({silence_duration:0.5});
 const {session}=await openConversation(page);
 // The same words typed and said, each Turn held until it is let go.
 const said='Move the reel to Friday\nDELAY 60';
 const replies=page.locator('.msg[data-author=agent]').filter({hasText:'Reply to: Move the reel to Friday'});
 fake.settings.transcriptionTranscript=said;
 try {
  // A typed request is still with the Agent as the call starts, and the spoken one, in the same words, waits behind it.
  await page.getByRole('textbox',{name:'Message'}).fill(said);
  await page.getByRole('textbox',{name:'Message'}).press('Enter');
  await expect.poll(()=>turnsOf(said),{timeout:20000}).toBe(1);
  await expect.poll(()=>runningOn(session),{timeout:20000}).toBe(true);
  await startTalking(page);
  await talk(page);
  await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
  await quiet(page);
  // Said while the typed one's Turn runs, it waits in the queue above the box for its own Turn (#1500).
  await expect(page.getByRole('region',{name:'Queued messages'})).toContainText('Move the reel to Friday',{timeout:20000});
  // The typed request's reply lands while the call waits on its own: it is not said, and the call still waits.
  release(session);
  await expect(replies).toHaveCount(1,{timeout:30000});
  await expect(panel(page).getByRole('status').first()).toHaveText('Thinking');
  expect(await playing(page)).toBe(0);
  // Its own reply is.
  await expect.poll(()=>turnsOf(said),{timeout:20000}).toBe(2);
  await expect.poll(()=>runningOn(session),{timeout:20000}).toBe(true);
  release(session);
  await expect.poll(()=>playing(page),{timeout:30000}).toBe(1);
  await expect(replies).toHaveCount(2);
  await expect(page.locator('.msg[data-author=person]').filter({hasText:'Move the reel to Friday'})).toHaveCount(2);
 } finally { releaseAll(); }
});

test('muting while the reply plays keeps nothing heard before it, and unmuting listens afresh for a talk over it',async({page})=>{
 test.setTimeout(180000);
 voiceOf({silence_duration:0.5});
 await openConversation(page);
 fake.settings.transcriptionTranscript='Check the calendar';
 await startTalking(page);
 await talk(page);
 await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
 // The turn keeps one recording; nothing more is made until the reply plays.
 const turn=await recording(page);
 expect(turn).toHaveLength(1);
 await quiet(page);
 await expect.poll(()=>playing(page),{timeout:30000}).toBe(1);
 // While the reply plays, recorders made after the turn's own wait for a talk over it, and the turn's own is gone.
 await expect.poll(()=>recordsOnlyFrom(page,turn[0]+1)).toBe(true);
 await panel(page).getByRole('button',{name:'Mute'}).click();
 // The reply plays on (only the test ends it).
 expect(await playing(page)).toBe(1);
 await expect.poll(()=>recording(page)).toEqual([]);
 const before=await made(page);
 await panel(page).getByRole('button',{name:'Unmute'}).click();
 await expect.poll(()=>recordsOnlyFrom(page,before)).toBe(true);
 // A talk over the reply still stops it.
 await talk(page);
 await expect.poll(()=>playing(page)).toBe(0);
 await quiet(page);
 // That talk is the next turn, and its reply plays: muted as it ends, the conversation listens again recording nothing,
 // and Unmute starts a fresh recording.
 await expect.poll(()=>playing(page),{timeout:30000}).toBe(1);
 await panel(page).getByRole('button',{name:'Mute'}).click();
 await endSound(page);
 await expect(panel(page).getByText('Muted · Lead can’t hear you')).toBeVisible();
 expect(await recording(page)).toEqual([]);
 const again=await made(page);
 await panel(page).getByRole('button',{name:'Unmute'}).click();
 await expect.poll(()=>recordsOnlyFrom(page,again)).toBe(true);
 await panel(page).getByRole('button',{name:'End',exact:true}).click();
});

test('a spoken message whose send answer was lost goes again with its key when said again, so the Engine runs it once',async({page})=>{
 test.setTimeout(180000);
 voiceOf({silence_duration:0.5});
 await openConversation(page);
 fake.settings.transcriptionTranscript='Plan the launch';
 // Every send reaches gtmworks's server, which starts its Turn, and its answer is lost on the way back to the page, so
 // the page is told it failed (#1511: the Turn's send key is gtmworks's own, lib/conversation-start.mjs).
 let losing=true;
 await page.route('**/api/conversations',async route=>{
  if(!losing||route.request().method()!=='POST') { await route.fallback(); return; }
  await route.fetch(); await route.abort('connectionreset');
 });
 try {
  await startTalking(page);
  await talk(page);
  await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
  await quiet(page);
  // The Engine took it, but its answer was lost: the page says it was not sent, and listens again.
  await expect(page.getByText('Couldn’t send what you said. Say it again.')).toBeVisible({timeout:30000});
  await expect(panel(page).getByText('Listening',{exact:true})).toBeVisible({timeout:20000});
  expect(turnsOf('Plan the launch')).toBe(1);
  losing=false;
  // Said again in the same words, it goes with the first one's key and words: the Engine starts no second Turn.
  fake.settings.transcriptionTranscript='plan the launch!';
  const asked=transcribed();
  await talk(page);
  await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
  await quiet(page);
  await expect.poll(transcribed).toBe(asked+1);
  await expect(panel(page).getByRole('status').first()).not.toHaveText('Thinking',{timeout:30000});
  expect(turnsOf('Plan the launch')).toBe(1);
  expect(turnsOf('plan the launch!')).toBe(0);
 } finally { losing=false; await page.unroute('**/api/conversations'); }
});

test('words said that could not be sent are in the Message box once the conversation ends',async({page})=>{
 test.setTimeout(180000);
 voiceOf({silence_duration:0.5});
 await openConversation(page);
 fake.settings.transcriptionTranscript='Book the printer for Sunday';
 await page.route('**/api/conversations',async route=>{ if(route.request().method()==='POST') await route.abort('connectionreset'); else await route.fallback(); });
 try {
  await startTalking(page);
  await talk(page);
  await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
  await quiet(page);
  await expect(page.getByText('Couldn’t send what you said. Say it again.')).toBeVisible({timeout:30000});
  await panel(page).getByRole('button',{name:'End',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'Message'})).toHaveValue('Book the printer for Sunday');
 } finally { await page.unroute('**/api/conversations'); }
});

test('a microphone that goes away ends the conversation with a line that says so, and what was being said is sent first',async({page})=>{
 test.setTimeout(180000);
 voiceOf({silence_duration:10});
 await openConversation(page);
 await startTalking(page);
 await unplug(page);
 await expect(page.getByText('The microphone went away, so this ended.',{exact:false})).toBeVisible();
 await expect(panel(page)).toHaveCount(0);
 // Mid-sentence: the words heard until then go, their reply is said, and then it ends.
 fake.settings.transcriptionTranscript='Check the stock of brochures';
 await startTalking(page);
 await talk(page);
 await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
 await unplug(page);
 await expect(page.locator('.msg[data-author=person]').last()).toHaveText(/Check the stock of brochures/,{timeout:20000});
 await expect.poll(()=>playing(page),{timeout:30000}).toBe(1);
 await endSound(page);
 await expect(panel(page)).toHaveCount(0);
});

test('while a queued message is being edited no voice conversation starts, and while one is held no queued message is edited',async({page})=>{
 test.setTimeout(180000);
 voiceOf({silence_duration:10});
 const {session}=await openConversation(page);
 const box=page.getByRole('textbox',{name:'Message'});
 try {
  await box.fill('Hold on\nDELAY 60'); await box.press('Enter');
  await expect.poll(()=>runningOn(session),{timeout:20000}).toBe(true);
  await box.fill('Send the invoice'); await box.press('Enter');
  await page.getByRole('button',{name:/1 queued/}).click();
  const edit=page.getByRole('button',{name:'Edit queued message 1'});
  await edit.click();
  await expect(box).toHaveValue('Send the invoice');
  await expect(page.getByRole('button',{name:'Talk with Lead'})).toHaveCount(0);
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await startTalking(page);
  await expect(edit).toBeDisabled();
  await panel(page).getByRole('button',{name:'End',exact:true}).click();
  await expect(edit).toBeEnabled();
 } finally { release(session); }
});

test('a spoken message whose send answer was lost, said again while its Turn still runs, waits in the queue under its key, so the Engine runs it once',async({page})=>{
 test.setTimeout(180000);
 voiceOf({silence_duration:0.5});
 const {session}=await openConversation(page);
 // #3696: the Turn the lost send started still runs as the words are said again (its end slow to come, as the disorderly
 // Engine's seed 20261218-1 had it): the message waits in the queue above the box, and goes under its first key.
 const said='Plan the reel\nDELAY 60';
 fake.settings.transcriptionTranscript=said;
 let losing=true;
 await page.route('**/api/conversations',async route=>{
  if(!losing||route.request().method()!=='POST') { await route.fallback(); return; }
  await route.fetch(); await route.abort('connectionreset');
 });
 try {
  await startTalking(page);
  await talk(page);
  await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
  await quiet(page);
  await expect(page.getByText('Couldn’t send what you said. Say it again.')).toBeVisible({timeout:30000});
  await expect(panel(page).getByText('Listening',{exact:true})).toBeVisible({timeout:20000});
  await expect.poll(()=>runningOn(session),{timeout:20000}).toBe(true);
  expect(turnsOf(said)).toBe(1);
  losing=false;
  const asked=transcribed();
  await talk(page);
  await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
  await quiet(page);
  await expect.poll(transcribed).toBe(asked+1);
  await expect(page.getByRole('button',{name:/1 queued/})).toBeVisible({timeout:20000});
  // The Turn ends: the queued message is handed over under the lost send's key, which the server answers with that Turn.
  release(session);
  await expect(page.getByRole('button',{name:/queued/})).toHaveCount(0,{timeout:30000});
  await expect(panel(page).getByRole('status').first()).not.toHaveText('Thinking',{timeout:30000});
  expect(turnsOf(said)).toBe(1);
 } finally { losing=false; release(session); await page.unroute('**/api/conversations'); }
});

test('a voice Turn cut off with no reply to say leaves the conversation listening again',async({page})=>{
 test.setTimeout(180000);
 voiceOf({silence_duration:0.5});
 const {session}=await openConversation(page);
 // Held, then cut by the Engine's restart, which the Engine does not run again on its own here (#1511: the fake Engine
 // fails a Turn no other way).
 const said='Post the reel now\nDELAY 60';
 fake.settings.transcriptionTranscript=said;
 fake.settings.chat.autoContinue=false;
 try {
  await startTalking(page);
  await talk(page);
  await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
  await quiet(page);
  await expect(page.locator('.msg[data-author=person]').last()).toHaveText(/Post the reel now/,{timeout:20000});
  await expect.poll(()=>turnsOf(said)).toBe(1);
  await expect.poll(()=>runningOn(session),{timeout:20000}).toBe(true);
  fake.settings.chat.restart();
  await expect(panel(page).getByRole('status').first()).toHaveText('Listening',{timeout:30000});
  await expect(page.locator('.msg[data-author=agent]').filter({hasText:'Reply to: Post the reel now'})).toHaveCount(0);
  expect(await playing(page)).toBe(0);
 } finally { fake.settings.chat.autoContinue=true; }
});

test('a voice Turn whose model call fails leaves the conversation listening again, and nothing is said',async({page})=>{
 test.setTimeout(180000);
 voiceOf({silence_duration:0.5});
 await openConversation(page);
 // The Engine ends the Turn on its model call's error (#1511: an ERROR line, tests/fake-hermes-socket/turns.mjs).
 const said='Draft the caption\nERROR server_error The model service failed.';
 fake.settings.transcriptionTranscript=said;
 await startTalking(page);
 await talk(page);
 await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
 await quiet(page);
 await expect(page.locator('.msg[data-author=person]').last()).toHaveText(/Draft the caption/,{timeout:20000});
 await expect.poll(()=>turnsOf(said)).toBe(1);
 await expect(panel(page).getByRole('status').first()).toHaveText('Listening',{timeout:30000});
 await expect(page.getByRole('button',{name:'Try again'})).toBeVisible();
 expect(await playing(page)).toBe(0);
});

test('with no level to hear the microphone by, the conversation ends at once and records nothing',async({page})=>{
 test.setTimeout(120000);
 voiceOf({silence_duration:0.5});
 await page.addInitScript(()=>{ AudioContext.prototype.createAnalyser=()=>{ throw new Error('no analyser'); }; });
 await openConversation(page);
 await page.getByRole('button',{name:'Talk with Lead'}).click();
 await expect(page.getByText('The live voice conversation couldn’t start. Try again.')).toBeVisible({timeout:20000});
 await expect(panel(page)).toHaveCount(0);
 expect(await recording(page)).toEqual([]);
});

test('a turn after a long quiet keeps its first word and little of the quiet before it',async({page})=>{
 test.setTimeout(120000);
 voiceOf({silence_duration:10});
 await openConversation(page);
 await startTalking(page);
 // A long quiet: the recordings roll several times before anyone talks.
 await expect.poll(()=>made(page),{timeout:30000}).toBeGreaterThanOrEqual(5);
 const before=await page.evaluate(()=>performance.now());
 await talk(page);
 await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
 const heldFor=await keptSince(page); const talkedFor=await page.evaluate(start=>performance.now()-start,before);
 // The turn's one recording started before the talk, and holds at most one roll and its first word of the quiet.
 expect(heldFor).not.toBeNull();
 expect(heldFor!-talkedFor).toBeGreaterThan(0);
 expect(heldFor!-talkedFor).toBeLessThanOrEqual(2700);
 // What goes to the Engine's speech-to-text is that recording: decoded, its quiet before the voice is the lead-in kept
 // (some, so the first word is whole, and at most one roll), and the voice follows it.
 const uploaded=page.waitForRequest(request=>request.url().endsWith('/api/dictation')&&request.method()==='POST');
 await panel(page).getByRole('button',{name:'Stop listening and send'}).click();
 const {dataUrl}=(await uploaded).postDataJSON() as {dataUrl:string};
 const heard=await page.evaluate(async url=>{
  const audio=await new OfflineAudioContext(1,1,48000).decodeAudioData(await (await fetch(url)).arrayBuffer());
  const samples=audio.getChannelData(0); const first=samples.findIndex(sample=>Math.abs(sample)>0.1);
  return {onset:first<0?null:first/audio.sampleRate,duration:audio.duration};
 },dataUrl);
 expect(heard.onset).not.toBeNull();
 expect(heard.onset!).toBeGreaterThan(0.2);
 expect(heard.onset!).toBeLessThanOrEqual(2.7);
 expect(heard.duration-heard.onset!).toBeGreaterThan(0.2);
 await quiet(page);
 await panel(page).getByRole('button',{name:'End',exact:true}).click();
});

test('a reply that lands before the call\'s own send is answered is weighed by its request once it is, even in the same words',async({page})=>{
 test.setTimeout(180000);
 voiceOf({silence_duration:0.5});
 const {session}=await openConversation(page);
 // The same words typed and said, each Turn held until it is let go.
 const said='Book the studio\nDELAY 60';
 const replies=page.locator('.msg[data-author=agent]').filter({hasText:'Reply to: Book the studio'});
 fake.settings.transcriptionTranscript=said;
 let answer=()=>{};
 try {
  await page.getByRole('textbox',{name:'Message'}).fill(said);
  await page.getByRole('textbox',{name:'Message'}).press('Enter');
  await expect.poll(()=>turnsOf(said),{timeout:20000}).toBe(1);
  await expect.poll(()=>runningOn(session),{timeout:20000}).toBe(true);
  // The spoken request in the same words waits in the queue for its own Turn (#1500); once handed over, gtmworks's
  // server starts its Turn, and its answer to the page is held (#1511: the answer names the request the Turn was taken as).
  let reached=()=>{}; const holding=new Promise<void>(go=>{ reached=go; });
  await page.route('**/api/conversations',async route=>{
   if(route.request().method()!=='POST') { await route.fallback(); return; }
   const response=await route.fetch();
   await new Promise<void>(go=>{ answer=go; reached(); });
   await route.fulfill({response});
  },{times:1});
  await startTalking(page);
  await talk(page);
  await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
  await quiet(page);
  await expect(page.getByRole('region',{name:'Queued messages'})).toContainText('Book the studio',{timeout:20000});
  // The typed request's reply lands while the call's send has no answer: it is not said.
  release(session);
  await expect(replies).toHaveCount(1,{timeout:30000});
  await expect.poll(()=>turnsOf(said),{timeout:20000}).toBe(2);
  await expect(panel(page).getByRole('status').first()).toHaveText('Thinking');
  expect(await playing(page)).toBe(0);
  // Once the send names its request, the held reply is weighed as another request's, and the call's own reply is said.
  // Its answer is let go only once the route holds it, so the release is never lost.
  await holding;
  answer();
  await expect.poll(()=>runningOn(session),{timeout:20000}).toBe(true);
  expect(await playing(page)).toBe(0);
  release(session);
  await expect.poll(()=>playing(page),{timeout:30000}).toBe(1);
  await expect(replies).toHaveCount(2);
 } finally { answer(); releaseAll(); }
});


test('the call\'s own reply that lands before its send is answered is said once the send names its request',async({page})=>{
 test.setTimeout(180000);
 voiceOf({silence_duration:0.5});
 const {session}=await openConversation(page);
 const said='Book the van';
 fake.settings.transcriptionTranscript=said;
 const replies=page.locator('.msg[data-author=agent]').filter({hasText:'Reply to: Book the van'});
 let answer=()=>{};
 let reached=()=>{}; const holding=new Promise<void>(go=>{ reached=go; });
 // gtmworks's server starts the Turn, which runs to its end, while its answer to the page is held (#1511).
 await page.route('**/api/conversations',async route=>{
  if(route.request().method()!=='POST') { await route.fallback(); return; }
  const response=await route.fetch();
  await new Promise<void>(go=>{ answer=go; reached(); });
  await route.fulfill({response});
 },{times:1});
 try {
  await startTalking(page);
  await talk(page);
  await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
  await quiet(page);
  await holding;
  // The Turn has run to its end on the Engine, its reply written, while the page has no answer to its send: nothing is said.
  await expect.poll(()=>turnsOf(said),{timeout:20000}).toBe(1);
  await expect.poll(()=>runningOn(session),{timeout:30000}).toBe(false);
  await expect(panel(page).getByRole('status').first()).toHaveText('Thinking');
  expect(await playing(page)).toBe(0);
  answer();
  await expect.poll(()=>playing(page),{timeout:30000}).toBe(1);
  await expect(replies).toHaveCount(1);
  expect(turnsOf(said)).toBe(1);
 } finally { answer(); }
});

test('the call\'s own Turn, queued behind a typed one, is not taken as done when the session is read before the live read finds it',async({page})=>{
 test.setTimeout(180000);
 voiceOf({silence_duration:0.5});
 const {session}=await openConversation(page);
 const said='Ship the deck\nDELAY 60';
 const replies=page.locator('.msg[data-author=agent]').filter({hasText:'Reply to: Ship the deck'});
 fake.settings.transcriptionTranscript=said;
 let holdNextRead=false; let saidNone=()=>{}; const nextReadSaidNone=new Promise<void>(go=>{ saidNone=go; });
 let handOffAnswered=()=>{}; const sendAnswered=new Promise<void>(go=>{ handOffAnswered=go; });
 try {
  await page.getByRole('textbox',{name:'Message'}).fill(said);
  await page.getByRole('textbox',{name:'Message'}).press('Enter');
  await expect.poll(()=>turnsOf(said),{timeout:20000}).toBe(1);
  await expect.poll(()=>runningOn(session),{timeout:20000}).toBe(true);
  await startTalking(page);
  await talk(page);
  await expect(panel(page).getByRole('button',{name:'Stop listening and send'})).toBeEnabled();
  await quiet(page);
  await expect(page.getByRole('region',{name:'Queued messages'})).toContainText('Ship the deck',{timeout:20000});
  // The order a slow network gives (#3741): the live read that looks for the next Turn after the typed one's end finds
  // none, and its answer reaches the page only after the spoken message's hand-off is answered; the session read the
  // page then makes holds the spoken message, before any live read told its Turn.
  await page.route('**/api/conversation-live?**',async route=>{
   if(!holdNextRead) { await route.fallback(); return; }
   holdNextRead=false;
   const response=await route.fetch(); saidNone();
   await sendAnswered; await route.fulfill({response});
  });
  await page.route('**/api/conversations',async route=>{
   if(route.request().method()!=='POST') { await route.fallback(); return; }
   await nextReadSaidNone;
   const response=await route.fetch();
   await route.fulfill({response});
   setTimeout(handOffAnswered,1000);
  },{times:1});
  holdNextRead=true;
  release(session);
  await expect(replies).toHaveCount(1,{timeout:30000});
  await expect.poll(()=>turnsOf(said),{timeout:20000}).toBe(2);
  await expect.poll(()=>runningOn(session),{timeout:20000}).toBe(true);
  await sendAnswered;
  await page.waitForResponse(response=>response.url().includes('intent=read'),{timeout:20000});
  // The Agent is still at work on the call's own request: the call waits for its reply, and says it.
  await expect(panel(page).getByRole('status').first()).toHaveText('Thinking');
  release(session);
  await expect.poll(()=>playing(page),{timeout:30000}).toBe(1);
  await expect(replies).toHaveCount(2);
 } finally { saidNone(); handOffAnswered(); releaseAll(); }
});
