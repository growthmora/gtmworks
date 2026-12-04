// The seven seeded tasks of spec #1460, walked as a marketing manager would (manager@example.com, a Manager of RS
// Learning), inside one private Conversation with Lead, on the app `npm run cloud:up` starts (#1461). Each step of a task
// is tried in order and recorded done or not, with what the page showed; a task passes when every step is done inside
// gtmworks. It changes nothing but the seeded install's Conversations. The record it made is ../conversation-itself.md.
//   node docs/measurements/conversation-itself/walk.mjs [--out DIR]   (default $TMPDIR/gtmworks-cloud/tasks)
// The fake Engine must give a Turn Steps, paced, and a formatted reply: before `npm run cloud:up`, add to
// scripts/cloud-hermes.mjs (and take it out again afterwards) the three lines of "How it was measured" in the record.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const origin='http://127.0.0.1:3000';
const outAt=process.argv.indexOf('--out');
const out=resolve(outAt>=0?process.argv[outAt+1]:join(tmpdir(),'gtmworks-cloud','tasks'));
mkdirSync(out,{recursive:true});
const pdf=join(out,'brief.pdf');
writeFileSync(pdf,'%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
// A fake microphone, so pressing the mic records rather than being refused by the headless browser.
const browser=await chromium.launch({args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
const context=await browser.newContext({viewport:{width:1400,height:900},locale:'en-US'});
let page=await context.newPage();
await page.goto(`${origin}/sign-in`);
for(let attempt=0;attempt<5;attempt++) {
 try {
  await page.getByLabel('Email',{exact:true}).fill('manager@example.com');
  await page.getByLabel('Password',{exact:true}).fill('local-seed-password');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.waitForURL(url=>!url.pathname.startsWith('/sign-in'),{timeout:20000}); break;
 } catch { if(attempt===4) throw new Error('manager@example.com could not sign in'); await page.reload(); }
}
const results=[];
const slug='rs-learning'; const named=`Competitor pricing ${Date.now()%100000}`;
const box=()=>page.getByRole('textbox',{name:'Message'});
const send=()=>page.getByRole('button',{name:'Send',exact:true});
const wait=ms=>page.waitForTimeout(ms);
const idle=async()=>{ let quiet=0; for(let i=0;i<300&&quiet<4;i++){ quiet=await page.getByRole('button',{name:/^Stop /}).isVisible().catch(()=>false)?0:quiet+1; await wait(1000);} };
let shot=0; const snap=async name=>{ const f=`${out}/${String(++shot).padStart(2,'0')}-${name}.png`; await page.screenshot({path:f}); return f; };
// The items of the menu a press opened, read and closed again.
const menuItems=async open=>{ await open(); await wait(300); const items=await page.getByRole('menuitem').allInnerTexts(); await page.keyboard.press('Escape'); return items; };
// The sidebar row's own menu of the renamed Conversation, shown on hover.
const rowMenu=async()=>{ await page.getByRole('link',{name:named}).first().hover(); await page.getByRole('button',{name:`More: ${named}`,exact:true}).click({force:true}); };
async function task(n,name,steps){
 const rec={n,name,steps:[]};
 for(const [label,fn] of steps){
  let ok=false,note='';
  try{ const r=await fn(); ({ok,note}=r); }catch(e){ note=`error: ${String(e.message).split('\n')[0]}`; }
  rec.steps.push({step:label,ok,note,shot:await snap(`t${n}-${rec.steps.length+1}`)});
  console.log(`T${n} ${ok===null?'·':ok?'✓':'✗'} ${label}${note?` — ${note}`:''}`);
 }
 // A step not checked here (ok null) is neither done nor failed: the task's failure is the first step that could not be done.
 rec.passed=rec.steps.every(s=>s.ok===true); rec.failedAt=rec.steps.find(s=>s.ok===false)?.step??null;
 results.push(rec);
}
// The one private Conversation the tasks run in.
await page.goto(`${origin}/c/${slug}/chat`); await wait(2500);
await box().fill('Compare the pricing pages of our three competitors'); await send().click();
await page.waitForURL(/conversations\//); const chat=page.url(); console.log('conversation',chat);
await idle(); await wait(1000);

// 5. Reading a reply (uses the Turn just run: three Steps and a reply with a heading, a table and a list)
await task(5,'Reading a reply',[
 ['Follow the Steps under Hermes’s own plain labels',async()=>{
  await page.getByRole('button',{name:/^Used \d+ tools?/}).last().click(); await wait(500);
  const lines=await page.locator('.step__label').allInnerTexts();
  const raw=lines.some(l=>/^(terminal|browser_navigate|write_file)\b/.test(l));
  return {ok:!raw,note:`Step lines read: ${lines.map(l=>`“${l.replace(/\s+/g,' ')}”`).join(', ')}`};
 }],
 ['Open one Step for its detail',async()=>{
  const step=page.locator('.step').first(); const buttons=await step.locator('button, summary, [aria-expanded]').count();
  return {ok:buttons>0,note:buttons?'':'a Step line has nothing to open: no button, no detail'};
 }],
 ['Read the reply formatted (headings and a table)',async()=>{
  const msgs=page.getByRole('list',{name:'Messages'});
  const headings=await msgs.getByRole('heading').count(); const tables=await msgs.getByRole('table').count();
  const all=await msgs.innerText(); const at=all.indexOf('## Pricing'); const text=(at<0?all.slice(-160):all.slice(at,at+120)).replace(/\s+/g,' ');
  return {ok:headings>0&&tables>0,note:`${headings} heading(s), ${tables} table(s); the reply reads “${text}…”`};
 }],
]);

// 6. Acting on a message
await task(6,'Acting on a message',[
 ['Copy a reply',async()=>{
  const last=page.getByRole('list',{name:'Messages'}).getByRole('listitem').last(); await last.hover();
  const n=await page.getByRole('button',{name:/copy/i}).count(); return {ok:n>0,note:n?'':'no Copy on or under the reply (hovered too)'};
 }],
 ['Edit a sent message and rerun from it',async()=>{
  const mine=page.getByRole('list',{name:'Messages'}).getByRole('listitem').first(); await mine.hover();
  const n=await mine.getByRole('button',{name:/edit/i}).count(); return {ok:n>0,note:n?'':'no Edit on a sent message'};
 }],
 ['Branch a new Conversation from a reply',async()=>{
  const last=page.getByRole('list',{name:'Messages'}).getByRole('listitem').last(); await last.hover();
  let n=await page.getByRole('button',{name:/branch/i}).count();
  const items=await menuItems(()=>page.getByRole('button',{name:'More: this conversation'}).click());
  n+=items.filter(i=>/branch/i.test(i)).length;
  return {ok:n>0,note:n?'':`no Branch on the reply; the Conversation’s menu holds only ${items.map(i=>`“${i.trim()}”`).join(', ')}`};
 }],
]);

// 2. Commands and Skills
await task(2,'Commands and Skills',[
 ['Type “/” and see the list',async()=>{
  await box().click(); await box().fill(''); await box().pressSequentially('/'); await wait(500);
  const list=page.getByRole('listbox'); const shown=await list.isVisible().catch(()=>false);
  const rows=shown?await list.getByRole('option').allInnerTexts():[];
  return {ok:shown,note:shown?`the list holds ${rows.map(r=>`“${r.replace(/\s+/g,' ')}”`).join(', ')}`:'nothing opens: a Manager has no commands in the box (only an Administrator gets “/agent”)'};
 }],
 ['Pick one of the Agent’s Skills from the list',async()=>{
  const rows=await page.getByRole('listbox').getByRole('option').allInnerTexts().catch(()=>[]);
  const skill=rows.filter(r=>!/^\/agent/.test(r.trim()));
  return {ok:skill.length>0,note:skill.length?'':'no Skill is listed'};
 }],
 ['Run it on a request',async()=>({ok:null,note:'not reached: nothing could be picked'})],
]);
await box().fill('');

// 3. Queue and steering (a Turn is started; its three Steps take about 12 seconds)
await task(3,'Queue and steering',[
 ['Steer the Agent another way while it works',async()=>{
  await box().fill('Now look at the enterprise plans'); await send().click(); await wait(3000);
  const working=await page.getByRole('button',{name:/^Stop /}).isVisible();
  const steer=await page.getByRole('button',{name:/steer/i}).count();
  return {ok:working&&steer>0,note:`Turn running: ${working}; ${steer?'a Steer control is there':'no Steer control while the Agent works'}`};
 }],
 ['Queue a message',async()=>{
  await box().fill('/steer only the enterprise plans, please'); await send().click(); await wait(1500);
  const queued=await page.getByText('It’ll read this after the current reply').count();
  const plain=await page.getByRole('list',{name:'Messages'}).getByText('/steer only the enterprise plans, please',{exact:true}).count();
  const above=await page.getByText(/\d+ queued/i).count();
  return {ok:queued>0,note:`${queued?'the message shows in the transcript as read after the current reply':'no queued line'}; ${above?'“N queued” above the box':'no queue above the box (no “N queued”, no edit or remove)'}; ${plain?'the typed “/steer …” shows in the transcript as a plain message of mine, not steering the running Turn':'the typed “/steer …” is not in the transcript'}`};
 }],
 ['Stop',async()=>{
  const stop=page.getByRole('button',{name:/^Stop /}); if(!await stop.isVisible()) return {ok:false,note:'the Turn already ended'};
  const pressed=Date.now(); await stop.click(); await wait(3000);
  const goesOn=await stop.isVisible();
  const stopped=await page.getByText(/^Stopped\./).first().waitFor({timeout:240000}).then(()=>Math.round((Date.now()-pressed)/1000),()=>null);
  return {ok:!goesOn&&stopped!==null,note:goesOn?`the Turn it was on stopped, but the Agent went straight on with the queued message (the queue does not pause on Stop); the page said “Stopped” ${stopped===null?'not within 4 minutes':`only ${stopped} seconds after the press`}`:`the Turn stopped (“Stopped.” after ${stopped} s)`};
 }],
]);
await idle(); await wait(2000);

// 1. Writing
await task(1,'Writing',[
 ['Write a long message',async()=>{
  const long='Draft the brief for the spring campaign. '.repeat(90); await box().fill(long);
  return {ok:(await box().inputValue()).length===long.length,note:`${long.length} characters in the box`};
 }],
 ['Paste an image into the message',async()=>{
  await box().focus();
  await page.evaluate(async()=>{ const bytes=await (await fetch('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==')).blob();
   const data=new DataTransfer(); data.items.add(new File([bytes],'chart.png',{type:'image/png'}));
   document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true})); });
  await wait(800); const n=await page.locator('.file-thumb, .file-chip').count();
  return {ok:n>0,note:n?'':'the pasted image is not attached: the box has no paste of files'};
 }],
 ['Attach a PDF',async()=>{
  await page.getByRole('button',{name:/^More: call someone, attach/}).click(); await wait(300);
  const chooser=page.waitForEvent('filechooser',{timeout:5000});
  await page.getByRole('menuitem',{name:/attach/i}).click(); const fc=await chooser; await fc.setFiles(pdf); await wait(800);
  const refused=await page.getByText(/can.t|only images|isn.t/i).allInnerTexts().catch(()=>[]);
  const n=await page.locator('.file-chip').filter({hasText:'brief.pdf'}).count();
  return {ok:n>0,note:n?'':`the PDF is refused${refused.length?`: “${refused[0].trim()}”`:''}`};
 }],
 ['Close the page, reopen it and find the draft',async()=>{
  await page.close(); page=await context.newPage(); await page.goto(chat); await wait(3000);
  const kept=(await box().inputValue()).length; return {ok:kept>100,note:kept?`${kept} characters back`:'the box is empty: the draft is gone'};
 }],
 ['Send',async()=>{ const can=await send().isEnabled({timeout:5000}).catch(()=>false); return {ok:can,note:can?'':'Send is off: the draft, the image and the PDF are gone'}; }],
]);

// 4. Voice
await task(4,'Voice',[
 ['Dictate a message in Arabic',async()=>{
  const mic=page.getByRole('button',{name:/^Voice dictation/}); await mic.click(); await wait(1500);
  const said=(await page.locator('main').innerText()).match(/[^\n]*(speech|dictation|microphone|voice)[^\n]*/i)?.[0]??'';
  await page.keyboard.press('Escape');
  return {ok:null,note:`not checked: the mic records (dictation is built, vault decision 0075), but a transcript needs the Company's speech-to-text provider, which a local install without outside calls cannot reach${said?`; the page says “${said.trim()}”`:''}`};
 }],
 ['Hear the reply read aloud',async()=>{
  const last=page.getByRole('list',{name:'Messages'}).getByRole('listitem').last(); await last.hover();
  const n=await page.getByRole('button',{name:/read aloud|listen|speak/i}).count();
  return {ok:n>0,note:n?'':'no Read aloud on a reply, and no setting to read every reply'};
 }],
]);

// 7. The list
await task(7,'The list',[
 ['Rename a Conversation',async()=>{
  await page.getByRole('button',{name:'More: this conversation'}).click(); await page.getByRole('menuitem',{name:'Rename the conversation'}).click();
  const field=page.getByRole('textbox',{name:'Name'}); await field.fill(named); await page.getByRole('button',{name:'Save',exact:true}).click();
  const n=await page.getByRole('link',{name:named}).first().waitFor({timeout:15000}).then(()=>1,()=>0); return {ok:n>0,note:n?`the sidebar row reads “${named}”`:'the new name is not in the list'};
 }],
 ['Pin it',async()=>{
  const items=await menuItems(rowMenu);
  const n=items.filter(i=>/pin/i.test(i)).length; return {ok:n>0,note:n?'':`no Pin; the row’s menu holds ${items.map(i=>`“${i.trim()}”`).join(', ')}`};
 }],
 ['Mark it unread',async()=>{
  const items=await menuItems(rowMenu);
  const n=items.filter(i=>/unread/i.test(i)).length; return {ok:n>0,note:n?'':'no “Mark as unread” on the row or in the Conversation’s menu'};
 }],
 ['Search for it and find it',async()=>{
  await page.getByRole('button',{name:'Search chats'}).click(); await page.getByRole('searchbox',{name:'Search chats'}).fill('pricing'); await wait(800);
  const n=await page.getByRole('link',{name:named}).count(); return {ok:n>0,note:n?'found by its title in the sidebar search':'not found'};
 }],
]);

writeFileSync(join(out,'results.json'),JSON.stringify({conversation:chat,results},null,1));
await browser.close();
