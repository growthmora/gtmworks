// The fifth ten: working with an Agent inside a chat (a permission, a question, a passage, a Skill, another answer, its memory, its model) and
// keeping the Tasks in order. Each the shortest way the product offers today, at 1440x900:
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/fifth.mjs [out.json] [41,48]
import { writeFileSync } from 'node:fs';
import { signIn, Walk, origin, door, answer } from './walk.mjs';
const company=`${origin}/c/copperleaf-coffee`;
const emails={maya:'maya.chen@example.com'}; const people={};
const as=async who=>people[who]??=await signIn(emails[who]);
const box=page=>page.getByRole('textbox',{name:'Message',exact:true});
const board=page=>page.frameLocator('iframe[src*="/plan/"], iframe').first();
const main=page=>page.locator('main'), side=page=>page.locator('.details');
const says=page=>page.locator('.msg[data-author=agent]').last();
await door(`for(const p of new Set([...fake.settings.sessions.values()].map(s=>s.profile))) fake.settings.memory.set(p,{memory:['Captions stay under 120 characters.','The autumn campaign starts on 5 October.','Weekly numbers go out on Monday morning.'],profile:['Prefers short replies with the number first.']});
 fake.settings.chat.tools.set('publish',{approval:()=>({command:'publish the post',description:'Publish to the page',pattern_key:'publish:'+Math.random()}),run:()=>({published:true})});
 fake.settings.defaultCredentials['openai-codex']='test-only'; fake.settings.subscriptionModels['openai-codex']=['gpt-5.5','gpt-5.5-codex-max']; return 1;`);
await answer('Give me one headline','Fall in love with your cup.');
await answer('Is this one too long','Yes. Cut it after the first comma.');
// The words go in as a person types them, with the cursor wherever the app has left it.
const inBox=page=>page.waitForFunction(()=>document.activeElement?.matches('.composer__input'),null,{timeout:700}).then(()=>true,()=>false);
const say=async(walk,page,words,script,ready)=>{ if(!await inBox(page)) await walk.press('The message box',box(page)); await walk.type(box(page),words,{script}); await walk.key('Send','Enter',ready); };
const chat=async(walk,page,name=/^Autumn launch email/)=>{ await walk.press('The chat',page.locator('.sidebar').getByRole('link',{name}).first(),()=>page.getByRole('heading',{level:1,name}).waitFor().then(()=>box(page).first().waitFor()).then(()=>says(page).waitFor())); };
// Drags over the first words of a reply.
const drag=async(page,target)=>{ const at=await target.boundingBox(); await page.mouse.move(at.x+2,at.y+at.height/2); await page.mouse.down(); await page.mouse.move(at.x+Math.min(260,at.width-4),at.y+at.height/2,{steps:6}); await page.mouse.up(); };
const tab=async(walk,page,name,ready)=>{ if(!await side(page).getByRole('tab',{name}).isVisible()) await walk.press('Show details',page.getByRole('button',{name:'Show details',exact:true}).first(),side(page).getByRole('tab',{name})); await walk.press(name,side(page).getByRole('tab',{name}),ready); };
const kanban=async(walk,page)=>{ await walk.press('Work',page.getByRole('link',{name:/^Work/}).first(),()=>page.waitForURL(/\/(work|plan)/).then(()=>board(page).getByRole('link',{name:'Kanban'}).waitFor()));
 await walk.press('Kanban',board(page).getByRole('link',{name:'Kanban'}),page.locator('.kcard')); };
const tasks={
 'Allow an Agent what it asks leave for, and read what came of it':['maya',async(walk,page)=>{
  await chat(walk,page); await say(walk,page,'Publish the teaser','CALL publish {}\nREPLY The teaser is out.',page.getByRole('button',{name:'Allow once'})); await walk.press('Allow once',page.getByRole('button',{name:'Allow once'}),says(page).getByText('The teaser is out.'));
 }],
 'Answer an Agent’s question, then ask the next thing':['maya',async(walk,page)=>{
  await chat(walk,page); const card=page.getByRole('group',{name:'Which plan is it for?'}); await say(walk,page,'Write the plan’s first line','CALL clarify {"question":"Which plan is it for?","choices":["Starter","Team"]}\nREPLY For Team, then.',card);
  await walk.press('Team',card.getByRole('button',{name:/Team/}),page.getByText('For Team, then.')); await say(walk,page,'Now a shorter one','REPLY Shorter it is.',page.getByText('Shorter it is.'));
 }],
 'Ask about one passage of a reply':['maya',async(walk,page)=>{
  await chat(walk,page); const words=says(page).locator('p').first(); await page.waitForTimeout(600); walk.presses++; await drag(page,words); await walk.timed('Cite is offered',async()=>{},page.getByRole('button',{name:'Cite',exact:true})); await walk.press('Cite',page.getByRole('button',{name:'Cite',exact:true}));
  // The cursor is in the cite's own box: the question is written there, and Ctrl+Enter sends the whole message.
  await page.waitForFunction(()=>document.activeElement?.matches('.cite-edit__in')); await walk.type(page.locator('.cite-edit__in'),'Is this one too long?'); await walk.key('Send','Control+Enter',page.getByText('Cut it after the first comma.').last());
 }],
 'Have an Agent follow a Skill, by its name':['maya',async(walk,page)=>{
  await chat(walk,page); await walk.key('The list','/',page.getByRole('listbox')); await page.keyboard.type('comp'); walk.typed+=4; await page.waitForTimeout(300); const first=page.getByRole('option').first(); walk.steps.push(await first.innerText()); await walk.key('Pick it','Enter'); await page.waitForTimeout(200); await page.keyboard.type('for the winter roast'); walk.typed+=20; walk.steps.push(await box(page).inputValue());
  await walk.key('Send','Enter',page.locator('.msg[data-author=person]').getByText('for the winter roast').last());
 }],
 // Asking again takes the first answer away, so a person who wants both copies the first one before.
 'Get another answer, and keep the first':['maya',async(walk,page)=>{
  await chat(walk,page); await say(walk,page,'Give me one headline','',says(page).getByText('Fall in love with your cup.')); await answer('Give me one headline','The first cold morning, solved.'); await says(page).hover(); await walk.press('Copy',says(page).getByRole('button',{name:'Copy'})); walk.carry('the first answer, copied before it is replaced');
  await walk.press('Regenerate',says(page).getByRole('button',{name:'Regenerate'}),says(page).getByText('The first cold morning, solved.')); if(await page.getByText('Fall in love with your cup.').count()) walk.carried.pop();
 }],
 'Put away everything that is done':['maya',async(walk,page)=>{
  await kanban(walk,page); const all=page.getByRole('button',{name:'Archive everything in Done'}), on=await all.evaluate(one=>{ const at=one.getBoundingClientRect(); return at.right<=innerWidth&&at.left>=0; }); if(!on) await walk.press('Next columns',page.getByRole('button',{name:/Next columns/}).first()); await page.waitForTimeout(400);
  await walk.press('Archive everything in Done',all); const sure=page.getByRole('dialog').getByRole('button',{name:/Archive/}).first(); if(await sure.waitFor({timeout:700}).then(()=>true,()=>false)) await walk.press('Archive',sure); await walk.timed('Done is empty',async()=>{},page.getByText(/archived/i).last());
 }],
 // It was put away by the task before. The search box is where a person looks first.
 'Find a Task that was put away, and read it':['maya',async(walk,page)=>{
  const title='Set budgets for Q4 social ads', open=page.locator('dialog.cw').getByText(title).first(), find=page.getByRole('dialog').getByRole('combobox').or(page.getByRole('dialog').getByRole('searchbox')).first(), hit=page.getByRole('option',{name:new RegExp(title)});
  await walk.key('Search','Control+K',find); await walk.type(find,'set budgets'); let there=true; await walk.timed('An answer',async()=>{},()=>hit.or(page.getByText(/^Nothing matches/)).first().waitFor()); await page.waitForTimeout(400); there=await hit.count()>0;
  if(there) { await walk.key('Open it','Enter',open); return; }
  walk.carry('which board it was on, and that it may be archived'); await walk.key('Out of the search','Escape',()=>find.waitFor({state:'hidden'})); await kanban(walk,page); await walk.press('Show archived',page.getByRole('checkbox',{name:/Show archived/}),main(page).getByText(title),{force:true}); await walk.press('The Task',main(page).getByText(title),open);
 }],
 'Put right what an Agent remembers':['maya',async(walk,page)=>{
  await chat(walk,page); const edit=side(page).getByRole('button',{name:/^Edit: The autumn campaign/}); await tab(walk,page,'Memory',edit); const field=side(page).locator('.panel-form textarea').first(); await walk.press('Edit',edit,field); await page.keyboard.press('Control+A'); walk.presses++; await page.keyboard.type('The autumn campaign starts on 12 October.'); walk.typed+=41;
  await walk.key('Save','Control+Enter'); if(await field.waitFor({state:'hidden',timeout:900}).then(()=>false,()=>true)) await walk.press('Save, by its button',side(page).getByRole('button',{name:'Save',exact:true}),()=>field.waitFor({state:'hidden'}));
 }],
 'Give a Task to another Agent':['maya',async(walk,page)=>{
  await kanban(walk,page); const open=page.locator('dialog.cw'), who=open.getByRole('button',{name:/^Assignee/}); await walk.press('The Task',page.locator('.kcard').filter({hasText:'Refresh the Google Business profile'}).locator('a').first(),who); await walk.press('Assignee',who); await page.waitForTimeout(300); await page.keyboard.type('newsl'); walk.typed+=5; await page.waitForTimeout(200);
  await walk.key('Pick it','Enter',open.getByRole('button',{name:/^Assignee: Newsletter Editor/}));
 }],
 'Give a chat a stronger model':['maya',async(walk,page)=>{
  await chat(walk,page); const gear=side(page).getByRole('button',{name:'This chat’s options'}), model=side(page).locator('.chat-options__panel select'); await tab(walk,page,'Activity'); await page.waitForTimeout(700);
  if(!await gear.isVisible()||(await gear.boundingBox()).y>870) { walk.presses++; walk.steps.push('scrolls the panel'); for(let y=0;y<1400&&!(await gear.isVisible()&&(await gear.boundingBox()).y<860);y+=80) { await side(page).locator('.dp-scroll').first().evaluate(one=>one.scrollBy(0,80)); await page.waitForTimeout(120); } }
  await walk.press('Its options',gear,model); await page.waitForTimeout(500); const panel=side(page).locator('.chat-options__panel'); if((await panel.boundingBox()).y+60>900) { walk.presses++; walk.steps.push('scrolls to what opened'); }
  await walk.press('Model',model); const other=await model.locator('option').evaluateAll(all=>all.find(one=>!one.selected)?.value); walk.steps.push(`models: ${await model.locator('option').count()}`); if(other) await walk.timed('Pick it',()=>model.selectOption(other),()=>page.waitForFunction(()=>!document.querySelector('.chat-options__panel select')?.disabled)); walk.presses++;
 }],
};
const only=process.argv[3]?.split(',').map(Number); const out=[];
for(const [index,[name,[who,run]]] of Object.entries(tasks).entries()) { const n=index+41; if(only&&!only.includes(n)) continue;
 const {page}=await as(who); await page.goto(company); await page.waitForURL(/\/(team|chat|home)/); await box(page).first().waitFor({state:'visible'}); await page.waitForTimeout(700); const walk=new Walk(page,name); let failed='';
 try { await run(walk,page); } catch(error) { failed=String(error.message).split('\n').slice(0,4).join(' '); await page.screenshot({path:`/tmp/walk-${n}.png`}); }
 const kept={n,who,...walk.end(),...(failed?{failed}:{})}; out.push(kept); console.log(`${n}. ${name}: ${kept.presses} presses, ${kept.pages} pages, ${kept.waited} s, typed ${kept.typed}, again ${kept.again}${kept.carried.length?`, carries ${kept.carried.join('; ')}`:''}${failed?`\n   FAILED ${failed}`:''}`);
 if(process.env.STEPS||failed) console.log(kept.steps.map(step=>`   ${step}`).join('\n')); }
if(process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(out,null,1));
for(const one of Object.values(people)) await one.browser.close();
