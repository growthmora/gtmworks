// The seventh ten: going back to what was said, made or put away, and doing something again. Each the shortest way the product
// offers today, at 1440x900:
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/seventh.mjs [out.json] [61,64]
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signIn, Walk, origin, door } from './walk.mjs';
const company=`${origin}/c/copperleaf-coffee`;
const emails={maya:'maya.chen@example.com'}; const people={};
const as=async who=>people[who]??=await signIn(emails[who]);
const box=page=>page.getByRole('textbox',{name:'Message',exact:true});
const board=page=>page.frameLocator('iframe[src*="/plan/"], iframe').first();
const main=page=>page.locator('main');
// A chat of some weeks: what was asked first, a file made then, and thirty questions since.
await door(`const profile=fake.settings.sessions.get('copperleaf-launch-email').profile, folder='/opt/data/work/'+profile, name='launch-brief.md';
 fake.settings.files.set(folder,[{name,size:24}]); fake.settings.fileBytes.set(folder+'/'+name,{body:'# Launch brief',type:'text/markdown'});
 const said=fake.settings.sessions.get('copperleaf-launch-email').messages, now=Math.floor(Date.now()/1000);
 if(!said.some(one=>String(one.content).includes(name))) { said.push({role:'user',content:'Write the launch brief',timestamp:now-90},{role:'assistant',content:'Here it is.\\nMEDIA:/work/'+profile+'/'+name,finish_reason:'stop',timestamp:now-89});
  for(let turn=0;turn<30;turn++) said.push({role:'user',content:'Question '+(turn+1)+' about the launch',timestamp:now-80+turn*2},{role:'assistant',content:'Answer '+(turn+1)+'. '+'A little more about the launch week and what comes after it. '.repeat(5),finish_reason:'stop',timestamp:now-79+turn*2}); }
 return said.length;`);
const folder=mkdtempSync(join(tmpdir(),'walk-')), costs=join(folder,'costs.csv'); writeFileSync(costs,'month,spend\nOctober,1200\nNovember,1900\n');
const search=async(walk,page,words,row)=>{ await walk.key('Search','Control+K',page.locator('#pal-q')); await walk.type(page.locator('#pal-q'),words); await walk.timed('An answer',async()=>{},page.getByRole('option').filter({hasText:row}).first()); };
const seen=words=>words.first().evaluate(one=>{ const at=one.getBoundingClientRect(); return at.top>90&&at.bottom<innerHeight-90; },undefined,{timeout:200}).catch(()=>false);
// Words looked for in an open chat: the wheel, a screen at a time, until they are in sight.
const lookFor=async(walk,page,words)=>{ await page.waitForTimeout(700); let screens=0; const chat=await page.locator('.chat').first().boundingBox(); await page.mouse.move(chat.x+chat.width/2,chat.y+chat.height/2);
 while(!await seen(words)&&screens<60) { await page.mouse.wheel(0,-620); screens++; walk.presses++; await page.waitForTimeout(350); }
 if(screens) { walk.steps.push(`goes back through ${screens} screens`); walk.carry(`the words: looked for by eye through ${screens} screens`); } if(screens>=60) throw new Error('not found by going back'); };
const plan=async(walk,page)=>{ const its=board(page).getByRole('region',{name:/boards/}).getByRole('link',{name:'Autumn Campaign'}), add=board(page).getByRole('button',{name:/Add a card/}).first();
 await walk.press('Work',page.getByRole('link',{name:/^Work/}).first(),()=>its.or(add).first().waitFor()); if(!await add.isVisible()) await walk.press('The board',its,add); };
const chat=(page,name)=>page.locator('.sidebar').getByRole('link',{name}).first();
const done=async(page,name)=>{ await chat(page,name).click({button:'right'}); await page.getByRole('menuitem',{name:/^Done/}).first().click(); await chat(page,name).waitFor({state:'hidden'}); };
const home=async page=>{ await page.goto(company); await box(page).first().waitFor(); await page.waitForTimeout(700); };
// `before`: what was done days ago, outside the walk.
const tasks={
 'Find a sentence in a long chat, and read it there':[null,async(walk,page)=>{
  await search(walk,page,'playful','playful'); await walk.key('Open it','Enter',()=>page.waitForURL(/conversations/).then(()=>page.locator('.chat .bubble--agent').first().waitFor())); await lookFor(walk,page,page.locator('.chat').getByText(/one playful and one calm/));
 }],
 'From a file in the Library to the place it was made':[null,async(walk,page)=>{
  await walk.press('More',page.getByRole('button',{name:/^More( sections)?$/}).first(),page.getByRole('menuitem',{name:'Library'}).or(page.getByRole('link',{name:'Library'})).first()); const file=main(page).getByRole('button').filter({hasText:'launch-brief.md'}).first();
  await walk.press('Library',page.getByRole('menuitem',{name:'Library'}).or(page.getByRole('link',{name:'Library'})).first(),file); const go=page.getByRole('link',{name:'Go to the conversation'}); await walk.press('The file',file,go);
  await walk.press('Go to the conversation',go,()=>page.waitForURL(/conversations/).then(()=>page.locator('.chat .bubble--agent').first().waitFor())); await lookFor(walk,page,page.locator('.chat').getByText('launch-brief.md'));
 }],
 'Find a chat marked Done last week':[async page=>{ await done(page,/^Arabic brew guide/); await home(page); },async(walk,page)=>{
  await walk.key('Search','Control+K',page.locator('#pal-q')); await walk.type(page.locator('#pal-q'),'arabic brew'); const row=page.getByRole('option').filter({hasText:'Arabic brew guide'}).first(), none=page.getByText(/Nothing matches/); await walk.timed('An answer',async()=>{},row.or(none));
  const words=page.locator('.chat .bubble--agent').first();
  if(await row.isVisible()) { await walk.key('Open it','Enter',()=>page.waitForURL(/conversations\//).then(()=>words.waitFor())); return; }
  walk.carry('that the chat was put away: the search says nothing matches'); await walk.key('Close the search','Escape',()=>page.locator('#pal-q').waitFor({state:'hidden'}));
  const put=main(page).getByRole('button',{name:/^Archived/}).or(main(page).getByRole('radio',{name:/^Archived/})).or(main(page).getByText(/^Archived/)).first(); await walk.press('All conversations',page.locator('.sidebar').getByRole('link',{name:/All conversations/}),put);
  const its=main(page).getByRole('link',{name:/Arabic brew guide/}).first(); await walk.press('Archived',put,its); await walk.press('The chat',its,()=>page.waitForURL(/conversations\//).then(()=>words.waitFor()));
 }],
 'Bring back a Plan card put away last week':[async page=>{ await page.goto(`${company}/plan`); const its=board(page).getByRole('region',{name:/boards/}).getByRole('link',{name:'Autumn Campaign'}), card=board(page).getByRole('listitem',{name:/Tasting box/}).first(); await its.or(card).first().waitFor(); if(!await card.isVisible()) await its.click(); await card.waitFor(); await page.waitForTimeout(500); await card.hover(); await page.keyboard.press('c'); await card.waitFor({state:'hidden'}); await page.waitForTimeout(500); await home(page); },async(walk,page)=>{
  await walk.key('Search','Control+K',page.locator('#pal-q')); await walk.type(page.locator('#pal-q'),'tasting box for'); await page.waitForTimeout(1200); const row=page.getByRole('option').filter({hasText:'Tasting box for subscribers'}).first(), back=board(page).getByRole('dialog').getByRole('button',{name:'Send to board'});
  if(await row.isVisible()) { await walk.key('Open it','Enter',back); await walk.press('Send to board',back,()=>back.waitFor({state:'hidden'})); return; }
  walk.carry('its board, and that it was put away: the search does not know it'); await walk.key('Close the search','Escape',()=>page.locator('#pal-q').waitFor({state:'hidden'})); await plan(walk,page); const menu=board(page).locator('#board-menu');
  await walk.press('The board’s menu',board(page).locator('[aria-controls="board-menu"]').first(),menu.getByRole('button',{name:/^Archived items/})); const again=menu.getByRole('button',{name:/^Restore/}).first(); await walk.press('Archived items',menu.getByRole('button',{name:/^Archived items/}),again);
  await walk.press('Restore',again,board(page).getByRole('listitem',{name:/Tasting box/}).first());
 }],
 'Bring back a Task put away last week':[async page=>{ await page.goto(`${company}/work/kanban`); const card=page.locator('.kcard').filter({hasText:'Refresh the Google'}).first(); await card.waitFor(); await page.waitForTimeout(500); await card.click({button:'right'}); await page.getByRole('menuitem',{name:'Archive'}).click(); const sure=page.getByRole('dialog').getByRole('button',{name:/Archive/}).last(); for(let turn=0;turn<40&&await card.isVisible();turn++) { if(await sure.isVisible()) await sure.click(); await page.waitForTimeout(100); } await home(page); },async(walk,page)=>{
  await search(walk,page,'refresh the google','Refresh the Google'); const back=page.locator('dialog.cw').getByRole('button',{name:/Restore|Send to board|Bring back|→/}).first(); await walk.key('Open it','Enter',back); await walk.press('Restore',back,()=>page.waitForTimeout(0));
 }],
 'Send a result back with what to change':[null,async(walk,page)=>{
  const row=main(page).getByText('Email sequence: autumn roast launch').first(), task=page.locator('dialog.cw'), what=task.getByRole('textbox',{name:'What should change?'}).or(task.getByPlaceholder('What should change?')).first(); await walk.press('Inbox',page.getByRole('link',{name:/Inbox/}).first(),row); await walk.press('The Task',row,task.getByRole('button',{name:'Send back'})); await walk.press('Send back',task.getByRole('button',{name:'Send back'}),what);
  await page.keyboard.type('Make the last call shorter'); walk.typed+=26; await walk.key('Save it','Control+Enter',task.getByText(/Sent back by/));
 }],
 'Run a Routine now, and read what it made':[null,async(walk,page)=>{
  const routines=page.getByRole('menuitem',{name:'Routines'}).or(page.getByRole('link',{name:'Routines'})).first(), run=main(page).getByRole('button',{name:/^Run .Newsletter draft/}); await walk.press('More',page.getByRole('button',{name:/^More( sections)?$/}).first(),routines); await walk.press('Routines',routines,run);
  await walk.press('Run now',run); await main(page).getByText(/Last run/).first().waitFor({timeout:30000}); const open=main(page).getByRole('button',{name:/^Newsletter draft/}).first(); await walk.press('The Routine',open,()=>main(page).getByText(/Ask about it/).or(page.getByText(/Ask about it/)).first().waitFor());
 }],
 'Ask about a file from the computer':[null,async(walk,page)=>{
  await walk.press('The chat',chat(page,/^Last week.s ad spend/),()=>page.waitForURL(/conversations\//).then(()=>page.locator('.chat .bubble--agent').first().waitFor())); const attach=page.getByRole('button',{name:/^More: attach/}), pick=page.locator('.menu:visible').getByRole('button',{name:/^Attach a file/}).or(page.getByRole('menuitem',{name:/^Attach a file/})).first(); await walk.press('Plus',attach,pick);
  walk.presses++; await walk.timed('Attach a file',async()=>{ const [asked]=await Promise.all([page.waitForEvent('filechooser'),pick.click()]); walk.presses++; walk.steps.push('picks it on the computer'); await asked.setFiles(costs); },page.getByText('costs.csv').first());
  await page.waitForTimeout(200); await page.keyboard.type('What changed from October to November?'); walk.typed+=37; const own=page.locator('.chat .bubble--user').filter({hasText:'What changed from October'}); await walk.key('Send','Enter',own); await page.locator('.chat .bubble--agent').nth(2).waitFor({timeout:20000}).catch(()=>{});
 }],
 'Ask again after an answer failed':[null,async(walk,page)=>{
  await walk.press('The chat',chat(page,/^Last week.s ad spend/),()=>page.waitForURL(/conversations\//).then(()=>page.locator('.chat .bubble--agent').first().waitFor())); await box(page).fill('Compare October with September\nERROR 500 The model is overloaded'); walk.typed+=30; const again=page.getByRole('button',{name:'Try again'}).last();
  await walk.key('Send','Enter',page.locator('.chat .bubble--user').filter({hasText:'Compare October'})); await again.waitFor({timeout:30000}); await walk.press('Try again',again,()=>again.waitFor({state:'hidden'}));
 }],
 'Take back a chat put away by mistake':[null,async(walk,page)=>{
  const name=/^Autumn launch email/; await done(page,name); await page.waitForTimeout(400); await page.keyboard.press('Control+z'); await page.waitForTimeout(500); walk.presses=1;
  if(await chat(page,name).isVisible()) { walk.steps.push('Ctrl+Z'); return; } walk.presses=0; walk.carry('six seconds to reach the notice; Ctrl+Z does nothing'); await walk.press('Undo',page.locator('.toast').getByRole('button',{name:'Undo'}),chat(page,name));
 }],
};
const only=process.argv[3]?.split(',').map(Number); const out=[];
for(const [index,[name,[before,run]]] of Object.entries(tasks).entries()) { const n=index+61; if(only&&!only.includes(n)) continue;
 const {page}=await as('maya'); await home(page); let failed=''; let walk=new Walk(page,name);
 try { if(before) { await before(page); walk.end(); walk=new Walk(page,name); } await run(walk,page); } catch(error) { if(process.env.SHOT) { await page.screenshot({path:`${process.env.SHOT}-${n}.png`}).catch(()=>{}); console.log(page.url()); } failed=String(error.message).split('\n').slice(0,4).join(' '); await page.screenshot({path:`/tmp/walk-${n}.png`}); }
 const kept={n,who:'maya',...walk.end(),...(failed?{failed}:{})}; out.push(kept); console.log(`${n}. ${name}: ${kept.presses} presses, ${kept.pages} pages, ${kept.waited} s, typed ${kept.typed}, again ${kept.again}${kept.carried.length?`, carries ${kept.carried.join('; ')}`:''}${failed?` FAILED ${failed}`:''}`);
 if(process.env.STEPS||failed) console.log(kept.steps.map(step=>`   ${step}`).join('\n')); }
if(process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(out,null,1));
for(const one of Object.values(people)) await one.browser.close();
