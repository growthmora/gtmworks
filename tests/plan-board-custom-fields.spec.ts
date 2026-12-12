import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

// #1386: board features and Custom Fields. A board's Admin turns each feature (Custom Fields, Voting, Card aging,
// Calendar sync, Map) on or off in the board features panel, and one that is off is offered nowhere on the board. With
// Custom Fields on, the board's Members make fields of five kinds, rename, order and delete them, give a dropdown its
// options with colours and choose which show on card fronts; a card's value of each is set, changed and cleared, each an
// activity entry. Through gtmworks's gate, in English and in Arabic right to left.
const people={ reviewer:'20000000-0000-0000-0000-000000000003', manager:'20000000-0000-0000-0000-000000000002', viewer:'20000000-0000-0000-0000-000000000004' };
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const catalogues=cataloguesOf('addons/plan-board/messages');
const en=catalogues.en;
const ar=catalogues.ar;
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qAtc',sql],{encoding:'utf8'});
const fill=(said:string,...values:Array<string|number>)=>said.replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
type Field={id:string,name:string,kind:string,position:number,onFront:boolean,options:{id:string,name:string,colour:string|null,position:number}[]};
type Entry={kind:string,person:{id:string},before:Record<string,unknown>|null,after:Record<string,unknown>|null};

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string) {
 const context=await browser.newContext({viewport:{width:1400,height:900}});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page,request:page.request};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 // A route that is not the Add-on's answers in plain words, not JSON.
 return {status:answer.status(),body:text&&answer.headers()['content-type']?.includes('json')?JSON.parse(text):text||null};
}

test('through the gate, a board\'s Admin turns its features on and off, and one that is off takes no write of its own (#1386)',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Features',visibility:'private'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Reel'})).body.id as string;
  // A board keeps what it had: Voting and Calendar sync on, the rest off.
  expect((await call(admin.request,'GET',`boards/${board}`)).body.features).toEqual({customFields:false,voting:true,cardAging:false,calendarSync:true,map:false,listLimits:false});

  // Only its Admins turn them, and only these five: nothing else is installed on a board.
  expect(await call(member.request,'PATCH',`boards/${board}/features`,{feature:'customFields',on:true})).toEqual({status:403,body:{error:'adminOnly'}});
  expect(await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'someone-elses',on:true})).toEqual({status:400,body:{error:'featureInvalid'}});
  expect(await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'voting',on:'yes'})).toEqual({status:400,body:{error:'featureInvalid'}});
  for(const path of [`boards/${board}/powerups`,`boards/${board}/plugins`,'powerups']) expect((await call(admin.request,'POST',path,{url:'https://example.com/x.js'})).status,path).toBe(404);

  // Off, each feature's writes are refused.
  expect(await call(admin.request,'POST',`boards/${board}/fields`,{name:'Platform',kind:'text'})).toEqual({status:403,body:{error:'featureOff'}});
  expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'voting',on:false})).status).toBe(200);
  expect(await call(admin.request,'PUT',`cards/${card}/vote`)).toEqual({status:403,body:{error:'votingOff'}});
  const link=(await call(admin.request,'POST',`boards/${board}/calendar`)).body.link as string;
  expect(link).toBeTruthy();
  expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'calendarSync',on:false})).status).toBe(200);
  expect(await call(admin.request,'GET',`boards/${board}/calendar`)).toEqual({status:403,body:{error:'featureOff'}});
  expect(await call(admin.request,'POST',`boards/${board}/calendar`)).toEqual({status:403,body:{error:'featureOff'}});
  // Card aging is its setting's style: on, it fades; off, it is off.
  expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'cardAging',on:true})).body).toEqual({id:board,feature:'cardAging',on:true,cardAging:'fade'});
  expect((await call(admin.request,'GET',`boards/${board}`)).body.settings.cardAging).toBe('fade');
  expect((await call(admin.request,'PATCH',`boards/${board}`,{cardAging:'wear'})).status).toBe(200);
  expect((await call(admin.request,'GET',`boards/${board}`)).body.features.cardAging).toBe(true);
  // The same state again writes nothing.
  expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'map',on:false})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'customFields',on:true})).status).toBe(200);
  expect((await call(admin.request,'GET',`boards/${board}`)).body.features).toEqual({customFields:true,voting:false,cardAging:true,calendarSync:false,map:false,listLimits:false});
  const entries=((await call(admin.request,'GET',`boards/${board}/activity`)).body as Entry[]).filter(entry=>entry.kind==='board.feature');
  expect(entries.map(entry=>[entry.after?.feature,entry.after?.on,entry.person.id])).toEqual([['customFields',true,people.reviewer],['cardAging',true,people.reviewer],['calendarSync',false,people.reviewer],['voting',false,people.reviewer]]);

  // On again, what they held is there again: the calendar link answers as before.
  expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'calendarSync',on:true})).status).toBe(200);
  expect((await call(admin.request,'GET',`boards/${board}/calendar`)).body).toEqual({link});
 } finally { for(const one of [admin,member]) await one.context.close(); }
});

test('through the gate, Custom Fields of five kinds are made, ordered and deleted, and a card\'s value of each is set, changed and cleared as activity (#1386)',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Fields',visibility:'company'})).body.id as string;
  expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'customFields',on:true})).status).toBe(200);
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Reel'})).body.id as string;
  const make=async(body:unknown)=>call(admin.request,'POST',`boards/${board}/fields`,body);
  const text=(await make({name:'  Hook   line ',kind:'text'})).body.id as string;
  const number=(await make({name:'Budget',kind:'number'})).body.id as string;
  const date=(await make({name:'Publish',kind:'date'})).body.id as string;
  const checkbox=(await make({name:'Approved',kind:'checkbox',onFront:true})).body.id as string;
  const made=await make({name:'Platform',kind:'dropdown',options:[{name:'Instagram',colour:'pink'},{name:'TikTok',colour:null}]});
  expect(made.status).toBe(201);
  const dropdown=made.body.id as string;
  let fields=made.body.fields as Field[];
  expect(fields.map(field=>[field.name,field.kind,field.onFront])).toEqual([['Hook line','text',false],['Budget','number',false],['Publish','date',false],['Approved','checkbox',true],['Platform','dropdown',false]]);
  const [instagram,tiktok]=fields[4].options;
  expect([instagram.name,instagram.colour,tiktok.colour]).toEqual(['Instagram','pink',null]);
  // Refused: a kind of its own, options on a text field, a colour that is none of the ten plain hues, no name, and a name
  // the board has, in any case, with the same kind.
  expect(await make({name:'X',kind:'formula'})).toEqual({status:400,body:{error:'kindInvalid'}});
  expect(await make({name:'X',kind:'text',options:[{name:'A'}]})).toEqual({status:400,body:{error:'optionsInvalid'}});
  expect(await make({name:'X',kind:'dropdown',options:[{name:'A',colour:'#ff0000'}]})).toEqual({status:400,body:{error:'colourInvalid'}});
  expect(await make({name:'X',kind:'dropdown',options:[{name:'A',colour:'pink_bold'}]})).toEqual({status:400,body:{error:'colourInvalid'}});
  expect(await make({name:'  ',kind:'text'})).toEqual({status:400,body:{error:'nameMissing'}});
  expect(await make({name:'budget',kind:'number'})).toEqual({status:400,body:{error:'fieldExists'}});
  // A Company Viewer reads them and changes none.
  expect((await call(viewer.request,'GET',`boards/${board}`)).body.fields).toHaveLength(5);
  expect((await call(viewer.request,'PUT',`cards/${card}/fields/${text}`,{value:'Hi'})).status).toBe(403);

  // Renamed, shown on fronts, ordered: Budget first.
  expect((await call(admin.request,'PATCH',`fields/${text}`,{name:'Hook'})).status).toBe(200);
  expect(await call(admin.request,'PATCH',`fields/${text}`,{name:'Hook',onFront:true})).toEqual({status:400,body:{error:'oneChange'}});
  expect((await call(admin.request,'PATCH',`fields/${dropdown}`,{onFront:true})).status).toBe(200);
  fields=(await call(admin.request,'PATCH',`fields/${number}`,{position:fields[0].position/2})).body.fields;
  expect(fields.map(field=>field.name)).toEqual(['Budget','Hook','Publish','Approved','Platform']);
  // Options: one added, recoloured, moved first, and one deleted.
  const youtube=(await call(admin.request,'POST',`fields/${dropdown}/options`,{name:'YouTube',colour:'red'})).body.id as string;
  expect(await call(admin.request,'POST',`fields/${text}/options`,{name:'A'})).toEqual({status:400,body:{error:'notDropdown'}});
  expect((await call(admin.request,'PATCH',`options/${tiktok.id}`,{colour:'black'})).status).toBe(200);
  fields=(await call(admin.request,'PATCH',`options/${youtube}`,{position:instagram.position/2})).body.fields;
  expect(fields[4].options.map(option=>[option.name,option.colour])).toEqual([['YouTube','red'],['Instagram','pink'],['TikTok','black']]);

  // A card's values: each kind set, then changed, then cleared, each an entry of the card's activity.
  const put=(field:string,value:unknown)=>call(admin.request,'PUT',`cards/${card}/fields/${field}`,{value});
  expect((await put(text,'  A   hook ')).body.fields).toEqual({[text]:'A hook'});
  await put(number,1500.5);
  await put(date,'2026-12-20T10:00:00+02:00');
  await put(checkbox,true);
  expect((await put(dropdown,instagram.id)).body.fields).toEqual({[text]:'A hook',[number]:'1500.5',[date]:'2026-12-20T08:00:00.000Z',[checkbox]:true,[dropdown]:instagram.id});
  expect(await put(number,'twelve')).toEqual({status:400,body:{error:'valueInvalid'}});
  expect(await put(number,1e15)).toEqual({status:400,body:{error:'valueInvalid'}});
  expect(await put(dropdown,'00000000-0000-0000-0000-000000000000')).toEqual({status:400,body:{error:'valueInvalid'}});
  expect(await put(checkbox,'yes')).toEqual({status:400,body:{error:'valueInvalid'}});
  expect(await put(text,'x'.repeat(1001))).toEqual({status:400,body:{error:'valueTooLong'}});
  await put(dropdown,tiktok.id);
  await put(dropdown,tiktok.id);
  await put(dropdown,null);
  await put(checkbox,false);
  await put(text,'');
  const activity=((await call(admin.request,'GET',`boards/${board}/activity`)).body as Entry[]).filter(entry=>entry.kind.startsWith('card.field_')).reverse();
  expect(activity.map(entry=>[entry.kind,entry.after?.name,entry.after?.value??null])).toEqual([
   ['card.field_set','Hook','A hook'],['card.field_set','Budget','1500.5'],['card.field_set','Publish','2026-12-20T08:00:00.000Z'],['card.field_set','Approved',true],
   ['card.field_set','Platform',instagram.id],['card.field_changed','Platform',tiktok.id],['card.field_cleared','Platform',null],['card.field_cleared','Approved',null],['card.field_cleared','Hook',null]]);
  expect(activity[5].before).toMatchObject({value:instagram.id,option:{name:'Instagram',colour:'pink'}});
  expect(activity[5].after).toMatchObject({option:{name:'TikTok',colour:'black'}});
  // The card's history holds them too.
  const history=(await call(admin.request,'GET',`cards/${card}/history`)).body.activity as Entry[];
  expect(history.filter(entry=>entry.kind.startsWith('card.field_'))).toHaveLength(9);

  // A copy on its board with Custom Fields kept keeps its values (#2940); one on another board, or the card moved there, has none of them.
  await put(dropdown,instagram.id);
  const copy=(await call(admin.request,'POST',`cards/${card}/copy`,{name:'Reel copy',list,position:1,keep:['fields']})).body;
  expect(copy.fields).toEqual({[number]:'1500.5',[date]:'2026-12-20T08:00:00.000Z',[dropdown]:instagram.id});
  const other=(await call(admin.request,'POST','boards',{name:'Elsewhere',visibility:'private'})).body.id as string;
  const there=(await call(admin.request,'POST',`boards/${other}/lists`,{name:'There'})).body.id as string;
  expect((await call(admin.request,'POST',`cards/${copy.id}/copy`,{name:'Far copy',board:other,list:there,position:1,keep:['fields']})).body.fields).toEqual({});
  // A board copied keeps its features, its fields and each card's values.
  const copied=(await call(admin.request,'POST',`boards/${board}/copy`,{name:'Fields copy'})).body.id as string;
  const read=(await call(admin.request,'GET',`boards/${copied}`)).body;
  expect(read.features.customFields).toBe(true);
  expect((read.fields as Field[]).map(field=>field.name)).toEqual(['Budget','Hook','Publish','Approved','Platform']);
  const copiedReel=read.lists[0].cards.find((one:{name:string})=>one.name==='Reel');
  const copiedPlatform=(read.fields as Field[])[4];
  expect(copiedReel.fields[copiedPlatform.id]).toBe(copiedPlatform.options.find(option=>option.name==='Instagram')!.id);
  expect((await call(admin.request,'PATCH',`cards/${copy.id}`,{board:other,list:there,position:1})).status).toBe(200);
  expect(query(`select count(*) from plan_board.card_field_values where card_id='${copy.id}'`).trim()).toBe('0');

  // A field deleted takes its values; an option deleted clears the cards set to it.
  await call(admin.request,'DELETE',`options/${instagram.id}`);
  expect((await call(admin.request,'GET',`boards/${board}`)).body.lists[0].cards.find((one:{id:string})=>one.id===card).fields).toEqual({[number]:'1500.5',[date]:'2026-12-20T08:00:00.000Z'});
  expect((await call(admin.request,'DELETE',`fields/${number}`)).status).toBe(200);
  expect(query(`select count(*) from plan_board.card_field_values where field_id='${number}'`).trim()).toBe('0');
  const kinds=((await call(admin.request,'GET',`boards/${board}/activity`)).body as Entry[]).filter(entry=>entry.kind.startsWith('field.')).map(entry=>entry.kind);
  expect(kinds.filter(kind=>kind==='field.created')).toHaveLength(5);
  expect(kinds).toContain('field.moved');
  expect(kinds[0]).toBe('field.deleted');
  // Each value they took is a value cleared in the card's history, as if someone had cleared it.
  const cleared=((await call(admin.request,'GET',`cards/${card}/history`)).body.activity as Entry[]).filter(entry=>entry.kind==='card.field_cleared');
  expect(cleared.slice(0,2).map(entry=>[entry.before?.name,entry.before?.value])).toEqual([['Budget','1500.5'],['Platform',instagram.id]]);

  // Custom Fields off: nothing of them is written, and their values wait.
  expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'customFields',on:false})).status).toBe(200);
  expect(await put(date,null)).toEqual({status:403,body:{error:'featureOff'}});
  expect(await call(admin.request,'PATCH',`fields/${date}`,{name:'When'})).toEqual({status:403,body:{error:'featureOff'}});
  // On again, the card's value is there as it was.
  expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'customFields',on:true})).status).toBe(200);
  expect((await call(admin.request,'GET',`boards/${board}`)).body.lists[0].cards.find((one:{id:string})=>one.id===card).fields).toEqual({[date]:'2026-12-20T08:00:00.000Z'});
 } finally { for(const one of [admin,viewer]) await one.context.close(); }
});

test('fifty Custom Fields fill a board, a fifty-first is refused, and no two of one kind share a name (#1386)',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Many fields',visibility:'private'})).body.id as string;
  expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'customFields',on:true})).status).toBe(200);
  const ids:string[]=[];
  for(let index=0;index<49;index++) ids.push((await call(admin.request,'POST',`boards/${board}/fields`,{name:`Field ${index}`,kind:'text'})).body.id);
  expect(ids.every(Boolean)).toBe(true);
  // The same name with another kind is a field of its own; renamed to another text field's name, one is refused.
  expect((await call(admin.request,'POST',`boards/${board}/fields`,{name:'Field 0',kind:'number'})).status).toBe(201);
  expect(await call(admin.request,'PATCH',`fields/${ids[1]}`,{name:'FIELD 0'})).toEqual({status:400,body:{error:'fieldExists'}});
  expect((await call(admin.request,'PATCH',`fields/${ids[1]}`,{name:'Field 1'})).status).toBe(200);
  expect(await call(admin.request,'POST',`boards/${board}/fields`,{name:'One more',kind:'text'})).toEqual({status:400,body:{error:'tooManyFields'}});
 } finally { await admin.context.close(); }
});

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`a board Admin turns on Custom Fields, Members make and use them on a card, and features that are off are offered nowhere, in ${language==='en'?'English':'Arabic'} (#1386)`,async({browser})=>{
  // The journey takes 28 s on a quiet runner and 54 to 59 s for the first test of each lane on a cold stack, where a minute cut 3 of 50 runs short
  // (#2546, run 48715508373, shard 10; in the first wave of four, each page open took 5 s and each sign-in 4 s).
  test.setTimeout(120_000);
  query(`update public.people set language='${language}' where id in ('${people.reviewer}','${people.manager}')`);
  const admin=await signedIn(browser,'reviewer@example.com');
  const member=await signedIn(browser,'manager@example.com');
  try {
   const board=(await call(admin.request,'POST','boards',{name:`Plan ${language}`,visibility:'private'})).body.id as string;
   expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
   const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Reel'})).body.id as string;
   const stale=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Stale'})).body.id as string;
   query(`update plan_board.cards set created_at=now()-interval '20 days' where id='${stale}'; update plan_board.activity set at=now()-interval '20 days' where card_id='${stale}'`);

   await admin.page.goto(`${frame}/b/${board}`);
   const inner=admin.page.frameLocator('iframe');
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   await inner.getByRole('button',{name:t.boardMenu,exact:true}).click();
   // Custom Fields are off: not in the menu. The calendar link is, while Calendar sync is on.
   await expect(inner.locator('#menu-fields')).toHaveCount(0);
   await expect(inner.locator('#menu-calendar')).toBeVisible();
   await inner.locator('#menu-features').click();
   const panel=inner.getByRole('dialog',{name:t.powerUps});
   // The six built in, List Limits among them (#2449), beside the outside services that link to Connect apps.
   await expect(panel.locator('.pu-card:not(.pu-outside)')).toHaveCount(6);
   await expect(panel.locator('.pu-card.pu-outside')).toHaveCount(13);
   await expect(panel.getByText(t.featuresBuiltIn)).toBeVisible();
   for(const [feature,on] of [['customFields',false],['voting',true],['cardAging',false],['calendarSync',true],['map',false],['listLimits',false]] as const) {
    await expect(panel.locator(`#feature-${feature}`)).toHaveAttribute('aria-pressed',String(on));
   }
   // Read right to left in Arabic: the directory's side menu opens at its start side.
   const sideBox=(await panel.locator('.pu-nav').boundingBox())!, dirBox=(await panel.boundingBox())!;
   if(language==='ar') expect(Math.abs(sideBox.x+sideBox.width-dirBox.x-dirBox.width)).toBeLessThan(2); else expect(Math.abs(sideBox.x-dirBox.x)).toBeLessThan(2);

   // Card aging on: old cards fade; the style is offered in Settings, and the second one wears them.
   await inner.locator('#feature-cardAging').click();
   await expect(inner.locator('#feature-cardAging')).toHaveAttribute('aria-pressed','true');
   const front=(id:string)=>inner.locator(`.card[data-card="${id}"]`);
   await expect(inner.locator('#canvas')).toHaveAttribute('data-aging','fade');
   await expect(front(stale)).toHaveAttribute('data-age','2');
   expect(await front(card).getAttribute('data-age')).toBeNull();
   await inner.locator('#power-ups-close').click();
   await inner.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await inner.locator('#menu-settings').click();
   await inner.locator('#setting-cardAging').getByRole('radio',{name:t.agingWear}).check();
   await expect(inner.locator('#canvas')).toHaveAttribute('data-aging','wear');
   await expect.poll(()=>front(stale).evaluate(element=>getComputedStyle(element).filter)).toContain('sepia');
   await inner.locator('#board-menu-back').click();
   await inner.locator('#menu-features').click();
   await inner.locator('#feature-cardAging').click();
   await expect(inner.locator('#canvas')).toHaveAttribute('data-aging','off');
   await expect.poll(()=>front(stale).evaluate(element=>getComputedStyle(element).filter)).toBe('none');
   await inner.locator('#power-ups-close').click();
   await inner.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await inner.locator('#menu-settings').click();
   await expect(inner.locator('#setting-cardAging')).toHaveCount(0);

   // Voting and Calendar sync off: no vote on the card, no calendar link in the menu.
   await inner.locator('#board-menu-back').click();
   await inner.locator('#menu-features').click();
   await inner.locator('#feature-voting').click();
   await inner.locator('#feature-calendarSync').click();
   await expect(inner.locator('#feature-calendarSync')).toHaveAttribute('aria-pressed','false');
   await inner.locator('#power-ups-close').click();
   await inner.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await expect(inner.locator('#menu-calendar')).toHaveCount(0);
   await inner.locator('#menu-features').click();

   // Custom Fields on: offered in the menu, at once for the Member whose page is open too.
   await member.page.goto(`${frame}/b/${board}`);
   const theirs=member.page.frameLocator('iframe');
   await expect(theirs.locator(`.card[data-card="${card}"]`)).toBeVisible();
   await inner.locator('#feature-customFields').click();
   await expect(inner.locator('#feature-customFields')).toHaveAttribute('aria-pressed','true');
   await expect(inner.getByText(fill(t.powerUpsEnabledFlag,t.featureCustomFields))).toBeVisible();
   await inner.locator('#power-ups-close').click();
   await inner.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await inner.locator('#menu-fields').click();
   const fields=inner.locator('#board-menu');
   await expect(fields.getByText(t.noFields)).toBeVisible();
   // Made: a text, a number, a checkbox and a dropdown with two options.
   const makeField=async(name:string,kind:string)=>{
    await inner.locator('#new-field').click();
    await inner.locator('#new-field-name').fill(name);
    await fields.getByRole('radio',{name:kind}).check();
    await inner.locator('#make-field').click();
    await expect(inner.locator('#field-name')).toHaveValue(name);
   };
   await makeField('Hook',t.fieldText);
   await inner.locator('#fields-back').click();
   // A Member makes fields too: Budget, from their own menu, reaches the Admin's list at once.
   await theirs.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await theirs.locator('#menu-fields').click();
   await theirs.locator('#new-field').click();
   await theirs.locator('#new-field-name').fill('Budget');
   await theirs.locator('#board-menu').getByRole('radio',{name:t.fieldNumber}).check();
   await theirs.locator('#make-field').click();
   await expect(theirs.locator('#field-name')).toHaveValue('Budget');
   await theirs.locator('#board-menu').getByRole('button',{name:t.close}).click();
   await expect(fields.locator('.field-row-name bdi')).toHaveText(['Hook','Budget']);
   await makeField('Approved',t.fieldCheckbox);
   await inner.locator('#field-on-front').check();
   await expect(inner.locator('#field-on-front')).toBeChecked();
   await inner.locator('#fields-back').click();
   await makeField('Platform',t.fieldDropdown);
   await expect(inner.locator('#new-option-name')).toBeFocused();
   await inner.locator('#new-option-name').fill('Instagram');
   await inner.locator('#new-option-colour').selectOption({label:t.huePink});
   await inner.locator('#add-option').click();
   await expect(fields.locator('.option-row')).toHaveCount(1);
   await inner.locator('#new-option-name').fill('TikTok');
   await inner.locator('#new-option-name').press('Enter');
   await expect(fields.locator('.option-row')).toHaveCount(2);
   await fields.getByRole('combobox',{name:fill(t.optionColour,'TikTok')}).selectOption({label:t.hueBlack});
   await expect(fields.locator('.option-row').nth(1).locator('.option-swatch')).toHaveClass(/pattern-black/);
   await inner.locator('#field-on-front').check();
   // Back to the list: ordered with Budget moved up, and Hook renamed in place.
   await inner.locator('#fields-back').click();
   await expect(fields.locator('.field-row-name bdi')).toHaveText(['Hook','Budget','Approved','Platform']);
   await fields.getByRole('button',{name:fill(t.fieldMoveUp,'Budget')}).click();
   await expect(fields.locator('.field-row-name bdi')).toHaveText(['Budget','Hook','Approved','Platform']);
   await expect(fields.getByRole('button',{name:fill(t.fieldMoveUp,'Budget')})).toBeDisabled();
   await fields.getByRole('button',{name:fill(t.editField,'Hook')}).click();
   await inner.locator('#field-name').fill('Hook line');
   await inner.locator('#field-name').press('Enter');
   await expect(inner.getByText(t.fieldSaved)).toBeVisible();
   await inner.locator('#fields-back').click();
   await expect(fields.locator('.field-row-name bdi')).toHaveText(['Budget','Hook line','Approved','Platform']);
   await inner.locator('#board-menu').getByRole('button',{name:t.close}).click();

   // The Member opens the card: each field with what sets its value, in the fields' order, and no vote.
   await member.page.goto(`${frame}/c/${card}`);
   const open=theirs.getByRole('dialog',{name:'Reel'});
   const section=open.locator('.card-custom-fields');
   await expect(section.getByRole('heading',{name:t.customFields})).toBeVisible();
   await expect(section.locator('.custom-field label')).toHaveText(['Budget','Hook line','Approved','Platform']);
   // Add's menu offers Custom Fields (#2356): the board's fields in a popover, each taking the person to its control.
   await open.getByRole('button',{name:t.cardAdd,exact:true}).click();
   await open.getByRole('button',{name:t.customFields,exact:true}).click();
   const picker=open.getByRole('dialog',{name:t.customFields});
   await expect(picker.locator('.picks button bdi')).toHaveText(['Budget','Hook line','Approved','Platform']);
   await picker.getByRole('button',{name:/Platform/}).click();
   await expect(section.getByLabel('Platform')).toBeFocused();
   await expect(open.locator('[data-focus="vote"]')).toBeHidden();
   await expect(open.getByRole('button',{name:t.vote,exact:true})).toHaveCount(0);
   await section.getByLabel('Platform').selectOption({label:`Instagram (${t.huePink})`});
   await section.getByLabel('Approved').check();
   await section.getByLabel('Budget').fill('1500');
   await section.getByLabel('Budget').press('Tab');
   // The Admin's change draws the board and the open card again; this page holds another's change until its own save is
   // answered, so that draw comes after the answer, and no redraw of the answer is left under the number typed below.
   expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'cardAging',on:true})).status).toBe(200);
   // The style the test set above: the board drawn again here is the Admin's change, not this page's own save.
   await expect(theirs.locator('#canvas')).toHaveAttribute('data-aging','wear');
   await expect(section.getByLabel('Budget')).toHaveValue('1500');
   // A half-typed number is refused and the saved one put back: never read as a clear.
   await section.getByLabel('Budget').click();
   await section.getByLabel('Budget').press('ControlOrMeta+a');
   await section.getByLabel('Budget').pressSequentially('1e');
   await section.getByLabel('Budget').press('Tab');
   await expect(theirs.locator('#status')).toHaveText(t.fieldNumberInvalid);
   await expect(section.getByLabel('Budget')).toHaveValue('1500');
   // The card drawn again under the half-typed number, by the Admin's change reaching this page, puts the saved one
   // back too, and leaving it reads no clear (#1917).
   await section.getByLabel('Budget').click();
   await section.getByLabel('Budget').press('ControlOrMeta+a');
   await section.getByLabel('Budget').pressSequentially('1e');
   expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'cardAging',on:false})).status).toBe(200);
   await expect(theirs.locator('#canvas')).toHaveAttribute('data-aging','off');
   await expect(section.getByLabel('Budget')).toHaveValue('1500');
   await section.getByLabel('Budget').press('Tab');
   await expect(section.getByLabel('Budget')).toHaveValue('1500');
   await section.getByLabel('Hook line').fill('Three tips in   thirty seconds');
   await section.getByLabel('Hook line').press('Enter');
   // Its front shows the fields shown on fronts, at once on the Admin's page too.
   const adminFront=front(card);
   await expect(adminFront.locator('.field-badge.dropdown')).toHaveText('Instagram');
   await expect(adminFront.locator('.field-badge.checkbox')).toContainText('Approved');
   await expect(adminFront.locator('.field-badge')).toHaveCount(2);
   await section.getByLabel('Platform').selectOption({label:`TikTok (${t.hueBlack})`});
   await expect(adminFront.locator('.field-badge.dropdown')).toHaveText('TikTok');
   await section.getByLabel('Platform').selectOption({label:t.fieldChoose});
   await expect(adminFront.locator('.field-badge.dropdown')).toHaveCount(0);

   // The card's history, with its details, says each change as it was made.
   await open.getByRole('button',{name:t.showDetails}).click();
   const history=open.locator('.history-item.entry p');
   await expect(history.filter({hasText:fill(t.historyFieldSet,'Platform','Instagram')})).toHaveCount(1);
   await expect(history.filter({hasText:fill(t.historyFieldChanged,'Platform','TikTok')})).toHaveCount(1);
   await expect(history.filter({hasText:fill(t.historyFieldCleared,'Platform')})).toHaveCount(1);
   await expect(history.filter({hasText:fill(t.historyFieldChecked,'Approved')})).toHaveCount(1);
   await expect(history.filter({hasText:fill(t.historyFieldSet,'Hook line','Three tips in thirty seconds')})).toHaveCount(1);
   await expect(history.filter({hasText:fill(t.historyFieldSet,'Budget',new Intl.NumberFormat(language==='ar'?'ar-EG':'en').format(1500))})).toHaveCount(1);
   await expect(history.filter({hasText:fill(t.historyFieldCleared,'Budget')})).toHaveCount(0);

   // The board's Activity panel says them too, with the card's name.
   await inner.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await inner.locator('#menu-activity').click();
   const shown=inner.locator('#activity-list li p');
   await expect(shown.filter({hasText:fill(t.didCardFieldSet,'مدير','Reel','','Platform','Instagram')})).toHaveCount(1);
   await expect(shown.filter({hasText:fill(t.didCardFieldChanged,'مدير','Reel','','Platform','TikTok')})).toHaveCount(1);
   await expect(shown.filter({hasText:fill(t.didCardFieldCleared,'مدير','Reel','','Platform')})).toHaveCount(1);
   await expect(shown.filter({hasText:fill(t.didCardFieldChecked,'مدير','Reel','','Approved')})).toHaveCount(1);
   await expect(shown.filter({hasText:fill(t.didFieldCreated,'مراجع','','','Hook')})).toHaveCount(1);
   await expect(shown.filter({hasText:fill(t.didFieldRenamed,'مراجع','','','Hook','Hook line')})).toHaveCount(1);
   await expect(shown.filter({hasText:fill(t.didFeatureOn,'مراجع','','',t.featureCustomFields)})).toHaveCount(1);
   await expect(shown.filter({hasText:fill(t.didFeatureOff,'مراجع','','',t.featureVoting)})).toHaveCount(1);
   // A feature turned off, and on again, while a form is open in the card: the form stays, and what the feature offers
   // goes and comes back at once.
   const turnVoting=async(on:boolean)=>expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'voting',on})).status).toBe(200);
   await turnVoting(true);
   await expect(open.getByRole('button',{name:t.vote,exact:true})).toBeVisible();
   await open.locator('[data-focus="list"]').click();
   await expect(open.locator('[data-focus="list"]')).toHaveAttribute('aria-expanded','true');
   await turnVoting(false);
   await expect(open.locator('[data-focus="vote"]')).toBeHidden();
   await expect(open.locator('[aria-labelledby="card-votes"]')).toBeHidden();
   await expect(open.getByRole('button',{name:t.vote,exact:true})).toHaveCount(0);
   await turnVoting(true);
   await expect(open.getByRole('button',{name:t.vote,exact:true})).toBeVisible();
   await expect(open.locator('[aria-labelledby="card-votes"]')).toBeVisible();
   await expect(open.locator('[data-focus="list"]')).toHaveAttribute('aria-expanded','true');
   await turnVoting(false);
   await expect(open.getByRole('button',{name:t.vote,exact:true})).toHaveCount(0);
   await open.locator('[data-focus="list"]').click();

   // A field deleted, after its confirmation: gone from the card open in the Member's browser.
   await inner.locator('#board-menu-back').click();
   await inner.locator('#menu-fields').click();
   await fields.getByRole('button',{name:fill(t.editField,'Budget')}).click();
   await inner.locator('#delete-field').click();
   await expect(inner.getByText(fill(t.deleteFieldSaid,'Budget'))).toBeVisible();
   // Only its name typed deletes it.
   await expect(inner.locator('#delete-field-name')).toBeFocused();
   await inner.getByLabel(t.deleteFieldType).fill('Budg');
   await expect(inner.locator('#confirm-delete-field')).toBeDisabled();
   await inner.getByLabel(t.deleteFieldType).fill('Budget');
   await inner.locator('#confirm-delete-field').click();
   await expect(fields.locator('.field-row-name bdi')).toHaveText(['Hook line','Approved','Platform']);
   await expect(section.locator('.custom-field label')).toHaveText(['Hook line','Approved','Platform']);

   // Custom Fields off: no section on the card, no badge on its front, no panel in the menu.
   await inner.locator('#board-menu-back').click();
   await inner.locator('#menu-features').click();
   await inner.locator('#feature-customFields').click();
   await expect(inner.locator('#feature-customFields')).toHaveAttribute('aria-pressed','false');
   await expect(open.locator('.card-custom-fields')).toBeHidden();
   await expect(open.getByRole('heading',{name:t.customFields})).toHaveCount(0);
   await expect(adminFront.locator('.field-badge')).toHaveCount(0);
   await inner.locator('#power-ups-close').click();
   await inner.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await expect(inner.locator('#menu-fields')).toHaveCount(0);
   await admin.page.screenshot({path:test.info().outputPath(`custom-fields-${language}.png`)});
  } finally {
   query(`update public.people set language='en' where id in ('${people.reviewer}','${people.manager}')`);
   for(const one of [admin,member]) await one.context.close();
  }
 });
}
