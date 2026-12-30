import { test, expect, freshSeed, laneRunAsync, type Browser, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { isEngineRead } from './fake-hermes.mjs';
import { signIn } from './sign-in';
import {openedMember} from './opened-row';

// Spec #831 (#838): a person talks to the work on a Card in its window (design-reference-card: cwComposerHTML,
// cwCalloutHTML, cwSideHTML's stop and start) over the Company's fake Engine. A comment shows under the writer's name for
// every Member who opens the Card; a Card stopped on a question shows it at the top with an answer box, and the answer
// makes the Agent go on, its next Run given the answer; Stop ends the Card's open Run and the Card shows the stopped
// symbol until Start; a Card stopped after two failures shows its symbol and Continue; a Viewer reads every comment and
// writes none, on the page and on the server.
const pq='10000000-0000-0000-0000-000000000001';
const pqProfile=`co-${pq.replaceAll('-','')}`;
const ads=randomUUID(), adsProfile=`ag-${ads.replaceAll('-','')}`;
const viewer='20000000-0000-0000-0000-000000000004', manager='20000000-0000-0000-0000-000000000002';
const board='/c/pq-learning/work/kanban';
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 await laneRunAsync(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${pq}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${ads}','${pq}','Ads',false,'${adsProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${pq}','${pqProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${pq}','${viewer}','${ads}'),('${pq}','${manager}','${ads}');
  end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const windowOf=(page:Page)=>page.getByRole('dialog');
const boardCard=(page:Page,id:string)=>page.locator(`#board-cols .kcard[data-card="${id}"]`);
const taskOf=(id:string)=>fake.settings.kanban.tasks.find(task=>task.id===id);
const kanbanWrites=()=>fake.settings.managed.filter(request=>!isEngineRead(request)&&String(request.path).startsWith('/api/plugins/kanban'));

test('a comment shows under the writer\'s name for every Member who opens the Card, and starts nothing',async({page,browser})=>{
 const kanban=fake.settings.kanban;
 const card=kanban.task({title:'December ad copy',status:'running',assignee:adsProfile,claim_lock:'host:1'}).id;
 const ticks=kanban.ticks;
 await signIn(page,'omar@example.com',`${board}?card=${card}`);
 const sheet=windowOf(page);
 const field=sheet.getByRole('textbox',{name:'Write a comment'});
 const post=sheet.getByRole('button',{name:'Post the comment'});
 await expect(field).toHaveAttribute('placeholder','Comment: the Agent reads it while it works');
 await expect(post).toBeDisabled();
 await field.fill('Keep the price in every ad.');
 await field.press('Enter');
 await expect(field).toHaveValue('');
 const rows=sheet.getByRole('tabpanel').locator('.lg-row');
 await expect(rows).toHaveCount(1);
 await expect(rows.locator('.lg-name')).toHaveText('Omar');
 await expect(rows.locator('.lg-note')).toHaveText('Keep the price in every ad.');
 // Drawn as it is sent (#5323), and then the Engine's own: on the Engine, under the person's name, which gtmworks wrote as its author.
 await expect(rows).not.toHaveAttribute('aria-busy','true'); await expect(rows).toHaveCount(1);
 expect(kanban.comments.filter(comment=>comment.task_id===card).map(comment=>[comment.author,comment.body])).toEqual([['Omar','Keep the price in every ad.']]);
 // A comment on a Card that is not stopped starts nothing.
 expect(taskOf(card)?.status).toBe('running');
 expect(kanban.ticks).toBe(ticks);
 // Another Member, and a Viewer, read it under the same name.
 for(const email of ['manager@example.com','viewer@example.com']) {
  const other=await browser.newPage();
  try {
   await signIn(other,email,`${board}?card=${card}`);
   const theirs=windowOf(other).getByRole('tabpanel').locator('.lg-row');
   await expect(theirs.locator('.lg-name')).toHaveText('Omar');
   await expect(theirs.locator('.lg-note')).toHaveText('Keep the price in every ad.');
  } finally { await other.close(); }
 }
});

test('a Card stopped on a question shows it at the top with an answer box, and the answer makes its Agent go on',async({page})=>{
 const kanban=fake.settings.kanban;
 const card=kanban.task({title:'Meta campaign',status:'blocked',assignee:adsProfile,body:'Plan the December campaign.'}).id;
 const asked=kanban.run(card,{profile:adsProfile,status:'blocked',outcome:'blocked',summary:'Which angle should the ads take?',ended_at:Math.floor(Date.now()/1000)});
 kanban.event(card,'blocked',{reason:'Which angle should the ads take?'},asked.id);
 await signIn(page,'omar@example.com',`${board}?card=${card}`);
 const sheet=windowOf(page);
 const callout=sheet.getByRole('region',{name:'Has a question'});
 const written=kanbanWrites().length;
 await expect(callout.locator('.cw-call__q')).toHaveText('Which angle should the ads take?');
 await expect(callout.getByRole('img',{name:'Has a question'})).toBeVisible();
 // The callout is the first thing under the title.
 expect(await sheet.locator('.cw-top > *').evaluateAll(nodes=>nodes.slice(0,2).map(node=>node.className))).toEqual(['cw-title','cw-call cw-call--wait']);
 // An empty answer is not sent.
 await callout.getByRole('button',{name:'Send answer'}).click();
 await expect(callout.getByText('Write your answer first, even one word.')).toBeVisible();
 await expect(callout.getByRole('textbox',{name:'Your answer'})).toBeFocused();
 expect(kanbanWrites().length).toBe(written);
 const ticks=kanban.ticks;
 await callout.getByRole('textbox',{name:'Your answer'}).fill('The accountant who works from home.');
 await callout.getByRole('button',{name:'Send answer'}).click();
 // One button: the comment, the move to ready and the tick. The Card now shows "working now", on the window and the board.
 await expect(sheet.locator('.cw-status [data-sym="working"]')).toHaveAttribute('title','Working on it now');
 await expect(sheet.locator('.cw-status')).toContainText('Running');
 await expect(sheet.getByRole('region',{name:'Has a question'})).toHaveCount(0);
 await expect(boardCard(page,card)).toHaveAccessibleName(/Working on it now/);
 expect(kanban.ticks).toBe(ticks+1);
 // The Agent's next Run on the fake Engine is given the answer under the person's name.
 const next=kanban.prompts.filter(prompt=>prompt.task===card).at(-1);
 expect(next?.profile).toBe(adsProfile);
 expect(next?.prompt).toContain('comment from worker `Omar`:\nThe accountant who works from home.');
 await expect(sheet.getByRole('tabpanel').locator('.lg-note')).toHaveText(['The accountant who works from home.']);
});

test('Stop ends the Card\'s open Run and the Card shows the stopped symbol; no tick starts it until Start',async({page})=>{
 const kanban=fake.settings.kanban;
 const card=kanban.task({title:'Course page copy',status:'ready',assignee:adsProfile}).id;
 kanban.dispatch();
 await signIn(page,'omar@example.com',`${board}?card=${card}`);
 const sheet=windowOf(page);
 const stop=sheet.getByRole('button',{name:'Stop Ads'});
 await expect(stop).toHaveAttribute('title','Stop');
 await stop.click();
 await expect(sheet.locator('.cw-status [data-sym="stopped"]')).toHaveAttribute('title','Stopped');
 await expect(boardCard(page,card).getByRole('img',{name:'Stopped'})).toBeVisible();
 // The Run ended, and the Engine's own tick does not start the Card again.
 const runs=kanban.runs.filter(run=>run.task_id===card);
 expect(runs.map(run=>run.outcome)).toEqual(['reclaimed']);
 kanban.dispatch();
 expect(taskOf(card)?.status).toBe('scheduled');
 await sheet.getByRole('tab',{name:/^Runs/}).click();
 await expect(sheet.getByRole('tabpanel').locator('.cw-run__t')).toHaveText(['#1 · Ads · Stopped']);
 // Start lets it go on at once.
 await sheet.getByRole('button',{name:'Start Ads'}).click();
 await expect(sheet.locator('.cw-status [data-sym="working"]')).toBeVisible();
 await expect(sheet.getByRole('button',{name:'Stop Ads'})).toBeVisible();
 expect(taskOf(card)?.status).toBe('running');
});

test('a Card stopped after two failures shows its symbol and a Continue that asks the Engine to try again',async({page})=>{
 const kanban=fake.settings.kanban;
 const card=kanban.task({title:'Google Ads numbers for October',status:'blocked',assignee:adsProfile,consecutive_failures:2}).id;
 const now=Math.floor(Date.now()/1000);
 kanban.run(card,{profile:adsProfile,status:'crashed',outcome:'crashed',ended_at:now});
 kanban.run(card,{profile:adsProfile,status:'crashed',outcome:'crashed',ended_at:now});
 await signIn(page,'omar@example.com',`${board}?card=${card}`);
 const sheet=windowOf(page);
 await expect(boardCard(page,card).getByRole('img',{name:'Stopped after it failed'})).toBeVisible();
 const callout=sheet.getByRole('region',{name:'Stopped after it failed'});
 await expect(callout.getByRole('img',{name:'Stopped after it failed'})).toBeVisible();
 await expect(callout.locator('.cw-call__q')).toHaveText('It failed and stopped. Cause not known. The Worker log may say.');
 const ticks=kanban.ticks;
 await callout.getByRole('button',{name:'Continue'}).click();
 await expect(sheet.locator('.cw-status [data-sym="working"]')).toBeVisible();
 await expect(sheet.getByRole('region',{name:'Stopped after it failed'})).toHaveCount(0);
 expect(kanban.ticks).toBe(ticks+1);
 expect(taskOf(card)?.consecutive_failures).toBe(0);
});

// #2984: a Card the provider's usage limit stopped says so, when the limit resets as the Engine's error says, and that
// Continue before then stops the same way; a Card stopped by anything else keeps its words. Both.
test('a Card stopped by the provider\'s usage limit says so and when it resets; one stopped by anything else says what it said',async({page})=>{
 const kanban=fake.settings.kanban;
 const now=Math.floor(Date.now()/1000);
 const stoppedOn=(title:string,error:string)=>{
  const id=kanban.task({title,status:'blocked',assignee:adsProfile,consecutive_failures:2}).id;
  kanban.run(id,{profile:adsProfile,status:'crashed',outcome:'crashed',error:'pid 26213 exited with code 130',ended_at:now-60});
  kanban.run(id,{profile:adsProfile,status:'crashed',outcome:'crashed',ended_at:now,error});
  return id;
 };
 const limited=stoppedOn('Facebook post for the Excel course','pid 26214 exited with code 130 Worker\'s last output: \'HTTP 429: usage limit reached (weekly, resets in 1d 14h). See https://console.example/org_123\'');
 const crashed=stoppedOn('Google Ads numbers for November','pid 26215 exited with code 1');
 const words={call:'Stopped after it failed',limit:/^The provider’s usage limit stopped it\. The limit resets around .+\. Continue before then stops the same way\. Add an account or choose a fallback model in Providers$/,
  other:'It failed and stopped. Its worker stopped.'};
 await signIn(page,'omar@example.com',board);
 for(const [card,said] of [[limited,words.limit],[crashed,words.other]] as const) {
  await page.goto(`${board}?card=${card}`);
  const callout=windowOf(page).getByRole('region',{name:words.call});
  await expect(callout.locator('.cw-call__q')).toHaveText(said);
  await expect(callout.getByRole('button',{name:'Continue'})).toBeVisible();
  // The Engine's own error is not drawn in the callout: no process, no provider's console.
  await expect(callout).not.toContainText('org_123');
 }
});

test('a Viewer reads the comments and the question and writes nothing; the server refuses them before the Engine',async({page})=>{
 const kanban=fake.settings.kanban;
 const card=kanban.task({title:'Webinar invite',status:'blocked',assignee:adsProfile}).id;
 kanban.run(card,{profile:adsProfile,status:'blocked',outcome:'blocked',summary:'Which date works?',ended_at:Math.floor(Date.now()/1000)});
 kanban.comment(card,'Marta','I will check the calendar.');
 const running=kanban.task({title:'Course reel',status:'running',assignee:adsProfile,claim_lock:'host:2'}).id;
 await signIn(page,'viewer@example.com',`${board}?card=${card}`);
 const sheet=windowOf(page);
 await expect(sheet.getByRole('region',{name:'Has a question'}).locator('.cw-call__q')).toHaveText('Which date works?');
 await expect(sheet.getByRole('tabpanel').locator('.lg-note')).toHaveText(['I will check the calendar.']);
 await expect(sheet.locator('.ro-line')).toHaveText('Read only');
 await expect(sheet.locator('textarea, input')).toHaveCount(0);
 await expect(sheet.getByRole('button',{name:/Send answer|Post the comment|Continue|Stop|Start/})).toHaveCount(0);
 await page.goto(`${board}?card=${running}`);
 await expect(sheet.getByRole('heading',{level:2})).toHaveText('Course reel');
 await expect(sheet.getByRole('button',{name:/Stop/})).toHaveCount(0);
 // Asked straight, the server refuses a Viewer before anything reaches the Engine.
 const before=kanbanWrites().length;
 const asks=[['/api/board/card/comments',{company:pq,card,body:'Hello.'}],['/api/board/card/comments',{company:pq,card,body:'Monday.',answer:true}],
  ['/api/board/card/run',{company:pq,card:running,action:'stop'}],['/api/board/card/run',{company:pq,card,action:'continue'}]] as const;
 for(const [path,data] of asks) {
  const answer=await page.request.post(path,{data});
  expect(answer.status(),path).toBe(403);
 }
 expect(kanbanWrites().length).toBe(before);
 expect(taskOf(running)?.status).toBe('running');
 expect(kanban.comments.filter(comment=>comment.task_id===card).length).toBe(1);
});

// #1746: what is typed on a Card is kept in the person's own browser, as a Conversation's unsent message is (#1478), and
// is back when the page is reloaded or the Card is left and returned to by Back and Forward; saving and sending clear it.
// The window at 390 wide, where the played user lost a paragraph to the phone's Back.
test('at 390 wide a comment and a description being typed come back after a reload and after Back, and saving or sending clears them',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:390,height:844});
 const kanban=fake.settings.kanban;
 const card=kanban.task({title:'Phone notes',status:'todo',assignee:adsProfile}).id;
 await signIn(page,'omar@example.com',board);
 // Opened from the board, as a press opens it, so Back is the step that closes it.
 await boardCard(page,card).locator('a').click();
 const sheet=windowOf(page);
 await expect(sheet.getByRole('textbox',{name:'Write a comment'})).toBeVisible();
 await sheet.getByRole('textbox',{name:'Write a comment'}).fill('Keep the price in every ad.');
 await sheet.getByRole('button',{name:'Add a description'}).click();
 await sheet.getByRole('textbox',{name:'Description'}).fill('Two hooks: the accountant, the commute.');
 // A reload draws the window again from the browser: both boxes hold their words, the description's field open by itself.
 await page.reload();
 await expect(windowOf(page).getByRole('textbox',{name:'Write a comment'})).toHaveValue('Keep the price in every ad.');
 await expect(windowOf(page).getByRole('textbox',{name:'Description'})).toHaveValue('Two hooks: the accountant, the commute.');
 // Back closes the Card; Forward opens it again with both boxes as they were left.
 await page.goBack();
 await expect(windowOf(page)).toHaveCount(0);
 await page.goForward();
 await expect(windowOf(page).getByRole('textbox',{name:'Write a comment'})).toHaveValue('Keep the price in every ad.');
 await expect(windowOf(page).getByRole('textbox',{name:'Description'})).toHaveValue('Two hooks: the accountant, the commute.');
 // Saved and sent, the browser keeps neither.
 await windowOf(page).getByRole('button',{name:'Done',exact:true}).click();
 await expect(windowOf(page).locator('.de')).toContainText('Two hooks');
 await windowOf(page).getByRole('textbox',{name:'Write a comment'}).press('Enter');
 await expect(windowOf(page).getByRole('textbox',{name:'Write a comment'})).toHaveValue('');
 // The box is empty as it is sent (#5323); the browser lets go of the words once they are answered.
 await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('gtmworks:unsent')??'null')?.drafts??{})).toEqual({});
 expect(taskOf(card)?.body).toContain('Two hooks: the accountant, the commute.');
 expect(kanban.comments.filter(comment=>comment.task_id===card).map(comment=>comment.body)).toContain('Keep the price in every ad.');
});

// #3403: a Contributor's Role is lowered to Viewer while they have a Card open. Their next comment is refused by the
// server, rightly, and the window says their Role changed and drops the comment box, never "Try again" with the words
// left to send again. An open page also follows the changed Role by itself (#4402: `/api/sidebar`, asked every 5 seconds,
// draws it again), so #4468 has a case for each of the two that may come first: the refusal, or that redraw.
const contributor='20000000-0000-0000-0000-000000000003';
const roleLine='Your role changed: you can read this task but not comment.';
const grantAds=()=>laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${pq}','${contributor}','${ads}') on conflict do nothing;`);
const roleBack=()=>laneRunAsync(`update public.members set role='contributor' where company_id='${pq}' and person_id='${contributor}';`);
// The Owner saves the Contributor's Role as Viewer, in a browser of their own.
async function lowerRole(browser:Browser) {
 const owner=await browser.newPage();
 try {
  await signIn(owner,'omar@example.com','/c/pq-learning/settings?section=members');
  await openedMember(owner.getByRole('main',{name:'Settings'}),'Rita');
  await owner.getByRole('combobox',{name:'Member role · Rita',exact:true}).selectOption('viewer');
  await owner.getByRole('button',{name:'Save · Rita',exact:true}).click();
  await expect(owner.getByRole('row').filter({hasText:'Rita'}).locator('.ta-role')).toHaveText('Viewer');
 } finally { await owner.close(); }
}

test('a Contributor lowered to Viewer while a Card is open is told the Role changed when they comment, not to try again',async({page,browser})=>{
 const kanban=fake.settings.kanban;
 const card=kanban.task({title:'Excel course ad',status:'todo',assignee:adsProfile}).id;
 await grantAds();
 // The page hears of the changed Role only once the comment was refused: its polls wait here until then.
 let hear=()=>{}; const refused=new Promise<void>(resolve=>{ hear=resolve; });
 try {
  await page.route(url=>url.pathname==='/api/sidebar',async route=>{ await refused; await route.continue().catch(()=>{}); });
  await signIn(page,'reviewer@example.com',`${board}?card=${card}`);
  const sheet=windowOf(page);
  const field=sheet.getByRole('textbox',{name:'Write a comment'});
  await field.fill('First comment.');
  await field.press('Enter');
  await expect(sheet.getByRole('tabpanel').locator('.lg-note')).toHaveText(['First comment.']);
  await lowerRole(browser);
  await field.fill('Second comment.');
  await field.press('Enter');
  await expect(sheet.getByRole('alert')).toHaveText(roleLine);
  await expect(field).toHaveCount(0);
  await expect(sheet).not.toContainText('Try again');
  expect(kanban.comments.filter(comment=>comment.task_id===card).map(comment=>comment.body)).toEqual(['First comment.']);
  // The page then draws itself again for a Viewer, and the line is still there.
  hear();
  await expect(sheet.getByRole('img',{name:'Read only'})).toBeVisible();
  await expect(sheet.getByRole('alert')).toHaveText(roleLine);
  await expect(field).toHaveCount(0);
 } finally { hear(); await roleBack(); }
});

test('a Contributor lowered to Viewer while a Card is open is told the Role changed when the page follows it, with nothing sent',async({page,browser})=>{
 const kanban=fake.settings.kanban;
 const card=kanban.task({title:'Excel course reel',status:'todo',assignee:adsProfile}).id;
 await grantAds();
 try {
  await signIn(page,'reviewer@example.com',`${board}?card=${card}`);
  const sheet=windowOf(page);
  const field=sheet.getByRole('textbox',{name:'Write a comment'});
  await expect(field).toBeVisible();
  await lowerRole(browser);
  await expect(sheet.getByRole('img',{name:'Read only'})).toBeVisible({timeout:20000});
  await expect(sheet.getByRole('alert')).toHaveText(roleLine);
  await expect(field).toHaveCount(0);
  await expect(sheet.locator('.ro-line')).toHaveCount(0);
 } finally { await roleBack(); }
});
