import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed, laneRows } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { signIn } from './sign-in';

// #2595 (spec #2350, ADR 0045 item 5): the Automation screens the approved reference draws and the Plan board lacked. In the
// Automation panel a board's Admin finds Suggestions (three automations drawn from the board's lists, each with Add, and
// Added once the board has that rule), Send feedback (a dialog and its thanks; the feedback is kept for the Company's
// Administrators in gtmworks, never mailed), the video overview and its note on a view with no rules, a rule's Log popover (its
// last runs) and Copy (a second rule equal to the first, with its own name), and App automations with its link to Connect apps.
// First through the gate (who sends and who reads the feedback), then the panel in the browser, in English and in Arabic
// right to left, light and dark.
const people={omar:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003'};
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const {en,ar}=cataloguesOf('addons/plan-board/messages');
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');

test.describe.configure({mode:'serial'});
test.beforeAll(({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,colorScheme:'light'|'dark'='light') {
 const context=await browser.newContext({viewport:{width:1400,height:900},colorScheme});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page,request:page.request};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
const inside=(page:Page)=>page.frameLocator('iframe');
const rulesOf=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/rules`)).body.rules as Array<{id:string,name:string,trigger:unknown,actions:unknown}>;

test('through the gate, a board\'s Admin sends feedback that is kept for the Company\'s Administrators alone, and nobody else sends or reads it (#2595)',async({browser})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const owner=await signedIn(browser,'omar@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Feedback',visibility:'company'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const send=(by:APIRequestContext,text:unknown)=>call(by,'POST',`boards/${board}/automation-feedback`,{text});
  // What is refused: nothing written, too much written, and by anyone who is no Admin of the board.
  expect(await send(admin.request,'   ')).toEqual({status:400,body:{error:'feedbackMissing'}});
  expect(await send(admin.request,42)).toEqual({status:400,body:{error:'feedbackMissing'}});
  expect(await send(admin.request,'x'.repeat(2001))).toEqual({status:400,body:{error:'feedbackTooLong'}});
  expect(await send(member.request,'I am a Member')).toEqual({status:403,body:{error:'adminOnly'}});
  expect((await send(viewer.request,'I am a Viewer')).status).toBe(403);
  expect(laneRows('select count(*)::int as n from plan_board.automation_feedback')).toEqual([{n:0}]);
  // Sent, it is kept with who sent it, from which board and when, and nothing is mailed.
  expect(await send(admin.request,'  Let a rule wait for a label.  ')).toEqual({status:201,body:{sent:true}});
  expect(await send(admin.request,'x'.repeat(2000))).toEqual({status:201,body:{sent:true}});
  expect(laneRows(`select board_id,person_id,body from plan_board.automation_feedback order by made_at limit 1`)).toEqual([{board_id:board,person_id:people.reviewer,body:'Let a rule wait for a label.'}]);
  // The Company's Administrator reads it, newest first, a page at a time; the Admin who wrote it and everyone else do not.
  const read=await call(owner.request,'GET','automation-feedback');
  expect(read.status).toBe(200);
  expect(read.body).toHaveLength(2);
  expect(read.body[1]).toMatchObject({text:'Let a rule wait for a label.',board:{id:board,name:'Feedback'},person:{id:people.reviewer}});
  expect((await call(owner.request,'GET',`automation-feedback?before=${read.body[0].id}`)).body.map((one:{id:string})=>one.id)).toEqual([read.body[1].id]);
  expect((await call(owner.request,'GET',`automation-feedback?before=${read.body[1].id}`)).body).toEqual([]);
  for(const by of [admin,member,viewer]) expect(await call(by.request,'GET','automation-feedback')).toEqual({status:403,body:{error:'adminOnly'}});
  // The database refuses them the rows too (#2692): the Add-on's own role reads them for the Company's Administrator alone,
  // and for its own work, which names nobody (an erasure).
  const readAs=(reader:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qtA'],{encoding:'utf8',stdio:['pipe','pipe','pipe'],
   input:`begin; set local role plan_board; select set_config('plan_board.company','10000000-0000-0000-0000-000000000001',true); select set_config('plan_board.reader','${reader}',true);\nselect count(*) from plan_board.automation_feedback;\nrollback;`}).trim().split('\n').at(-1);
  expect([readAs(people.omar),readAs(people.reviewer),readAs(people.manager),readAs('20000000-0000-0000-0000-000000000004'),readAs('')]).toEqual(['2','0','0','0','2']);
 // A rule is made on unless it is asked off with a boolean: the copy of a rule that is off is made off in the same write, and a value that is no boolean is refused, as changing a rule refuses it.
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const rule={name:'Created',trigger:{kind:'card',event:'added',list,by:'anyone'},actions:[{do:'complete',on:true}]};
  expect((await call(admin.request,'POST',`boards/${board}/rules`,rule)).body.enabled).toBe(true);
  expect((await call(admin.request,'POST',`boards/${board}/rules`,{...rule,enabled:false})).body).toMatchObject({enabled:false});
  for(const enabled of ['false',0,null]) expect(await call(admin.request,'POST',`boards/${board}/rules`,{...rule,enabled})).toEqual({status:400,body:{error:'enabledInvalid'}});
 } finally { for(const one of [admin,member,viewer,owner]) await one.context.close(); }
});

for(const [language,t] of [['en',en],['ar',ar]] as const) for(const scheme of ['light','dark'] as const) {
 test(`the Automation panel's Suggestions, Send feedback, video overview, a rule's Log and Copy, and App automations, in ${language==='en'?'English':'Arabic'}, ${scheme} (#2595)`,async({browser})=>{
  test.setTimeout(180000);
  query(`update public.people set language='${language}' where id in ('${people.reviewer}','${people.manager}')`);
  const admin=await signedIn(browser,'reviewer@example.com',scheme);
  admin.page.setDefaultTimeout(10000);
  const member=await signedIn(browser,'manager@example.com',scheme);
  member.page.setDefaultTimeout(10000);
  try {
   const api=admin.request;
   const board=(await call(api,'POST','boards',{name:`More ${language} ${scheme}`,visibility:'company'})).body.id as string;
   expect((await call(api,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
   // Made one after another, so the lists stand in the order they are named.
   const lists:string[]=[];
   for(const name of ['Ideas','Review','Done']) lists.push((await call(api,'POST',`boards/${board}/lists`,{name})).body.id as string);
   const [ideas,,done]=lists;
   await call(api,'POST',`lists/${ideas}/cards`,{name:'Launch post',due:'2027-03-01T10:00:00.000Z'});
   await call(api,'POST',`lists/${ideas}/cards`,{name:'Teaser'});
   await admin.page.goto(`${frame}/b/${board}`);
   const inner=inside(admin.page);
   await inner.locator('#automation-button').click();
   const panel=inner.getByRole('dialog',{name:t.automation,exact:true});
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');

   // The side menu keeps the reference's order: App automations' View apps, then Suggestions, Reports, Activity and Send feedback.
   await expect(panel.locator('.au-side h3')).toHaveText([t.rulesGroupAutomations,t.rulesGroupButtons,t.rulesGroupApps,t.rulesGroupMore]);
   await expect(panel.locator('.au-side button').locator('.fill')).toHaveText([t.rulesTitle,t.rulesScheduled,t.rulesDue,t.rulesCardButtons,t.rulesBoardButtons,t.rulesViewApps,t.rulesSuggestions,t.rulesReports,t.ruleActivity,t.rulesFeedback]);

   // The video overview on a Rules page with no rules: a link that plays in a new tab, and its note saying so.
   const video=panel.locator('.au-video-play');
   await expect(video).toBeVisible();
   await expect(video).toHaveAttribute('target','_blank');
   await expect(video).toHaveAttribute('rel',/noopener/);
   await expect(video).toHaveAttribute('href',/^https:\/\//);
   // A link opened as a link is, so it plays in a new tab, never in the board (the suite opens no outside address, so it is not pressed).
   await expect(video).toHaveAccessibleDescription(t.ruleVideoNote);
   await expect(panel.locator('.au-video-note')).toHaveText(t.ruleVideoNote);
   await expect(panel.locator('.au-video-play .cap')).toHaveText(t.ruleVideoCaption);
   await admin.page.screenshot({path:test.info().outputPath(`more-video-${language}-${scheme}.png`)});
   await expect(panel.locator('#automation-title')).toHaveText(t.rulesTitle);

   // Suggestions: three, each with Add; Add makes the rule as its sentence says, and the suggestion is Added from then on.
   await panel.locator('[data-auv="suggestions"]').click();
   await expect(panel.locator('#automation-title')).toHaveText(t.suggestionsTitle);
   await expect(panel.locator('.st-lede')).toHaveText(t.suggestionsSaid);
   const items=panel.locator('.au-suggestion');
   await expect(items).toHaveCount(3);
   await expect(items.locator('button')).toHaveText([t.suggestionAdd,t.suggestionAdd,t.suggestionAdd]);
   await expect(items.nth(0).locator('.rule-says')).toContainText(fill(t.ruleWhenMoved,'Review'));
   await admin.page.screenshot({path:test.info().outputPath(`more-suggestions-${language}-${scheme}.png`)});
   await items.nth(1).locator('button').click();
   await expect(panel.locator('.au-said')).toHaveText(fill(t.suggestionMade,fill(t.suggestionFinishedName,'Done')));
   await expect(items.nth(1)).toHaveAttribute('data-made','true');
   await expect(items.nth(1).locator('.au-suggestion-added')).toHaveText(t.suggestionAdded);
   await expect(items.nth(1).locator('button')).toHaveCount(0);
   await expect(items.nth(0).locator('button')).toHaveText(t.suggestionAdd);
   await expect(items.nth(2).locator('button')).toHaveText(t.suggestionAdd);
   const made=await rulesOf(api,board);
   expect(made).toHaveLength(1);
   expect(made[0]).toMatchObject({name:fill(t.suggestionFinishedName,'Done'),trigger:{kind:'card',event:'completed',list:null,by:'anyone'},actions:[{do:'move',list:done,at:'bottom'}]});
   await admin.page.screenshot({path:test.info().outputPath(`more-suggestion-added-${language}-${scheme}.png`)});
   // It stays Added after a reload, and is addable again once its rule is gone.
   await admin.page.reload();
   await inner.locator('#automation-button').click();
   await panel.locator('[data-auv="suggestions"]').click();
   await expect(items.nth(1)).toHaveAttribute('data-made','true');
   // The other two are made too; a sorted-every-morning rule is a calendar rule of the first list.
   await items.nth(0).locator('button').click();
   await expect(items.nth(0)).toHaveAttribute('data-made','true');
   await items.nth(2).locator('button').click();
   await expect(items.nth(2)).toHaveAttribute('data-made','true');
   expect((await rulesOf(api,board)).map(rule=>rule.name)).toEqual([fill(t.suggestionFinishedName,'Done'),fill(t.suggestionDueName,'Review'),fill(t.suggestionSortName,'Ideas')]);
   const finished=(await rulesOf(api,board))[0];
   expect((await call(api,'DELETE',`rules/${finished.id}`)).status).toBe(200);
   await admin.page.reload();
   await inner.locator('#automation-button').click();
   await panel.locator('[data-auv="suggestions"]').click();
   await expect(items.nth(1).locator('button')).toHaveText(t.suggestionAdd);
   await expect(items.nth(0)).toHaveAttribute('data-made','true');

   // Copy: a second rule equal to the first, with its own name, then a third.
   await panel.locator('[data-auv="rules"]').click();
   const first=(await rulesOf(api,board)).find(rule=>rule.name===fill(t.suggestionDueName,'Review'))!;
   await panel.locator(`#rule-copy-${first.id}`).click();
   await expect(panel.locator('.au-said')).toContainText(first.name);
   const [firstCopy]=(await rulesOf(api,board)).filter(rule=>rule.name===`${first.name} (2)`);
   expect(firstCopy).toBeTruthy();
   expect(firstCopy.id).not.toBe(first.id);
   expect({trigger:firstCopy.trigger,actions:firstCopy.actions}).toEqual({trigger:first.trigger,actions:first.actions});
   await expect(panel.locator(`#rule-edit-${firstCopy.id}`)).toBeFocused();
   await panel.locator(`#rule-copy-${first.id}`).click();
   await expect(panel.locator('.rule')).toHaveCount(3);
   expect((await rulesOf(api,board)).map(rule=>rule.name)).toContain(`${first.name} (3)`);
   await admin.page.screenshot({path:test.info().outputPath(`more-copy-${language}-${scheme}.png`)});
   // A rule that is off is copied off; the copy is then deleted and the rule turned on again, as the rest of the journey finds them.
   await panel.locator(`#rule-on-${firstCopy.id}`).click();
   await expect(panel.locator(`#rule-on-${firstCopy.id}`)).toHaveAttribute('aria-checked','false');
   await panel.locator(`#rule-copy-${firstCopy.id}`).click();
   await expect(panel.locator('.rule')).toHaveCount(4);
   const offCopy=(await rulesOf(api,board)).find(rule=>rule.name===`${firstCopy.name} (2)`)!;
   expect(offCopy).toBeTruthy();
   expect((await call(api,'GET',`boards/${board}/rules`)).body.rules.find((rule:{id:string})=>rule.id===offCopy.id).enabled).toBe(false);
   await panel.locator(`#rule-delete-${offCopy.id}`).click();
   await panel.locator(`#rule-delete-${offCopy.id}`).click();
   await expect(panel.locator('.rule')).toHaveCount(3);
   await panel.locator(`#rule-on-${firstCopy.id}`).click();
   await expect(panel.locator(`#rule-on-${firstCopy.id}`)).toHaveAttribute('aria-checked','true');

   // A rule's Log: its last runs in a popover under its button, not a jump to the Activity view.
   await panel.locator(`#rule-log-${first.id}`).click();
   const log=inner.locator('#rule-log-popover');
   await expect(log).toBeVisible();
   await expect(log).toHaveAccessibleName(fill(t.ruleLogTitle,first.name));
   await expect(log.locator('[data-empty="rule-log"]')).toHaveText(t.ruleLogNeverRan);
   await expect(panel.locator('#automation-title')).toHaveText(t.rulesTitle);
   await expect(panel.locator('#rule-log-of')).toHaveCount(0);
   await admin.page.keyboard.press('Escape');
   await expect(log).toHaveCount(0);
   await expect(panel.locator(`#rule-log-${first.id}`)).toBeFocused();
   await expect(panel).toBeVisible();
   // The morning sort is on the Scheduled view: run now, and its popover tells the run, with its time.
   await panel.locator('[data-auv="scheduled"]').click();
   const sort=(await rulesOf(api,board)).find(rule=>rule.name===fill(t.suggestionSortName,'Ideas'))!;
   await panel.locator(`#rule-run-${sort.id}`).click();
   await expect(panel.locator('.au-said')).toBeVisible();
   await panel.locator(`#rule-log-${sort.id}`).click();
   await expect(log.locator('.rule-log li')).toHaveCount(1);
   await expect(log.locator('.rule-log li p')).toContainText(sort.name);
   await expect(log.locator('.rule-log li time')).toHaveAttribute('datetime',/^20/);
   await admin.page.screenshot({path:test.info().outputPath(`more-log-${language}-${scheme}.png`)});
   // A press outside closes it; the button toggles it.
   await inner.locator('.au-main h1').click();
   await expect(log).toHaveCount(0);
   await panel.locator(`#rule-log-${sort.id}`).click();
   await panel.locator(`#rule-log-${sort.id}`).click();
   await expect(log).toHaveCount(0);

   // App automations: the empty state and a link to Connect apps, no catalogue of apps of its own.
   await panel.locator('[data-auv="apps"]').click();
   await expect(panel.locator('#automation-title')).toHaveText(t.appsTitle);
   await expect(panel.locator('.st-lede')).toHaveText(t.appsSaid);
   await expect(panel.locator('[data-empty="apps"] strong')).toHaveText(t.appsNone);
   const connect=panel.locator('#automation-connect-apps');
   await expect(connect).toHaveText(t.appsConnect);
   await expect(connect).toHaveAttribute('target','_top');
   await expect(connect).toHaveAttribute('href',/\/settings\?section=apps$/);
   await expect(panel.locator('[data-empty="apps"] a')).toHaveCount(1);
   await admin.page.screenshot({path:test.info().outputPath(`more-apps-${language}-${scheme}.png`)});

   // Send feedback: a dialog, Send only once something is written, then its thanks; kept in gtmworks.
   await panel.locator('#automation-feedback-item').click();
   const dialog=inner.getByRole('dialog',{name:t.feedbackTitle,exact:true});
   await expect(dialog).toBeVisible();
   await expect(dialog.locator('label')).toHaveText(t.feedbackLabel);
   await expect(dialog.locator('#automation-feedback-text')).toBeFocused();
   await expect(dialog.locator('#automation-feedback-send')).toBeDisabled();
   await dialog.locator('#automation-feedback-text').fill('   ');
   await expect(dialog.locator('#automation-feedback-send')).toBeDisabled();
   await dialog.locator('#automation-feedback-text').fill('Sort by a Custom Field, please.');
   await admin.page.screenshot({path:test.info().outputPath(`more-feedback-${language}-${scheme}.png`)});
   // Escape leaves nothing sent and the keyboard where it was.
   await admin.page.keyboard.press('Escape');
   await expect(dialog).toHaveCount(0);
   await expect(panel.locator('#automation-feedback-item')).toBeFocused();
   expect(laneRows(`select count(*)::int as n from plan_board.automation_feedback where board_id='${board}'`)).toEqual([{n:0}]);
   await panel.locator('#automation-feedback-item').click();
   await dialog.locator('#automation-feedback-text').fill('Sort by a Custom Field, please.');
   await dialog.locator('#automation-feedback-send').click();
   const thanks=inner.getByRole('dialog',{name:t.feedbackThanksTitle,exact:true});
   await expect(thanks.locator('#automation-feedback-thanks')).toHaveText(t.feedbackThanks);
   await expect(thanks.locator('#automation-feedback-done')).toBeFocused();
   await admin.page.screenshot({path:test.info().outputPath(`more-feedback-thanks-${language}-${scheme}.png`)});
   expect(laneRows(`select person_id,body from plan_board.automation_feedback where board_id='${board}'`)).toEqual([{person_id:people.reviewer,body:'Sort by a Custom Field, please.'}]);
   await thanks.locator('#automation-feedback-done').click();
   await expect(inner.locator('#automation-feedback-blanket')).toHaveCount(0);
   await expect(panel.locator('#automation-feedback-item')).toBeFocused();

   // A Member reads Suggestions and App automations but adds, copies, sends and deletes nothing.
   const there=inside(member.page);
   await member.page.goto(`${frame}/b/${board}`);
   await there.locator('#automation-button').click();
   const theirs=there.getByRole('dialog',{name:t.automation,exact:true});
   await expect(theirs.locator('#automation-feedback-item')).toHaveCount(0);
   await theirs.locator('[data-auv="suggestions"]').click();
   await expect(theirs.locator('.au-suggestion')).toHaveCount(3);
   await expect(theirs.locator('.au-suggestion button')).toHaveCount(0);
   await expect(theirs.locator('.au-suggestion .au-suggestion-added')).toHaveCount(2);
   await theirs.locator('[data-auv="rules"]').click();
   await expect(theirs.locator('.rule')).toHaveCount(3);
   await expect(theirs.locator('[id^="rule-copy-"]')).toHaveCount(0);
  } finally {
   query(`update public.people set language='en' where id in ('${people.reviewer}','${people.manager}')`);
   await admin.context.close();
   await member.context.close();
  }
 });
}

for(const [language,t] of [['en',en],['ar',ar]] as const) for(const scheme of ['light','dark'] as const) {
 test(`the Company's Administrator reads the Automation feedback in the Administrators' screen, newest first and a page at a time, and a Member and a Viewer find none, in ${language==='en'?'English':'Arabic'}, ${scheme} (#2692)`,async({browser})=>{
  test.setTimeout(120000);
  query(`update public.people set language='${language}' where id in ('${people.omar}','${people.manager}')`);
  const owner=await signedIn(browser,'omar@example.com',scheme);
  const member=await signedIn(browser,'manager@example.com',scheme);
  const viewer=await signedIn(browser,'viewer@example.com',scheme);
  const name=`Feedback ${language} ${scheme}`;
  try {
   const board=(await call(owner.request,'POST','boards',{name,visibility:'company'})).body.id as string;
   // Fifty-one pieces, each a second apart: the newest fifty on the first page, the oldest on the next.
   query(`delete from plan_board.automation_feedback where company_id='10000000-0000-0000-0000-000000000001';
    insert into plan_board.automation_feedback(company_id,board_id,person_id,body,made_at)
    select '10000000-0000-0000-0000-000000000001','${board}','${people.reviewer}','Piece '||n,now()-make_interval(secs=>100-n) from generate_series(1,51) n`);
   // The Plan board home's link to what people reported, and its page's heading, are named for what it holds (#3074).
   await owner.page.goto(frame);
   const reported=language==='en'?'Reported content':'البلاغات';
   const link=inside(owner.page).locator('.hm-links a.reports-link');
   await expect(link).toHaveText(reported);
   await link.click();
   await expect(inside(owner.page).getByRole('heading',{level:1})).toHaveText(reported);
   await owner.page.goto(`${frame}/abuse-reports`);
   const inner=inside(owner.page);
   const section=inner.locator('#feedback-kept');
   await expect(section.getByRole('heading',{name:t.feedbackKeptTitle})).toBeVisible();
   const pieces=section.locator('#feedback-kept-list > li');
   await expect(pieces).toHaveCount(50);
   // Newest first, each with its words, who sent it and when, and its board, linked.
   await expect(pieces.first().locator('.abuse-text')).toHaveText('Piece 51');
   await expect(pieces.first()).toContainText('مراجع');
   await expect(pieces.first().getByRole('link',{name})).toHaveAttribute('href',`b/${board}`);
   await expect(pieces.last().locator('.abuse-text')).toHaveText('Piece 2');
   await owner.page.screenshot({path:test.info().outputPath(`feedback-kept-${language}-${scheme}.png`),fullPage:true});
   // Older pages are read, and the first page linked back to; the report queue is left where it was.
   await section.locator('#feedback-kept-older').click();
   await expect(inner.locator('#feedback-kept-list > li')).toHaveCount(1);
   await expect(inner.locator('#feedback-kept-list > li .abuse-text')).toHaveText('Piece 1');
   await expect(inner.locator('#feedback-kept-older')).toHaveCount(0);
   await expect(inner.locator('#abuse-reports-first')).toHaveCount(0);
   await inner.locator('#feedback-kept-first').click();
   await expect(inner.locator('#feedback-kept-list > li')).toHaveCount(50);
   // A cursor that names no piece is the missing page, not an empty one.
   expect((await owner.request.get(`${addon}/abuse-reports?feedback=00000000-0000-4000-8000-000000000000`)).status()).toBe(404);
   // A Member and a Viewer find no such screen, and are refused the rows.
   for(const one of [member,viewer]) {
    expect((await one.request.get(`${addon}/abuse-reports`)).status()).toBe(404);
    expect(await call(one.request,'GET','automation-feedback')).toEqual({status:403,body:{error:'adminOnly'}});
   }
  } finally {
   query(`update public.people set language='en' where id in ('${people.omar}','${people.manager}')`);
   for(const one of [owner,member,viewer]) await one.context.close();
  }
 });
}
