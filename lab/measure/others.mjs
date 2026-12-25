// The next ten tasks, done as other people: an Administrator with fifteen Agents, a Manager, a Contributor on a first day, and
// somebody back after a week. Each the shortest way the product offers today, at 1440x900:
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/others.mjs [out.json] [11,14]
import { writeFileSync } from 'node:fs';
import { signIn, Walk, origin, answer } from './walk.mjs';
const company=`${origin}/c/copperleaf-coffee`;
await answer('Draft the reel','Shot 1: steam over the cup. Shot 2: the pour. Shot 3: the first sip.');
const emails={maya:'maya.chen@example.com',jonah:'jonah.reed@example.com',layla:'layla.haddad@example.com'}; const people={};
const as=async who=>people[who]??=await signIn(emails[who]);
const board=page=>page.frameLocator('iframe[src*="/plan/"], iframe').first();
const box=page=>page.getByRole('textbox',{name:'Message'});
// Work opens the board this person had open last, or the Plan board's Home where they never opened one.
const openBoard=async(walk,page)=>{ const lists=board(page).getByRole('list',{name:'Lists'}), link=board(page).getByRole('region',{name:/boards/}).getByRole('link',{name:'Autumn Campaign'});
 await walk.press('Work',page.getByRole('link',{name:/^Work/}).first(),lists.or(link)); if(!await lists.count()) await walk.press('The board',link,lists);
};
const slipped=['Tasting box for subscribers','Autumn roast launch email','Three-week social caption bank','Launch key visual: Copperleaf autumn roast','Reel storyboard: morning brew ritual','Landing page copy for the autumn blend'];
const tasks={
 'Ask one of fifteen Agents, found by its name':['maya',async(walk,page)=>{
  await walk.key('Search','Control+K',page.getByRole('combobox').or(page.getByRole('searchbox')).last());
  await page.keyboard.type('video'); walk.typed+=5; const wanted=page.getByRole('option',{name:/^Video Producer/}).first();
  await walk.timed('the answers',async()=>{},wanted); await page.waitForTimeout(900);
  while(await wanted.getAttribute('aria-selected')!=='true') await walk.key('Down to it','ArrowDown');
  await walk.key('Open it','Enter',()=>page.waitForURL(/\/chat\//).then(()=>box(page).waitFor()));
  await walk.type(box(page),'Draft the reel for the autumn roast'); await walk.key('Send','Enter',page.getByText('Shot 2: the pour'));
 }],
 'Give a Task to one of fifteen Agents, by the keyboard':['maya',async(walk,page)=>{
  await walk.key('Search','Control+K',page.getByRole('combobox').or(page.getByRole('searchbox')).last()); await page.keyboard.type('new task'); await page.getByRole('option',{name:/New task/}).waitFor();
  const made=page.getByRole('dialog',{name:'New task'}); await walk.key('New task','Enter',made.getByRole('textbox',{name:'Title'})); await page.waitForTimeout(500);
  await walk.type(made.getByRole('textbox',{name:'Title'}),'Cut the brew guide reel to 20 seconds');
  await walk.key('To the description','Tab'); await walk.key('To the Agent','Tab'); await walk.key('Open the list','Enter',page.getByRole('menuitemradio',{name:'Video Producer'}));
  await page.keyboard.type('vid'); walk.typed+=3; const on=()=>page.evaluate(()=>document.activeElement?.textContent??''); let presses=0;
  while(!(await on()).startsWith('Video Producer')&&presses++<20) await walk.key('Up to it','ArrowUp');
  await walk.key('Video Producer','Enter',made.getByRole('button',{name:/^Agent: Video Producer/})); await walk.press('Add task',made.getByRole('button',{name:'Add task'}),page.getByRole('article',{name:/Cut the brew guide reel/}));
 }],
 'Bring a new teammate in, with a Role and all the Agents':['maya',async(walk,page)=>{
  const main=page.getByRole('main'); await walk.press('Settings',page.getByRole('link',{name:'Settings'}).first(),page.getByRole('link',{name:'Members',exact:true}));
  await walk.press('Members',page.getByRole('link',{name:'Members',exact:true}),main.getByRole('button',{name:'Make an invite link'}));
  await walk.press('Make an invite link',main.getByRole('button',{name:'Make an invite link'}),main.getByRole('textbox',{name:'Person’s name'}));
  await walk.type(main.getByRole('textbox',{name:'Person’s name'}),'Sam'); const group=main.getByRole('group',{name:'Agents they’ll see'}); const all=group.getByRole('button',{name:/^All/});
  if(await all.count()) await walk.press('All the Agents',all);
  else for(const one of await group.getByRole('switch').all()) await walk.press('One Agent',one);
  await walk.press('Make link',main.getByRole('button',{name:'Make link'}),page.getByRole('button',{name:'Copy link'})); await walk.press('Copy link',page.getByRole('button',{name:'Copy link'}));
 }],
 'Move six cards of a campaign a week later':['jonah',async(walk,page)=>{
  await openBoard(walk,page); const b=board(page); const pop=b.getByRole('dialog',{name:'Dates',exact:true}); const week=text=>new Date(Date.parse(text+'T00:00:00Z')+7*864e5).toISOString().slice(0,10);
  for(const name of slipped) { const card=b.getByRole('dialog',{name});
   await walk.press(name,b.getByRole('listitem',{name:`Open the card ${name}`}),card.getByRole('region',{name:'Dates'}).getByRole('button')); await walk.press('Its dates',card.getByRole('region',{name:'Dates'}).getByRole('button').last(),pop);
   const fields=await pop.getByRole('textbox').all(); for(const field of fields) { const was=await field.inputValue(); if(/^\d{4}-\d\d-\d\d$/.test(was)) { await walk.press('A date’s box',field); await walk.type(field,week(was),{again:true}); } }
   await walk.press('Save',pop.getByRole('button',{name:'Save'}),()=>pop.waitFor({state:'hidden'})); }
  walk.carry('count: a week on each of twelve dates');
 }],
 'A Task that stopped: see why, and start it again':['jonah',async(walk,page)=>{
  await walk.press('Work',page.getByRole('link',{name:/^Work/}).first(),board(page).getByRole('link',{name:'Kanban'})); await walk.press('Kanban',board(page).getByRole('link',{name:'Kanban'}),page.getByRole('article',{name:/Refresh the Google Business profile/}));
  const task=page.getByRole('dialog',{name:/Refresh the Google Business profile/}); await walk.press('The stopped Task',page.getByRole('article',{name:/Refresh the Google Business profile/}),task.getByRole('button',{name:'Ready',exact:true})); await walk.press('Ready',task.getByRole('button',{name:'Ready',exact:true}));
 }],
 'A first day: find what is mine, tick a step, ask about the next':['layla',async(walk,page)=>{
  const b=board(page); await walk.press('Work',page.getByRole('link',{name:/^Work/}).first(),b.getByRole('link',{name:/^Autumn roast launch email/})); const card=b.getByRole('dialog',{name:'Autumn roast launch email'});
  await walk.press('My next card',b.getByRole('link',{name:/^Autumn roast launch email/}),card.getByRole('checkbox',{name:'Check the pre-order link'})); await walk.press('Tick the step',card.getByRole('checkbox',{name:'Check the pre-order link'}));
  await walk.press('Write a comment',card.getByRole('button',{name:'Write a comment…'}),card.getByRole('textbox',{name:/comment/i})); await page.keyboard.type('@Maya'); walk.typed+=5; await walk.timed('the people',async()=>{},b.getByRole('option',{name:/Maya/})); await walk.key('Maya','Enter');
  await page.keyboard.type(' does the button go to the shop or the form?'); walk.typed+=44; await walk.press('Comment',card.getByRole('button',{name:'Comment',exact:true}),card.getByText('does the button go to the shop')); await walk.press('Close',card.getByRole('button',{name:'Close the card'}));
 }],
 'Answer a colleague’s comment from the bell':['maya',async(walk,page)=>{
  const panel=page.getByRole('dialog',{name:'Notifications'}); await walk.press('The bell',page.getByRole('button',{name:/^Notifications/}),panel.getByText(/Layla Haddad commented on Autumn roast launch email/)); const card=board(page).getByRole('dialog',{name:'Autumn roast launch email'});
  await walk.press('The comment',panel.getByText(/Layla Haddad commented on Autumn roast launch email/),card.getByRole('button',{name:'Reply'})); await walk.press('Reply',card.getByRole('listitem').filter({hasText:'The draft is in the shared doc'}).getByRole('button',{name:'Reply'}).last(),card.getByRole('textbox',{name:/comment|reply/i}));
  await page.keyboard.type('Go with the second one.'); walk.typed+=23; await walk.press('Comment',card.getByRole('button',{name:'Comment',exact:true}),card.getByText('Go with the second one.'));
 }],
 'Back after a week: what the Agents finished, and what changed on the board':['jonah',async(walk,page)=>{
  await walk.press('Inbox',page.getByRole('link',{name:/^Inbox/}),page.getByRole('link',{name:/^Board updates/})); await walk.press('Board updates',page.getByRole('link',{name:/^Board updates/}),page.getByText(/commented on/));
  await walk.press('More',page.getByRole('button',{name:'More sections'}),page.getByRole('menuitem',{name:'Activity log'})); await walk.press('Activity log',page.getByRole('menuitem',{name:'Activity log'}),()=>page.waitForURL(/\/log/));
 }],
 'Start next month’s board from this one':['jonah',async(walk,page)=>{
  await openBoard(walk,page); const b=board(page); await walk.press('The board’s menu',b.getByRole('button',{name:'Menu',exact:true}),b.getByRole('button',{name:'Copy board'})); await walk.press('Copy board',b.getByRole('button',{name:'Copy board'}),b.getByRole('textbox',{name:/title|name/i}));
  await walk.type(b.getByRole('textbox',{name:/title|name/i}).last(),'January Campaign'); await walk.press('Create board',b.getByRole('button',{name:'Create board'}).last(),b.getByRole('button',{name:/January Campaign/}));
 }],
 'Send three Tasks of one kind to three Agents':['jonah',async(walk,page)=>{
  await walk.press('Work',page.getByRole('link',{name:/^Work/}).first(),board(page).getByRole('link',{name:'Kanban'})); await walk.press('Kanban',board(page).getByRole('link',{name:'Kanban'}),page.getByRole('button',{name:'New task'}));
  for(const name of ['Copywriter','Arabic Copywriter','Social Planner']) { const made=page.getByRole('dialog',{name:'New task'}); await walk.press('New task',page.getByRole('button',{name:'New task'}),made.getByRole('textbox',{name:'Title'}));
   await walk.type(made.getByRole('textbox',{name:'Title'}),`Winter blend, ${name}`); await walk.type(made.getByRole('textbox',{name:'Description'}),'Three captions for the winter blend, warm and short, ready by Thursday.',{again:name!=='Copywriter'}); await walk.press('Description',made.getByRole('textbox',{name:'Description'}));
   await walk.press('Agent',made.getByRole('button',{name:/^Agent:/}),page.getByRole('menuitemradio',{name,exact:true})); await walk.press(name,page.getByRole('menuitemradio',{name,exact:true})); await walk.press('Add task',made.getByRole('button',{name:'Add task'}),()=>made.waitFor({state:'hidden'})); }
 }],
};
const only=process.argv[3]?.split(',').map(Number); const out=[];
for(const [index,[name,[who,run]]] of Object.entries(tasks).entries()) { const n=index+11; if(only&&!only.includes(n)) continue;
 const {page}=await as(who); await page.goto(company); await page.waitForURL(/\/(team|chat|home)/); await box(page).first().waitFor({state:'visible'}); await page.waitForTimeout(700); const walk=new Walk(page,name); let failed='';
 try { await run(walk,page); } catch(error) { failed=String(error.message).split('\n').slice(0,4).join(' '); await page.screenshot({path:`/tmp/walk-${n}.png`}); }
 const kept={n,who,...walk.end(),...(failed?{failed}:{})}; out.push(kept); console.log(`${n}. ${name}: ${kept.presses} presses, ${kept.pages} pages, ${kept.waited} s, typed ${kept.typed}, again ${kept.again}${failed?`\n   FAILED ${failed}`:''}`);
 if(process.env.STEPS||failed) console.log(kept.steps.map(step=>`   ${step}`).join('\n')); }
if(process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(out,null,1));
for(const one of Object.values(people)) await one.browser.close();
