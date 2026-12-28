// The twenty-second ten: somebody who works in four Companies, at 1440x900, in a Company with a year of work:
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/year.mjs
//   bash lab/measure/companies/prepare.sh <repository> && node lab/measure/twentysecond.mjs [out.json] [211,212]
//   bash lab/measure/companies/restore.sh
// A morning look over all four, from a chat in one to a chat in another, an Agent of another one asking, a link from a mail,
// two tabs, a teammate and an Agent taken into a second one, a thing said last week. Run prepare.sh again before each run:
// tasks 218 and 219 leave what the next run would find there. STEPS=1 prints each press and what was seen; SHOTS=<folder>
// keeps pictures.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { signIn, Walk, origin } from './walk.mjs';

const [out,only]=[process.argv[2],process.argv[3]?.split(',').map(Number)];
const sql=text=>execFileSync('docker',['exec','-i','supabase_db_repo','psql','-U','supabase_admin','-d','postgres','-At','-v','ON_ERROR_STOP=1'],{input:text,encoding:'utf8'}).trim();
const co=slug=>`${origin}/c/${slug}`, pause=(page,ms)=>page.waitForTimeout(ms), main=page=>page.locator('.app-content'), box=page=>main(page).getByRole('textbox',{name:'Message',exact:true}).first();
const shot=async(page,name)=>{ if(process.env.SHOTS) await page.screenshot({path:join(process.env.SHOTS,`${name}.png`)}); };
/** The three small Companies' Engines (companies/engines.mjs). */
const small=async code=>{ const answer=await fetch('http://127.0.0.1:8656/eval',{method:'POST',body:JSON.stringify({code})}); if(!answer.ok) throw new Error(await answer.text()); return answer.json(); };
const names=Object.fromEntries(['copperleaf-coffee','rs-learning','rs-consultations','aleem'].map(slug=>[slug,sql(`select name from public.companies where slug='${slug}'`)]));
const railCo=page=>page.locator('button.rail-co');
const inCo=(page,slug,what)=>()=>page.waitForURL(u=>u.pathname.startsWith(`/c/${slug}/`),{timeout:20000}).then(()=>page.locator(`button.rail-co[title="${names[slug]}"]`).waitFor({timeout:20000})).then(()=>what.first().waitFor({timeout:20000}));
const switchTo=async(walk,page,slug,what=box(page))=>{ const item=page.getByRole('menuitem',{name:names[slug],exact:true}); await walk.press('Company button',railCo(page),item); await walk.press(slug,item,inCo(page,slug,what)); };
const sideRow=(page,title)=>page.getByRole('link',{name:new RegExp('^'+title)}).first();
const inbox=page=>page.getByRole('link',{name:/^Inbox/}).first();
const badge=async page=>({inbox:(await inbox(page).getAttribute('aria-label').catch(()=>''))??'',waiting:await page.locator('.sidebar, aside, nav').getByText('Waiting on you').count()});
const half='Qv half a sentence about the second';
const goHome=async page=>{ await page.goto(`${co('copperleaf-coffee')}/chats`); await box(page).waitFor(); await pause(page,2000); };
/** Opens, as its address does, the chat of the Company in view whose name in the list starts with `start`. */
const openChat=async(page,start)=>page.goto(origin+await sideRow(page,start).getAttribute('href'));
const tasks={
 211:['See which of the four Companies has something waiting, and open the first of it',async page=>{ await goHome(page); await page.goto(origin+'/'); await box(page).waitFor(); await pause(page,2000); },async(walk,page,note)=>{
  note.landed=new URL(page.url()).pathname; note.badges={'copperleaf-coffee':await badge(page)};
  for(const slug of ['rs-learning','rs-consultations','aleem']) { await switchTo(walk,page,slug); await pause(page,1500); note.badges[slug]=await badge(page); await shot(page,`211-${slug}`); }
  walk.carry('which of the four had something, and how many: no screen says it for more than the Company in view');
  await switchTo(walk,page,'rs-learning'); const waits=sideRow(page,'Qv ad set'); await walk.press('The waiting chat',waits,page.getByRole('group',{name:'Qv which audience first?'})); }],
 212:['From a chat of one Company to a chat of another by its name, and back to the place and the words',async page=>{ await goHome(page); await openChat(page,'Qv newsletter'); await box(page).waitFor(); await page.getByText('Angle 40:').last().waitFor(); await pause(page,1500);
   await page.mouse.move(700,450); for(let n=0;n<8;n++) { await page.mouse.wheel(0,-150); await pause(page,80); } await pause(page,800); await box(page).click(); await page.keyboard.type(half); await pause(page,600); },async(walk,page,note)=>{
  const seen=()=>page.evaluate(()=>Math.round(document.querySelector('.app-content .transcript')?.scrollTop??-1));
  note.before=await seen();
  await switchTo(walk,page,'rs-learning'); await walk.press('The chat by its name',sideRow(page,'Qv webinar outline'),page.getByText('Three parts: the problem').last());
  await switchTo(walk,page,'copperleaf-coffee'); note.landsOn=new URL(page.url()).pathname.split('/').slice(3).join('/'); await shot(page,'212-back-switch');
  const tab=page.locator('.chat-tab, [role=tab]').filter({hasText:'Qv newsletter'}); const way=await tab.count()?tab:sideRow(page,'Qv newsletter'); note.way=await tab.count()?'its tab':'its row';
  await walk.press('Back to the chat',way,page.getByText('Angle 40:').last()); await pause(page,1500); note.after=await seen(); note.words=await box(page).inputValue(); await shot(page,'212-back-chat');
  if(note.after!==note.before) walk.carry(`the place in the chat: was at ${note.before}px, comes back at ${note.after}px`); if(note.words!==half) walk.carry(`the words half written: the box holds "${note.words}"`); }],
 213:['Answer what waits in two Companies: a question in one, a review in the other',goHome,async(walk,page,note)=>{
  await switchTo(walk,page,'rs-learning'); const card=page.getByRole('group',{name:'Qv which audience first?'}); await walk.press('The waiting chat',sideRow(page,'Qv ad set'),card); await walk.press('Founders',card.getByRole('button',{name:/Founders/}),page.getByText('Done for that audience.').last());
  await switchTo(walk,page,'rs-consultations'); await walk.press('Inbox',inbox(page),main(page).getByText('Qv case study draft for the clinic')); const task=page.locator('dialog.cw'); await walk.press('The review',main(page).getByText('Qv case study draft for the clinic'),task.getByRole('button',{name:'Pass'})); await shot(page,'213-review'); await walk.press('Pass',task.getByRole('button',{name:'Pass'}),()=>task.getByRole('button',{name:'Pass'}).waitFor({state:'hidden'})); }],
 214:['An answer one client’s Agent wrote, taken as the start for another client’s Agent',async page=>{ await goHome(page); await openChat(page,'Qv subscriber'); await page.getByText('Warm, short, and one clear').last().waitFor(); await pause(page,1500); },async(walk,page,note)=>{
  const reply=page.getByText('Warm, short, and one clear').last(); await reply.hover(); const copy=main(page).getByRole('button',{name:/^Copy/}).last(); await walk.press('Copy the answer',copy);
  await switchTo(walk,page,'rs-consultations'); await walk.press('New chat',page.getByRole('link',{name:'New chat'}).first(),inCo(page,'rs-consultations',page.getByRole('textbox',{name:'Message'}))); await page.waitForURL(/\/chat$/); await box(page).waitFor(); await pause(page,600);
  await walk.type(box(page),'Start from this: '); await box(page).focus(); await walk.key('Paste','Control+V'); note.box=await box(page).inputValue(); await walk.key('Send','Enter',page.getByText('Reply to:').last());
  walk.carry('the answer, on the clipboard'); await shot(page,'214-sent'); }],
 215:['An Agent of another Company asks while you work in this one: learn of it, go there, come back',async page=>{ await goHome(page); await page.goto(`${co('rs-learning')}/chat`); await box(page).waitFor(); await pause(page,1500); await box(page).fill('Qv budget line\nDELAY 30\nCALL clarify {"question":"Qv which budget?","choices":["Low","High"]}\nREPLY Noted.'); await page.keyboard.press('Enter'); await pause(page,2500); await goHome(page); await openChat(page,'Qv subscriber'); await page.getByText('Warm, short, and one clear').last().waitFor(); await pause(page,2000); },async(walk,page,note)=>{
  const state=async()=>({title:await page.title(),co:await railCo(page).getAttribute('title'),inbox:await inbox(page).getAttribute('aria-label'),waiting:await page.getByText('Waiting on you').count(),words:(await page.locator('body').innerText()).includes('Qv budget')});
  note.before=await state(); note.released=await small(`const chat=engines['rs-learning'].settings.chat; const held=[...chat.held.keys()]; for(const one of held) chat.release(one); return held.length;`);
  await pause(page,20000); note.after20s=await state(); await shot(page,'215-in-copperleaf');
  walk.carry('to go and look: nothing in this Company says an Agent of another one asks (title, badge, bell, list unchanged after 20 s)');
  await switchTo(walk,page,'rs-learning'); await walk.press('The waiting chat',sideRow(page,'Qv budget line'),page.getByRole('group',{name:'Qv which budget?'})); await walk.press('Low',page.getByRole('group',{name:'Qv which budget?'}).getByRole('button',{name:/Low/}),page.getByText('Noted.').last());
  await switchTo(walk,page,'copperleaf-coffee'); note.landsOn=new URL(page.url()).pathname.split('/').slice(3).join('/'); await walk.press('Back to the chat',page.locator('.chat-tab, [role=tab]').filter({hasText:'Qv subscriber'}).or(sideRow(page,'Qv subscriber')).first(),page.getByText('Warm, short, and one clear').last()); }],
 216:['A link to another Company’s card, pressed in a mail: read it, answer on it, go on where you were',async page=>{ await goHome(page); await openChat(page,'Qv subscriber'); await box(page).waitFor(); await pause(page,1500); await box(page).click(); await page.keyboard.type(half); await pause(page,600); },async(walk,page,note)=>{
  const tab=await page.context().newPage(); tab.setDefaultTimeout(20000); walk.presses++; walk.steps.push('presses the link in the mail');
  const frame=tab.frameLocator('iframe').first(); const comment=frame.getByRole('button',{name:'Write a comment…'}).first();
  await walk.timed('the card',()=>tab.goto(`${co('rs-learning')}/plan/c/${sql(`select id from plan_board.cards where name='Qv confirm the webinar date'`)}`),comment); await pause(tab,1000); note.title=await tab.title(); note.url=tab.url(); await shot(tab,'216-card');
  await walk.press('Write a comment',comment,frame.getByRole('textbox',{name:/comment/i})); await tab.keyboard.type('Qv Thursday works.'); walk.typed+=18; await walk.press('Comment',frame.getByRole('button',{name:'Comment',exact:true}),frame.getByText('Qv Thursday works.').first());
  walk.presses++; walk.steps.push('closes the tab'); await tab.close(); await pause(page,800);
  note.firstTab={url:new URL(page.url()).pathname,words:await box(page).inputValue(),co:await railCo(page).getAttribute('title')};
  const fresh=await page.context().newPage(); await fresh.goto(origin+'/'); await fresh.waitForURL(/\/c\//); note.anewOpens=new URL(fresh.url()).pathname; await fresh.close(); }],
 217:['Two Companies in two tabs: tell them apart, write in each, load one again',async page=>{ await page.goto(`${co('rs-learning')}/chats`); await box(page).waitFor(); await pause(page,1500); },async(walk,page,note)=>{
  const two=await page.context().newPage(); two.setDefaultTimeout(20000); await two.goto(`${co('rs-consultations')}/chats`); await box(two).waitFor(); await pause(two,1500);
  const facts=async p=>({title:await p.title(),icon:await p.evaluate(()=>[...document.querySelectorAll('link[rel*=icon]')].map(l=>l.getAttribute('href'))[0]),letter:(await railCo(p).innerText()).trim(),nameOnPage:await p.evaluate(n=>document.body.innerText.includes(n),names[new URL(p.url()).pathname.split('/')[2]]),url:new URL(p.url()).pathname});
  note.one=await facts(page); note.two=await facts(two); await shot(page,'217-rs-learning'); await shot(two,'217-rs-consultations');
  if(note.one.title===note.two.title&&note.one.letter===note.two.letter) walk.carry(`which tab is which client: the same title "${note.one.title}", the same icon, the same letter "${note.one.letter}", the name nowhere on the page`);
  await walk.type(box(page),'Qv words for the first tab'); await walk.type(box(two),'Qv words for tab two.');
  await walk.timed('load again',()=>page.reload(),()=>box(page).waitFor()); walk.presses++; await pause(page,1500); note.reloaded={url:new URL(page.url()).pathname,words:await box(page).inputValue()}; note.otherWords=await box(two).inputValue(); await two.close(); await box(page).fill(''); }],
 218:['Bring a teammate who works in one Company into a second',goHome,async(walk,page,note)=>{
  await switchTo(walk,page,'rs-consultations'); await walk.press('Settings',page.getByRole('link',{name:'Settings'}).first(),page.getByRole('link',{name:'Members',exact:true}));
  const add=page.getByRole('button',{name:/Add someone from another company/}); await walk.press('Members',page.getByRole('link',{name:'Members',exact:true}),add);
  await walk.press('Add someone from another company',add,page.locator('#addm-person')); note.form=(await page.locator('section.inv-sec').last().innerText()).replace(/\n+/g,' | '); note.chosen=await page.locator('#addm-person option:checked').innerText();
  note.companyNamedOnPage=(await main(page).innerText()).includes(names['rs-consultations']); await shot(page,'218-form');
  await walk.press('Add member',page.getByRole('button',{name:'Add member'}),page.getByText(/Jonah Reed/).last()); await pause(page,1000); await shot(page,'218-added'); }],
 219:['Give a second Company an Agent like one in the first',async page=>{ await goHome(page); },async(walk,page,note)=>{
  await walk.press('Agents',page.getByRole('link',{name:/^Agents/}).first(),page.getByRole('link',{name:/^Copywriter/}).first()); await walk.press('Copywriter',page.getByRole('link',{name:/^Copywriter/}).first(),page.getByRole('button',{name:'Export Copywriter'}));
  const dialog=page.locator('dialog.agent-copy-dlg[open]'); await walk.press('Export',page.getByRole('button',{name:'Export Copywriter'}),dialog.getByRole('button',{name:'Download file'}));
  const [down]=await Promise.all([page.waitForEvent('download',{timeout:20000}),walk.press('Download file',dialog.getByRole('button',{name:'Download file'}))]); const file=join(mkdtempSync(join(out?dirname(resolve(out)):tmpdir(),'twentysecond-')),down.suggestedFilename()); await down.saveAs(file); note.file=down.suggestedFilename();
  walk.carry('the file: saved on the computer, found there again');
  await switchTo(walk,page,'rs-consultations',page.getByRole('button',{name:'Import an Agent'}).or(page.getByRole('button',{name:/Import/}))); note.lands=new URL(page.url()).pathname;
  const open=page.getByRole('button',{name:/Import/}).first(); await walk.press('Import',open,page.locator('dialog[open] input[type=file], dialog[open] button').first()); await pause(page,500); await shot(page,'219-import');
  const dlg=page.locator('dialog[open]').last(); const input=dlg.locator('input[type=file]'); walk.presses+=2; walk.steps.push('Choose file, picks it'); await input.setInputFiles(file); await pause(page,500); note.importText=(await dlg.innerText()).replace(/\n+/g,' | ').slice(0,600); await shot(page,'219-chosen');
  await walk.press('Import it',dlg.getByRole('button',{name:/^Import/}).last(),page.getByText('Imported Copywriter.').first()); await walk.press('Close',dlg.getByRole('button',{name:'Close'}),()=>dlg.waitFor({state:'hidden'})); await pause(page,1000); note.after=new URL(page.url()).pathname; await shot(page,'219-after'); }],
 220:['Find a thing said last week without remembering for which client',goHome,async(walk,page,note)=>{
  const field=page.getByRole('combobox',{name:'Search'}); const hit=page.getByRole('option').filter({hasText:/Qv proposal for the clinic/}).first(); note.tried=[];
  for(const slug of ['copperleaf-coffee','aleem','rs-consultations']) {
   if(slug!=='copperleaf-coffee') { await walk.key('Close the box','Escape'); await switchTo(walk,page,slug); }
   await walk.key('Search','Control+K',field); note.kept=await field.inputValue(); if(note.kept!=='retainer') { await page.keyboard.type('retainer'); if(note.tried.length) walk.again+=8; else walk.typed+=8; }
   await walk.timed('the answers',async()=>{},()=>Promise.race([hit.waitFor({timeout:6000}),page.getByText(/Nothing matches/).first().waitFor({timeout:6000})])); note.tried.push(slug); await shot(page,`220-${slug}`); if(await hit.isVisible()) break; }
  await walk.key('Open it','Enter',page.getByText('A three month retainer').last()); walk.carry('which Companies are already looked through: the search box looks in the Company in view only'); }],
};
const results=[]; const {page,browser}=await signIn('omar@example.com');
for(const [n,[name,before,run]] of Object.entries(tasks)) {
 if(only&&!only.includes(Number(n))) continue; const note={};
 try { await before(page); const walk=new Walk(page,name); await run(walk,page,note); const one={n:Number(n),...walk.end()}; results.push(one); console.log(n,name,`${one.presses} presses, ${one.pages} pages, ${one.waited} s, typed ${one.typed}, again ${one.again}; ${one.carried.join('; ')||'nothing wrong'}`); if(process.env.STEPS) console.log(one.steps.map(step=>`   ${step}`).join('\n'),`\n   ${JSON.stringify(note)}`); }
 catch(error) { console.log(n,name,'FAILED',String(error.message).slice(0,600),page.url(),JSON.stringify(note)); await shot(page,`failed-${n}`).catch(()=>{}); }
 for(const other of page.context().pages()) if(other!==page) await other.close();
 await page.keyboard.press('Escape'); await pause(page,800);
}
if(out) writeFileSync(out,JSON.stringify(results,null,1)); await browser.close();
