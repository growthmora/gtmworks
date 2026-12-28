// The twenty-fourth ten: gtmworks in half of the screen. A mouse and a keyboard, never a finger.
//   W=960|720|1440 node lab/measure/twentyfourth.mjs [out.json] [231,240], after up.sh, team.sh and year.mjs; SHOTS=<folder> for the pictures
// Everything it makes begins "Hw" and is made anew before each task: half/setup.mjs, task.mjs, cards.mjs, routine.mjs.
import { writeFileSync } from 'node:fs';
import { signIn, Walk, origin, door, answer } from './walk.mjs';
import { base, sql, agent, ids } from './half/setup.mjs';
import { reviewTask, blockedTask, removeTasks } from './half/task.mjs';
import { cards } from './half/cards.mjs';
import { routine } from './half/routine.mjs';
import { long } from './half/text.mjs';

const W=Number(process.env.W??960), H={960:940,720:790,1440:900}[W], phone=W<768;
const company=`${origin}/c/copperleaf-coffee`, pause=(page,ms)=>page.waitForTimeout(ms);
const editor=agent('Web Editor'), folder='/opt/data/work/'+editor.profile;
const main=page=>page.locator('.app-content');
const box=page=>page.getByRole('textbox',{name:/^Message$/}).first();
const B=page=>page.frameLocator('iframe[name="gw-plan"]');
const shots=process.env.SHOTS;
const shot=async(page,name)=>shots&&page.screenshot({path:`${shots}/w${W}-${name}.png`});

/** Is the middle of this thing what a click there would reach? */
const hit=loc=>loc.first().evaluate(el=>{ const r=el.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2; if(x<0||y<0||x>innerWidth||y>innerHeight) return false; const t=document.elementFromPoint(x,y); return !!t&&(el===t||el.contains(t)||t.closest('label,button,a')?.contains(el)===true); });
/** A thing out of sight costs a turn of the wheel. */
const reach=async(walk,loc,what)=>{ await loc.first().waitFor({state:'attached'}); if(!await hit(loc)) { walk.presses++; walk.steps.push(`scrolls to ${what}`); await loc.first().evaluate(el=>el.scrollIntoView({block:'center'})); await pause(walk.page,250); } };
const press=async(walk,what,loc,ready)=>{ await reach(walk,loc,what); await walk.press(what,loc,ready); };
const drawer=(walk,page)=>walk.press('Menu',page.getByRole('button',{name:/^Open menu/}),page.locator('.sidebar').getByRole('link',{name:'Plan board'}));

const tasks={
 231:['Ask an Agent for a text and copy its answer out',async page=>{ await answer('Hw231',long); await page.goto(company); await box(page).waitFor(); await pause(page,2000); },async(walk,page)=>{
  if(phone) { await drawer(walk,page); await press(walk,'Copywriter',page.locator('.sidebar').getByRole('link',{name:/^Team chat with Copywriter/}),main(page).getByRole('link',{name:'New private conversation with Copywriter'}).or(main(page).getByRole('button',{name:'New private conversation with Copywriter'})).first());
   await press(walk,'Private',main(page).getByRole('link',{name:'New private conversation with Copywriter'}).or(main(page).getByRole('button',{name:'New private conversation with Copywriter'})),page.getByText('A private chat with Copywriter')); await pause(page,1000); }
  else { await page.locator('.sidebar').getByRole('link',{name:/^Team chat with Copywriter/}).hover(); await press(walk,'Pen beside Copywriter',page.locator('.sidebar').getByRole('link',{name:'New private conversation with Copywriter'}).or(page.locator('.sidebar').getByRole('button',{name:'New private conversation with Copywriter'})),page.locator('textarea[placeholder^="Write to Copywriter"]')); }
  await walk.type(box(page),'Hw231 the invitation to the tasting, and the week it goes out in, as a table');
  const copy=main(page).locator('.chat').getByRole('button',{name:'Copy',exact:true}).last();
  await walk.key('Send','Enter',async()=>{ await page.getByText('Say the word and I will cut it').last().waitFor({timeout:20000}); await main(page).getByRole('button',{name:/^More for .*reply/}).last().waitFor(); });
  await pause(page,800);
  const table=await page.locator('.chat table').last().evaluate(t=>{ const w=t.closest('.table-wrap'), c=w.closest('.bubble'); return {table:w.scrollWidth,shown:w.clientWidth,bubble:Math.round(c.getBoundingClientRect().width),chat:t.closest('.transcript')?.clientWidth}; });
  walk.note={table}; if(table.table>table.shown+2) walk.carry(`the table is ${table.table} px in ${table.shown}: its last column is out of sight until it is slid sideways`);
  await press(walk,'Copy',copy,async()=>{ await page.waitForFunction(async()=>(await navigator.clipboard.readText()).includes('| Day |')); });
  await shot(page,'231');
 }],
 232:['Go to another Agent’s chat and back, twice',async page=>{ await page.goto(`${company}/conversations/${ids.researcher}`); await box(page).waitFor(); await pause(page,2000); await page.goto(`${company}/conversations/${ids.designer}`); await box(page).waitFor(); await pause(page,2000); },async(walk,page)=>{
  for(const [n,name,words] of [[1,'Hw prices at the two cafés','about the prices'],[2,'Hw poster for the tasting','about the poster'],[3,'Hw prices at the two cafés','about the prices'],[4,'Hw poster for the tasting','about the poster']]) {
   const there=page.getByText(`Answer 8 ${words}`).last();
   if(phone) { if(n===1) { walk.carry('no tabs under 768: the other chat’s name is remembered and typed once, then the browser’s Back and Forward'); await walk.key('Search','Control+K',page.locator('#pal-q')); const q=name.slice(0,9); await walk.type(page.locator('#pal-q'),q,{again:true}); await page.getByRole('option').filter({hasText:name}).first().waitFor(); await walk.key(name,'Enter',there); } else { walk.presses++; await walk.timed(n===3?'Forward':'Back',()=>n===3?page.goForward():page.goBack(),there); } await pause(page,600); }
   else await press(walk,name,page.locator('.chat-tab').filter({hasText:name.slice(0,9)}),there);
  }
  await shot(page,'232');
 }],
 233:['Read an Agent’s file beside its chat, and ask for a change',async page=>{ await base(); await page.goto(`${company}/conversations/${ids.file}`); await box(page).waitFor(); await pause(page,2500); await answer('Hw233',`Done, the cold brew is 4.20 now.\nMEDIA:/work/${editor.profile}/hw-menu-card.md`); },async(walk,page)=>{
  const view=()=>main(page).locator('.chat').getByRole('button',{name:'View hw-menu-card.md'}).last(), made=page.locator('.made');
  await press(walk,'View the file',view(),made.getByText('Cold brew, 4.00'));
  await shot(page,'233-open');
  const covers=await made.evaluate(el=>el.classList.contains('made--over'));
  if(covers) { walk.carry('the file covers the whole window, chat and box: it is closed to write, and what to change is held in the head'); await press(walk,'Close the file',made.getByRole('button',{name:'Close'}),box(page)); }
  await press(walk,'The box',box(page)); await walk.type(box(page),'Hw233 make the cold brew 4.20');
  await door(`const at=${JSON.stringify(folder+'/hw-menu-card.md')}, one=fake.settings.fileBytes.get(at); const body=one.body.replace('Cold brew, 4.00','Cold brew, 4.20'); fake.settings.fileBytes.set(at,{body,type:one.type}); return 1;`);
  await walk.key('Send','Enter',page.getByText('Done, the cold brew is 4.20 now.').last());
  if(covers) await press(walk,'View it again',view(),made.getByText('Cold brew, 4.20'));
  else { const by=await made.getByText('Cold brew, 4.20').waitFor({timeout:4000}).then(()=>true,()=>false); if(!by) { walk.carry('the open file still shows the old price'); await press(walk,'View it again',view(),made.getByText('Cold brew, 4.20')); } }
  await shot(page,'233-after');
 }],
 234:['Find a Task on the board, read it, comment, pass its review',async page=>{ await removeTasks('Hw234'); tasks.title=`Hw234 loyalty card ${Date.now()%10000}`; await reviewTask(tasks.title); await page.goto(company); await box(page).waitFor(); await pause(page,2000); },async(walk,page)=>{
  const task=page.locator('dialog.cw'), title=tasks.title;
  await walk.key('Search','Control+K',page.locator('#pal-q')); await walk.type(page.locator('#pal-q'),'Hw234 loyalty'); await page.getByRole('option').filter({hasText:title}).first().waitFor();
  await walk.key('Open','Enter',task.getByRole('button',{name:'Pass'})); await pause(page,800); await shot(page,'234-open');
  const comment=task.getByPlaceholder(/^Comment:/); await press(walk,'Comment box',comment); await walk.type(comment,'Hw: the front line reads well, keep it.');
  await walk.key('Send the comment','Enter',task.getByText('the front line reads well').first()); await pause(page,800);
  const pass=task.getByRole('button',{name:'Pass'}); await press(walk,'Pass',pass,()=>pass.waitFor({state:'hidden'})); await shot(page,'234-passed');
 }],
 235:['Move a Task two columns to the right',async page=>{ await removeTasks('Hw235'); await door(`const k=fake.settings.kanban; k.task({title:'Hw235 window poster',status:'todo',assignee:null,body:'Hw: move me.',priority:5}); return 1;`); await page.goto(`${company}/work/kanban`); await page.locator('.kcard').filter({hasText:'Hw235'}).first().waitFor(); await pause(page,2500); },async(walk,page)=>{
  const card=page.locator('.kcard').filter({hasText:'Hw235'}).first(), board=page.locator('#board-cols'), ready=page.locator('[data-column="ready"]');
  const there=()=>card.evaluate(e=>e.closest('[data-column]').dataset.column);
  await reach(walk,card,'the Task’s column');
  const a=await card.boundingBox(), b=await board.boundingBox(); walk.presses++; let got=false; const scrolled=[];
  await walk.timed('Carried',async()=>{ await page.mouse.move(a.x+60,a.y+14); await page.mouse.down(); await page.mouse.move(Math.min(b.x+b.width,await page.evaluate(()=>innerWidth))-12,330,{steps:12});
   for(const end=Date.now()+3000;Date.now()<end;) { const r=await ready.boundingBox(); scrolled.push(await board.evaluate(e=>e.scrollLeft)); if(r.x+Math.min(r.width,120)<b.x+b.width-72) break; await pause(page,40); }
   const r=await ready.boundingBox(); if(r.x+Math.min(r.width,120)<b.x+b.width-60) { await page.mouse.move(Math.max(r.x+80,b.x+90),r.y+90,{steps:6}); await pause(page,120); } else await shot(page,'235-held-at-edge'); await page.mouse.up(); await pause(page,700); got=await there()==='ready'; });
  walk.note={scrollLeftWhileHeld:[scrolled[0],scrolled.at(-1)]};
  if(!got) { walk.carry('the carried Task never scrolls the board: held at the edge for 3 s, it goes back, and nothing says why'); await walk.press('Right-click the Task',card,page.getByRole('menuitem',{name:'→ Ready'}),{button:'right'}); await walk.press('→ Ready',page.getByRole('menuitem',{name:'→ Ready'}),async()=>{ await ready.locator('.kcard').filter({hasText:'Hw235'}).waitFor({state:'attached'}); }); }
  await shot(page,'235');
 }],
 236:['Open a card, tick a step, set its date, close it, open the next card',async page=>{ cards(); const its=sql(`select id from plan_board.boards where name='Content calendar'`).trim(); await page.goto(`${company}/plan/b/${its}`); await B(page).locator('.list').first().waitFor({timeout:30000}); await pause(page,2000); const ideas=B(page).getByRole('tab',{name:/^Ideas/}).or(B(page).getByRole('button',{name:/^Ideas/})).first(); if(phone&&await ideas.count()) { await ideas.click(); await pause(page,1000); } await page.goto(company); await box(page).waitFor(); await pause(page,2000); },async(walk,page)=>{
  const work=page.getByRole('link',{name:/^Work/}).filter({visible:true}).first(), frame=B(page), link=frame.getByRole('link',{name:'Content calendar',exact:true}).first(), first=frame.getByRole('listitem',{name:/Hw window cards/});
  await press(walk,'Work',work,()=>link.or(first).first().waitFor({timeout:20000}));
  if(!await first.isVisible()) await press(walk,'Content calendar',link,first);
  await pause(page,1200);
  if(!await hit(first)) { const chip=frame.getByRole('tab',{name:/^Ideas/}).or(frame.getByRole('button',{name:/^Ideas/})).first(); await press(walk,'Ideas',chip,()=>pause(page,500)); }
  const open=frame.getByRole('dialog').first();
  await press(walk,'The card',first,frame.locator('#card-title')); await pause(page,1000); await shot(page,'236-card');
  const step=open.getByRole('checkbox',{name:/Draft/}).first(); await press(walk,'Tick Draft',step,async()=>{ await open.getByText('25%').first().waitFor(); });
  await press(walk,'Dates',open.getByRole('button',{name:'No dates yet.'}),frame.getByRole('button',{name:'Save',exact:true}));
  await press(walk,'29',frame.getByRole('button',{name:/^29$|December 29/}),()=>pause(page,100)); const save=frame.getByRole('button',{name:'Save',exact:true}).first();
  await press(walk,'Save',save,()=>save.waitFor({state:'hidden'})); await pause(page,800);
  const next=frame.getByRole('listitem',{name:/Hw price card/});
  if(!await hit(next)) { await press(walk,'Close the card',frame.getByRole('button',{name:'Close the card'}),next); await pause(page,500); }
  await press(walk,'The next card',next,async()=>{ for(const end=Date.now()+8000;Date.now()<end&&!page.url().endsWith('000000000002');) await pause(page,20); await frame.locator('#card-title').waitFor(); });
  await shot(page,'236-next');
 }],
 237:['Carry a card to a list out of sight',async page=>{ const made=cards(); tasks.made=made; const its=sql(`select id from plan_board.boards where name='Content calendar'`).trim(); await page.goto(`${company}/plan/b/${its}`); await B(page).locator('.list').first().waitFor({timeout:30000}); await pause(page,2500);
  const ideas=B(page).getByRole('tab',{name:/^Ideas/}).or(B(page).getByRole('button',{name:/^Ideas/})).first(); if(phone&&await ideas.count()) { await ideas.click(); await pause(page,1200); } },async(walk,page)=>{
  const frame=B(page), card=frame.getByRole('listitem',{name:/Hw price card/}), to=frame.getByRole('listitem',{name:'Published',exact:true}).first();
  const a=await card.boundingBox(); walk.presses++;
  await walk.timed('Carried',async()=>{ await page.mouse.move(a.x+40,a.y+14); await page.mouse.down(); await page.mouse.move(W-(phone?8:60),400,{steps:15});
   const edge=phone?W:W-48; let r; for(const end=Date.now()+12000;Date.now()<end;) { r=await to.boundingBox(); if(r&&r.x+200<edge) break; await pause(page,40); }
   r=await to.boundingBox(); await page.mouse.move(r.x+100,r.y+80,{steps:6}); await pause(page,200); await page.mouse.up(); },async()=>{ for(const end=Date.now()+8000;;) { const its=sql(`select l.name from plan_board.cards c join plan_board.lists l on l.id=c.list_id where c.id='${tasks.made.second}'`).trim(); if(its==='Published') return; if(Date.now()>end) throw new Error('card is in '+its); await pause(page,100); } });
  await shot(page,'237');
 }],
 238:['Answer the first two things that wait in Inbox',async page=>{ await removeTasks('Hw238'); await reviewTask('Hw238 second: loyalty card'); await new Promise(done=>setTimeout(done,1100)); await blockedTask('Hw238 first: flat white price'); await page.goto(company); await box(page).waitFor(); await pause(page,2000); },async(walk,page)=>{
  const inbox=page.getByRole('link',{name:/^Inbox/}).filter({visible:true}).first(), first=main(page).getByText('Hw238 first').first(), second=main(page).getByText('Hw238 second').first(), task=page.locator('dialog.cw');
  await press(walk,'Inbox',inbox,first); await pause(page,800);
  const top=await main(page).locator('.kcard, .mcard').evaluateAll(all=>all.slice(0,2).map(one=>one.textContent.slice(0,24))); walk.note={top};
  await press(walk,'The first',first,task.getByPlaceholder('Your answer')); await pause(page,600); await shot(page,'238-first');
  const say=task.getByPlaceholder('Your answer'); await press(walk,'Answer box',say); await walk.type(say,'Hw: it goes to 4.00 from 2 January.');
  await press(walk,'Send answer',task.getByRole('button',{name:'Send answer'}),()=>say.waitFor({state:'hidden'})); await pause(page,800); await shot(page,'238-answered');
  if(!await hit(second)) { walk.carry('the open Task covers the whole list: it is closed to reach the second'); await press(walk,'Close',task.getByRole('button',{name:/^Close/}),()=>task.getByRole('heading').first().waitFor({state:'hidden'})); await pause(page,300); }
  const pass=task.getByRole('button',{name:'Pass'}); await press(walk,'The second',second,pass); await pause(page,600); await press(walk,'Pass',pass,()=>pass.waitFor({state:'hidden'}));
 }],
 239:['Find last week’s words and read them where they were said',async page=>{ await page.goto(company); await box(page).waitFor(); await pause(page,2000); },async(walk,page)=>{
  await walk.key('Search','Control+K',page.locator('#pal-q')); await walk.type(page.locator('#pal-q'),'cinnamon morning'); await page.getByRole('option').filter({hasText:'Hw window display'}).first().waitFor();
  const words=page.locator('.chat').getByText('the copper kettle stands on the green ribbon').first(); await walk.key('Open','Enter',words); await pause(page,1000);
  await reach(walk,words,'the words'); await shot(page,'239');
 }],
 240:['Change a Routine’s time, and what an Agent is told to do',async page=>{ await routine(); await page.goto(company); await box(page).waitFor(); await pause(page,2000); },async(walk,page)=>{
  if(phone) { await press(walk,'More',page.getByRole('button',{name:/^More/}).or(page.getByRole('link',{name:/^More/})).last(),page.getByRole('link',{name:'Routines'}).or(page.getByRole('menuitem',{name:'Routines'})).last()); }
  else await press(walk,'Settings',page.getByRole('link',{name:'Settings'}).filter({visible:true}).first(),page.getByRole('link',{name:'Routines'}).first());
  const row=main(page).getByRole('button',{name:/^Hw shop price check/}).first();
  await press(walk,'Routines',page.getByRole('link',{name:'Routines'}).or(page.getByRole('menuitem',{name:'Routines'})).filter({visible:true}).last(),row); await pause(page,800);
  await press(walk,'The Routine',row,main(page).getByRole('button',{name:/^Change when .Hw shop/}));
  await press(walk,'Change time',main(page).getByRole('button',{name:/^Change when .Hw shop/}),main(page).locator('input[type=time]')); await pause(page,600);
  const time=main(page).locator('input[type=time]'); if(!await hit(time)) { walk.carry('the fields open under the fold, the focus nowhere: nothing seems to have happened until one scrolls'); await shot(page,'240-time-below'); }
  await press(walk,'Time',time); await walk.type(time,'10:30');
  const save=main(page).getByRole('button',{name:'Save',exact:true}).first(); await press(walk,'Save',save,main(page).getByText('10:30 AM').first()); await pause(page,800);
  await press(walk,'Agents',page.getByRole('link',{name:/^Agents/}).filter({visible:true}).first(),main(page).getByRole('link',{name:/^Web Editor/}).first());
  await press(walk,'Web Editor',main(page).getByRole('link',{name:/^Web Editor/}),main(page).getByRole('link',{name:'Settings',exact:true}).or(main(page).getByRole('tab',{name:'Settings'})).last());
  const told=page.getByRole('textbox',{name:'Standing instructions for Web Editor'});
  await press(walk,'Its Settings tab',main(page).getByRole('link',{name:'Settings',exact:true}).or(main(page).getByRole('tab',{name:'Settings'})).last(),told); await pause(page,800);
  await press(walk,'The instructions',told); const before=await told.inputValue(); await told.fill(before+' Hw: say the price with two decimals.'); walk.typed+=37;
  const keep=page.getByRole('button',{name:'Save',exact:true}).filter({visible:true}).last(); await press(walk,'Save',keep,()=>keep.waitFor({state:'hidden'})); await shot(page,'240-told');
  // put the Agent's words back as they were (not counted)
  walk.restore=async()=>{ await told.fill(before); await keep.click(); await keep.waitFor({state:'hidden'}); };
 }],
};

await base();
const [out,only]=[process.argv[2],process.argv[3]?.split(',').map(Number)]; const results=[];
const {page,browser}=await signIn('maya.chen@example.com'); await page.setViewportSize({width:W,height:H});
for(const [n,task] of Object.entries(tasks)) {
 if(!Array.isArray(task)||(only&&!only.includes(Number(n)))) continue; const [name,before,run]=task;
 try { await before(page); const walk=new Walk(page,name); await run(walk,page); const one={n:Number(n),width:W,...walk.end(),note:walk.note}; results.push(one); if(walk.restore) await walk.restore();
  console.log(n,name,`| ${one.presses} presses, ${one.pages} pages, ${one.waited} s, typed ${one.typed} | ${one.carried.join('; ')||'-'} | ${JSON.stringify(one.note??'')}`); if(process.env.STEPS) console.log(one.steps.map(step=>`   ${step}`).join('\n')); }
 catch(error) { await shot(page,`${n}-failed`).catch(()=>{}); results.push({n:Number(n),name,width:W,failed:String(error.message).slice(0,400)}); console.log(n,name,'FAILED',String(error.message).slice(0,500),page.url()); }
 await page.mouse.up().catch(()=>{}); await page.goto(`${company}/numbers`).catch(()=>{}); await pause(page,600);
}
if(out) writeFileSync(out,JSON.stringify(results,null,1)); await browser.close();
