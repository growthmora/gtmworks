import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { signIn } from './sign-in';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// #2594 (spec #2350, ADR 0045 item 5): the Plan board's rules store accepts, saves and runs the trigger and action kinds
// Trello's Automation draws and the Plan board lacked. Triggers: a list made, renamed or archived; a card marked complete or
// not, given or stripped of a label, given or stripped of a member, given an attachment, a comment, a checklist, a checklist
// item, an item ticked or not, a Custom Field set or cleared. Actions: create a card, add a checklist, set or clear a Custom
// Field, and the checklist item actions. A card button's "Close the card after running". First through the gate (each new
// trigger fires once on its event, each new action does what it says, a malformed one is refused with its own error), then
// the rule editor in the browser, in English and in Arabic, light and dark.
const people={reviewer:'20000000-0000-0000-0000-000000000003',manager:'20000000-0000-0000-0000-000000000002'};
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const {en,ar}=cataloguesOf('addons/plan-board/messages');
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
type Run={rule:string,card:string|null,outcome:string,why:string|null,did:string[],severity:string};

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
const logOf=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/rules/log`)).body as Run[];
const inside=(page:Page)=>page.frameLocator('iframe');

test('through the gate, each new trigger fires once on its event, each new action does what it says, and a malformed one is refused with its own error (#2594)',async({browser})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'reviewer@example.com');
 try {
  const api=admin.request;
  const board=(await call(api,'POST','boards',{name:'New kinds',visibility:'private'})).body.id as string;
  expect((await call(api,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const [ideas,review,done]=await Promise.all(['Ideas','Review','Done'].map(async name=>(await call(api,'POST',`boards/${board}/lists`,{name})).body.id as string));
  const ready=(await call(api,'POST',`boards/${board}/labels`,{name:'Ready',colour:'green'})).body.id as string;
  const later=(await call(api,'POST',`boards/${board}/labels`,{name:'Later',colour:'red'})).body.id as string;
  expect((await call(api,'PATCH',`boards/${board}/features`,{feature:'customFields',on:true})).status).toBe(200);
  const platform=(await call(api,'POST',`boards/${board}/fields`,{name:'Platform',kind:'text'})).body.fields.find((one:{name:string})=>one.name==='Platform').id as string;
  const stage=(await call(api,'POST',`boards/${board}/fields`,{name:'Stage',kind:'dropdown',options:[{name:'Draft'},{name:'Live'}]})).body.fields.find((one:{name:string})=>one.name==='Stage');
  const live=stage.options.find((one:{name:string})=>one.name==='Live').id as string;
  const make=(body:unknown)=>call(api,'POST',`boards/${board}/rules`,body);

  // What is refused, each with its own word: an event nobody hears, a list's rule that does anything but create cards, a
  // card made with no name, a checklist with no title, a Custom Field of another board or a value its kind refuses, an item
  // added to no checklist, a close option on a board button, and a rule about a Custom Field on a board that has them off.
  const elsewhere=(await call(api,'POST','boards',{name:'Elsewhere'})).body.id as string;
  const otherLabel=(await call(api,'POST',`boards/${elsewhere}/labels`,{name:'Theirs',colour:'blue'})).body.id as string;
  const refused=async(trigger:unknown,actions:unknown,error:string,status=400,on=make)=>expect(await on({name:'X',trigger,actions}),JSON.stringify([trigger,actions])).toEqual({status,body:{error}});
  const heard={kind:'card',event:'commentPosted',list:null};
  await refused({kind:'card',event:'cardExploded'},[{do:'complete',on:true}],'triggerInvalid');
  await refused({kind:'list',event:'moved'},[{do:'createCard',name:'Hi',list:done}],'triggerInvalid');
  await refused({kind:'card',event:'labelAdded',label:otherLabel},[{do:'complete',on:true}],'labelInvalid');
  await refused({kind:'list',event:'created'},[{do:'complete',on:true}],'listRuleActions');
  await refused({kind:'list',event:'archived'},[{do:'createCard',name:'Hi'}],'listInvalid');
  await refused(heard,[{do:'createCard',name:'  '}],'nameMissing');
  await refused(heard,[{do:'createCard',name:'Hi',list:(await call(api,'POST',`boards/${elsewhere}/lists`,{name:'There'})).body.id}],'listInvalid');
  await refused(heard,[{do:'addChecklist'}],'titleInvalid');
  await refused(heard,[{do:'setField',field:'00000000-0000-4000-8000-000000000000',value:'x'}],'fieldInvalid');
  await refused(heard,[{do:'setField',field:platform,value:5}],'valueInvalid');
  await refused(heard,[{do:'setField',field:stage.id,value:'Live'}],'valueInvalid');
  await refused(heard,[{do:'clearField'}],'fieldInvalid');
  await refused(heard,[{do:'item',op:'add',item:'Proof'}],'titleInvalid');
  await refused(heard,[{do:'item',op:'sing',item:'Proof'}],'actionInvalid');
  await refused(heard,[{do:'item',op:'assign',item:'Proof',person:'00000000-0000-4000-8000-000000000000'}],'personInvalid');
  await refused({kind:'button',on:'board',icon:'bolt',zone:'UTC',list:done,close:true},[{do:'complete',on:true}],'closeInvalid');
  await refused({kind:'button',on:'card',icon:'bolt',zone:'UTC',close:'yes'},[{do:'complete',on:true}],'closeInvalid');
  const off=(body:unknown)=>call(api,'POST',`boards/${elsewhere}/rules`,body);
  await refused({kind:'card',event:'fieldSet',field:platform},[{do:'complete',on:true}],'featureOff',403,off);
  await refused({kind:'card',event:'commentPosted'},[{do:'clearField',field:platform}],'featureOff',403,off);

  // A rule for each new trigger, each making one comment or one card to show it ran: a card event's comments are the rule's
  // own, so no rule hears another's. A label or member filter that names another one hears nothing.
  const events:Array<[string,Record<string,unknown>]>=[['completed',{}],['incompleted',{}],['labelAdded',{label:ready}],['labelRemoved',{}],['memberJoined',{person:people.manager}],['memberLeft',{}],
   ['attachmentAdded',{}],['commentPosted',{}],['checklistAdded',{}],['itemAdded',{}],['itemChecked',{}],['itemUnchecked',{}],['fieldSet',{field:platform}],['fieldCleared',{}]];
  const rules:Record<string,string>={};
  for(const [event,extra] of events) {
   const made=await make({name:`Heard ${event}`,trigger:{kind:'card',event,list:null,...extra},actions:[{do:'comment',text:`heard ${event}`}]});
   expect(made.status,event).toBe(201);
   expect(made.body.trigger,event).toMatchObject({kind:'card',event});
   rules[event]=made.body.id;
  }
  const quiet=(await make({name:'Quiet',trigger:{kind:'card',event:'labelAdded',list:null,label:later},actions:[{do:'comment',text:'never'}]})).body.id as string;
  const onlyMe=(await make({name:'Only mine',trigger:{kind:'card',event:'commentPosted',list:review,by:'me'},actions:[{do:'comment',text:'never either'}]})).body.id as string;
  for(const event of ['created','renamed','archived']) {
   const made=await make({name:`List ${event}`,trigger:{kind:'list',event},actions:[{do:'createCard',name:`List ${event}`,...event==='archived'?{list:done}:{},at:'top'}]});
   expect(made.status,event).toBe(201);
   expect(made.body).toMatchObject({trigger:{kind:'list',event,by:'anyone'},list:null});
   rules[`list-${event}`]=made.body.id;
  }

  // Each event, as a person makes it.
  const card=(await call(api,'POST',`lists/${ideas}/cards`,{name:'Reel',due:'2027-01-15T09:00:00.000Z'})).body.id as string;
  const step=async(method:string,path:string,body?:unknown)=>expect((await call(api,method,path,body)).status,path).toBeLessThan(300);
  await step('PATCH',`cards/${card}`,{complete:true,due:'2027-01-15T09:00:00.000Z'});
  await step('PATCH',`cards/${card}`,{complete:false,due:'2027-01-15T09:00:00.000Z'});
  await step('POST',`cards/${card}/labels`,{label:ready});
  await step('DELETE',`cards/${card}/labels/${ready}`);
  await step('POST',`cards/${card}/members`,{person:people.manager});
  await step('DELETE',`cards/${card}/members/${people.manager}`);
  await step('POST',`cards/${card}/attachments`,{url:'https://example.com/brief',name:'The brief'});
  await step('POST',`cards/${card}/comments`,{body:'Looks good'});
  const checklist=(await call(api,'POST',`cards/${card}/checklists`,{name:'Steps'})).body.made.id as string;
  const item=(await call(api,'POST',`checklists/${checklist}/items`,{name:'Script'})).body.made.id as string;
  await step('PATCH',`items/${item}`,{checked:true});
  await step('PATCH',`items/${item}`,{checked:false});
  await step('PUT',`cards/${card}/fields/${platform}`,{value:'Instagram'});
  await step('PUT',`cards/${card}/fields/${platform}`,{value:null});
  const runsOf=async(rule:string)=>(await logOf(api,board)).filter(run=>run.rule===rule);
  // A list's rule makes its card on the list it heard, which must still be open: one change at a time.
  const fresh=(await call(api,'POST',`boards/${board}/lists`,{name:'Fresh'})).body.id as string;
  await expect.poll(async()=>(await runsOf(rules['list-created'])).length,{timeout:60000}).toBe(1);
  await step('PATCH',`lists/${fresh}`,{name:'Fresher'});
  await expect.poll(async()=>(await runsOf(rules['list-renamed'])).length,{timeout:60000}).toBe(1);
  await step('PATCH',`lists/${fresh}`,{archived:true});

  for(const [event,rule] of Object.entries(rules)) await expect.poll(async()=>(await runsOf(rule)).length,{message:event,timeout:60000}).toBeGreaterThanOrEqual(1);
  // Once: the Add-on reads a board's activity in order, keeping a place in it for each rule (store/rule-runs.mjs, `seen`),
  // which it moves past each entry of the kinds the rule hears once that entry has had its turn. When every rule's place,
  // the quiet ones' too, is past the last entry it hears up to a comment made after every event above (#2670), each event
  // has had its turn with every rule, so none can be heard again: no event was heard twice, nor by a rule it is not for.
  // A signal with its own bound, not a fixed wait, and it covers every rule, not only the one that hears the comment.
  const marker=(await call(api,'POST',`lists/${ideas}/cards`,{name:'Marker'})).body.id as string;
  await step('POST',`cards/${marker}/comments`,{body:'The last one'});
  const bound=Number((await laneRowsAsync(`select max(id) as id from plan_board.activity where board_id='${board}' and card_id='${marker}'`))[0].id);
  // The kinds each rule hears, from the Add-on's own module, read as an ES module (as plan-board-erase.spec.ts reads its
  // store): a static import would compile it and refused.mjs as the test's own, which another spec's import of the store
  // in the same worker then cannot link.
  const {heardKinds}=await import(pathToFileURL(resolve('addons/plan-board/rules.mjs')).href) as typeof import('../addons/plan-board/rules.mjs');
  const behind=async()=>{
   const rules=await laneRowsAsync<{id:string,trigger:unknown}>(`select id,trigger from plan_board.rules where board_id='${board}'`);
   const waiting:string[]=[];
   for(const rule of rules) {
    const kinds=heardKinds(rule.trigger as Parameters<typeof heardKinds>[0]).map(kind=>`'${kind}'`).join(',');
    if(!kinds) continue;
    const [{last,seen}]=(await laneRowsAsync(`select coalesce((select max(a.id) from plan_board.activity a where a.board_id='${board}' and a.kind in (${kinds}) and a.id<=${bound}),0) as last,
     (select seen from plan_board.rules where id='${rule.id}') as seen`));
    if(Number(seen)<Number(last)) waiting.push(rule.id);
   }
   return waiting;
  };
  await expect.poll(behind,{message:'every rule has read the board past the marker',timeout:60000}).toEqual([]);
  expect((await runsOf(rules.commentPosted)).filter(run=>run.card===marker).length).toBe(1);
  for(const [event,rule] of Object.entries(rules)) {
   const runs=(await runsOf(rule)).filter(run=>run.card!==marker);
   expect(runs.map(run=>[run.outcome,run.why]),event).toEqual([['done',null]]);
   expect(runs[0].card,event).toBe(event.startsWith('list-')?null:card);
  }
  expect([await runsOf(quiet),await runsOf(onlyMe)]).toEqual([[],[]]);
  // The comments the rules made are theirs, one for each event of the card; the lists' rules each made their card.
  const said=(await laneRowsAsync(`select body from plan_board.comments where card_id='${card}' order by id`)).map(row=>row.body);
  expect(said.filter(text=>String(text).startsWith('heard ')).sort()).toEqual(events.map(([event])=>`heard ${event}`).sort());
  expect((await laneRowsAsync(`select name,list_id from plan_board.cards where board_id='${board}' and name like 'List %' order by name`))).toEqual([
   {name:'List archived',list_id:done},{name:'List created',list_id:expect.any(String)},{name:'List renamed',list_id:expect.any(String)}]);
  // A list's rule made its card in the list it heard: List created's in each list made after it, so one in each of the four.
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.cards where board_id='${board}' and name='List created'`))[0].n).toBe(1);

  // Each new action, by one rule that runs on a card moved into Review: a card in its own list, a checklist with items (one
  // ticked, one given to the Manager with a due date), a text and a dropdown Custom Field set; and by a second that
  // unticks, removes and clears. Each is the very write a person's is, so each is an activity entry of the rule.
  const spawn=await make({name:'Spawn',trigger:{kind:'card',event:'moved',list:review},actions:[
   {do:'createCard',name:'Spawned',at:'top'},{do:'addChecklist',title:'Launch steps'},{do:'item',op:'add',item:'Draft',checklist:'Launch steps'},{do:'item',op:'add',item:'Proof',checklist:'Launch steps'},
   {do:'item',op:'check',item:'Draft'},{do:'item',op:'assign',item:'Proof',person:people.manager},{do:'item',op:'due',item:'Proof',on:'later',amount:2,unit:'days',zone:'UTC'},
   {do:'setField',field:platform,value:'Instagram'},{do:'setField',field:stage.id,value:live},{do:'item',op:'check',item:'Missing'}]});
  expect(spawn.status).toBe(201);
  const tidy=await make({name:'Tidy',trigger:{kind:'card',event:'moved',list:done},actions:[{do:'item',op:'uncheck',item:'Draft',checklist:'Launch steps'},{do:'item',op:'remove',item:'Proof'},{do:'clearField',field:platform}]});
  expect(tidy.status).toBe(201);
  const work=(await call(api,'POST',`lists/${ideas}/cards`,{name:'Work'})).body.id as string;
  await step('PATCH',`cards/${work}`,{list:review,position:1000});
  await expect.poll(async()=>(await runsOf(spawn.body.id)).length,{timeout:60000}).toBe(1);
  const [ran]=await runsOf(spawn.body.id);
  expect(ran).toMatchObject({outcome:'done',why:null,card:work,severity:'warning',did:['createCard','addChecklist','item','item','item','item','item','setField','setField','removeNothing']});
  const items=async ()=>(await laneRowsAsync(`select i.name,i.checked,i.person_id,i.due_at is not null as due,k.name as checklist from plan_board.checklist_items i join plan_board.checklists k on k.id=i.checklist_id
   where k.card_id='${work}' order by i.position`));
  expect(await items()).toEqual([{name:'Draft',checked:true,person_id:null,due:false,checklist:'Launch steps'},{name:'Proof',checked:false,person_id:people.manager,due:true,checklist:'Launch steps'}]);
  expect((await laneRowsAsync(`select f.name,v.text_value,v.option_id from plan_board.card_field_values v join plan_board.custom_fields f on f.id=v.field_id where v.card_id='${work}' order by f.name`)))
   .toEqual([{name:'Platform',text_value:'Instagram',option_id:null},{name:'Stage',text_value:null,option_id:live}]);
  expect((await laneRowsAsync(`select list_id,created_by is not null as made from plan_board.cards where board_id='${board}' and name='Spawned'`))).toEqual([{list_id:review,made:true}]);
  const kinds=(await laneRowsAsync(`select kind from plan_board.activity where board_id='${board}' and rule_id='${spawn.body.id}' order by id`)).map(row=>row.kind);
  expect(kinds).toEqual(['card.created','checklist.added','item.added','item.added','item.checked','item.member_changed','item.due_changed','card.field_set','card.field_set']);
  await step('PATCH',`cards/${work}`,{list:done,position:1000});
  await expect.poll(async()=>(await runsOf(tidy.body.id)).length,{timeout:60000}).toBe(1);
  expect((await runsOf(tidy.body.id))[0]).toMatchObject({outcome:'done',did:['item','item','clearField']});
  expect(await items()).toEqual([{name:'Draft',checked:false,person_id:null,due:false,checklist:'Launch steps'}]);
  expect((await laneRowsAsync(`select f.name from plan_board.card_field_values v join plan_board.custom_fields f on f.id=v.field_id where v.card_id='${work}'`))).toEqual([{name:'Stage'}]);

  // A scheduled rule or a board button makes a card once for its run, not once for each card of its list.
  const weekly=(await make({name:'Weekly',trigger:{kind:'button',on:'board',icon:'bolt',zone:'UTC',list:review},actions:[{do:'createCard',name:'Weekly review'}]})).body.id as string;
  await step('POST',`lists/${review}/cards`,{name:'Second in Review'});
  const pressed=await call(api,'POST',`rules/${weekly}/press`,{});
  expect(pressed.body).toMatchObject({outcome:'done',did:['createCard']});
  expect(pressed.body).not.toHaveProperty('close');
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.cards where board_id='${board}' and name='Weekly review' and list_id='${review}'`))[0].n).toBe(1);

  // A card button's "Close the card after running": it says so when its actions are done, and not when they failed or it has not the option.
  const closing=(await make({name:'Done and close',trigger:{kind:'button',on:'card',icon:'check',zone:'UTC',close:true},actions:[{do:'complete',on:false}]})).body;
  const keeping=(await make({name:'Done, stay',trigger:{kind:'button',on:'card',icon:'check',zone:'UTC'},actions:[{do:'complete',on:false}]})).body;
  expect(closing.trigger).toMatchObject({close:true});
  expect(keeping.trigger).not.toHaveProperty('close');
  const keptRead=((await call(api,'GET',`boards/${board}/rules`)).body.rules as Array<{id:string,trigger:{close?:boolean}}>).find(one=>one.id===closing.id);
  expect(keptRead?.trigger.close).toBe(true);
  expect((await call(api,'POST',`rules/${closing.id}/press`,{card})).body).toMatchObject({outcome:'done',close:true});
  expect((await call(api,'POST',`rules/${keeping.id}/press`,{card})).body).not.toHaveProperty('close');
  const failing=(await make({name:'Set and close',trigger:{kind:'button',on:'card',icon:'check',zone:'UTC',close:true},actions:[{do:'setField',field:platform,value:'TikTok'}]})).body;
  expect((await call(api,'PATCH',`boards/${board}/features`,{feature:'customFields',on:false})).status).toBe(200);
  const failed=(await call(api,'POST',`rules/${failing.id}/press`,{card})).body;
  expect(failed).toMatchObject({outcome:'failed',why:'featureOff'});
  expect(failed).not.toHaveProperty('close');
 } finally { await admin.context.close(); }
});

for(const [language,t] of [['en',en],['ar',ar]] as const) for(const scheme of ['light','dark'] as const) {
 test(`the rule editor offers each new trigger and action, Custom Fields only while they are on, and a card button's close option closes its card, in ${language==='en'?'English':'Arabic'}, ${scheme} (#2594)`,async({browser})=>{
  test.setTimeout(120000);
  await query(`update public.people set language='${language}' where id='${people.reviewer}'`);
  const admin=await signedIn(browser,'reviewer@example.com',scheme);
  admin.page.setDefaultTimeout(10000);
  try {
   const api=admin.request;
   const board=(await call(api,'POST','boards',{name:`Editor ${language} ${scheme}`,visibility:'private'})).body.id as string;
   const ideas=(await call(api,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   await call(api,'POST',`boards/${board}/lists`,{name:'Review'});
   await call(api,'POST',`boards/${board}/labels`,{name:'Ready',colour:'green'});
   const card=(await call(api,'POST',`lists/${ideas}/cards`,{name:'Launch post'})).body.id as string;
   await admin.page.goto(`${frame}/b/${board}`);
   const inner=inside(admin.page);
   await inner.locator('#automation-button').click();
   const panel=inner.getByRole('dialog',{name:t.automation});
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');

   // A card event beyond the three that bring a card to a list names its own sentence, and one label it hears or any.
   await panel.locator('#rule-new').click();
   await panel.locator('#pick-trigger-event').selectOption('labelAdded');
   await expect(panel.locator('#pick-trigger-label')).toBeVisible();
   await expect(panel.locator('#pick-trigger-event option')).toHaveCount(15);
   await panel.locator('#pick-trigger-label').selectOption({label:'Ready'});
   await panel.locator('.au-trigger .au-sent .go').last().click();
   await expect(panel.locator('#rule-label option:checked')).toHaveText('Ready');
   await admin.page.screenshot({path:test.info().outputPath(`kinds-trigger-${language}-${scheme}.png`)});
   // The actions: a card made, a checklist and its items are offered; Custom Fields are not while the board has them off.
   await panel.locator('#rule-add-action').click();
   await expect(panel.locator('[data-cat="checklists"]')).toBeVisible();
   await expect(panel.locator('[data-cat="fields"]')).toHaveCount(0);
   await panel.locator('[data-cat="addremove"]').click();
   const create=panel.locator('#pick-action-5-name').locator('xpath=ancestor::div[contains(@class,"au-sent")]');
   await expect(create).toBeVisible();
   await create.locator('#pick-action-5-name').fill('Follow up');
   await create.locator('.go').click();
   await panel.locator('#rule-add-action').click();
   await panel.locator('[data-cat="checklists"]').click();
   await expect(panel.locator('.rule-action.au-sent')).toHaveCount(8);
   const add=panel.locator('#pick-action-3-item').locator('xpath=ancestor::div[contains(@class,"au-sent")]');
   await add.locator('#pick-action-3-item').fill('Draft');
   await add.locator('#pick-action-3-checklist').fill('Steps');
   await add.locator('.go').click();
   await panel.locator('#rule-save').click();
   await expect(panel.getByText(t.ruleMadeRunning)).toBeVisible();
   await expect(panel.locator('.rule .rule-says')).toHaveText(`${fill(t.ruleEventOfLabel,fill(t.ruleWhenCardEvent,t.ruleEv_labelAdded),'Ready')}: ${fill(t.ruleCreateCardBottom,'Follow up',fill(t.ruleItsList))}${t.ruleJoiner}${fill(t.ruleItemAdd,'Draft','Steps')}`);
   await admin.page.screenshot({path:test.info().outputPath(`kinds-rule-${language}-${scheme}.png`)});

   // A list's own rule: its sentence, and an editor that offers it a card to make.
   await panel.locator('#rule-new').click();
   // A card rule's Add / Remove picks stay with the card rule: a list's trigger chosen after them still offers its card to make.
   await panel.locator('.au-trigger .au-sent .go').last().click();
   await panel.locator('#rule-add-action').click();
   await panel.locator('[data-cat="addremove"]').click();
   await expect(panel.locator('#pick-action-0-label')).toBeVisible();
   await panel.locator('#rule-remove-trigger').click();
   await panel.locator('[data-cat="list"]').click();
   await panel.locator('#pick-trigger-event').selectOption('renamed');
   await panel.locator('.au-trigger .au-sent .go').last().click();
   await panel.locator('#rule-add-action').click();
   await panel.locator('[data-cat="addremove"]').click();
   const made=panel.locator('#pick-action-0-name').locator('xpath=ancestor::div[contains(@class,"au-sent")]');
   await made.locator('#pick-action-0-name').fill('Hello');
   await made.locator('.go').click();
   await panel.locator('#rule-save').click();
   await expect(panel.locator('.rule .rule-says').last()).toHaveText(`${fill(t.ruleWhenListEvent,t.ruleListEv_renamed)}: ${fill(t.ruleCreateCardBottom,'Hello',fill(t.ruleItsList))}`);

   // Custom Fields on: their actions and events are offered, and a value is what its field takes.
   await call(api,'PATCH',`boards/${board}/features`,{feature:'customFields',on:true});
   await call(api,'POST',`boards/${board}/fields`,{name:'Platform',kind:'text'});
   await admin.page.reload();
   await inner.locator('#automation-button').click();
   await panel.locator('#rule-new').click();
   await expect(panel.locator('#pick-trigger-event option')).toHaveCount(17);
   await panel.locator('.au-trigger .au-sent .go').last().click();
   await panel.locator('#rule-add-action').click();
   await panel.locator('[data-cat="fields"]').click();
   const set=panel.locator('#pick-action-0-value').locator('xpath=ancestor::div[contains(@class,"au-sent")]');
   await set.locator('#pick-action-0-value').fill('Instagram');
   await set.locator('.go').click();
   await expect(panel.locator('#rule-action-0-field option:checked')).toHaveText('Platform');
   await panel.locator('#rule-save').click();
   await expect(panel.locator('.rule .rule-says').last()).toContainText(fill(t.ruleSetField,'Platform','Instagram'));
   await call(api,'PATCH',`boards/${board}/features`,{feature:'customFields',on:false});
   await panel.locator('#automation-close').click();

   // A card button, with "Close the card after running" ticked: pressed on the open card, it runs and the card closes.
   await admin.page.goto(`${frame}/b/${board}`);
   await inner.locator(`.card[data-card="${card}"]`).click();
   const open=inner.getByRole('dialog',{name:'Launch post'});
   await open.locator('#card-button-add').click();
   await panel.locator('#rule-name').fill('Done and close');
   await expect(panel.locator('#button-close')).not.toBeChecked();
   await panel.locator('#button-close').check();
   await expect(panel.getByText(t.buttonClose)).toBeVisible();
   await admin.page.screenshot({path:test.info().outputPath(`kinds-button-${language}-${scheme}.png`)});
   await panel.locator('#rule-save').click();
   await expect(panel.getByText(t.ruleMadeRunning)).toBeVisible();
   await panel.locator('#automation-close').click();
   await inner.locator(`.card[data-card="${card}"]`).click();
   await inner.getByRole('button',{name:'Done and close'}).click();
   await expect(open).toHaveCount(0);
   expect((await laneRowsAsync(`select complete from plan_board.cards where id='${card}'`))).toEqual([{complete:true}]);

   // #2670: the press's answer held until the person has closed the card and opened it again: that opening is not the
   // press's to close. Then held while they type the card's title: the card stays open with what they typed, and closes
   // once they have saved it.
   let release=()=>{};
   const held=new Promise<void>(heard=>{
    void admin.page.route('**/api/rules/*/press',async route=>{ await new Promise<void>(go=>{ release=go; heard(); }); await route.continue(); });
   });
   expect((await call(api,'PATCH',`cards/${card}`,{complete:false})).status).toBe(200);
   await inner.locator(`.card[data-card="${card}"]`).click();
   // The first press's "Success!" gone, so the one waited on below is this press's.
   await expect(open.locator('.button-said')).toHaveCount(0);
   await open.getByRole('button',{name:'Done and close'}).click();
   await held;
   await open.getByRole('button',{name:t.closeCard}).click();
   await expect(open).toHaveCount(0);
   await inner.locator(`.card[data-card="${card}"]`).click();
   await expect(open).toBeVisible();
   release();
   await expect(open.locator('.button-said')).toHaveText(t.buttonRan);
   await expect(open).toBeVisible();
   expect((await laneRowsAsync(`select complete from plan_board.cards where id='${card}'`))).toEqual([{complete:true}]);
   expect((await call(api,'PATCH',`cards/${card}`,{complete:false})).status).toBe(200);
   await expect(open.locator('.button-said')).toHaveCount(0);
   // The second hold is in place before the press, so the press cannot slip past it.
   let heardTyping=()=>{};
   const typing=new Promise<void>(heard=>{ heardTyping=heard; });
   await admin.page.unroute('**/api/rules/*/press');
   await admin.page.route('**/api/rules/*/press',async route=>{ await new Promise<void>(go=>{ release=go; heardTyping(); }); await route.continue(); });
   // The open card by its id: its name, and so the dialog's, changes as the title is typed.
   const opened=inner.locator(`[data-open-card="${card}"]`);
   await opened.getByRole('button',{name:'Done and close'}).click();
   await typing;
   await opened.locator('#card-title').fill('Launch post, renamed');
   release();
   await expect(opened.locator('.button-said')).toHaveText(t.buttonRan);
   await expect(opened.locator('#card-title')).toHaveValue('Launch post, renamed');
   await expect(opened).toBeVisible();
   await opened.locator('#card-title').press('Enter');
   await expect(opened).toHaveCount(0);
   await expect(inner.locator(`.card[data-card="${card}"] .card-name`)).toHaveText('Launch post, renamed');
   await expect.poll(async ()=>(await laneRowsAsync(`select name,complete from plan_board.cards where id='${card}'`))).toEqual([{name:'Launch post, renamed',complete:true}]);
   await admin.page.unroute('**/api/rules/*/press');
  } finally {
   await query(`update public.people set language='en' where id='${people.reviewer}'`);
   await admin.context.close();
  }
 });
}
