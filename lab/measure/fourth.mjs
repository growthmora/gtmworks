// The fourth ten: work begun again from what is there, questions between people, and one thing after another. Each the shortest way the product
// offers today, at 1440x900:
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/fourth.mjs [out.json] [31,38]
import { writeFileSync } from 'node:fs';
import { signIn, Walk, origin } from './walk.mjs';
const company=`${origin}/c/copperleaf-coffee`;
const emails={maya:'maya.chen@example.com',jonah:'jonah.reed@example.com',layla:'layla.haddad@example.com'}; const people={};
const as=async who=>people[who]??=await signIn(emails[who]);
const board=page=>page.frameLocator('iframe[src*="/plan/"], iframe').first();
const box=page=>page.getByRole('textbox',{name:'Message'});
const openBoard=async(walk,page)=>{ const lists=board(page).getByRole('list',{name:'Lists'}), link=board(page).getByRole('region',{name:/boards/}).getByRole('link',{name:'Autumn Campaign'}), days=board(page).locator('.calendar-view');
 await walk.press('Work',page.getByRole('link',{name:/^Work/}).first(),lists.or(link).or(days)); if(await link.count()) await walk.press('The board',link,lists.or(days));
};
// Whether the words in the field that has the keyboard are all chosen, so that the next letter takes their place.
const chosen=field=>field.evaluate(one=>one===document.activeElement&&one.value.length>0&&one.selectionStart===0&&one.selectionEnd===one.value.length);
const rename=async(walk,field,words)=>{ if(!await chosen(field)) { await walk.press('The name',field); await walk.key('Select it all','Control+A'); } await walk.type(field,words); };
const section=async(walk,page,name,ready)=>{ await walk.press('Settings',page.getByRole('link',{name:'Settings',exact:true}).or(page.getByRole('button',{name:'Settings',exact:true})).last(),page.getByPlaceholder('Find a setting')); await walk.press(name,page.getByRole('link',{name,exact:true}).last(),ready); };
const main=page=>page.locator('main');
const tasks={
 'Find a finished Task and read its result':['maya',async(walk,page)=>{
  const find=page.getByRole('dialog').getByRole('combobox').or(page.getByRole('dialog').getByRole('searchbox')).first(); await walk.key('Search','Control+K',find); await walk.type(find,'autumn menu'); await walk.timed('It is found',async()=>{},page.getByRole('option',{name:/Publish the autumn menu page/}));
  await walk.key('Open it','Enter',page.getByText('Published the autumn menu page'));
 }],
 'Change what an Agent is told to do':['maya',async(walk,page)=>{
  await walk.press('The Agent',page.getByRole('link',{name:'Ads Analyst'}).first(),page.getByPlaceholder('Write to Ads Analyst…')); const told=page.locator('#set-instr'); await walk.press('Its settings',page.getByRole('link',{name:'Settings for Ads Analyst'}).first(),told);
  await walk.press('How it works',told); await walk.key('To its end','Control+End'); await page.keyboard.type(' Always name the weakest ad first.'); walk.typed+=34; await walk.press('Save',page.locator('#dp-savebar').getByRole('button',{name:'Save'}),()=>page.locator('#dp-savebar').waitFor({state:'hidden'}));
 }],
 'See which Agent was used most this month':['maya',async(walk,page)=>{
  await section(walk,page,'Usage',main(page).getByText('Heaviest agent'));
 }],
 'Ask a teammate about a card, on the card':['maya',async(walk,page)=>{
  await openBoard(walk,page); const b=board(page), card=b.locator('.card-window'); await walk.press('The card',b.locator('.card').filter({hasText:'Three-week social caption bank'}),card.getByPlaceholder(/Write a comment/).or(card.getByRole('button',{name:/Write a comment/})));
  await walk.press('Write a comment',card.getByPlaceholder(/Write a comment/).or(card.getByRole('button',{name:/Write a comment/}))); await page.keyboard.type('@jon'); walk.typed+=4; await walk.timed('The name is offered',async()=>{},b.getByRole('option',{name:/Jonah Reed/}));
  await walk.key('Pick it','Enter'); await page.keyboard.type('is two a day still right?'); walk.typed+=25; await walk.key('Save','Control+Enter',card.getByText(/is two a day still right/));
 }],
 'Answer a teammate’s question on a card':['jonah',async(walk,page)=>{
  const bell=page.getByRole('button',{name:/^Notifications/}).or(page.getByRole('link',{name:/^Notifications/})).first(), note=page.getByText(/is two a day still right/).first(); const b=board(page), card=b.locator('.card-window');
  await walk.press('The bell',bell,note); await walk.press('The question',note,card.getByText(/is two a day still right/)); await walk.press('Reply',card.getByRole('button',{name:'Reply'}).first()); await page.waitForTimeout(400); await page.keyboard.type('Yes, but three in launch week.'); walk.typed+=30;
  await walk.key('Save','Control+Enter',card.getByText(/three in launch week/));
 }],
 'Go through what waits on me, one after the other':['maya',async(walk,page)=>{
  await walk.press('Inbox',page.getByRole('link',{name:/^Inbox/}).first(),page.locator('.waiting-list a')); const rows=page.locator('.waiting-list a'), open=page.locator('dialog.cw');
  // Each is answered by the act it waits for: one in review passed, a blocked one unblocked.
  for(const turn of [0,1]) { const row=rows.first(), next=await row.evaluate(one=>one===document.activeElement), act=open.locator('button:enabled').filter({hasText:/^(Pass|Unblock)$/}).first();
   if(turn&&next) await walk.key('The next one','Enter',act); else await walk.press(turn?'The next one':'The first one',row,act);
   const name=await act.innerText(); await walk.press(name,act,()=>page.waitForFunction(was=>![...document.querySelectorAll('dialog.cw button:enabled')].some(one=>one.textContent.trim()===was),name));
   // Before #5216 the act left the keyboard on nothing, and Escape closed nothing: a person presses Close.
   await walk.key('Close it','Escape'); if(await open.waitFor({state:'hidden',timeout:600}).then(()=>false,()=>true)) await walk.press('Close',open.getByRole('button',{name:'Close the task'}),()=>open.waitFor({state:'hidden'})); await page.waitForTimeout(300); if(!/approvals/.test(page.url())) await walk.press('Inbox again',page.getByRole('link',{name:/^Inbox/}).first(),main(page)); }
 }],
 'Write a Routine, with a look at a chat halfway':['maya',async(walk,page)=>{
  const words='Read last week’s orders and name one bean to push'; const what=page.locator('#rt-new'); await section(walk,page,'Routines',main(page).getByText('Weekly ad spend check')); const add=main(page).getByRole('button',{name:'Add a routine'}); await walk.press('Add a routine',add,what); await walk.type(what,words);
  await walk.press('Chats',page.getByRole('link',{name:/^Chats/}).first(),box(page)); await walk.press('The chat',page.getByRole('link',{name:/Autumn launch email/}).first(),main(page).getByText(/Autumn launch email|subject/i)); await section(walk,page,'Routines',main(page).getByText('Weekly ad spend check')); await walk.press('Add a routine',add,what);
  if(!await what.inputValue()) await walk.type(what,words,{again:true}); await walk.press('Add',page.locator('.rt-new').getByRole('button',{name:'Add',exact:true}),page.locator('.toast').getByText(/^Added/));
 }],
 'Put a fact right in what the Agents know':['maya',async(walk,page)=>{
  const edit=main(page).getByRole('button',{name:'Edit',exact:true}); await section(walk,page,'Company knowledge',edit); const field=page.locator('#know-edit'); await walk.press('Edit',edit,field); await page.keyboard.type('Warm, short, never pushy.'); walk.typed+=25; await walk.key('Save','Control+S',main(page).getByText('Warm, short, never pushy.')); await field.waitFor({state:'hidden'});
 }],
 'Put a link from elsewhere on a card':['maya',async(walk,page)=>{
  await page.evaluate(()=>navigator.clipboard.writeText('https://photos.example.com/autumn-launch')); await openBoard(walk,page); const b=board(page), card=b.locator('.card-window'); await walk.press('The card',b.locator('.card').filter({hasText:'Autumn roast launch email'}),card.getByRole('button',{name:'Attachment'}));
  await walk.key('Paste','Control+V',card.getByText(/photos.example.com/));
 }],
 // Last: whoever makes a copy is the only one on it, and it is the board that Work opens from then on.
 'Start the next campaign from this month’s board':['maya',async(walk,page)=>{
  await openBoard(walk,page); const b=board(page), name=b.locator('#copy-board-name'); await walk.press('The board’s menu',b.locator('#board-menu-button'),b.getByRole('button',{name:'Copy board'}).last()); await walk.press('Copy board',b.getByRole('button',{name:'Copy board'}).last(),name);
  await rename(walk,name,'Winter Campaign'); await walk.key('Copy it','Enter',b.locator('#board-name').filter({hasText:'Winter Campaign'}));
 }],
};
const only=process.argv[3]?.split(',').map(Number); const out=[];
for(const [index,[name,[who,run]]] of Object.entries(tasks).entries()) { const n=index+31; if(only&&!only.includes(n)) continue;
 const {page}=await as(who); await page.goto(company); await page.waitForURL(/\/(team|chat|home)/); await box(page).first().waitFor({state:'visible'}); await page.waitForTimeout(700); const walk=new Walk(page,name); let failed='';
 try { await run(walk,page); } catch(error) { failed=String(error.message).split('\n').slice(0,4).join(' '); await page.screenshot({path:`/tmp/walk-${n}.png`}); }
 const kept={n,who,...walk.end(),...(failed?{failed}:{})}; out.push(kept); console.log(`${n}. ${name}: ${kept.presses} presses, ${kept.pages} pages, ${kept.waited} s, typed ${kept.typed}, again ${kept.again}${failed?`\n   FAILED ${failed}`:''}`);
 if(process.env.STEPS||failed) console.log(kept.steps.map(step=>`   ${step}`).join('\n')); }
if(process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(out,null,1));
for(const one of Object.values(people)) await one.browser.close();
