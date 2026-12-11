import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { signIn } from './sign-in';

// #1393 (spec #1365 stories 79 to 81): a board's Admin makes card buttons and board buttons, each a name, an icon and the
// actions of a rule, from nothing or a template; whoever changes the board's cards presses them, and a press runs at once
// as the button's maker, a line of the automation log naming who pressed it. A report (the board's snapshot, cards due
// within 7 days, the cards its maker was added to, overdue cards) is an action of a scheduled rule or a board button,
// made as a Plan card at the top of a list; a scheduled one runs on the Add-on's clock, or at once by an Admin's Run now.
// The directory reads as the reading's side menu (Automations, Custom buttons, More), and its Activity shows every run
// with its severity, its warnings and errors alone, or one rule's. First through the gate, then in the browser, in English
// and in Arabic right to left.
const people={reviewer:'20000000-0000-0000-0000-000000000003',manager:'20000000-0000-0000-0000-000000000002'};
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const {en,ar}=cataloguesOf('addons/plan-board/messages');
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
type Run={rule:string,card:string|null,cardName:string|null,outcome:string,severity:string,why:string|null,did:string[],pressedBy:string|null};

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string) {
 const context=await browser.newContext({viewport:{width:1400,height:900}});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page,request:page.request};
}
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
const logOf=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/rules/log`)).body as Run[];
const listCards=async(request:APIRequestContext,board:string,list:string)=>((await call(request,'GET',`boards/${board}`)).body.lists.find((one:{id:string})=>one.id===list).cards) as Array<{id:string,name:string,complete:boolean}>;
const inside=(page:Page)=>page.frameLocator('iframe');
const day=(at:Date,zone='UTC')=>new Intl.DateTimeFormat('en',{dateStyle:'medium',timeZone:zone}).format(at);
const moment=(iso:string)=>new Intl.DateTimeFormat('en',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(new Date(iso));

test('through the gate, an Admin makes card and board buttons and reports; anyone who changes cards presses them, run as the maker and logged with who pressed (#1393)',async({browser})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Buttons',visibility:'company'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  // One after another, so the board's lists stand in this order.
  const lists:string[]=[];
  for(const name of ['Ideas','Review','Reports','Gone']) lists.push((await call(admin.request,'POST',`boards/${board}/lists`,{name})).body.id as string);
  const [ideas,review,reports,gone]=lists;
  const make=(body:unknown,by=admin.request)=>call(by,'POST',`boards/${board}/rules`,body);
  const cardButton={kind:'button',on:'card',icon:'check',zone:'UTC'};

  // Only Admins make buttons; an icon of gtmworks's set alone; a report never on each card.
  expect(await make({name:'Done',trigger:cardButton,actions:[{do:'complete',on:true}]},member.request)).toEqual({status:403,body:{error:'adminOnly'}});
  expect(await make({name:'X',trigger:{...cardButton,icon:'unicorn'},actions:[{do:'join'}]})).toEqual({status:400,body:{error:'iconInvalid'}});
  expect(await make({name:'X',trigger:cardButton,actions:[{do:'report',what:'snapshot',list:reports}]})).toEqual({status:400,body:{error:'reportNotHere'}});
  expect(await make({name:'X',trigger:{kind:'button',on:'board',icon:'bolt',zone:'UTC',list:null},actions:[{do:'sort',by:'name'}]})).toEqual({status:400,body:{error:'listInvalid'}});

  const done=await make({name:'Done',trigger:cardButton,actions:[{do:'complete',on:true},{do:'join'}]});
  expect(done.status).toBe(201);
  expect(done.body).toMatchObject({trigger:cardButton,list:null,maker:{id:people.reviewer}});
  const card=(await call(member.request,'POST',`lists/${ideas}/cards`,{name:'Reel'})).body.id as string;

  // The Member presses it on a card: it runs at once, as the Admin who made it, and the log names who pressed it. "Join"
  // puts on the card the one who pressed it, not the button's maker: "I'm on it" is the presser's.
  const pressed=await call(member.request,'POST',`rules/${done.body.id}/press`,{card});
  expect(pressed).toEqual({status:200,body:{outcome:'done',why:null,did:['complete','join']}});
  const read=(await call(admin.request,'GET',`cards/${card}`)).body;
  expect([read.complete,read.members.map((one:{id:string})=>one.id)]).toEqual([true,[people.manager]]);
  expect((await logOf(admin.request,board))[0]).toMatchObject({rule:done.body.id,card,cardName:'Reel',outcome:'done',severity:'info',did:['complete','join'],pressedBy:'مدير'});
  // A change a button made starts no rule, and is an activity entry naming it.
  const entries=(await call(admin.request,'GET',`boards/${board}/activity`)).body as Array<{kind:string,card:string|null,person:{id:string},rule:{id:string}|null}>;
  expect(entries.find(entry=>entry.kind==='card.completed'&&entry.card===card)).toMatchObject({person:{id:people.reviewer},rule:{id:done.body.id}});
  // "Leave" takes the presser off again, and leaves the maker's own place on a card alone.
  const leave=await make({name:'Not me',trigger:{...cardButton,icon:'person'},actions:[{do:'leave'}]});
  expect((await call(admin.request,'POST',`cards/${card}/members`,{person:people.reviewer})).status).toBeLessThan(300);
  expect((await call(member.request,'POST',`rules/${leave.body.id}/press`,{card})).body).toEqual({outcome:'done',why:null,did:['leave']});
  expect((await call(admin.request,'GET',`cards/${card}`)).body.members.map((one:{id:string})=>one.id)).toEqual([people.reviewer]);

  // A Company Viewer presses nothing; a card of another board, or none, is not the button's to press on.
  expect(await call(viewer.request,'POST',`rules/${done.body.id}/press`,{card})).toEqual({status:403,body:{error:'readOnly'}});
  const elsewhere=(await call(admin.request,'POST','boards',{name:'Elsewhere'})).body.id as string;
  const there=(await call(admin.request,'POST',`boards/${elsewhere}/lists`,{name:'There'})).body.id as string;
  const other=(await call(admin.request,'POST',`lists/${there}/cards`,{name:'Not here'})).body.id as string;
  expect((await call(member.request,'POST',`rules/${done.body.id}/press`,{card:other})).status).toBe(404);
  expect((await call(member.request,'POST',`rules/${done.body.id}/press`,{})).status).toBe(404);
  // A rule that is no button is never pressed; a button turned off says so.
  const ruled=await make({name:'Rule',trigger:{kind:'card',event:'created',list:gone},actions:[{do:'join'}]});
  expect((await call(member.request,'POST',`rules/${ruled.body.id}/press`,{card})).status).toBe(404);
  expect((await call(admin.request,'PATCH',`rules/${done.body.id}`,{enabled:false})).status).toBe(200);
  expect(await call(member.request,'POST',`rules/${done.body.id}/press`,{card})).toEqual({status:409,body:{error:'buttonOff'}});

  // A press that cannot run changes nothing, and its line of the log says why.
  const toGone=await make({name:'To Gone',trigger:{...cardButton,icon:'arrow'},actions:[{do:'join'},{do:'move',list:gone,at:'top'}]});
  expect((await call(admin.request,'PATCH',`lists/${gone}`,{archived:true})).status).toBe(200);
  const second=(await call(member.request,'POST',`lists/${ideas}/cards`,{name:'Post'})).body.id as string;
  const failed=await call(member.request,'POST',`rules/${toGone.body.id}/press`,{card:second});
  expect(failed.status).toBe(200);
  expect(failed.body).toMatchObject({outcome:'failed',did:[]});
  expect((await call(admin.request,'GET',`cards/${second}`)).body.members).toEqual([]);
  expect((await logOf(admin.request,board))[0]).toMatchObject({rule:toGone.body.id,card:second,outcome:'failed',severity:'error',pressedBy:'مدير'});
  // Its warnings and errors alone: the press that failed.
  expect((await call(admin.request,'GET',`boards/${board}/rules/log?problems=true`)).body.map((one:Run)=>[one.rule,one.severity])).toEqual([[toGone.body.id,'error']]);

  // A board button acts on each card of its list: it sorts Ideas by name, then labels nothing it was not asked to.
  const sorter=await make({name:'Sort',trigger:{kind:'button',on:'board',icon:'clock',zone:'UTC',list:ideas},actions:[{do:'sort',by:'name',order:'asc'},{do:'complete',on:false}]});
  expect(sorter.status).toBe(201);
  expect((await call(member.request,'POST',`rules/${sorter.body.id}/press`,{})).body).toEqual({outcome:'done',why:null,did:['sort','complete','complete']});
  expect((await listCards(admin.request,board,ideas)).map(one=>[one.name,one.complete])).toEqual([['Post',false],['Reel',false]]);
  expect((await logOf(admin.request,board))[0]).toMatchObject({rule:sorter.body.id,card:null,outcome:'done',pressedBy:'مدير'});
  // A press while that button is still running is refused, not run again after it: a double press or a second tab sorts
  // nothing twice. The run is held here by a session that has its lock, as a running press holds it.
  const runKey=`hashtext('plan_board.rule_run'),hashtext('${sorter.body.id}:')`;
  const holder=spawn('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-qc',`begin; select pg_advisory_xact_lock(${runKey}); select pg_sleep(8); commit;`],{stdio:'ignore'});
  const held=()=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-tAqc',`select not pg_try_advisory_xact_lock(${runKey})`],{encoding:'utf8'}).trim();
  await expect.poll(held).toBe('t');
  const runsBefore=await logOf(admin.request,board);
  expect(await call(member.request,'POST',`rules/${sorter.body.id}/press`,{})).toEqual({status:409,body:{error:'buttonRunning'}});
  expect(await logOf(admin.request,board)).toEqual(runsBefore);
  await new Promise(done=>holder.on('exit',done));
  expect((await call(member.request,'POST',`rules/${sorter.body.id}/press`,{})).body).toEqual({outcome:'done',why:null,did:['sort','complete','complete']});

  // Reports: a board button with all four, naming no list, makes four cards at the top of Reports, in the maker's words;
  // "My cards" are those the maker was added to.
  const due=(hours:number)=>new Date(Date.now()+hours*3600_000).toISOString();
  const soon=(await call(admin.request,'POST',`lists/${ideas}/cards`,{name:'Soon'})).body.id as string;
  const late=(await call(admin.request,'POST',`lists/${review}/cards`,{name:'Late'})).body.id as string;
  for(const [id,at] of [[soon,due(24)],[late,due(-24)]] as const) expect((await call(admin.request,'PATCH',`cards/${id}`,{dates:{start:null,due:at,repeat:null,reminder:null}})).status).toBe(200);
  expect((await call(admin.request,'POST',`cards/${late}/members`,{person:people.reviewer})).status).toBe(200);
  const dues=Object.fromEntries(await Promise.all([soon,late].map(async id=>[id,(await call(admin.request,'GET',`cards/${id}`)).body.due as string])));
  const reporting=await make({name:'Reports',trigger:{kind:'button',on:'board',icon:'chart',zone:'UTC'},actions:[{do:'report',what:'snapshot',list:reports},
   {do:'report',what:'dueSoon',list:reports},{do:'report',what:'mine',list:reports},{do:'report',what:'overdue',list:reports}]});
  expect(reporting.body).toMatchObject({list:null,trigger:{kind:'button',on:'board',list:null}});
  expect((await call(member.request,'POST',`rules/${reporting.body.id}/press`,{})).body).toEqual({outcome:'done',why:null,did:['report','report','report','report']});
  const made=await listCards(admin.request,board,reports);
  const today=day(new Date());
  expect(made.map(one=>one.name)).toEqual([fill(en.reportNameOverdue,today),fill(en.reportNameMine,today),fill(en.reportNameDueSoon,today),fill(en.reportNameSnapshot,today)]);
  const described=async(id:string)=>((await call(admin.request,'GET',`cards/${id}`)).body.description as string).replace(/\]\(http[^)]*\/c\/rs-learning\/plan\/c\/([0-9a-f-]+)\)/g,'](card:$1)');
  const line=(id:string,name:string,list:string)=>`- ${fill(en.reportCardLine,`[${name}](card:${id})`,list,moment(dues[id]))}`;
  expect(await described(made[3].id)).toBe([fill(en.reportSnapshotSaid,'4','3'),'',...[['Ideas','3'],['Review','1'],['Reports','0']].map(([name,n])=>`- ${fill(en.reportListCount,name,n)}`)].join('\n'));
  expect(await described(made[2].id)).toBe([fill(en.reportDueSoonSaid,'7'),'',line(soon,'Soon','Ideas')].join('\n'));
  // The maker joined Reel by its Done button, and Late by hand.
  expect(await described(made[1].id)).toBe([fill(en.reportMineSaid,'مراجع'),'',line(late,'Late','Review'),`- ${fill(en.reportCardLineNoDue,`[Reel](card:${card})`,'Ideas')}`].join('\n'));
  expect(await described(made[0].id)).toBe([en.reportOverdueSaid,'',line(late,'Late','Review')].join('\n'));

  // A scheduled report runs on the Add-on's clock, as its maker.
  const weekly=await make({name:'Monday overdue',trigger:{kind:'schedule',every:'week',days:[1],time:'09:00',zone:'UTC'},actions:[{do:'report',what:'overdue',list:reports}]});
  expect(weekly.body).toMatchObject({list:null,trigger:{list:null}});
  query(`update plan_board.rules set next_at=now()-interval '1 second' where id='${weekly.body.id}'`);
  await expect.poll(async()=>(await logOf(admin.request,board)).find(one=>one.rule===weekly.body.id)?.outcome,{timeout:20000}).toBe('done');
  expect((await listCards(admin.request,board,reports)).map(one=>one.name).slice(0,2)).toEqual([fill(en.reportNameOverdue,today),fill(en.reportNameOverdue,today)]);
  expect((await logOf(admin.request,board)).find(one=>one.rule===weekly.body.id)).toMatchObject({card:null,did:['report'],pressedBy:null});
  // An Admin runs it now, as its schedule would; a Member may not.
  expect((await call(member.request,'POST',`rules/${weekly.body.id}/press`,{})).status).toBe(403);
  expect((await call(admin.request,'POST',`rules/${weekly.body.id}/press`,{})).body).toEqual({outcome:'done',why:null,did:['report']});
  expect((await listCards(admin.request,board,reports)).map(one=>one.name).slice(0,3)).toEqual([fill(en.reportNameOverdue,today),fill(en.reportNameOverdue,today),fill(en.reportNameOverdue,today)]);
  // Run now acts as the schedule would: "Join" puts the rule's maker on its list's cards, not the Admin who ran it.
  const joining=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Joining'})).body.id as string;
  const joined=(await call(member.request,'POST',`lists/${joining}/cards`,{name:'Brief'})).body.id as string;
  const mine=await make({name:'Monday join',trigger:{kind:'schedule',every:'week',days:[1],time:'09:00',zone:'UTC',list:joining},actions:[{do:'join'}]});
  expect(mine.body).toMatchObject({maker:{id:people.reviewer}});
  const owner=await signedIn(browser,'omar@example.com');
  try { expect((await call(owner.request,'POST',`rules/${mine.body.id}/press`,{})).body).toEqual({outcome:'done',why:null,did:['join']}); }
  finally { await owner.context.close(); }
  expect((await call(admin.request,'GET',`cards/${joined}`)).body.members.map((one:{id:string})=>one.id)).toEqual([people.reviewer]);
  // The log is read for one rule alone too: its two presses, and not the one refused while it ran.
  expect((await call(admin.request,'GET',`boards/${board}/rules/log?rule=${sorter.body.id}`)).body.map((one:Run)=>one.rule)).toEqual([sorter.body.id,sorter.body.id]);
  // A report's list moved to another board: the report is not told there, where others may read it; the run fails.
  const away=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Leaving'})).body.id as string;
  const leaving=await make({name:'Leaving report',trigger:{kind:'button',on:'board',icon:'chart',zone:'UTC'},actions:[{do:'report',what:'snapshot',list:away}]});
  expect(leaving.status).toBe(201);
  expect((await call(admin.request,'PATCH',`lists/${away}`,{board:elsewhere,position:1})).status).toBe(200);
  expect((await call(admin.request,'POST',`rules/${leaving.body.id}/press`,{})).body).toEqual({outcome:'failed',why:'listGone',did:[]});
  expect(await listCards(admin.request,elsewhere,away)).toEqual([]);
 } finally { for(const one of [admin,member,viewer]) await one.context.close(); }
});

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`an Admin makes a card button from a template and a board button with an icon; a Member presses them and reads the log, in ${language==='en'?'English':'Arabic'} (#1393)`,async({browser})=>{
  test.setTimeout(120000);
  query(`update public.people set language='${language}' where id in ('${people.reviewer}','${people.manager}')`);
  const admin=await signedIn(browser,'reviewer@example.com');
  const member=await signedIn(browser,'manager@example.com');
  try {
   const board=(await call(admin.request,'POST','boards',{name:`Buttons ${language}`,visibility:'private'})).body.id as string;
   expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
   const ideas=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   const gone=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Gone'})).body.id as string;
   const card=(await call(admin.request,'POST',`lists/${ideas}/cards`,{name:'Launch post'})).body.id as string;
   await call(admin.request,'POST',`lists/${ideas}/cards`,{name:'Another'});

   await admin.page.goto(`${frame}/b/${board}`);
   const inner=inside(admin.page);
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   await inner.locator('#automation-button').click();
   const panel=inner.getByRole('dialog',{name:t.automation});
   // A card button from the "Done" template: its name, icon and actions filled in.
   await panel.locator('[data-auv="cardBtns"]').click();
   await expect(panel.locator('.au-side [aria-current="page"]')).toHaveText(t.rulesCardButtons);
   await panel.locator('#rule-new').click();
   await expect(panel.locator('.au-head h1')).toHaveText(t.auCreateCardBtn);
   await expect(panel.locator('#button-template option').first()).toHaveText(t.buttonTemplateNone);
   await expect(panel.locator('label[for="rule-name"] span')).toHaveText(t.buttonTitle);
   await panel.locator('#button-template').selectOption('0');
   await expect(panel.locator('#rule-name')).toHaveValue(t.buttonTemplateDone);
   await expect(panel.locator('#button-icon-check')).toHaveAttribute('aria-pressed','true');
   await expect(panel.locator('#rule-action-0-on')).toHaveValue('true');
   await expect(panel.locator('#rule-action-1-on')).toHaveValue('true');
   await panel.locator('#rule-save').click();
   await expect(panel.getByText(t.ruleMadeRunning)).toBeVisible();
   // A board button, its icon picked, that moves each card of Ideas to Gone; then Gone is archived, so a press fails.
   await panel.locator('[data-auv="boardBtns"]').click();
   await panel.locator('#rule-new').click();
   await expect(panel.locator('.au-head h1')).toHaveText(t.auCreateBoardBtn);
   // Its templates are the board's two and its four reports.
   await expect(panel.locator('#button-template option')).toHaveText([t.buttonTemplateNone,t.buttonTemplateSortDue,t.buttonTemplateAllDone,t.reportSnapshot,t.reportDueSoon,t.reportMine,t.reportOverdue]);
   await panel.locator('#button-template').selectOption('4');
   await expect(panel.locator('#rule-action-0-what')).toHaveValue('mine');
   await expect(panel.locator('#rule-list')).toHaveValue('');
   await panel.locator('#rule-name').fill('Clear');
   await panel.locator('#button-icon-flag').click();
   await expect(panel.locator('#button-icon-flag')).toHaveAttribute('aria-pressed','true');
   await panel.locator('#rule-list').selectOption(ideas);
   // Its one report action becomes "move the card to the bottom of Gone".
   await panel.locator('#rule-action-0-remove').click();
   await panel.locator('#rule-add-action').click();
   await panel.locator('[data-cat="move"]').click();
   await panel.locator('#pick-action-0-list').selectOption(gone);
   await panel.locator('#pick-action-0-list').locator('xpath=ancestor::div[contains(@class,"au-sent")]').locator('.go').click();
   await expect(panel.locator('#rule-action-0-list')).toHaveValue(gone);
   await panel.locator('#rule-save').click();
   await expect(panel.getByText(t.ruleMadeRunning)).toBeVisible();
   // The list reads as the reading's side menu, each kind of button under its own view; reports are offered as templates.
   await expect(panel.locator('.au-side h3')).toHaveText([t.rulesGroupAutomations,t.rulesGroupButtons,t.rulesGroupApps,t.rulesGroupMore]);
   await expect(panel.locator('.au-side [aria-current="page"]')).toHaveText(t.rulesBoardButtons);
   // No rule of the Automations group yet: the first-time explainer says so.
   await panel.locator('[data-auv="rules"]').click();
   await expect(panel.locator('.au-explain h2')).toHaveText(t.automationRulesSaid);
   await panel.locator('[data-auv="cardBtns"]').click();
   await expect(panel.locator('[data-section="cardButtons"] .rule-says')).toHaveText(`${t.ruleCardButtonSaid}: ${t.ruleComplete}${t.ruleJoiner}${t.ruleDueComplete}`);
   await panel.locator('[data-auv="reports"]').click();
   await expect(panel.locator('.rule-templates button')).toHaveText([t.reportSnapshot,t.reportDueSoon,t.reportMine,t.reportOverdue]);
   await expect(panel.locator('.rule-templates li .note')).toHaveText([t.reportSnapshotAbout,t.reportDueSoonAbout,t.reportMineAbout,t.reportOverdueAbout]);
   // Deleting a button asks first, with the reading's warning.
   await panel.locator('[data-auv="boardBtns"]').click();
   await panel.locator('[data-section="boardButtons"] [id^="rule-delete-"]').click();
   await expect(panel.locator('[data-section="boardButtons"] [id^="rule-delete-"]')).toHaveText(t.buttonDeleteSure);
   await expect(panel.locator('[data-section="boardButtons"] [role="alert"]')).toHaveText(t.buttonDeleteSaid);
   // Read right to left in Arabic: the side menu opens at the panel's start side.
   // Measured until it holds: a redraw replaces the panel's nodes, and a box read from one that was just replaced is null.
   await expect(async()=>{
    const sideBox=await panel.locator('.au-side').boundingBox(), panelBox=await panel.boundingBox();
    expect(sideBox).not.toBeNull(); expect(panelBox).not.toBeNull();
    if(language==='ar') expect(Math.abs(sideBox!.x+sideBox!.width-panelBox!.x-panelBox!.width)).toBeLessThan(2); else expect(Math.abs(sideBox!.x-panelBox!.x)).toBeLessThan(2);
   }).toPass();
   await admin.page.screenshot({path:test.info().outputPath(`buttons-directory-${language}.png`)});
   // A delete left half-done is forgotten when the panel closes: reopened, the button deletes once more, after a press.
   await panel.locator('#automation-close').click();
   await inner.locator('#automation-button').click();
   await panel.locator('[data-auv="boardBtns"]').click();
   await expect(panel.locator('[data-section="boardButtons"] [id^="rule-delete-"]')).toHaveAttribute('aria-label',t.ruleDelete);
   expect((await call(admin.request,'PATCH',`lists/${gone}`,{archived:true})).status).toBe(200);

   // The Member opens the card: its button, pressed, marks it complete as the Admin.
   await member.page.goto(`${frame}/c/${card}`);
   const theirs=inside(member.page);
   const open=theirs.getByRole('dialog',{name:'Launch post'});
   await expect(open.locator('.card-buttons h3')).toHaveText(t.automation);
   await expect(open.locator('#card-button-add')).toHaveCount(0);
   const button=open.locator('.card-buttons').getByRole('button',{name:t.buttonTemplateDone});
   await expect(button.locator('svg[data-icon="check"]')).toHaveCount(1);
   await button.click();
   await expect(open.locator('.button-said')).toHaveText(t.buttonRan);
   await expect.poll(async()=>(await call(admin.request,'GET',`cards/${card}`)).body.complete).toBe(true);
   await member.page.screenshot({path:test.info().outputPath(`buttons-card-${language}.png`)});
   await open.getByRole('button',{name:t.closeCard}).click();
   // Nothing opens the Automation panel but a press on it: the list menu's own Automation section keeps its own state.
   await expect(theirs.locator('#automation-panel .au-panel')).toHaveCount(0);

   // The board button in the board's head cannot move cards to an archived list: it says so, and leads to the log.
   const clear=theirs.locator('.board-buttons').getByRole('button',{name:'Clear'});
   await expect(clear.locator('svg[data-icon="flag"]')).toHaveCount(1);
   await clear.click();
   const said=theirs.locator('.board-buttons .button-said');
   await expect(said).toContainText(t.buttonFailed);
   await said.getByRole('button',{name:t.buttonGoToLog}).click();
   const log=theirs.locator('#rule-activity .rule-log li p');
   await expect(log).toHaveText([fill(t.rulePressedBy,fill(t.ruleRanFailedList,'Clear',t.ruleListGone),'مدير'),
    fill(t.rulePressedBy,fill(t.ruleRanOn,t.buttonTemplateDone,'Launch post',`${t.ruleDoComplete}${t.ruleJoiner}${t.ruleDoDueComplete}`),'مدير')]);
   await expect(theirs.locator('#rule-activity .rule-severity')).toHaveText([t.ruleSeverityError,t.ruleSeverityInfo]);
   await expect(theirs.locator('#rule-activity')).toContainText(t.ruleLogNoMore);
   await member.page.screenshot({path:test.info().outputPath(`buttons-log-${language}.png`)});
   // Its warnings and errors alone, then one button's runs alone, when asked.
   await theirs.getByLabel(t.ruleLogProblems).check();
   await expect(theirs.locator('#rule-activity .rule-severity')).toHaveText([t.ruleSeverityError]);
   await theirs.getByLabel(t.ruleLogProblems).uncheck();
   await expect(log).toHaveCount(2);
   await theirs.locator('#rule-log-of').selectOption({label:'Clear'});
   await expect(log).toHaveCount(1);

   // The Admin's open card offers Add button, which opens a new card button in the Automation panel.
   await admin.page.goto(`${frame}/c/${card}`);
   await inside(admin.page).locator('#card-button-add').click();
   await expect(inside(admin.page).locator('#automation-panel .au-head h1')).toHaveText(t.auCreateCardBtn);
   // The card closed, so the editor behind it is not inert: it takes the keyboard and its fields are filled in.
   await expect(inside(admin.page).locator('.card-window')).toHaveCount(0);
   await inside(admin.page).locator('#rule-name').fill('Mine');
   await expect(inside(admin.page).locator('#rule-name')).toHaveValue('Mine');
   // Its name is what Save was waiting for: typed, it is enabled without another redraw.
   await expect(inside(admin.page).locator('#rule-save')).toBeEnabled();
  } finally {
   query(`update public.people set language='en' where id in ('${people.reviewer}','${people.manager}')`);
   for(const one of [admin,member]) await one.context.close();
  }
 });
}
