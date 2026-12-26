// The sixth ten: a week's jobs of a person who runs a team (the Team chat's agreement, a plan for the week, a file on a card, a whiteboard)
// and an Administrator's own (a second Administrator, a teammate's Agents, who did what, old chats put away). Each the shortest way the product
// offers today, at 1440x900:
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/sixth.mjs [out.json] [51,58]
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
// A file an Agent made in a chat, as the Engine keeps it.
await door(`const profile=fake.settings.sessions.get('copperleaf-launch-email').profile, folder='/opt/data/work/'+profile, name='autumn-menu.txt';
 fake.settings.files.set(folder,[{name,size:24}]); fake.settings.fileBytes.set(folder+'/'+name,{body:'Autumn menu, final words',type:'text/plain'});
 const now=Math.floor(Date.now()/1000), said=fake.settings.sessions.get('copperleaf-launch-email').messages;
 if(!said.some(one=>String(one.content).includes(name))) said.push({role:'user',content:'Write the menu card',timestamp:now-9},{role:'assistant',content:'Here it is.\\nMEDIA:/work/'+profile+'/'+name,finish_reason:'stop',timestamp:now-8}); return 1;`);
const folder=mkdtempSync(join(tmpdir(),'walk-')), shot=join(folder,'key-visual.txt'); writeFileSync(shot,'The key visual');
const choose=async(walk,page,button,file,ready)=>{ walk.presses++; await walk.timed('Choose a file',async()=>{ const [asked]=await Promise.all([page.waitForEvent('filechooser'),button.click()]); walk.presses++; walk.steps.push('picks it on the computer'); await asked.setFiles(file); },ready); };
const plan=async(walk,page)=>{ const its=board(page).getByRole('region',{name:/boards/}).getByRole('link',{name:'Autumn Campaign'}), add=board(page).getByRole('button',{name:/Add a card/}).first();
 await walk.press('Work',page.getByRole('link',{name:/^Work/}).first(),()=>its.or(add).first().waitFor()); if(!await add.isVisible()) await walk.press('The board',its,add); };
const kanban=async(walk,page)=>{ await walk.press('Work',page.getByRole('link',{name:/^Work/}).first(),()=>page.waitForURL(/\/(work|plan)/).then(()=>board(page).getByRole('link',{name:'Kanban'}).or(page.getByRole('link',{name:'Kanban'})).first().waitFor()));
 if(!await page.locator('.kcard').first().isVisible()) await walk.press('Kanban',board(page).getByRole('link',{name:'Kanban'}).or(page.getByRole('link',{name:'Kanban'})).first(),page.locator('.kcard')); };
const settings=async(walk,page,name,ready)=>{ await walk.press('Settings',page.getByRole('link',{name:'Settings'}).first(),page.getByRole('link',{name,exact:true})); await walk.press(name,page.getByRole('link',{name,exact:true}),ready); };
const member=(page,name)=>main(page).getByRole('button',{name:new RegExp(name)}).first();
const tasks={
 'Find what was agreed in the Team chat, and read it there':['maya',async(walk,page)=>{
  await page.goto(`${company}/numbers`); await main(page).first().waitFor(); await page.waitForTimeout(900); walk.pages=0;
  await walk.key('Search','Control+K',page.locator('#pal-q')); await walk.type(page.locator('#pal-q'),'same direction'); const row=page.getByRole('option').filter({hasText:'same direction'}).first(); await walk.timed('An answer',async()=>{},row);
  const words=page.locator('.chat').getByText(/rowing in the same direction/).first(); await walk.key('Open it','Enter',words); await page.waitForTimeout(500);
  if(!await words.evaluate(one=>{ const at=one.getBoundingClientRect(); return at.top>60&&at.bottom<innerHeight-120; })) { walk.presses++; walk.steps.push('scrolls to it'); }
 }],
 'Make a Task wait for another':['maya',async(walk,page)=>{
  await kanban(walk,page); const open=page.locator('dialog.cw'), wait=open.getByRole('button',{name:'Wait for another task'}); await walk.press('The Task',page.locator('.kcard').filter({hasText:'Write the October newsletter'}).locator('a').first(),wait);
  const one=page.getByRole('menuitem',{name:/Confirm wholesale pricing/}); await walk.press('Waits for',wait,one); await page.keyboard.type('confirm'); walk.typed+=7; await page.waitForTimeout(150); await walk.key('Pick it','Enter',open.getByRole('button',{name:/Confirm wholesale/}).or(open.getByRole('link',{name:/Confirm wholesale/})).first());
 }],
 'Write five cards for the week':['maya',async(walk,page)=>{
  await plan(walk,page); const list=board(page).getByRole('list',{name:'Lists'}).getByRole('listitem',{name:'Ideas'}), title=board(page).getByRole('textbox',{name:'Card title'}); await walk.press('Add a card',list.getByRole('button',{name:/Add a card/}),title);
  for(const one of ['Monday: a brew tip','Tuesday: the farmer','Wednesday: offer of the week','Thursday: behind the bar','Friday: weekend quiz']) { await page.keyboard.type(one); walk.typed+=one.length; await walk.key(one,'Enter',()=>board(page).getByRole('listitem',{name:`Open the card ${one}`}).waitFor()); }
 }],
 'Put a finished file on its card':['maya',async(walk,page)=>{
  await plan(walk,page); const card=board(page).getByRole('dialog').filter({hasText:'Launch key visual'}).first(), attach=card.getByRole('button',{name:'Attachment'}).first(); await walk.press('The card',board(page).getByRole('listitem',{name:/^Open the card Launch key visual/}),attach);
  const pick=board(page).getByRole('button',{name:'Choose a file'}); await walk.press('Attachment',attach,pick); await choose(walk,page,pick,shot,card.getByText('key-visual.txt').first());
 }],
 'Put a file an Agent made on a card':['maya',async(walk,page)=>{
  await walk.press('The chat',page.locator('.sidebar').getByRole('link',{name:/^Autumn launch email/}).first(),page.getByRole('button',{name:'View autumn-menu.txt'})); const save=page.getByRole('link',{name:/Download|Save/}).or(page.getByRole('button',{name:/Download|Save/})).last(); await walk.press('View it',page.getByRole('button',{name:'View autumn-menu.txt'}),save);
  const [down]=await Promise.all([page.waitForEvent('download'),walk.press('Download',save)]); const kept=join(folder,down.suggestedFilename()); await down.saveAs(kept); walk.carry('the file: saved on the computer, found there again');
  await plan(walk,page); const card=board(page).getByRole('dialog').filter({hasText:'Tasting box for subscribers'}).first(), attach=card.getByRole('button',{name:'Attachment'}).first(); await walk.press('The card',board(page).getByRole('listitem',{name:/^Open the card Tasting box/}),attach);
  const pick=board(page).getByRole('button',{name:'Choose a file'}); await walk.press('Attachment',attach,pick); await choose(walk,page,pick,kept,card.getByText('autumn-menu.txt').first());
 }],
 'Draw a plan on a whiteboard':['maya',async(walk,page)=>{
  await walk.press('Work',page.getByRole('link',{name:/^Work/}).first(),()=>page.waitForURL(/\/(work|plan)/)); const at=board(page).getByRole('link',{name:'Whiteboards'}).or(page.getByRole('link',{name:'Whiteboards'})).first(); await at.waitFor(); const field=page.getByRole('textbox',{name:'Text of the node'});
  await walk.press('Whiteboards',at,page.getByRole('button',{name:'New whiteboard'})); await walk.press('New whiteboard',page.getByRole('button',{name:'New whiteboard'}),field); const say=async words=>{ await page.keyboard.type(words); walk.typed+=words.length; await walk.key(words,'Enter',()=>field.waitFor({state:'hidden'})); };
  await say('Autumn launch'); await walk.key('A child','Tab',field); await say('Email'); for(const one of ['Reels','Cafés']) { await walk.key('One beside it','Enter',field); await say(one); }
 }],
 'Make a second Administrator':['maya',async(walk,page)=>{
  await settings(walk,page,'Members',member(page,'Jonah Reed')); const role=main(page).getByRole('radio',{name:'Administrator'}).or(main(page).getByRole('button',{name:'Administrator',exact:true})).or(main(page).locator('select')).first(); await walk.press('Jonah',member(page,'Jonah Reed'),()=>role.waitFor({state:'attached'}));
  if(await role.evaluate(one=>one.tagName)==='SELECT') { walk.presses+=2; await walk.timed('Administrator',()=>role.selectOption({label:'Administrator'})); } else await walk.press('Administrator',role,undefined,{force:true});
  const save=main(page).getByRole('button',{name:/^Save/}).filter({visible:true}).first(); await save.waitFor(); await walk.press('Save',save); await page.waitForTimeout(300); const sure=page.getByRole('dialog').getByRole('button',{name:/Administrator|Save|Change|Yes/}).last(); if(await sure.isVisible()) await walk.press('Sure',sure);
  await walk.timed('It says so',async()=>{},member(page,'Jonah Reed[^]*Administrator'));
 }],
 'Take one Agent away from a teammate':['maya',async(walk,page)=>{
  await settings(walk,page,'Members',member(page,'Layla Haddad')); const one=main(page).getByRole('switch',{name:/Ads Analyst/}).or(main(page).getByRole('checkbox',{name:/Ads Analyst/})).first(); await walk.press('Layla',member(page,'Layla Haddad'),()=>one.waitFor({state:'attached'})); await one.scrollIntoViewIfNeeded(); await walk.press('Ads Analyst',one,member(page,'Layla Haddad[^]*14 of 15'),{force:true});
 }],
 'See what one teammate did this week':['maya',async(walk,page)=>{
  await walk.press('More',page.getByRole('button',{name:/^More( sections)?$/}).first(),page.getByRole('link',{name:'Activity log'}).or(page.getByRole('menuitem',{name:'Activity log'})).first()); await walk.press('Activity log',page.getByRole('link',{name:'Activity log'}).or(page.getByRole('menuitem',{name:'Activity log'})).first(),main(page).locator('select').first());
  const [who,,when]=[0,1,2].map(at=>main(page).locator('select').nth(at)); walk.presses+=2; await walk.timed('Who',()=>who.selectOption({label:'Maya Chen'}),()=>page.waitForURL(/who=/)); walk.presses+=2; await walk.timed('Last 7 days',()=>when.selectOption({label:'Last 7 days'}),()=>page.waitForURL(/(period|when|range)=/)); await walk.timed('Its lines',async()=>{},()=>page.waitForFunction(()=>/Maya Chen/.test([...document.querySelectorAll('main li, main article')].map(one=>one.textContent).join())));
 }],
 'Put several old chats away':['maya',async(walk,page)=>{
  await walk.press('All conversations',page.locator('.sidebar').getByRole('link',{name:/All conversations/}),page.getByRole('button',{name:'Select several'})); await walk.press('Select several',page.getByRole('button',{name:'Select several'}),main(page).getByRole('checkbox').first());
  for(const one of [/Arabic brew guide/,/Last week.s ad spend/]) await walk.press('One',main(page).getByRole('checkbox',{name:one}),undefined,{force:true}); const away=main(page).getByRole('button',{name:/^Archive/}).last(); await walk.press('Archive',away,()=>main(page).getByRole('checkbox',{name:/Arabic brew guide/}).waitFor({state:'hidden'}));
 }],
};
const only=process.argv[3]?.split(',').map(Number); const out=[];
for(const [index,[name,[who,run]]] of Object.entries(tasks).entries()) { const n=index+51; if(only&&!only.includes(n)) continue;
 const {page}=await as(who); await page.goto(company); await page.waitForURL(/\/(team|chat|home)/); await box(page).first().waitFor({state:'visible'}); await page.waitForTimeout(700); const walk=new Walk(page,name); let failed='';
 try { await run(walk,page); } catch(error) { failed=String(error.message).split('\n').slice(0,4).join(' '); await page.screenshot({path:`/tmp/walk-${n}.png`}); }
 const kept={n,who,...walk.end(),...(failed?{failed}:{})}; out.push(kept); console.log(`${n}. ${name}: ${kept.presses} presses, ${kept.pages} pages, ${kept.waited} s, typed ${kept.typed}, again ${kept.again}${kept.carried.length?`, carries ${kept.carried.join('; ')}`:''}${failed?`\n   FAILED ${failed}`:''}`);
 if(process.env.STEPS||failed) console.log(kept.steps.map(step=>`   ${step}`).join('\n')); }
if(process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(out,null,1));
for(const one of Object.values(people)) await one.browser.close();
