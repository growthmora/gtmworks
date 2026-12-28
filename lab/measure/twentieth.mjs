// The twentieth ten: the Monday meeting, Maya sharing her screen with the Plan board of 420 cards, at 1440x900, in a
// Company with a year of work:
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/year.mjs && node lab/measure/twentieth.mjs [out.json] [191,194]
// It puts its own setting in place (an Agent's answer on one card) and takes back what it wrote before it starts, so a
// second run finds the board as the first did. Everything it writes begins with "Meeting".
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { signIn, Walk, origin, door } from './walk.mjs';

const company=`${origin}/c/copperleaf-coffee`, shots=process.env.SHOTS;
const sql=text=>execFileSync('docker',['exec','-i','supabase_db_repo','psql','-U','supabase_admin','-d','postgres','-At','-v','ON_ERROR_STOP=1'],{input:text,encoding:'utf8'}).trim();
const calendar=sql(`select id from plan_board.boards where name='Content calendar'`);
const cardId=name=>sql(`select id from plan_board.cards where board_id='${calendar}' and name='${name}'`);
const [companyId,maya,theo,copywriter,profile]=sql(`select c.id,(select id from public.people where name='Maya Chen'),(select id from public.people where name='Theo Park'),a.id,a.profile from public.companies c join public.hermes_agents a on a.company_id=c.id and a.name='Copywriter' where c.slug='copperleaf-coffee'`).split('|');
const five=['Spring tasting launch email 1.4','Decaf range launch email 1.1','Single origin launch email 1.5','Spring tasting reel script 1.2','Decaf range reel script 1.6'];
const answered='Single origin reel script 1.3', handed='Single origin launch email 1.5', tasked='Spring tasting landing page 1.7', given='Decaf range reel script 1.6';
const made='Meeting: window poster for the tasting';

// ---------- the board as a run finds it ----------
const mention='0ee71ee7-0000-4000-8000-000000000197', asked='0ee71ee7-0000-4000-8000-000000000198', reply='0ee71ee7-0000-4000-8000-000000000199';
sql(`set session_replication_role=replica;
delete from plan_board.comments where body like 'Meeting%';
delete from public.plan_board_mentions where id='${mention}';
delete from plan_board.card_members where card_id in (select id from plan_board.cards where name like 'Meeting%');
delete from plan_board.card_labels where card_id in (select id from plan_board.cards where name like 'Meeting%');
delete from plan_board.cards where name like 'Meeting%';
delete from plan_board.attachments where card_id='${cardId(tasked)}';
delete from plan_board.card_members where card_id='${cardId(given)}';
insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by) values ('${companyId}','${calendar}','${cardId(given)}','${theo}','${maya}');
update plan_board.cards set start_at='2027-01-05 16:54:24+00', due_at='2027-01-09 16:54:24+00' where id='${cardId(given)}';
update plan_board.company_views set due='any' where person_id='${maya}';
insert into plan_board.comments(id,company_id,board_id,card_id,person_id,body,made_at) values ('${asked}','${companyId}','${calendar}','${cardId(answered)}','${maya}','Meeting: @Copywriter three subject lines, please.',now()-interval '6 days');
insert into public.plan_board_mentions(id,company_id,board_id,card_id,comment_id,agent_id,person_id,session,run,profile,started_at,ended_at,outcome) values ('${mention}','${companyId}','${calendar}','${cardId(answered)}','${asked}','${copywriter}','${maya}','plan-mention-${mention}','run-meeting-197','${profile}',now()-interval '6 days',now()-interval '6 days','completed');
insert into plan_board.comments(id,company_id,board_id,card_id,person_id,body,made_at,agent_id,mention_id) values ('${reply}','${companyId}','${calendar}','${cardId(answered)}','${maya}','Meeting: three subject lines. 1 The first cool cup. 2 Toffee and fig are back. 3 Slow mornings start Friday.',now()-interval '6 days'+interval '2 minutes','${copywriter}','${mention}');`);
await door(`const now=Date.now()/1000; fake.settings.sessions.set('plan-mention-${mention}',{profile:'${profile}',started_at:now-6*86400,source:'api',model:'',cwd:'~',messages:[{role:'user',content:'A Member, Maya Chen, mentioned you in a comment on a Plan card.',timestamp:now-6*86400},{role:'assistant',content:'Three subject lines are on the card.',finish_reason:'stop',timestamp:now-6*86400+60}]});
const k=fake.settings.kanban; for(let at=k.tasks.length-1;at>=0;at--) if(k.tasks[at].title.startsWith('Meeting')) k.tasks.splice(at,1); return 0;`);

const board=page=>page.frameLocator('iframe[name="gw-plan"]');
const pause=(page,ms)=>page.waitForTimeout(ms);
const front=(page,name)=>board(page).getByRole('listitem',{name:new RegExp(name.replace(/\./g,'\\.'))}).first();
const titled=(page,name)=>async()=>{ const its=board(page).locator('#card-title'); for(const end=performance.now()+8000;performance.now()<end;await pause(page,8)) if(await its.count()&&(await its.inputValue().catch(()=>''))===name) return; throw new Error(`no card ${name}`); };
const openBoard=async page=>{ await page.goto(`${company}/plan/b/${calendar}`); await board(page).getByRole('listitem').first().waitFor({timeout:30000}); await pause(page,2000);
 if(await board(page).locator('#card-title').count()) { await board(page).locator('.card-back [aria-label="Close"]').first().click(); await pause(page,800); } };
const openCard=async(page,name)=>{ await openBoard(page); await front(page,name).click(); await titled(page,name)(); await pause(page,1200); };
/** The board's own background, so the keys are the board's. */
const ground=page=>board(page).locator('#canvas').click({position:{x:3,y:300}});
const focused=page=>page.frames().find(one=>one.name()==='gw-plan').evaluate(()=>`${document.activeElement?.tagName} ${document.activeElement?.className}`);
const shot=(page,name)=>shots?page.screenshot({path:`${shots}/${name}.png`}):null;
const scrollDown=async(walk,page)=>{ walk.presses++; walk.steps.push('scrolls to the comments'); await board(page).locator('.card-body').hover(); await page.mouse.wheel(0,2000); await board(page).locator('.comment-write, .comment-input').first().waitFor(); await pause(page,300); };
const day=(page,said)=>board(page).getByRole('button',{name:said});
const thursday='Thursday, January 7, 2027';

const tasks={
 'Show each teammate’s cards in turn on the board':[openBoard,async(walk,page)=>{ const b=board(page);
  await walk.press('Filter',b.locator('#filter-button'),b.locator('#filter-keyword'));
  for(const [at,who] of ['jonah','layla','theo'].entries()) { if(at) await walk.key('Selects the name','Control+a'); walk.typed+=who.length; walk.steps.push(`types “${who}”`); await page.keyboard.type(who); await b.locator('#filter-banner').waitFor(); await pause(page,600); await shot(page,`191-${who}`); }
  await walk.key('Closes the panel to see Review','Escape'); await pause(page,500); await shot(page,'191-theo-closed');
  await walk.press('Clear',b.locator('#filter-banner-clear'),()=>b.locator('#filter-banner').waitFor({state:'hidden'})); }],
 'Go through five cards, each open long enough to read':[openBoard,async(walk,page)=>{
  await walk.press(five[0],front(page,five[0]),titled(page,five[0])); for(const name of five.slice(1)) { await pause(page,700); await walk.key('J, next card','j',titled(page,name)); } await shot(page,'192'); }],
 'Write what was decided on the open card and go on (three cards)':[page=>openCard(page,five[1]),async(walk,page)=>{ const b=board(page);
  for(let at=1;at<4;at++) { await scrollDown(walk,page); await walk.press('Write a comment',b.locator('.comment-write'),b.locator('.comment-input'));
   const words=`Meeting: agreed, ${['go with the short subject','move it to Friday','Jonah takes the photo'][at-1]}.`; walk.typed+=words.length; walk.steps.push(`types “${words}”`); await page.keyboard.type(words);
   await walk.key('Save','Control+Enter',b.locator('.comment-text').filter({hasText:words}));
   if(at===1) { await pause(page,600); await page.keyboard.press('j'); await pause(page,500); if((await b.locator('.comment-input').inputValue())==='j') walk.carry('after saving, J goes into the comment box as a letter, and after Escape J and the arrows do nothing: blank space of the card has to be pressed first'); await shot(page,'193-j-in-box'); await page.keyboard.press('Backspace'); }
   await walk.press('Blank space of the card',b.locator('.card-body'),null,{position:{x:6,y:260}});
   await walk.key('J, next card','j',titled(page,five[at+1])); await pause(page,900); } }],
 'Give the open card to somebody else, for Thursday next week':[page=>openCard(page,given),async(walk,page)=>{ const b=board(page), pop=b.locator('.popover');
  await walk.key('M, members','m',pop); await shot(page,'194-members-focus'); if(!/INPUT/.test(await focused(page))) walk.carry('Members opens with the keyboard on its ×, not in its search box');
  await walk.press('Theo Park, off',pop.getByRole('button',{name:/Theo Park/}),pop.getByRole('button',{name:/Theo Park/,pressed:false}));
  await walk.press('Jonah Reed',pop.getByRole('button',{name:/Jonah Reed/}),pop.getByRole('button',{name:/Jonah Reed/,pressed:true}));
  await walk.key('Closed','Escape',()=>pop.waitFor({state:'hidden'}));
  await page.keyboard.press('d'); await pause(page,500); if(!await pop.count()) walk.carry('D, the dates’ key, does nothing after Members is closed: the Dates field is pressed instead');
  await walk.press('Dates',b.locator('[data-focus="dates"]'),pop); await walk.press('Thu 7 Jan',day(page,thursday),b.locator('[data-day="2027-01-07"][aria-pressed="true"]'));
  await walk.press('Save',pop.getByRole('button',{name:'Save',exact:true}),b.locator('[data-focus="dates"]').filter({hasText:'Jan 7'})); await pause(page,800); await shot(page,'194'); }],
 'A new card with who, when and a label':[openBoard,async(walk,page)=>{ const b=board(page);
  await walk.press('+ Add a card (Ideas)',b.getByRole('button',{name:/Add a card/}),b.locator('.composer textarea'));
  const words=`${made} #print @jonah`; walk.typed+=words.length; walk.steps.push(`types “${words}”`); await page.keyboard.type(words);
  await walk.key('Enter, picks Jonah','Enter',async()=>{ for(const end=performance.now()+4000;performance.now()<end;await pause(page,8)) if((await b.locator('.composer textarea').inputValue()).includes('@JonahReed')) return; throw new Error('not picked'); });
  await walk.key('Shift+Enter, adds and opens','Shift+Enter',titled(page,made)); await pause(page,900);
  await walk.key('D, dates','d',b.locator('.popover [data-day="2027-01-07"]')); await shot(page,'195-dates-focus');
  await walk.press('Thu 7 Jan',day(page,thursday),b.locator('[data-day="2027-01-07"][aria-pressed="true"]'));
  await walk.press('Save',b.locator('.popover').getByRole('button',{name:'Save',exact:true}),b.locator('[data-focus="dates"]').filter({hasText:'Jan 7'})); await pause(page,800); await shot(page,'195');
  await walk.key('Closes the card','Escape',()=>b.locator('#card-title').waitFor({state:'hidden'})); }],
 'Find everything that is late, on all boards':[openBoard,async(walk,page)=>{ const b=board(page), panel=b.locator('#company-views-filter-panel');
  await walk.press('The board’s name',b.locator('#switcher-button'),b.getByRole('link',{name:'All Plan boards'}).or(b.getByRole('button',{name:'All Plan boards'})));
  await walk.press('All Plan boards',b.getByRole('link',{name:'All Plan boards'}).or(b.getByRole('button',{name:'All Plan boards'})),b.getByRole('link',{name:'Views',exact:true}));
  await walk.press('Views',b.getByRole('link',{name:'Views',exact:true}),b.locator('#company-count'));
  await walk.press('Filter',b.locator('#company-views-filter'),panel); await shot(page,'196-filter');
  await walk.press('Overdue',b.locator('#due-overdue'),async()=>{ for(const end=performance.now()+8000;performance.now()<end;await pause(page,8)) { const said=await b.locator('#company-count').innerText().catch(()=>''); if(said&&parseInt(said)<400) return; } throw new Error('not narrowed'); });
  await page.keyboard.press('Escape'); await pause(page,500); if(await panel.count()) walk.carry('Escape does not close the filter, which covers the members and due dates: its × is pressed');
  await walk.press('×',b.locator('#company-views-filter-close'),()=>panel.waitFor({state:'hidden'})); await shot(page,'196'); }],
 '“What came of that?”: from a card to the Agent’s answer on it':[openBoard,async(walk,page)=>{ const b=board(page);
  await walk.press(answered,front(page,answered),titled(page,answered)); await pause(page,1200); await scrollDown(walk,page);
  await walk.press('Open run',b.getByRole('link',{name:'Open the Run'}),page.locator('.plan-run-steps')); await shot(page,'197-run');
  await walk.press('Back to the card',page.getByRole('link',{name:'Back to the comment'}),titled(page,answered)); }],
 '“What came of that?”: the card was handed to an Agent in a chat':[async page=>{ const is=`return [...fake.settings.sessions.values()].some(one=>{ const said=String(one.messages?.[0]?.content); return said.includes('${handed}')&&said.includes('Plan card'); });`;
   if(!await door(is)) { await openCard(page,handed); const b=board(page); await b.locator('[data-focus="actions"]').first().click(); await b.locator('[data-focus="hand-over"]').click(); await page.locator('.hand-over__way[data-way="/bg"]').click(); await pause(page,5000); }
   await openBoard(page); },async(walk,page)=>{
  await walk.press(handed,front(page,handed),titled(page,handed)); await pause(page,1200); await shot(page,'197b-card');
  walk.carry('the card says nothing of the chat: its name is typed into the search box, and the right hit picked from chats of the same name');
  await walk.key('Ctrl+K','Control+k',page.getByRole('combobox').or(page.locator('dialog[open] input')).first()); walk.again+=handed.length; walk.steps.push(`types again “${handed}”`); await page.keyboard.type(handed);
  const hit=page.getByRole('option').filter({hasText:'Do what this calls for'}).first(); await hit.waitFor(); await shot(page,'197b-search');
  await walk.press('The chat among the messages',hit,page.locator('.app-content').getByText(/Do what this calls for/).first()); }],
 'Turn a decision into a Task for an Agent, and leave on the card where it is':[page=>openCard(page,tasked),async(walk,page)=>{ const b=board(page);
  await walk.press('Kanban',b.locator('a.work-tab',{hasText:'Kanban'}),page.locator('.kcard').first()); await pause(page,800);
  const asks=page.locator('dialog[open]').last(), title=`Meeting: ${tasked}, first draft`;
  await walk.press('New task',page.getByRole('button',{name:'New task'}),asks.getByLabel('Title'));
  walk.carry('the card’s name, typed again as the Task’s title; its description and checklist do not come with it');
  await walk.type(asks.getByLabel('Title'),title,{again:true});
  await walk.press('Agent',asks.getByRole('button',{name:/No one yet/}),page.getByRole('menuitemradio',{name:/^Copywriter/}));
  await walk.press('Copywriter',page.getByRole('menuitemradio',{name:/^Copywriter/}),asks.getByRole('button',{name:/Copywriter/}));
  await walk.press('Add task',asks.getByRole('button',{name:'Add task'}),page.locator('.kcard').filter({hasText:title}));
  await walk.press('The Task',page.locator('.kcard').filter({hasText:title}).locator('a'),page.locator('dialog.cw'));
  walk.carry('the Task’s address, copied from the browser’s address bar and pasted on the card'); walk.presses+=2; walk.steps.push('Ctrl+L, Ctrl+C: copies the address'); await page.evaluate(url=>navigator.clipboard.writeText(url),page.url());
  await walk.key('Closed','Escape',()=>page.locator('dialog.cw').waitFor({state:'hidden'}));
  await walk.press('The board’s tab',page.getByRole('link',{name:'Content calendar'}).or(page.getByTitle('Content calendar')).first(),b.getByRole('listitem').first()); await pause(page,1200);
  if(!await b.locator('#card-title').count()) await walk.press('The card again',front(page,tasked),titled(page,tasked));
  await walk.press('Blank space of the card',b.locator('.card-body'),null,{position:{x:6,y:260}});
  await walk.key('Ctrl+V on the card','Control+v',b.locator('a[href*="kanban"]').first()); await pause(page,800); await shot(page,'198'); }],
 'Show the Numbers against the month before, and which Agent':[openBoard,async(walk,page)=>{
  await walk.press('Numbers',page.getByRole('link',{name:'Numbers'}),page.locator('.dash')); await pause(page,800);
  await walk.press('Last 30 days',page.getByRole('button',{name:'Last 30 days'}).or(page.getByRole('link',{name:'Last 30 days'})),page.getByText('Previous 30 days').first());
  walk.presses++; walk.steps.push('scrolls to the Agents’ work'); await page.getByText('See usage').first().scrollIntoViewIfNeeded();
  await walk.press('See usage',page.getByText('See usage').first(),page.getByText('Per agent').first()); await shot(page,'199');
  walk.carry('which Agent: Numbers ties no lead or sale to one; Usage, another page, lists runs and tokens per Agent'); }],
 'Tell the team what was decided, with the way to each card':[openBoard,async(walk,page)=>{ const b=board(page), box=page.getByRole('textbox',{name:'Message',exact:true}).first();
  walk.presses++; walk.steps.push('right-clicks the Team tab'); await page.getByTitle('Lead · Team').first().click({button:'right'});
  await walk.press('Open beside',page.getByRole('menuitem',{name:/Open beside/}),async()=>{ for(const end=performance.now()+10000;performance.now()<end;await pause(page,8)) if(page.frames().some(one=>one.url().includes('/team/'))) return; throw new Error('not beside'); });
  await pause(page,2500); await shot(page,'200-beside');
  const chatFrame=page.frames().find(one=>one.url().includes('/team/')&&one!==page.mainFrame()); const chat=chatFrame?chatFrame.getByRole('textbox',{name:'Message',exact:true}).first():box;
  const cards=five.slice(1,4); let bare=false;
  for(const [at,name] of cards.entries()) {
   // the board has to have the keys back from the message box; its background does not give them (see 200-ground below)
   if(!at) { await chat.click(); await ground(page); await front(page,name).hover(); await page.evaluate(()=>navigator.clipboard.writeText('nothing')); await page.keyboard.press('Control+c'); walk.steps.push(`(a press on the board’s background, then Ctrl+C: the clipboard holds “${await page.evaluate(()=>navigator.clipboard.readText())}”)`); }
   await walk.press('Inside a list, beside its cards',b.locator('.lists > *').filter({has:front(page,name)}).first(),null,{position:{x:4,y:200}});
   await front(page,name).hover(); await walk.key('Ctrl+C over the card','Control+c');
   await walk.press('The message box',chat); await page.keyboard.press('Control+End'); const named=await page.evaluate(async()=>(await navigator.clipboard.read())[0].types.includes('text/html')); if(!named) { walk.again+=name.length+2; walk.steps.push(`types again “${name}: ”`); } bare||=!named; await page.keyboard.type(`${at?'':'Meeting decisions. '}${named?'':`${name}: `}`); walk.presses++; await page.keyboard.press('Control+v'); walk.presses++; await page.keyboard.press('Shift+Enter'); }
  if(bare) walk.carry('each link is a bare address, so each card’s name is read off the board and typed beside it');
  const value=await chat.inputValue(); walk.steps.push(`the box holds: ${value.replace(/\n/g,' | ')}`);
  await walk.key('Send','Enter',async()=>{ for(const end=performance.now()+8000;performance.now()<end;await pause(page,8)) if(!(await chat.inputValue())) return; }); await pause(page,2500); await shot(page,'200');
  const link=(chatFrame??page).locator('a[href*="/plan/"]').last(); if(await link.count()) { const href=await link.getAttribute('href'); walk.steps.push(`(a teammate’s link: ${href})`); if(href.includes('/plan/addon/')) walk.carry('the copied link is the Add-on’s inner address: it opens the board alone, without gtmworks around it'); } }],
};

const [out,only]=[process.argv[2],process.argv[3]?.split(',')]; const results=[]; const {page,browser}=await signIn('maya.chen@example.com'); await page.context().grantPermissions(['clipboard-read','clipboard-write']);
const numbers=['191','192','193','194','195','196','197a','197b','198','199','200'];
for(const [at,[name,[before,run]]] of Object.entries(tasks).entries()) {
 const n=numbers[at]; if(only&&!only.includes(n)) continue;
 try { await before(page); const walk=new Walk(page,name); await run(walk,page); const one={n,...walk.end()}; results.push(one); console.log(n,name,`${one.presses} presses, ${one.pages} pages, ${one.waited} s, again ${one.again}; ${one.carried.join('; ')||'nothing wrong'}`); if(process.env.STEPS) console.log(one.steps.map(step=>`   ${step}`).join('\n')); }
 catch(error) { results.push({n,name,failed:String(error.message).slice(0,300)}); console.log(n,name,'FAILED',String(error.message).slice(0,600),page.url()); await shot(page,`failed-${n}`)?.catch?.(()=>{}); }
 await page.keyboard.press('Escape'); await pause(page,800);
}
if(out) writeFileSync(out,JSON.stringify(results,null,1)); await browser.close();
