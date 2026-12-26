// The ten tasks of a working day, each done the shortest way the product offers today, at 1440x900 as an Administrator:
//   bash lab/measure/up.sh <repository> && node lab/measure/day.mjs [out.json] [only,these,tasks]
import { writeFileSync } from 'node:fs';
import { signIn, Walk, origin, answer, letGo, door } from './walk.mjs';
const company=`${origin}/c/copperleaf-coffee`;
const agent={copywriter:'c0a1eaf0-0000-4000-8000-000000000001',ads:'c0a1eaf0-0000-4000-8000-000000000002',seo:'c0a1eaf0-0000-4000-8000-000000000003'};
const captions=['1. Monday, slowly. A new autumn roast for the first cool morning.','2. Toffee, dried fig, a little cocoa. That is the whole list.','3. Limited bags. Brew one while the light is still gold.'].join('\n\n');
await answer('Write three captions',captions);
const email='Subject: Autumn is in the cup. The first cool morning asks for a slower coffee. Pre-order before Friday and we grind it for you.';
await answer('Leave the discount out',email); await answer('Write the launch email',email);
await answer('Who is waiting',"Confirm wholesale pricing waits on you, and the email sequence waits for your review.");
const {browser,page}=await signIn();
// What the day starts with: work handed in, a file an Agent made last week, and four Routines that ran in the night.
const writer='ag-c0a1eaf0000040008000000000000001';
await door(`const board=fake.settings.kanban; {
 const id=board.task({title:'Landing page headlines',status:'running',assignee:'${writer}',body:'Three headlines for the autumn page, under 60 characters.'}).id;
 board.run(id,{profile:'${writer}'}); board.requestReview(id,'1. Autumn, slowly.\\n2. The first cool cup.\\n3. Toffee, fig, and a slow morning.');
 fake.settings.files.set('/opt/data/work/${writer}',[{name:'caption-sheet.md',size:120}]); fake.settings.fileBytes.set('/opt/data/work/${writer}/caption-sheet.md',{body:${JSON.stringify(captions)},type:'text/markdown'}); }`);
await answer('Make the caption sheet',`The caption sheet is ready.\nMEDIA:/work/${writer}/caption-sheet.md`);
const box=page.getByRole('textbox',{name:'Message'});
const board=()=>page.frameLocator('iframe[src*="/plan/"], iframe').first();
const start=async()=>{ await page.goto(company); await page.waitForURL(/\/(team|chat|home)/); await box.first().waitFor({state:'visible'}); await page.waitForTimeout(700); };
const copyOf=where=>where.getByRole('toolbar',{name:/^Actions for .* reply$/}).last().getByRole('button',{name:'Copy'});
const routines=['Weekly ad spend check','Weekly shot list','Newsletter draft','Search ranking check'];
const side=name=>page.getByRole('link',{name});
const tasks={
 'Ask an Agent and put the answer on a Plan card':async walk=>{
  await walk.press('New private conversation with Copywriter',side('New private conversation with Copywriter'),()=>page.waitForURL(/\/chat\//).then(()=>box.waitFor()));
  await walk.type(box,'Write three captions for the autumn roast, one per week');
  await walk.key('Send','Enter',page.getByText('Limited bags. Brew one'));
  await walk.press('Copy the answer',copyOf(page));
  walk.carry('copy: the answer, to the clipboard'); walk.carry('remember: which card on which board it is for');
  await walk.press('Plan board',side('Plan board'),board().getByRole('link',{name:'Autumn Campaign'}));
  await walk.press('The board',board().getByRole('region',{name:/boards/}).getByRole('link',{name:'Autumn Campaign'}),board().getByRole('listitem',{name:'Open the card Three-week social caption bank'}));
  await walk.press('The card',board().getByRole('listitem',{name:'Open the card Three-week social caption bank'}),board().getByRole('dialog').getByRole('region',{name:'Description'}).getByRole('button',{name:'Edit'}));
  await walk.press('Edit the description',board().getByRole('dialog').getByRole('region',{name:'Description'}).getByRole('button',{name:'Edit'}),board().getByRole('dialog').getByRole('region',{name:'Description'}).getByRole('textbox'));
  await walk.key('To the end','Control+End'); await walk.key('Paste','Control+V');
  await walk.press('Save',board().getByRole('dialog').getByRole('region',{name:'Description'}).getByRole('button',{name:'Save'}),board().getByRole('dialog').getByText('Limited bags. Brew one'));
 },
 'Correct an Agent while it works, then one passage of its answer':async walk=>{
  await walk.press('New private conversation with Copywriter',side('New private conversation with Copywriter'),()=>page.waitForURL(/\/chat\//).then(()=>box.waitFor()));
  await walk.type(box,'Write the launch email for the autumn roast',{script:'DELAY 30\nCALL read_file {"path":"brief.md"}'});
  await walk.key('Send','Enter',page.getByRole('button',{name:'Stop Copywriter'}));
  await walk.type(box,'Leave the discount out, and say delivery is free'); 
  await walk.key('Steer','Control+Enter',page.getByText(/Steering|Steer/).first());
  await letGo();
  const said=page.getByText('Pre-order before Friday').last(); await said.waitFor();
  await page.getByRole('button',{name:'Stop Copywriter'}).waitFor({state:'hidden'}); await page.getByRole('button',{name:'Regenerate'}).last().waitFor(); await page.waitForTimeout(400);
  walk.presses++; await said.evaluate(node=>{ const text=document.createTreeWalker(node,NodeFilter.SHOW_TEXT); let at; while((at=text.nextNode())) { const i=at.data.indexOf('Pre-order before Friday'); if(i<0) continue; const range=document.createRange(); range.setStart(at,i); range.setEnd(at,i+23); getSelection().removeAllRanges(); getSelection().addRange(range); break; } node.dispatchEvent(new PointerEvent('pointerup',{bubbles:true})); node.dispatchEvent(new MouseEvent('mouseup',{bubbles:true})); }); walk.steps.push('marks the passage');
  await walk.press('Cite',page.getByRole('button',{name:/^(Cite|Reply|Quote)/}),box);
  await box.press('End'); await page.keyboard.type('Say Sunday, not Friday'); walk.typed+=22;
  await walk.key('Send','Enter',page.getByText(/^Reply to|Say Sunday/).last());
 },
 'Turn a request into a Task, then review what came back':async walk=>{
  const title=`Pause carousel B, ${Date.now()%100000}`;
  await walk.press('The conversation',side(/^Last week's ad spend/),page.getByText('Pause the weaker carousel'));
  walk.carry('remember: what the answer advised, while the Task is written elsewhere');
  await walk.press('Work',page.getByRole('link',{name:/^Work/}).first(),()=>page.waitForURL(/\/(work|plan)/).then(()=>board().getByRole('link',{name:'Kanban'}).waitFor()));
  await walk.press('Kanban',board().getByRole('link',{name:'Kanban'}),page.getByRole('button',{name:'New task'}));
  await walk.press('New task',page.getByRole('button',{name:'New task'}),page.getByRole('dialog',{name:'New task'}).getByRole('textbox',{name:'Title'}));
  const made=page.getByRole('dialog',{name:'New task'});
  await walk.type(made.getByRole('textbox',{name:'Title'}),title);
  await walk.press('Description',made.getByRole('textbox',{name:'Description'}));
  await walk.type(made.getByRole('textbox',{name:'Description'}),'Pause the weaker carousel and move EGP 1,500 a day into the brew-guide video. Then wait five days before changing the budget again.',{again:true});
  walk.carry('retype: the advice, into the Task’s description');
  await walk.press('Agent',made.getByRole('button',{name:/^Agent:/}),page.getByRole('option',{name:/Ads Analyst/}).or(page.getByRole('menuitemradio',{name:/Ads Analyst/})).or(page.getByRole('menuitem',{name:/Ads Analyst/})));
  await walk.press('Ads Analyst',page.getByRole('option',{name:/Ads Analyst/}).or(page.getByRole('menuitemradio',{name:/Ads Analyst/})).or(page.getByRole('menuitem',{name:/Ads Analyst/})));
  await walk.press('Add task',made.getByRole('button',{name:'Add task'}),page.getByRole('article',{name:title}));
  await walk.press('Inbox, when it is handed in',page.getByRole('link',{name:/^Inbox/}),page.getByText('Email sequence: autumn roast launch'));
  await walk.press('The handed-in Task',page.getByRole('link',{name:/Email sequence: autumn roast launch/}).or(page.getByRole('button',{name:/Email sequence: autumn roast launch/})),page.getByRole('button',{name:'Send back'}));
  walk.carry('remember: what is wrong with the work, while the reason is written over it');
  await walk.press('Send back',page.getByRole('button',{name:'Send back'}),page.getByRole('textbox',{name:/why|reason|change|back/i}));
  await walk.type(page.getByRole('textbox',{name:/why|reason|change|back/i}),'Email two repeats email one. Open it on the brew guide instead.');
  await walk.press('Send it back',page.getByRole('button',{name:/^Send back/}).last());
  await page.waitForTimeout(300);
 },
 'Find what an Agent said last week, and go on from it':async walk=>{
  walk.carry('remember: a word that was in it');
  await walk.key('Search','Control+K',page.getByRole('combobox',{name:'Search'}));
  await walk.type(page.getByRole('combobox',{name:'Search'}),'carousel'); 
  await walk.timed('the results',async()=>{},page.getByRole('option',{name:/Last week's ad spend/}));
  await walk.key('Open','Enter',page.getByText('two carousel ads in the 30-44').last());
  await walk.type(box,'What did we change after that?'); await walk.key('Send','Enter',page.getByText(/^Reply to/).last());
 },
 'Plan one piece of work on a board: who, when, label, three steps':async walk=>{
  await walk.press('Plan board',side('Plan board'),board().getByRole('link',{name:'Autumn Campaign'}));
  await walk.press('The board',board().getByRole('region',{name:/boards/}).getByRole('link',{name:'Autumn Campaign'}),board().getByRole('button',{name:/Add a card/}));
  const name=`Barista video ${Date.now()%1000}`; const card=board().getByRole('dialog',{name}); const pop=title=>board().getByRole('dialog',{name:title,exact:true});
  await walk.press('Add a card',board().getByRole('list',{name:'Lists'}).getByRole('listitem',{name:'Design'}).getByRole('button',{name:/Add a card/}),board().getByRole('textbox',{name:'Card title'}));
  await walk.type(board().getByRole('textbox',{name:'Card title'}),name); await walk.key('Add it','Enter',board().getByRole('listitem',{name:`Open the card ${name}`}));
  await walk.press('The card',board().getByRole('listitem',{name:`Open the card ${name}`}),card);
  await walk.press('Members',card.getByRole('button',{name:'Members',exact:true}),pop('Members')); await walk.press('Layla',pop('Members').getByRole('button',{name:'Layla Haddad'}),card.getByRole('button',{name:/Remove Layla/}));
  await walk.press('Labels',card.getByRole('button',{name:'Add labels'}),pop('Labels')); await walk.press('Social',pop('Labels').getByRole('checkbox',{name:'Social'}),card.getByRole('listitem').filter({hasText:/^Social$/}));
  await walk.press('Add',card.getByRole('button',{name:'Add',exact:true}),pop('Add to card')); await walk.press('Dates',pop('Add to card').getByRole('button',{name:'Dates'}),pop('Dates'));
  await walk.press('Next month',pop('Dates').getByRole('button',{name:'Next month'})); await walk.press('The day',pop('Dates').getByRole('button',{name:/January 14/})); await walk.press('Save the date',pop('Dates').getByRole('button',{name:'Save'}),card.getByText(/Jan 14/));
  await walk.press('Checklist',card.getByRole('button',{name:'Checklist',exact:true}),pop('Add checklist')); await walk.press('Add the checklist',pop('Add checklist').getByRole('button',{name:'Add',exact:true}),card.getByRole('textbox',{name:/item/i}));
  for(const step of ['Script','Shoot','Cut']) { await walk.type(card.getByRole('textbox',{name:/item/i}),step); await walk.key(`Step ${step}`,'Enter',card.getByRole('checkbox',{name:step})); }
  await walk.key('Close the item','Escape'); await walk.press('Close the card',card.getByRole('button',{name:'Close the card'}));
 },
 'Answer what waits on you: a question and a piece of work':async walk=>{
  await walk.press('Inbox',page.getByRole('link',{name:/^Inbox/}),page.getByRole('link',{name:/Confirm wholesale/}));
  await walk.press('The question',page.getByRole('link',{name:/Confirm wholesale/}),page.getByRole('textbox',{name:'Your answer'}));
  await walk.type(page.getByRole('textbox',{name:'Your answer'}),'Use EGP 640 for ten boxes or more.');
  await walk.press('Send answer',page.getByRole('button',{name:'Send answer'}),()=>page.getByRole('textbox',{name:'Your answer'}).waitFor({state:'hidden'}));
  if(await page.getByRole('button',{name:'Close the task'}).count()) await walk.press('Close it',page.getByRole('button',{name:'Close the task'}),()=>page.getByRole('button',{name:'Close the task'}).waitFor({state:'hidden'}));
  await walk.press('The handed-in work',page.getByRole('link',{name:/Landing page headlines/}),page.getByRole('button',{name:'Pass',exact:true}));
  await walk.press('Pass',page.getByRole('button',{name:'Pass',exact:true}),()=>page.getByRole('button',{name:'Pass',exact:true}).waitFor({state:'hidden'}));
 },
 'Read what four Routines made overnight, and go on from one':async walk=>{
  await more(walk,'Routines',page.getByRole('button',{name:'Weekly ad spend check',exact:true}));
  for(const routine of routines) {
   await walk.press(routine,page.getByRole('button',{name:routine,exact:true}),page.getByRole('button',{name:`Show the last result of “${routine}”`}));
   await walk.press('Last result',page.getByRole('button',{name:`Show the last result of “${routine}”`}),page.getByRole('listitem').filter({hasText:routine}).getByText('Here is what ran overnight.'));
  }
  walk.presses++; await page.getByText('Here is what ran overnight.').first().evaluate(node=>getSelection().selectAllChildren(node)); walk.steps.push('marks the result with the mouse'); await walk.key('Copy','Control+C');
  walk.carry('copy: the result, by marking it'); walk.carry('retype: which Routine it came from');
  await walk.press('Chats',page.getByRole('link',{name:'Chats',exact:true}).first(),side('New private conversation with Ads Analyst'));
  await walk.press('New private conversation with Ads Analyst',side('New private conversation with Ads Analyst'),()=>page.waitForURL(/\/chat\//).then(()=>box.waitFor()));
  await box.click(); walk.presses+=0; await walk.type(box,'From your weekly ad spend check: ',{again:true}); await box.press('End'); await walk.key('Paste','Control+V');
  await page.keyboard.type(' Why did the first ad drop?'); walk.typed+=27; await walk.key('Send','Enter',page.getByText(/^Reply to/).last());
 },
 'Have an Agent do something every week':async walk=>{
  await more(walk,'Routines',page.getByRole('button',{name:'Add a routine'}));
  await walk.press('Add a routine',page.getByRole('button',{name:'Add a routine'}).first(),page.getByRole('textbox',{name:'What to do'}));
  walk.presses+=2; await page.getByRole('combobox',{name:'Agent'}).selectOption({label:'SEO Writer'}); walk.steps.push('picks SEO Writer, two presses');
  await walk.type(page.getByRole('textbox',{name:'What to do'}),'Check which of our pages lost places in search this week, and why.');
  walk.presses+=2; await page.getByRole('combobox',{name:'When'}).selectOption({index:2}); walk.steps.push('picks the week, two presses');
  await walk.press('Add',page.getByRole('button',{name:'Add',exact:true}),page.getByRole('button',{name:/lost places in search/}));
 },
 'Use a file an Agent made in another Agent’s chat':async walk=>{
  await more(walk,'Library',page.getByRole('main').getByText('caption-sheet.md'));
  const sheet=page.getByRole('dialog',{name:'caption-sheet.md'});
  await walk.press('The file',page.getByRole('main').getByText('caption-sheet.md'),sheet.getByText('Limited bags'));
  await walk.press('Copy',sheet.getByRole('button',{name:'Copy'})); walk.carry('copy: the file’s words; a picture or a PDF must be downloaded and attached again');
  await walk.press('Close',sheet.getByRole('button',{name:'Close'}));
  await walk.press('New private conversation with Content Designer',side('New private conversation with Content Designer'),()=>page.waitForURL(/\/chat\//).then(()=>box.waitFor()));
  await box.click(); await page.keyboard.type('Draw one simple visual for each caption. '); walk.typed+=41; await walk.key('Paste','Control+V'); await walk.key('Send','Enter',page.getByText(/^Reply to/).last());
 },
 'Hand an answer to a teammate and ask for their word on it':async walk=>{
  await walk.press('The conversation',side(/^Last week's ad spend/),page.getByText('Pause the weaker carousel'));
  await walk.press('Copy the answer',copyOf(page)); walk.carry('copy: the answer, to the clipboard'); walk.carry('retype: which conversation it came from');
  await walk.press('Team chat with Ads Analyst',side(/^Team chat with Ads Analyst/),()=>page.waitForURL(/\/team\//).then(()=>box.waitFor()));
  await box.click(); walk.presses++; await page.keyboard.type('@Layla'); walk.typed+=6;
  await walk.timed('the people',async()=>{},page.getByRole('option',{name:/Layla/})); await walk.key('Layla','Enter');
  await page.keyboard.type(' can you check this before Friday? '); walk.typed+=34; await walk.key('Paste','Control+V'); await walk.key('Send','Enter',page.getByRole('list',{name:'Messages'}).getByText(/can you check this/));
 },
};
const more=async(walk,name,ready)=>{ await walk.press('More',page.getByRole('button',{name:'More sections'}),page.getByRole('menuitem',{name})); await walk.press(name,page.getByRole('menuitem',{name}),ready); };
const only=process.argv[3]?.split(',').map(Number); const out=[];
if(!only||only.includes(9)) { await page.goto(`${company}/chat/${agent.copywriter}`); await box.fill('Make the caption sheet for the autumn roast'); await box.press('Enter'); await page.getByText('The caption sheet is ready').waitFor(); await page.waitForTimeout(500); }
if(!only||only.includes(7)) { await page.goto(`${company}/settings?section=routines`); for(const routine of routines) { await page.getByRole('button',{name:`Run “${routine}” now`}).click(); await page.waitForTimeout(300); } await page.waitForTimeout(3000); }
for(const [index,[name,run]] of Object.entries(tasks).entries()) {
 if(only&&!only.includes(index+1)) continue;
 await start(); const walk=new Walk(page,name);
 try { await run(walk); } catch(error) { walk.failed=String(error.message).split('\n').slice(0,3).join(' '); await page.screenshot({path:`/tmp/walk-${index+1}.png`}); }
 const kept={n:index+1,...walk.end(),...(walk.failed?{failed:walk.failed}:{})}; out.push(kept);
 console.log(`${kept.n}. ${name}: ${kept.presses} presses, ${kept.pages} pages, ${kept.waited} s, typed ${kept.typed}, again ${kept.again}${kept.failed?`\n   FAILED ${kept.failed}`:''}`);
 if(process.env.STEPS||kept.failed) console.log(kept.steps.map(step=>`   ${step}`).join('\n'));
}
if(process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(out,null,1));
await browser.close();
