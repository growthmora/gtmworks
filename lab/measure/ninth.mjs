// The ninth ten: the daily acts in a Company with a year of work in it (year.mjs), at 1440x900:
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/year.mjs && node lab/measure/ninth.mjs [out.json] [81,84]
import { writeFileSync } from 'node:fs';
import { signIn, Walk, origin } from './walk.mjs';
const company=`${origin}/c/copperleaf-coffee`;
const box=page=>page.getByRole('textbox',{name:'Message',exact:true});
const board=page=>page.frameLocator('iframe[name="gw-plan"]');
const home=async page=>{ await page.goto(company); await box(page).first().waitFor(); await page.waitForTimeout(900); };
const task=(page,name)=>page.locator('.kcard').filter({hasText:name}).first();
const column=(page,key)=>page.locator(`[data-column="${key}"]`);
const kanban=async page=>{ await page.goto(`${company}/work/kanban`); await task(page,'Refresh the Google').waitFor(); await page.waitForTimeout(1500); };
const card=(page,name)=>board(page).getByRole('listitem',{name}).first();
const plan=async page=>{ await page.goto(`${company}/plan`); const its=board(page).getByRole('link',{name:'Content calendar'}).first(), one=card(page,/Winter blend launch email/); await its.or(one).first().waitFor(); if(!await one.isVisible()) { await its.click(); await one.waitFor(); } await page.waitForTimeout(1500); };
// A thing carried by the mouse onto another: one press, timed from the press until it stands there.
const carry=async(walk,page,what,from,to,there)=>{ const a=await from.boundingBox(), b=await to.boundingBox(); walk.presses++;
 await walk.timed(what,async()=>{ await page.mouse.move(a.x+60,a.y+14); await page.mouse.down(); await page.mouse.move(b.x+60,b.y+14,{steps:20}); await page.mouse.up(); },there); };
// `before`: where the person already is.
const tasks={
 'Open a Task on a board of 380 and write under it':[null,async(walk,page)=>{
  const tab=board(page).getByRole('link',{name:'Kanban'}).or(page.getByRole('link',{name:'Kanban'})).first(), its=task(page,'Refresh the Google'), note=page.locator('#ta-note');
  await walk.press('Work',page.getByRole('link',{name:/^Work/}).first(),tab); await walk.press('Kanban',tab,its); await walk.press('The Task',its,note);
  await walk.type(note,'The new hours are on the door'); await walk.key('Send','Enter',page.locator('dialog.cw, .cw').getByText('The new hours are on the door').first()); await walk.key('Close','Escape',()=>note.waitFor({state:'hidden'}));
 }],
 'Go through four Tasks, one after the other':[kanban,async(walk,page)=>{
  const note=page.locator('#ta-note'); for(const at of [0,1,2,3]) { const its=column(page,'triage').locator('.kcard').nth(at), title=(await its.locator('.kcard__title').first().innerText()).trim(); await walk.press(`Task ${at+1}`,its,()=>page.locator('.cw').getByText(title).first().waitFor().then(()=>note.waitFor())); await page.waitForTimeout(500); await walk.key('Close','Escape',()=>note.waitFor({state:'hidden'})); await page.waitForTimeout(300); }
 }],
 'Move a Task to another column':[kanban,async(walk,page)=>{
  const its=column(page,'scheduled').locator('.kcard').first(), title=(await its.locator('.kcard__title').first().innerText()).trim(); await carry(walk,page,'Carry it',its,column(page,'triage').locator('.kcard').nth(1),()=>column(page,'triage').locator('.kcard').filter({hasText:title}).first().waitFor());
 }],
 'Finish a Task, from the board':[kanban,async(walk,page)=>{
  const its=task(page,'Confirm wholesale pricing'), words=page.locator('#cw-complete'); await walk.press('The Task',its,page.locator('.cw').getByRole('button',{name:'Complete',exact:true})); await walk.press('Complete',page.locator('.cw').getByRole('button',{name:'Complete',exact:true}),words);
  await walk.type(words,'The three prices are agreed'); await walk.key('Done','Control+Enter',()=>column(page,'done').locator('.kcard').filter({hasText:'Confirm wholesale pricing'}).first().waitFor());
 }],
 'Find a finished Task on the board by a word':[kanban,async(walk,page)=>{
  const words=page.getByRole('searchbox',{name:'Search tasks'}).or(page.getByPlaceholder('Search tasks')).first(); await walk.press('Search tasks',page.getByRole('button',{name:'Search tasks'}),words); await walk.timed('Its words, letter by letter',()=>words.pressSequentially('budgets for'),()=>task(page,'Refresh the Google').waitFor({state:'hidden'})); walk.typed+=11; await walk.press('The Task',task(page,'Set budgets for Q4'),page.locator('#ta-note'));
 }],
 'Open a card on a Plan board of 420 and tick a step':[plan,async(walk,page)=>{
  await walk.press('The card',card(page,/Winter blend launch email/),board(page).locator('#card-title')); const tick=board(page).getByRole('dialog').first().getByRole('checkbox',{name:/Draft/}).first(); await walk.press('The step',tick,()=>board(page).getByRole('dialog').first().getByText('25%').first().waitFor()); await walk.press('Close',board(page).getByLabel('Close the card'),()=>board(page).locator('#card-title').waitFor({state:'hidden'}));
 }],
 'Move a card to another list of that board':[plan,async(walk,page)=>{
  await carry(walk,page,'Carry it',card(page,/Subscriber box launch email/),card(page,/Office coffee launch email/),()=>board(page).locator('[data-list]').filter({hasText:'Brief & Copy'}).getByRole('listitem',{name:/Subscriber box launch email/}).first().waitFor());
 }],
 'Find a card on that board by a word':[plan,async(walk,page)=>{
  await walk.press('Filter',board(page).getByRole('button',{name:/^Filter/}).first(),board(page).locator('#filter-panel input').first()); await walk.type(board(page).locator('#filter-panel input').first(),'gift cards reel'); await walk.timed('Only those',async()=>{},()=>card(page,/Winter blend launch email/).waitFor({state:'hidden'}));
 }],
 'Go on in a chat of 600 messages':[null,async(walk,page)=>{
  await walk.press('The chat',page.locator('.sidebar').getByRole('link',{name:/^Winter blend launch email/}).first(),page.locator('.chat').getByText('part 300').first()); await walk.type(box(page).first(),'And one more, in two lines','REPLY Two lines, then.'); await walk.key('Send','Enter',page.locator('.chat').getByText('And one more, in two lines').last());
 }],
 'Answer in a Team chat of 1,200 messages':[async page=>{ await page.locator('.sidebar').getByRole('link',{name:/^Arabic brew guide/}).first().click(); await page.waitForURL(/conversations/); await page.waitForTimeout(1500); },async(walk,page)=>{
  await walk.press('Lead',page.locator('.sidebar').getByText('Lead',{exact:true}).first(),page.locator('.chat').getByText('Agreed. I will share the draft').first()); await walk.type(box(page).first(),'Then I will read it tonight'); await walk.key('Send','Enter',page.locator('.chat').getByText('Then I will read it tonight').last());
 }],
};
const [out,only]=[process.argv[2],process.argv[3]?.split(',').map(Number)]; const results=[]; const {page,browser}=await signIn('maya.chen@example.com');
let n=80;
for(const [name,[before,run]] of Object.entries(tasks)) {
 n++; if(only&&!only.includes(n)) continue;
 try { await home(page); if(before) await before(page); const walk=new Walk(page,name); await run(walk,page); const one={n,...walk.end()}; results.push(one); console.log(n,name,`${one.presses} presses, ${one.pages} pages, ${one.waited} s; longest ${one.longest.seconds} s at ${one.longest.at}${process.env.STEPS?`\n   ${one.steps.join('\n   ')}`:''}`); }
 catch(error) { if(process.env.SHOT) await page.screenshot({path:`${process.env.SHOT}-${n}-failed.png`}).catch(()=>{}); results.push({n,name,failed:String(error).slice(0,300)}); console.log(n,name,'FAILED\n',String(error).slice(0,400)); }
}
if(out) writeFileSync(out,JSON.stringify(results,null,1)); await browser.close();
