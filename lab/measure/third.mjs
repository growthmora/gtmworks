// The third ten: planning on the Calendar, keeping order, and changing what is already set. Each the shortest way the product
// offers today, at 1440x900:
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/third.mjs [out.json] [21,26]
import { writeFileSync } from 'node:fs';
import { signIn, Walk, origin, answer } from './walk.mjs';
const company=`${origin}/c/copperleaf-coffee`;
const advice='Pause the weaker carousel and move EGP 1,500 a day into the brew-guide video, which still leads at EGP 31. Then wait five days before changing the budget again.';
await answer('What would you change',advice);
const emails={maya:'maya.chen@example.com',jonah:'jonah.reed@example.com',layla:'layla.haddad@example.com'}; const people={};
const as=async who=>people[who]??=await signIn(emails[who]);
const board=page=>page.frameLocator('iframe[src*="/plan/"], iframe').first();
const box=page=>page.getByRole('textbox',{name:'Message'});
const openBoard=async(walk,page)=>{ const lists=board(page).getByRole('list',{name:'Lists'}), link=board(page).getByRole('region',{name:/boards/}).getByRole('link',{name:'Autumn Campaign'}), days=board(page).locator('.calendar-view');
 await walk.press('Work',page.getByRole('link',{name:/^Work/}).first(),lists.or(link).or(days)); if(await link.count()) await walk.press('The board',link,lists.or(days));
};
const whole=cell=>cell.evaluate(one=>{ const at=one.getBoundingClientRect(), days=one.closest('.calendar-scroll').getBoundingClientRect(); return at.top>=days.top-1&&at.bottom<=days.bottom+1; });
const later=days=>{ const at=new Date(Date.now()+days*864e5); return `${at.getFullYear()}-${String(at.getMonth()+1).padStart(2,'0')}-${String(at.getDate()).padStart(2,'0')}`; };
const tasks={
 'Move this week’s work on the Calendar to another day':['maya',async(walk,page)=>{
  await openBoard(walk,page); const b=board(page), views=b.locator('.views-button'); await walk.press('The views',views,b.locator('.views-menu')); await walk.press('Calendar',b.locator('.views-item[data-view="calendar"]'),b.locator('.calendar-view')); await page.waitForTimeout(400);
  const card=b.locator('.today .cal-card').first(), to=b.locator(`[data-day="${later(5)}"]`); const name=await card.locator('.cal-open').innerText();
  if(!await whole(b.locator('.cal-cell.today'))||!await whole(to)) { walk.presses++; await b.locator('.calendar-scroll').hover(); await page.mouse.wheel(0,2000); await page.waitForTimeout(400); walk.steps.push('scrolls down to this week'); }
  walk.presses++; await walk.timed('Drag it',async()=>{ const from=await card.boundingBox(), at=await to.boundingBox(); await page.mouse.move(from.x+30,from.y+6); await page.mouse.down(); await page.mouse.move(from.x+40,from.y+20,{steps:3}); await page.mouse.move(at.x+at.width/2,at.y+90,{steps:8}); await page.mouse.up(); },to.locator('.cal-card').filter({hasText:name.split('\n')[0]}));
 }],
 'See only my cards that are due soon':['jonah',async(walk,page)=>{
  await openBoard(walk,page); const b=board(page), panel=b.locator('.filter-panel'); await walk.press('Filter',b.locator('.filter-button'),panel); await walk.press('Mine',panel.getByText('Cards assigned to me'));
  await walk.press('Due in the next week',panel.getByText('Due in the next week'),b.getByText(/^Showing \d+ of/)); await walk.key('Close it','Escape',()=>panel.waitFor({state:'hidden'}));
 }],
 'Correct a message just sent':['maya',async(walk,page)=>{
  await walk.press('New chat',page.getByRole('link',{name:/^New chat/}).or(page.getByRole('button',{name:/^New chat/})).first(),()=>page.waitForURL(/\/chat/).then(()=>box(page).waitFor())); await walk.type(box(page),'What would you change frist?'); await walk.key('Send','Enter',page.getByText(/Then wait five days/)); await page.waitForTimeout(500);
  const edit=page.getByRole('textbox',{name:/^Edit your/}); await walk.press('Edit',page.locator('main').getByRole('button',{name:'Edit',exact:true}).last(),edit); await edit.fill('What would you change first?'); walk.typed+=5;
  await walk.key('Rerun','Control+Enter',()=>edit.waitFor({state:'hidden'}));
 }],
 'Add an Agent for a new kind of work':['maya',async(walk,page)=>{
  await walk.press('New agent',page.getByRole('link',{name:'New agent'}).first(),box(page)); await walk.press('Ready-made',page.getByText('or pick a ready-made one'),page.getByRole('dialog').getByText('Ad critic'));
  await walk.press('Add it',page.getByRole('dialog').getByRole('button',{name:/Ad critic/}).or(page.getByRole('dialog').getByText('Add it').nth(1)).last(),()=>page.waitForURL(/\/conversations\//));
 }],
 'Give an Agent a file it keeps':['maya',async(walk,page)=>{
  await walk.press('The Agent',page.getByRole('link',{name:'Team chat with Copywriter'}).first(),page.getByPlaceholder('Write to Copywriter…')); const tab=page.getByRole('tab',{name:'Files'}).or(page.getByRole('button',{name:'Files',exact:true})); const add=page.getByRole('button',{name:'Add',exact:true});
  await walk.press('Files',tab,add); const chooser=page.waitForEvent('filechooser'); await walk.press('Add',add); await (await chooser).setFiles({name:'tone-of-voice.md',mimeType:'text/markdown',buffer:Buffer.from('# Tone\nWarm and short.')}); await page.getByText('tone-of-voice.md').first().waitFor();
 }],
 'Turn a paragraph of advice into a Task':['maya',async(walk,page)=>{
  await walk.press('The Agent',page.getByRole('link',{name:'Ads Analyst'}).first(),page.getByPlaceholder('Write to Ads Analyst…')); await walk.type(box(page),'What would you change this week?'); await walk.key('Send','Enter',page.getByText(/Then wait five days/)); await page.waitForTimeout(500);
  await walk.press('Copy',page.locator('main').getByRole('button',{name:'Copy',exact:true}).last()); await walk.press('Work',page.getByRole('link',{name:/^Work/}).first(),board(page).getByRole('link',{name:'Kanban'})); await walk.press('Kanban',board(page).getByRole('link',{name:'Kanban'}),page.getByRole('button',{name:'New task'}));
  const made=page.getByRole('dialog',{name:'New task'}), title=made.getByRole('textbox',{name:'Title'}), words=made.getByRole('textbox',{name:'Description'}); await walk.press('New task',page.getByRole('button',{name:'New task'}),title); await page.waitForTimeout(400); await walk.press('The title',title); await walk.key('Paste','Control+V'); await page.waitForTimeout(300);
  if(!await words.inputValue()) { await walk.press('The description',words); await walk.key('Paste again','Control+V'); await walk.press('Back to the title',title); await walk.key('Select it all','Control+A'); await walk.type(title,'Move EGP 1,500 a day to the brew-guide video',{again:true}); walk.carry('cut: the title, by hand, out of the paragraph'); }
  await walk.press('Add task',made.getByRole('button',{name:'Add task'}),()=>made.waitFor({state:'hidden'}));
 }],
 'Put a conversation off until tomorrow':['maya',async(walk,page)=>{
  const row=page.getByRole('link',{name:/Autumn launch email/}); await walk.press('Its menu',row,page.getByRole('menuitem',{name:/Snooze/}),{button:'right'}); await walk.press('Snooze',page.getByRole('menuitem',{name:/Snooze/}),page.getByRole('button',{name:/Tomorrow at/})); await walk.press('Tomorrow',page.getByRole('button',{name:/Tomorrow at/}),()=>page.getByRole('dialog').waitFor({state:'hidden'}));
 }],
 'Answer a teammate in the Team chat':['jonah',async(walk,page)=>{
  if(!/\/team\//.test(page.url())) await walk.press('Lead',page.getByRole('link',{name:/^Lead/}).first(),page.getByText(/Everyone who works with/)); const said=page.getByText('Let us keep the first email warm and simple'); await said.first().waitFor();
  const reply=page.locator('main').getByRole('button',{name:/^Reply/}); await walk.press('Reply',reply.nth(-2),box(page)); await walk.type(box(page),'Agreed, I will read it before noon.'); await walk.key('Send','Enter',page.getByText('Agreed, I will read it before noon.'));
 }],
 'Move a Routine to another day':['maya',async(walk,page)=>{
  await walk.press('More',page.getByRole('button',{name:'More sections'}),page.getByRole('menuitem',{name:'Routines'})); const main=page.getByRole('main'); await walk.press('Routines',page.getByRole('menuitem',{name:'Routines'}),main.getByText('Newsletter draft'));
  await walk.press('The Routine',main.getByText('Newsletter draft'),main.getByRole('button',{name:/^Change when/})); await walk.press('Change time',main.getByRole('button',{name:/^Change when/})); await page.waitForTimeout(600); if(process.env.SHOT) await page.screenshot({path:process.env.SHOT});
  const day=main.getByRole('button',{name:/^Tue/}).or(main.getByRole('radio',{name:/^Tue/})).or(main.getByRole('checkbox',{name:/^Tue/})); if(await day.count()) await walk.press('Tuesday',day); else { const list=main.getByRole('combobox').filter({hasText:'Tuesday'}).first(); walk.presses+=2; await list.selectOption({label:'Tuesday'}); walk.steps.push('picks Tuesday'); }
  await walk.press('Save',main.getByRole('button',{name:/^Save/}),main.getByText(/Tuesday · 9:00/));
 }],
 'Ask the lead Agent about the week’s numbers':['maya',async(walk,page)=>{
  await walk.press('Numbers',page.getByRole('link',{name:'Numbers'}).first(),page.getByText('Previous 7 days: 390')); const dock=page.frameLocator('iframe.dock-frame'), beside=dock.locator('textarea.composer__input'); await walk.key('Ask Lead','Control+J',beside); await page.waitForTimeout(700);
  // Before #5208 the cursor stayed outside the box: a letter typed then left the page.
  if(!await beside.evaluate(node=>node===document.activeElement&&document.hasFocus())) await walk.press('The box',beside);
  await walk.type(beside,'Why did leads rise while sales stayed flat this week?'); await walk.key('Send','Enter',dock.getByText(/Reply to: Why did leads rise/));
 }],
};
const only=process.argv[3]?.split(',').map(Number); const out=[];
for(const [index,[name,[who,run]]] of Object.entries(tasks).entries()) { const n=index+21; if(only&&!only.includes(n)) continue;
 const {page}=await as(who); await page.goto(company); await page.waitForURL(/\/(team|chat|home)/); await box(page).first().waitFor({state:'visible'}); await page.waitForTimeout(700); const walk=new Walk(page,name); let failed='';
 try { await run(walk,page); } catch(error) { failed=String(error.message).split('\n').slice(0,4).join(' '); await page.screenshot({path:`/tmp/walk-${n}.png`}); }
 const kept={n,who,...walk.end(),...(failed?{failed}:{})}; out.push(kept); console.log(`${n}. ${name}: ${kept.presses} presses, ${kept.pages} pages, ${kept.waited} s, typed ${kept.typed}, again ${kept.again}${failed?`\n   FAILED ${failed}`:''}`);
 if(process.env.STEPS||failed) console.log(kept.steps.map(step=>`   ${step}`).join('\n')); }
if(process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(out,null,1));
for(const one of Object.values(people)) await one.browser.close();
