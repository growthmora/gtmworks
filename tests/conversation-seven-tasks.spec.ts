import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { moveServerClockOn } from './server-time';
import { opensBeneath } from './opened-step';
import { pdf, png } from '../docs/engine-probes/conversation-socket/attach-files.mjs';

// #1510: the acceptance of spec #1460. Its seven seeded tasks, one per group, as a marketing manager does them: Nour
// (manager@example.com, a Manager of PQ Learning, the seeded test Company) in one private Conversation of theirs with
// Lead, whose Turns run on the Engine's socket as every Company's do (#1511). A task passes when it is done inside
// gtmworks and loses neither the request, the live progress nor the reply; each one reloads the page while its Turn
// runs and finds all three again. The Engine is the Hermes wire fake (tests/fake-hermes-socket.mjs): a Turn's Step
// runs, then the Turn holds at `HOLD` (or before its first model call at `DELAY`) until the test lets it go, so no step waits a fixed time.
// The result of each task is recorded on #1460 beside the baseline (docs/measurements/conversation-itself.md).
test.use({permissions:['microphone','clipboard-read','clipboard-write'],launchOptions:{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}});

const company='10000000-0000-0000-0000-000000000001';
const nour='20000000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;
const skill=(name:string,description:string,body:string)=>`---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 // The Agent's Skill that task 2 runs: one Step, then the Turn holds until the test lets it go.
 fake.settings.skills.set(profile,new Map([['launch-report',skill('launch-report','Write the launch report','CALL skills_list {}\nHOLD\nREPLY The launch report is written.')]]));
 await laneRunAsync(`do $$ begin
  update public.people set language='en' where id='${nour}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${nour}','${lead}');
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });
test.afterEach(()=>{
 fake.settings.chat.replyFrom=null;
 fake.settings.profiles.get(profile)!.config={};
 fake.settings.transcriptionTranscript='The words the engine heard';
});

type LiveChat={stored:string,live:string,running:boolean};
const liveOf=(stored:string)=>([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.stored===stored);
// The fake Engine answers from this process, so the database is read without blocking it (tests/fresh-seed.ts, #1229).
const storedOf=async(conversation:string)=>String((await laneRowsAsync<{hermes_session_id:string|null}>(`select hermes_session_id from public.conversations where id='${conversation}'`))[0]?.hermes_session_id??'');
const running=async(conversation:string)=>liveOf(await storedOf(conversation))?.running===true;
const release=async(conversation:string)=>{ expect(fake.settings.chat.release(liveOf(await storedOf(conversation))!.live),'the Turn was held').toBe(true); };
// Whether the sidebar's own read (/api/sidebar, what the list on every page is drawn from) says the Conversation is
// unread for Nour. It dates the row by what the web server heard, on the server's clock (lib/sidebar.mjs, conversationAt),
// so it is the one answer a test can wait on: the fake Engine's own times run on the real clock, behind the lane's (#2050).
const unreadInSidebar=async(page:Page,conversation:string)=>{
 const answer=await page.request.get(`/api/sidebar?company=${company}&person=${nour}`);
 if(!answer.ok()) return 'unanswered';
 const {chats}=await answer.json() as {chats:{id:string,unread?:boolean}[]|null};
 const chat=chats?.find(each=>each.id===conversation);
 return chat?!!chat.unread:'unlisted';
};
// A new private Conversation of Nour's with Lead: no session yet, so its first message makes one on the Engine.
const fresh=async()=>{
 const conversation=randomUUID();
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${nour}','${lead}','Lead',null)`);
 return conversation;
};
const address=(conversation:string)=>`/c/pq-learning/conversations/${conversation}`;
const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const send=async(page:Page,text:string)=>{ await box(page).fill(text); await box(page).press('Enter'); };
const replies=(page:Page)=>page.locator('.msg[data-author=agent]:not([data-live])');
const said=(page:Page)=>page.locator('.msg[data-author=person]');
const live=(page:Page)=>page.locator('li[data-live]');
const stop=(page:Page)=>page.getByRole('button',{name:'Stop Lead'});
const opening=async(page:Page,conversation:string)=>{
 await signIn(page,'manager@example.com',address(conversation));
 await expect(box(page)).toBeVisible({timeout:20000});
};
// The Turn runs on the Engine and the page follows it: its Step done, Lead working.
const working=async(page:Page,conversation:string,steps=1)=>{
 // A Conversation's first message opens its session on the Engine, which a cold app server takes longer to do.
 await expect.poll(()=>running(conversation),{timeout:30000}).toBe(true);
 // A Turn a steer cut has a line for each part (#5660): the last says what Lead does now, the first holds the Steps.
 await expect(live(page).locator('.steps__said').last()).toHaveText('Thinking',{timeout:20000});
 const line=live(page).locator('.steps__toggle:enabled').first(); if(await line.getAttribute('aria-expanded',{timeout:20000})!=='true') await line.click();
 await expect(live(page).locator('.step')).toHaveCount(steps,{timeout:20000});
 await expect(stop(page)).toBeVisible({timeout:20000});
};
// The page reloaded while the Turn runs: the request is still the person's message, the live progress is read again
// (the Steps so far, Lead still working), and the Turn itself never stopped.
const reloadMidTurn=async(page:Page,conversation:string,request:RegExp,steps=1)=>{
 expect(await running(conversation),'the Turn runs before the reload').toBe(true);
 await page.reload();
 await expect(said(page).filter({hasText:request})).toHaveCount(1,{timeout:20000});
 await working(page,conversation,steps);
};

test('1. Writing: a long message with a pasted image and a PDF is kept when the page closes, found when it opens again, and sent',async({page,context})=>{
 test.setTimeout(240000);
 const conversation=await fresh();
 await opening(page,conversation);
 const long=Array.from({length:34},(_,at)=>`Point ${at+1}: the launch brief asks for a warmer tone, shorter lines and one clear offer per post.`).join('\n');
 expect(long.length).toBeGreaterThan(3000);
 const words=`${long}\nCALL skills_list {}\nHOLD\nREPLY I read the brief and the photo: three posts are ready.`;
 await box(page).fill(words);
 // An image copied to the system clipboard and pasted with the keyboard, and a PDF chosen from "+" → "Attach a file".
 await page.evaluate(async base64=>{
  const image=new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],{type:'image/png'});
  await navigator.clipboard.write([new ClipboardItem({'image/png':image})]);
 },png().toString('base64'));
 await box(page).focus();
 await page.keyboard.press('ControlOrMeta+v');
 const brief=pdf(['Brief: Tidewater cold brew launches in May','Page two']);
 const chooser=page.waitForEvent('filechooser');
 await page.locator('.composer').getByRole('button',{name:/^More:/}).click();
 await page.getByRole('menuitem',{name:'Attach a file'}).click();
 await (await chooser).setFiles({name:'brief.pdf',mimeType:'application/pdf',buffer:brief});
 const tiles=(on:Page)=>on.locator('.composer .att');
 await expect(tiles(page)).toHaveCount(2);
 await expect(tiles(page).filter({hasText:'brief.pdf'})).toHaveCount(1);
 await expect(tiles(page).filter({hasText:'Pasted image'})).toHaveCount(1);
 // The draft is in the browser, its files written, before the page goes.
 await expect.poll(()=>page.evaluate(()=>localStorage.getItem('gtmworks:unsent')??'')).toContain('brief.pdf');
 await expect.poll(()=>page.evaluate(()=>new Promise<number>(done=>{
  const store=indexedDB.open('gtmworks-unsent',1);
  store.onupgradeneeded=()=>{ store.result.createObjectStore('files'); };
  store.onerror=()=>done(0);
  store.onsuccess=()=>{
   const db=store.result; const read=db.transaction('files').objectStore('files').getAll();
   read.onsuccess=()=>{ db.close(); done((read.result as {files:File[]}[]).flatMap(row=>row.files).length); };
   read.onerror=()=>{ db.close(); done(0); };
  };
 }))).toBe(2);
 // The page is closed; another is opened on the Conversation and finds the draft, words and files.
 await page.close();
 const again=await context.newPage();
 await again.goto(address(conversation));
 await expect(box(again)).toHaveAttribute('data-early-enter-taken','',{timeout:20000});
 await expect(box(again)).toHaveValue(words);
 await expect(again.locator('.composer__ctx').filter({hasText:'Restored your unsent message'})).toBeVisible();
 await expect(tiles(again).filter({hasText:'brief.pdf'})).toHaveCount(1);
 await expect(tiles(again).filter({hasText:'Pasted image'})).toHaveCount(1);
 await box(again).press('Enter');
 await working(again,conversation);
 await reloadMidTurn(again,conversation,/Point 34: the launch brief/);
 // The message went with both files, and still shows them after the reload.
 const sent=said(again).last();
 await expect(sent.locator('.msg-files .file-chip').filter({hasText:'brief.pdf'})).toHaveCount(1);
 await expect(sent.locator('.msg-files .file-thumb img')).toHaveCount(1);
 expect(fake.settings.chat.attached.find((each:{name:string})=>each.name==='brief.pdf')).toMatchObject({kind:'file',bytes:brief.length});
 await release(conversation);
 await expect(replies(again).last()).toContainText('three posts are ready',{timeout:30000});
 await expect(live(again)).toHaveCount(0);
 await expect(box(again)).toHaveValue('');
});

test('2. Commands and Skills: "/" lists the Agent\'s Skills, one is picked and runs on a request',async({page})=>{
 test.setTimeout(180000);
 const conversation=await fresh();
 await opening(page,conversation);
 await box(page).fill('/');
 const shown=page.getByRole('listbox',{name:'Commands and Skills'});
 await expect(shown.getByText('Skills',{exact:true})).toBeVisible({timeout:20000});
 await expect(shown.getByRole('option',{name:/\/launch-report/})).toBeVisible();
 await box(page).fill('/laun');
 await expect(shown.getByRole('option')).toHaveCount(1);
 await box(page).press('Enter');
 await expect(page.locator('.boxchips .rchip')).toHaveText('/launch-report');
 await box(page).fill('for the March launch');
 await box(page).press('Enter');
 await working(page,conversation);
 await reloadMidTurn(page,conversation,/\/launch-report for the March launch/);
 await release(conversation);
 await expect(replies(page).last()).toContainText('The launch report is written.',{timeout:30000});
 await expect(said(page).locator('.bubble')).toHaveText(['/launch-report for the March launch']);
});

test('3. Queue and steering: while the Agent works it is steered another way, a message is queued, and it is stopped',async({page})=>{
 test.setTimeout(180000);
 const conversation=await fresh();
 await opening(page,conversation);
 await send(page,'Write the ad copy for the spring sale.\nDELAY 60\nCALL skills_list {}\nHOLD\nREPLY Long copy, never seen.');
 await expect.poll(()=>running(conversation),{timeout:20000}).toBe(true);
 await expect(stop(page)).toBeVisible({timeout:20000});
 // Steer: the words go into the running Turn and wait for its Step.
 await box(page).fill('Make it shorter, one line per post.\nREPLY Shorter copy.');
 await page.getByRole('button',{name:/^Steer Lead now/}).click();
 await expect(page.locator('.steer-in')).toHaveAttribute('data-steer','waiting',{timeout:20000});
 await expect(box(page)).toHaveValue('');
 // Queue: a message sent while it works waits above the box.
 await send(page,'REPLY Then the summer sale.');
 const panel=page.getByRole('region',{name:'Queued messages'});
 await expect(panel.locator('.queue__head')).toContainText('1 queued');
 // The Agent goes on: its Step ends and the steer lands after it, as the person's own message.
 await release(conversation);
 const steer=page.locator('.msg.steer-in');
 await expect(steer).toHaveAttribute('data-steer','landed',{timeout:20000});
 await expect(steer).toContainText('Make it shorter, one line per post.');
 await working(page,conversation);
 await reloadMidTurn(page,conversation,/Write the ad copy for the spring sale\./);
 await expect(steer).toHaveAttribute('data-steer','landed',{timeout:20000});
 await expect(steer).toContainText('Make it shorter, one line per post.');
 await expect(panel.locator('.queue__head')).toContainText('1 queued',{timeout:20000});
 // Stop: the Turn ends at once, and the queue waits, paused, with the message in it.
 await stop(page).click();
 await expect.poll(()=>running(conversation),{timeout:20000}).toBe(false);
 await expect(stop(page)).toHaveCount(0,{timeout:20000});
 await expect(panel).toContainText('Paused');
 await expect(said(page).filter({hasText:'Write the ad copy for the spring sale.'})).toHaveCount(1);
 const stored=await storedOf(conversation);
 const sentToEngine=()=>(fake.settings.sessions.get(stored)?.messages??[]).filter((row:{role?:string})=>row.role==='user').map((row:{content?:unknown})=>String(row.content));
 expect(sentToEngine().some(words=>words.includes('Then the summer sale')),'the queued message waits').toBe(false);
 // Resumed, the queued message runs as its own Turn: nothing of the request was lost.
 await panel.getByRole('button',{name:'Resume'}).click();
 await expect(replies(page).last()).toContainText('Then the summer sale.',{timeout:30000});
 await expect(panel).toHaveCount(0);
});

// The page's recorders (as tests/conversation-live-voice.spec.ts keeps them): the composer's clock runs from the press,
// before the browser hands over the microphone (app/composer-mic.tsx), so the clock alone does not say a word was heard.
const recordersStub=()=>{
 const recorders:MediaRecorder[]=[];
 (window as unknown as {recorders:MediaRecorder[]}).recorders=recorders;
 const Recorder=window.MediaRecorder;
 window.MediaRecorder=class extends Recorder { constructor(...made:ConstructorParameters<typeof MediaRecorder>) { super(...made); recorders.push(this); } } as typeof MediaRecorder;
};
const recording=(page:Page)=>page.evaluate(()=>(window as unknown as {recorders:MediaRecorder[]}).recorders.some(made=>made.state==='recording'));

// The page's sounds, each one's source and state; the test ends one by hand (as tests/conversation-read-aloud.spec.ts).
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

test('4. Voice: a message dictated in Arabic is sent, and the reply is read aloud',async({page})=>{
 test.setTimeout(180000);
 const arabic='اكتب منشور الإطلاق للأسبوع ده';
 const reply='The launch post for this week is ready.';
 // The Agent's profile listens in Arabic, and the Engine's speech-to-text hears these words.
 fake.settings.profiles.get(profile)!.config={stt:{language:'ar',provider:'groq'}};
 fake.settings.transcriptionTranscript=arabic;
 const conversation=await fresh();
 await page.addInitScript(soundsStub);
 await page.addInitScript(recordersStub);
 await opening(page,conversation);
 await box(page).fill(`CALL skills_list {}\nHOLD\nREPLY ${reply}\n`);
 await box(page).focus();
 const heard=fake.settings.transcriptions.length;
 const listening=page.waitForResponse(response=>response.url().includes('/api/dictation?')&&response.request().method()==='GET');
 await page.keyboard.press('Control+Shift+Space');
 expect((await (await listening).json()).language).toBe('ar');
 await expect(page.locator('.composer.is-rec')).toBeVisible();
 const clock=page.locator('.composer__rec');
 await expect(clock).toContainText('0:01',{timeout:20000});
 // The microphone records, and the clock moves on once more after it did: a stop before then has heard nothing to
 // write, and the box gets no words (#2050's repeats in `specs`, run 49090100851).
 await expect.poll(()=>recording(page),{timeout:20000}).toBe(true);
 const shown=await clock.textContent();
 await expect(clock).not.toHaveText(shown??'',{timeout:20000});
 await page.keyboard.press('Control+Shift+Space');
 await expect(box(page)).toHaveValue(new RegExp(`${arabic}$`),{timeout:20000});
 expect(fake.settings.transcriptions.length).toBeGreaterThan(heard);
 await box(page).press('Enter');
 await working(page,conversation);
 await reloadMidTurn(page,conversation,new RegExp(arabic));
 await release(conversation);
 await expect(replies(page).last()).toContainText(reply,{timeout:30000});
 // Read aloud: the Engine's own speech route is asked for the reply's words, and the page asks a player to play.
 const speaks=()=>fake.settings.managementRequests.filter(request=>request.path===`/api/audio/speak?profile=${profile}`);
 const asked=speaks().length;
 await replies(page).last().getByRole('button',{name:'Read aloud'}).click();
 await expect.poll(()=>speaks().slice(asked).map(request=>request.body.text)).toEqual([reply]);
 await expect.poll(()=>page.evaluate(()=>(window as unknown as {sounds:{state:string}[]}).sounds.filter(sound=>sound.state==='playing').length)).toBe(1);
 await expect(page.locator('.vbar')).toContainText('Reading aloud');
});

test('5. Reading a reply: the Steps read under Hermes\'s own labels, one opens to its detail, and the reply is formatted',async({page})=>{
 test.setTimeout(180000);
 fake.settings.chat.replyFrom=()=>'## Pricing summary\n\nThe two plans, read from the sheet:\n\n| Plan | Price |\n|---|---|\n| Basic | 10 |\n| Pro | 20 |\n\n- Pro sells best\n- Basic brings new people';
 const conversation=await fresh();
 await opening(page,conversation);
 // Long enough to fill the reading width of the panel it opens in (#4474).
 const notes='pricing notes as the team wrote them after the last review, with the price of each plan, what it includes and who asked for it';
 // The Agent reaches its connected apps through Hermes's tool bridge, whose calls the Engine labels in the session's read
 // too; a direct call is labelled only on the live event, and once its Turn ends reads by its name, as before #1329.
 await send(page,`Summarise our pricing.\nCALL tool_call {"calls":[{"name":"connectors__google-sheets__read_rows","arguments":{"preview":"Pricing sheet"}},{"name":"connectors__notion__search_pages","arguments":{"preview":"${notes}"}}]}\nHOLD\nREPLY x`);
 await working(page,conversation,2);
 const labels=['Google Sheets · read rows','Notion · search pages'];
 const steps=(on:Page)=>on.locator('li[data-live] .steps__list .step .step__label');
 const opened=async(scope:ReturnType<Page['locator']>)=>{ const toggle=scope.locator('.steps__toggle'); if(await toggle.getAttribute('aria-expanded')!=='true') await toggle.click(); };
 await opened(live(page));
 await expect(steps(page)).toHaveText(labels);
 await reloadMidTurn(page,conversation,/Summarise our pricing\./,2);
 await opened(live(page));
 await expect(steps(page)).toHaveText(labels);
 // One Step opens to its detail: what it was called with.
 await live(page).getByRole('button',{name:/^Google Sheets · read rows/}).click();
 await expect(live(page).locator('.sdet')).toContainText('Pricing sheet',{timeout:20000});
 await release(conversation);
 const reply=replies(page).last();
 await expect(reply.getByRole('heading',{name:'Pricing summary'})).toBeVisible({timeout:30000});
 const table=reply.getByRole('table');
 await expect(table.getByRole('row')).toHaveCount(3);
 await expect(table.getByRole('row').nth(2)).toHaveText(/Pro\s*20/);
 await expect(reply.locator('ul > li')).toHaveText(['Pro sells best','Basic brings new people']);
 // The finished Steps still read under Hermes's labels, and one still opens to its detail.
 await opened(reply);
 await expect(reply.locator('.steps__list .step .step__label')).toHaveText(labels);
 // The Step opened while the Agent worked is still open, on what it was called with: the stored reply keeps the live turn's
 // elements (#5124), so each panel is looked for in its own Step.
 const sheet=reply.locator('.steps__list .step').nth(0), notion=reply.locator('.steps__list .step').nth(1);
 await expect(sheet.locator('.sdet')).toContainText('Pricing sheet');
 await expect(notion.locator('.sdet')).toHaveCount(0);
 // The live turn told this Step's detail too, so the session's own answer is read beside what the panel shows.
 const read=page.waitForResponse(response=>response.url().includes('/api/conversation-step?'));
 await reply.getByRole('button',{name:/^Notion · search pages/}).click();
 const answer=await (await read).json();
 expect(answer.state).toBe('found');
 expect(JSON.stringify(answer.detail)).toContain('pricing notes');
 await expect(notion.locator('.sdet')).toContainText('pricing notes',{timeout:20000});
 // Its panel is beneath its name and state at every width, the side panel open or folded, and on a right-to-left page (#4474).
 await notion.locator('.step__open').click();
 await opensBeneath(page,notion);
 await page.evaluate(()=>{ document.documentElement.dir='rtl'; });
 await expect(notion).toHaveCSS('direction','rtl');
 await opensBeneath(page,notion);
});

test('6. Acting on a message: a reply is copied, a sent message edited and rerun, and a reply branched into a new Conversation',async({page})=>{
 test.setTimeout(240000);
 const conversation=await fresh();
 await opening(page,conversation);
 await send(page,'Draft the welcome email.\nREPLY Welcome to Tidewater, here is your first offer.');
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 await send(page,'Now the second email.\nREPLY Second email: the brewing guide.');
 await expect(replies(page)).toHaveCount(2,{timeout:20000});
 // Copy a reply.
 await replies(page).nth(1).hover();
 await replies(page).nth(1).getByRole('button',{name:'Copy',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe('Second email: the brewing guide.');
 // Edit the first message and rerun from it: what came after leaves the Conversation.
 const first=said(page).nth(0);
 await first.hover();
 await first.getByRole('button',{name:'Edit',exact:true}).click();
 await page.getByRole('textbox',{name:/^Edit your .+ message$/}).fill('Draft a shorter welcome email.\nCALL skills_list {}\nHOLD\nREPLY Welcome! Your first cold brew is on us.');
 await page.getByRole('button',{name:'Rerun from this prompt'}).click();
 await working(page,conversation);
 await reloadMidTurn(page,conversation,/Draft a shorter welcome email\./);
 await release(conversation);
 await expect(replies(page)).toHaveCount(1,{timeout:30000});
 await expect(replies(page).first()).toContainText('Your first cold brew is on us.');
 await expect(page.getByText('Second email: the brewing guide.')).toHaveCount(0);
 // Branch a new Conversation from the reply.
 const reply=replies(page).first();
 await reply.hover();
 await reply.getByRole('button',{name:/^More for Lead’s .+ reply$/}).click();
 await page.getByRole('menuitem',{name:/Branch into a new Conversation/}).click();
 await page.getByRole('dialog',{name:'Branch into a new Conversation?'}).getByRole('button',{name:'Branch',exact:true}).click();
 await expect(page).not.toHaveURL(new RegExp(conversation),{timeout:20000});
 const branch=new URL(page.url()).pathname.split('/').at(-1)!;
 await expect(replies(page)).toHaveCount(1,{timeout:20000});
 await expect(replies(page).first()).toContainText('Your first cold brew is on us.');
 expect((await laneRowsAsync(`select person_id,agent_id from public.conversations where id='${branch}'`))[0]).toMatchObject({person_id:nour,agent_id:lead});
});

async function pressSearchKey(page:Page) {
 await page.keyboard.press('Control+k');
 await expect(page.getByRole('dialog',{name:'Search'})).toBeVisible();
}

test('7. The list: a Conversation is renamed, pinned, marked unread, searched for and found',async({page})=>{
 test.setTimeout(180000);
 // The lane's web server clock is moved ahead of the database's, as other tests on the lane move it too (#2904): the
 // Conversation's activity is timed by the server that heard it, and a read must still cover it, or the row stays unread.
 await moveServerClockOn(20000);
 const conversation=await fresh();
 await opening(page,conversation);
 // The Turn is held before its first model call (`DELAY`): Nour leaves before the Agent's Step lands, so the Step is
 // newer than all she read, and the row says unread on its own (#2050).
 await send(page,'Plan the webinar invite.\nDELAY 60\nCALL skills_list {}\nHOLD\nREPLY The webinar invite is planned.');
 await expect.poll(()=>running(conversation),{timeout:30000}).toBe(true);
 await expect(stop(page)).toBeVisible({timeout:20000});
 // Renamed and pinned from the list, away from the Conversation, while its Turn runs.
 await page.goto('/c/pq-learning/home');
 const row=page.locator('#sb-recent .thread-row').filter({has:page.locator(`a[href="${address(conversation)}"]`)});
 await expect(row).toBeVisible({timeout:20000});
 const menu=async(name:RegExp|string)=>{ await row.hover(); await row.getByRole('button',{name:/^More: /}).click(); await page.getByRole('menuitem',{name}).click(); };
 await menu('Rename');
 const field=page.getByRole('dialog',{name:'Rename the conversation'}).getByLabel('Name');
 await field.fill('Webinar invite');
 await field.press('Enter');
 await expect(row).toContainText('Webinar invite',{timeout:20000});
 await menu(/^Pin/);
 await expect(page.locator('.thread-group--pin')).toContainText('Webinar invite',{timeout:20000});
 // The Agent's Step lands now, after Nour left: the row says so on its own.
 await release(conversation);
 await expect(row.locator('a.is-unread')).toHaveCount(1,{timeout:20000});
 // A reload while the Turn runs keeps the name and the pin.
 expect(await running(conversation)).toBe(true);
 await page.reload();
 await expect(page.locator('.thread-group--pin')).toContainText('Webinar invite',{timeout:20000});
 // Searched for, it is found and opens on its request and its live Turn.
 const find=async()=>{
  await pressSearchKey(page);
  await page.getByRole('combobox',{name:'Search'}).fill('webinar');
  await page.getByRole('option',{name:/Webinar invite/}).click();
  await expect(page).toHaveURL(new RegExp(`${address(conversation)}$`),{timeout:20000});
 };
 await find();
 await expect(said(page).filter({hasText:'Plan the webinar invite.'})).toHaveCount(1,{timeout:20000});
 await working(page,conversation);
 await reloadMidTurn(page,conversation,/Plan the webinar invite\./);
 await release(conversation);
 await expect(replies(page).last()).toContainText('The webinar invite is planned.',{timeout:30000});
 // Read while it was open: the page marks the reply read on the sidebar's next poll (#1479), so the row it leaves is read.
 // The Turn's end is heard after its reply is drawn, and the read must cover it too: the Turn is waited out first, then
 // the sidebar's own answer, which dates the row by the last thing the server heard, not the database's read time.
 await expect.poll(()=>running(conversation),{timeout:20000}).toBe(false);
 await expect.poll(()=>unreadInSidebar(page,conversation),{timeout:20000}).toBe(false);
 // Read now, it is marked unread from the list, and stays so after a reload.
 await page.goto('/c/pq-learning/home');
 await expect(row.locator('a.is-unread')).toHaveCount(0,{timeout:20000});
 await menu(/Mark as unread/);
 await expect(row.locator('a.is-unread')).toHaveCount(1,{timeout:20000});
 await page.reload();
 await expect(row.locator('a.is-unread')).toHaveCount(1,{timeout:20000});
 await expect(page.locator('.thread-group--pin')).toContainText('Webinar invite');
 // Found again by search, it opens on the whole exchange, named as it was renamed, and reads it.
 await find();
 await expect(page.getByRole('heading',{level:1,name:/^Webinar invite/})).toBeVisible({timeout:20000});
 await expect(said(page).filter({hasText:'Plan the webinar invite.'})).toHaveCount(1,{timeout:20000});
 await expect(replies(page).last()).toContainText('The webinar invite is planned.');
 await expect(row.locator('a.is-unread')).toHaveCount(0,{timeout:20000});
});
