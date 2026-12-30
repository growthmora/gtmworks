import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { giveFile } from './composer-files';

// #4567: an Agent answers with a voice note in its own voice and reacts to a person's message, in a private Conversation and
// in its Team chat. gtmworks's plugin tools write both in the Engine (docs/engine-probes/voice-and-reactions.md); the fake
// Engine here answers as the probe recorded, so what is walked is what a person sees and who may hear it.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;

// Three seconds of silence, a WAV every browser plays.
const wav=(()=>{ const rate=8000; const data=Buffer.alloc(rate*3,128); const head=Buffer.alloc(44);
 head.write('RIFF',0); head.writeUInt32LE(36+data.length,4); head.write('WAVEfmt ',8); head.writeUInt32LE(16,16); head.writeUInt16LE(1,20); head.writeUInt16LE(1,22);
 head.writeUInt32LE(rate,24); head.writeUInt32LE(rate,28); head.writeUInt16LE(1,32); head.writeUInt16LE(8,34); head.write('data',36); head.writeUInt32LE(data.length,40);
 return Buffer.concat([head,data]); })();
const audio=`/opt/data/profiles/${profile}/cache/audio`;
let made=0;
// What the plugin's tool leaves: a sound in the profile's audio folder, and an answer that names it.
function record() {
 const name=`tts_20261224_${++made}.wav`;
 fake.settings.files.set(audio,[...fake.settings.files.get(audio)??[],{name,size:wav.length}]);
 fake.settings.fileBytes.set(`${audio}/${name}`,{body:new Uint8Array(wav),type:'audio/wav'});
 return {success:true,voice_note:[name],note:'The voice note is in your reply.'};
}
type Row={id:number,role:string,content:unknown,display_metadata?:{reactions?:{emoji:string,author:string}[]}};
// What Hermes's reaction tool does to the person's newest message in the session.
function react(session:string,emoji:string) {
 const row=(fake.settings.sessions.get(session) as {messages:Row[]}).messages.findLast(each=>each.role==='user')!;
 row.display_metadata={...row.display_metadata,reactions:emoji?[{emoji,author:'agent'}]:[]};
 return {success:true,reaction:emoji||null};
}

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`do $$ begin
  update public.people set language='en';
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
 fake.settings.chat.tools.set('gtmworks_voice_note',{run:()=>record()});
 fake.settings.chat.tools.set('gtmworks_react',{run:(args:{emoji:string},{stored}:{stored:string})=>react(stored,args.emoji)});
});
test.afterAll(async()=>{ await fake?.close(); });
test.afterEach(()=>{ fake.settings.liveSteps=()=>[]; fake.settings.writingHold=false; for(const run of fake.settings.runs) fake.settings.releaseWriting(run.id); });

const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
const openOwn=async(page:Page)=>{
 const conversation=randomUUID();
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead',null)`);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 return conversation;
};
const storedOf=async(conversation:string)=>String((await laneRowsAsync<{hermes_session_id:string}>(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
/** The newest voice note on the page plays, says how long it is, and its words open under it. */
async function hears(page:Page,words:string,dir:'rtl'|'ltr') {
 const note=page.locator('.msg[data-author=agent]').last().locator('[data-voice-note]');
 await expect(note).toHaveCount(1,{timeout:20000});
 const player=note.locator('audio');
 await expect.poll(()=>player.evaluate(element=>Math.round((element as HTMLAudioElement).duration))).toBe(3);
 await player.evaluate(async element=>{ (element as HTMLAudioElement).muted=true; await (element as HTMLAudioElement).play(); });
 await expect.poll(()=>player.evaluate(element=>(element as HTMLAudioElement).currentTime)).toBeGreaterThan(0);
 await note.getByText('Read the words').click();
 await expect(note.getByText(words)).toBeVisible();
 await expect(note.getByText(words)).toHaveAttribute('dir',dir);
 await expect(page.locator('.msg[data-author=agent]').last()).not.toContainText('tts_');
 return new URL((await player.getAttribute('src'))!,page.url()).href;
}
const statusFor=async(page:Page,href:string)=>(await page.request.get(href)).status();

test('asked by voice in a private Conversation, in Arabic and in English, the Agent answers with a note that plays and can be read, and only who may read the chat hears it',async({page,browser})=>{
 test.setTimeout(120000);
 await openOwn(page);
 await send(page,'ابعتلي فويس\nCALL tool_call {"name":"gtmworks_voice_note","arguments":{"text":"صباح الخير، تلات حاجات النهارده"}}\nREPLY اتفضل.');
 const arabic=await hears(page,'صباح الخير، تلات حاجات النهارده','rtl');
 await send(page,'And in English\nCALL tool_call {"name":"gtmworks_voice_note","arguments":{"text":"Good morning, three things today"}}\nREPLY Here it is.');
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Here it is.',{timeout:20000});
 // Its Step reads as what was done, never as the tool's name (#4665).
 await page.locator('.msg[data-author=agent]').last().locator('.steps__toggle').click();
 await expect(page.locator('.msg[data-author=agent]').last().locator('.step').first()).toContainText('Recorded a voice note');
 await expect(page.locator('.step').filter({hasText:'gtmworks_'})).toHaveCount(0);
 const english=await hears(page,'Good morning, three things today','ltr');
 expect(english).not.toBe(arabic);
 expect(await statusFor(page,english)).toBe(200);
 const other=await browser.newPage(); await signIn(other,'reviewer@example.com','/c/rs-learning');
 expect(await statusFor(other,english)).toBe(404);
 await other.close();
 const out=await browser.newPage(); expect(await statusFor(out,english)).toBe(404); await out.close();
});

test('a voice note a person attaches goes to the Agent in both kinds of chat, by the line its hearing tool takes, and the Step says it listens',async({page})=>{
 test.setTimeout(120000);
 const opened:string[]=[];
 // What the plugin's tool takes: a file named by a line that opens a message of this session (recordings.py).
 fake.settings.chat.tools.set('gtmworks_listen',{run:(_args:object,{stored}:{stored:string})=>{
  const said=String((fake.settings.sessions.get(stored) as {messages:Row[]}).messages.findLast(each=>each.role==='user')!.content);
  opened.push(said.split('\n')[0]); return {success:true,said:'ميعادنا الحد'};
 }});
 await openOwn(page);
 const composer=page.locator('.composer');
 await giveFile(composer,'pick',{name:'رسالة صوتية.ogg',type:'audio/ogg',body:'sound'});
 await send(page,'بيقول إيه؟\nCALL tool_call {"name":"gtmworks_listen","arguments":{"attachment":"x"}}\nREPLY ميعادكم الحد.');
 const reply=page.locator('.msg[data-author=agent]').last();
 await expect(reply).toContainText('ميعادكم الحد.',{timeout:20000});
 expect(opened).toHaveLength(1); expect(opened[0]).toMatch(/^@file:.*attachments\/.*رسالة.*\.ogg/);
 await reply.locator('.steps__toggle').click();
 await expect(reply.locator('.step').first()).toContainText('Listened to a recording');
 await expect(page.locator('.msg[data-author=person]').last()).toContainText('رسالة صوتية.ogg');
 await page.goto(`/c/rs-learning/team/${lead}`);
 await giveFile(composer,'pick',{name:'call.m4a',type:'audio/mp4',body:'sound'});
 await send(page,'What do they say?');
 await expect.poll(()=>String(fake.settings.runs.at(-1)?.input)).toMatch(/^@file:\S+\/attachments\/call(-\d+)?\.m4a\n\nMessage from [^:]+: What do they say\?/);
 await expect(page.locator('.msg[data-author=person]').last()).toContainText('call.m4a');
});

test('a voice that fails says so on its Step, and the Agent answers in writing',async({page})=>{
 test.setTimeout(120000);
 await openOwn(page);
 const error='No voice is set up for you, so the voice note was not recorded. An Administrator sets one up in Settings. Tell the person so in one line, and answer in writing.';
 const was=fake.settings.chat.tools.get('gtmworks_voice_note')!;
 fake.settings.chat.tools.set('gtmworks_voice_note',{run:()=>({success:false,error})});
 try {
  await send(page,'By voice\nCALL tool_call {"name":"gtmworks_voice_note","arguments":{"text":"Hello"}}\nREPLY No voice is set up for me yet, so in writing: hello.');
  const reply=page.locator('.msg[data-author=agent]').last();
  await expect(reply).toContainText('so in writing: hello.',{timeout:20000});
  await expect(reply.locator('[data-voice-note]')).toHaveCount(0);
  await expect(reply.locator('audio')).toHaveCount(0);
 } finally { fake.settings.chat.tools.set('gtmworks_voice_note',was); }
});

test('the Agent\'s reaction is on the person\'s message while it still works, changes, and is taken back, with no reload',async({page})=>{
 test.setTimeout(120000);
 const conversation=await openOwn(page);
 const release=async()=>{ const state=fake.settings.chat; await expect.poll(()=>state.held.size).toBeGreaterThan(0); for(const go of [...state.held.values()]) go(); };
 await send(page,'Thanks, that worked\nCALL tool_call {"name":"gtmworks_react","arguments":{"emoji":"❤️"}}\nHOLD\nREPLY Glad to hear it.');
 const first=page.locator('.msg[data-author=person]').first();
 await expect(first.getByRole('img',{name:'Lead reacted: Love it'})).toBeVisible({timeout:20000});
 await expect(page.locator('.msg .step').filter({hasText:'gtmworks_'})).toHaveCount(0); await expect(page.locator('li[data-live] .steps')).not.toContainText('gtmworks_');
 // The Turn is still open: the reply is not in, and nothing says it was cut.
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:'Glad to hear it.'})).toHaveCount(0);
 await expect(page.locator('[data-outcome=unfinished],[data-outcome=cut]')).toHaveCount(0);
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(1);
 await release();
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Glad to hear it.',{timeout:20000});
 await expect(first.locator('.rx--agent')).toHaveCount(1);
 // Another replaces it on the same message; taken back, none is left.
 const session=await storedOf(conversation);
 const on=(emoji:string)=>{ const rows=(fake.settings.sessions.get(session) as {messages:Row[]}).messages; rows.find(each=>each.role==='user')!.display_metadata={reactions:emoji?[{emoji,author:'agent'}]:[]}; return {success:true,reaction:emoji||null}; };
 fake.settings.chat.tools.set('gtmworks_react',{run:(args:{emoji:string})=>on(args.emoji)});
 try {
  await send(page,'Change it\nCALL tool_call {"name":"gtmworks_react","arguments":{"emoji":"✅","messages_back":1}}\nREPLY Changed.');
  await expect(first.getByRole('img',{name:'Lead reacted: Done'})).toBeVisible({timeout:20000});
  await expect(first.locator('.rx--agent')).toHaveCount(1);
  await send(page,'Take it back\nCALL tool_call {"name":"gtmworks_react","arguments":{"emoji":"","messages_back":2}}\nREPLY Taken back.');
  await expect(page.locator('.rx--agent')).toHaveCount(0,{timeout:20000});
 } finally { fake.settings.chat.tools.set('gtmworks_react',{run:(args:{emoji:string},{stored}:{stored:string})=>react(stored,args.emoji)}); }
});

test('in a Team chat every Member hears the voice note and sees the reaction, with no reload, and someone outside the Company hears nothing',async({page,browser})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 const viewer=await browser.newPage(); await signIn(viewer,'viewer@example.com',`/c/rs-learning/team/${lead}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 fake.settings.writingHold=true; fake.settings.reply=()=>'Here it is, everyone.';
 fake.settings.liveSteps=()=>{
  const {id}=fake.settings.botChats.get(profile)!;
  return [{tool:'gtmworks_react',args:{emoji:'👍'},result:JSON.stringify(react(id,'👍'))},{tool:'gtmworks_voice_note',args:{text:'صباح الخير يا فريق'},result:JSON.stringify(record())}];
 };
 await send(page,'A voice note for the team, please');
 for(const each of [page,viewer]) await expect(each.locator('.msg[data-author=person]').last().getByRole('img',{name:'Lead reacted: Good'})).toBeVisible({timeout:20000});
 await expect(page.locator('.msg[data-author=agent]').filter({hasText:'Here it is, everyone.'}).locator('[data-voice-note]')).toHaveCount(0);
 fake.settings.writingHold=false; for(const run of fake.settings.runs) fake.settings.releaseWriting(run.id);
 const heard=await hears(page,'صباح الخير يا فريق','rtl');
 expect(await hears(viewer,'صباح الخير يا فريق','rtl')).toBe(heard);
 const out=await browser.newPage(); expect(await statusFor(out,heard)).toBe(404); await out.close();
 await viewer.close();
});

// #4679: the Agent answers with the reaction alone, and ends its Turn with the Engine's own sign that it has nothing to say.
const reactAlone='CALL tool_call {"name":"gtmworks_react","arguments":{"emoji":"👍"}}\nREPLY NO_REPLY';
/** Keeps every text the page draws outside what a person wrote, from now on: the marker in any of it, for however short a time. */
const watchForMarker=(page:Page)=>page.evaluate(()=>{
 const seen:string[]=[]; (window as unknown as {markers:string[]}).markers=seen;
 const look=()=>{ for(const each of document.querySelectorAll('main *')) if(!each.childElementCount&&!each.closest('.msg[data-author=person],textarea')&&/^\W*NO_?$|NO_?R/.test(each.textContent??'')) seen.push(each.textContent!); };
 look(); new MutationObserver(look).observe(document.body,{subtree:true,childList:true,characterData:true});
});
const markers=(page:Page)=>page.evaluate(()=>(window as unknown as {markers:string[]}).markers);

test('an Agent that answers with a reaction alone leaves the reaction and no reply, live and after a reload; the next reply is drawn as ever',async({page})=>{
 test.setTimeout(120000);
 await openOwn(page); await watchForMarker(page);
 await send(page,`Thanks, all good\n${reactAlone}`);
 const mine=page.locator('.msg[data-author=person]');
 await expect(mine.first().getByRole('img',{name:'Lead reacted: Good'})).toBeVisible({timeout:20000});
 // Answered: nothing works, no reply or empty bubble is drawn, and nothing says the message was not answered.
 const quiet=async()=>{
  await expect(page.locator('li[data-live]')).toHaveCount(0,{timeout:20000});
  await expect(page.locator('.msg[data-author=agent]')).toHaveCount(0);
  await expect(page.locator('[data-outcome]')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Try again'})).toHaveCount(0);
 };
 await quiet();
 await page.reload(); await watchForMarker(page);
 await expect(mine.first().getByRole('img',{name:'Lead reacted: Good'})).toBeVisible({timeout:20000});
 await quiet();
 // Words that begin as a marker might, held until they cannot be one, are all drawn once the reply ends.
 await send(page,'Is it live?\nREPLY It is live. NO');
 await expect(page.locator('.msg[data-author=agent]')).toHaveText([/It is live\. NO/],{timeout:20000});
 expect(await markers(page)).toEqual([]);
});

test('in a Team chat a reaction alone is the whole answer for every Member, and nobody sees the marker or an unanswered message',async({page,browser})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 const viewer=await browser.newPage(); await signIn(viewer,'viewer@example.com',`/c/rs-learning/team/${lead}`);
 for(const each of [page,viewer]) await expect(each.locator('.msg[data-author=person]').first()).toBeVisible({timeout:20000});
 const replies=await page.locator('.msg[data-author=agent]').count();
 for(const each of [page,viewer]) await watchForMarker(each);
 fake.settings.reply=()=>'NO_REPLY';
 fake.settings.liveSteps=()=>{ const {id}=fake.settings.botChats.get(profile)!; return [{tool:'gtmworks_react',args:{emoji:'❤️'},result:JSON.stringify(react(id,'❤️'))}]; };
 await send(page,'Thanks from all of us');
 const quiet=async(each:Page)=>{
  const last=each.locator('.msg[data-author=person]').last();
  await expect(last).toContainText('Thanks from all of us',{timeout:20000});
  await expect(last.getByRole('img',{name:'Lead reacted: Love it'})).toBeVisible({timeout:20000});
  await expect(each.locator('li[data-live]')).toHaveCount(0,{timeout:20000});
  await expect(each.locator('.msg[data-author=agent]')).toHaveCount(replies);
  // An earlier message of this chat may say its file was not attached; nothing says this one was not answered.
  await expect.poll(()=>each.locator('[data-outcome]:not([data-outcome=file-missed])').evaluateAll(all=>all.map(one=>one.outerHTML))).toEqual([]);
 };
 for(const each of [page,viewer]) { await quiet(each); expect(await markers(each)).toEqual([]); }
 await page.reload(); await quiet(page);
 fake.settings.liveSteps=()=>[]; fake.settings.reply=()=>'Here is the next one.';
 await send(page,'And the next?');
 for(const each of [page,viewer]) await expect(each.locator('.msg[data-author=agent]').last()).toContainText('Here is the next one.',{timeout:20000});
 await viewer.close();
});

// A chat already written, so the page holds a person's words alone.
const written=()=>{
 let id=0; const at=()=>({id:++id,timestamp:1_700_000_000+id});
 const turn=(asked:string,emoji:string,text:string,said:string)=>{ const call=`call_${id}`; return [
  {role:'user',content:asked,...at(),display_metadata:{reactions:[{emoji,author:'agent'}]}},
  {role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id:call,type:'function',function:{name:'tool_call',arguments:JSON.stringify({name:'gtmworks_voice_note',arguments:{text}})}}],...at()},
  {role:'tool',tool_call_id:call,tool_name:'gtmworks_voice_note',content:JSON.stringify(record()),...at()},{role:'assistant',content:said,finish_reason:'stop',...at()}]; };
 return [...turn('شكراً جداً، ابعتلي ملخص صوت','❤️',arabicWords,'اتفضل الملخص.'),...turn('Now in English, please','✅',englishWords,'Here is the summary.')];
};
const arabicWords='النهارده عندنا تلات حاجات: نراجع الخطة، ونبعت العرض للعميل، ونقفل تقرير الأسبوع.';
const englishWords='Three things today: we review the plan, send the client the offer, and close the weekly report.';
for(const [name,width,height] of [['a computer',1440,900],['a phone',390,844]] as const) test(`on ${name} a voice note and a reaction stay inside the chat`,async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width,height});
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 fake.settings.sessions.set(session,{profile,messages:written()});
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead','${session}')`);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await hears(page,englishWords,'ltr');
 const arabic=page.locator('.msg[data-author=agent]').first();
 await arabic.getByText('Read the words').click();
 await expect(arabic.getByText(arabicWords)).toHaveAttribute('dir','rtl');
 await expect(page.locator('.rx--agent')).toHaveCount(2);
 for(const note of await page.locator('[data-voice-note]').all()) { const box=(await note.boundingBox())!; expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x+box.width).toBeLessThanOrEqual(width); }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
 if(process.env.SHOTS) await page.screenshot({path:`${process.env.SHOTS}/voice-${width}.png`});
});
