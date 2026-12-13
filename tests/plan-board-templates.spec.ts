import { test, expect, freshSeed, laneRows } from './fresh-seed';
import type { APIRequestContext, Browser } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { holdErasure } from './plan-board-erasure';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

const catalogues=cataloguesOf('addons/plan-board/messages');

// #1383 (spec #1365 stories 13, 23 and 24): board templates, board collections and the calendar link. A board's Admin
// makes it a template; a Member of the Company makes a board from it, from its banner or from the gallery of the
// Company's templates on the boards page. The Company's Members group boards in collections and filter the boards page
// by one. A person's calendar link to a board serves its dated Plan cards and checklist items to a calendar with no
// sign-in, through gtmworks's gate, and stops at once when it is regenerated or switched off. First at the Add-on's HTTP
// interface through gtmworks's gate, then as a person sees it, in English and in Arabic.
const people={
 omar:'20000000-0000-0000-0000-000000000001', manager:'20000000-0000-0000-0000-000000000002', reviewer:'20000000-0000-0000-0000-000000000003',
 viewer:'20000000-0000-0000-0000-000000000004', multi:'20000000-0000-0000-0000-000000000005', agent1:'30000000-0000-0000-0000-000000000001',
};
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const en=catalogues.en;
const ar=catalogues.ar;
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qAtc',sql],{encoding:'utf8'});

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame) {
 const context=await browser.newContext({viewport:{width:1400,height:900}});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page,request:page.request};
}
function readText(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:readText(text)};
}
type Entry={kind:string,before:Record<string,unknown>|null,after:Record<string,unknown>|null,person:{id:string}};
const activity=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/activity`)).body as Entry[];
type Read={lists:Array<{name:string,cards:Array<{name:string,labels:string[],members:string[],due:string|null,start:string|null,template:boolean,checklists:Array<{name:string,items:Array<{name:string,checked:boolean,member:string|null,due:string|null}>}>}>}>,labels:Array<{id:string,name:string,colour:string}>,template:boolean,settings:Record<string,unknown>,description:string};

test('through the gate, a board is made a template by its Admin, boards are made from it without anyone\'s name or dates, and the gallery lists the Company\'s templates',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const outsider=await signedIn(browser,'agent1@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Launch kit'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  expect((await call(admin.request,'PATCH',`boards/${board}`,{description:'How a launch goes.'})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`boards/${board}`,{cardCounts:true})).status).toBe(200);
  const brief=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Brief'})).body.id as string;
  const ship=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ship'})).body.id as string;
  const post=(await call(admin.request,'POST',`lists/${brief}/cards`,{name:'Launch post'})).body.id as string;
  await call(admin.request,'POST',`lists/${ship}/cards`,{name:'Announce'});
  const archived=(await call(admin.request,'POST',`lists/${ship}/cards`,{name:'Old idea'})).body.id as string;
  expect((await call(admin.request,'PATCH',`cards/${archived}`,{archived:true})).status).toBe(200);
  const video=(await call(admin.request,'POST',`boards/${board}/labels`,{name:'Video',colour:'sky_bold'})).body.id as string;
  expect((await call(admin.request,'POST',`cards/${post}/labels`,{label:video})).status).toBe(200);
  expect((await call(admin.request,'POST',`cards/${post}/members`,{person:people.manager})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`cards/${post}`,{dates:{start:null,due:'2026-12-20T09:00:00.000Z',repeat:null,reminder:null,zone:'Africa/Cairo'}})).status).toBe(200);
  const steps=(await call(admin.request,'POST',`cards/${post}/checklists`,{name:'Steps'})).body.made.id as string;
  const draft=(await call(admin.request,'POST',`checklists/${steps}/items`,{name:'Draft'})).body.made.id as string;
  await call(admin.request,'POST',`checklists/${steps}/items`,{name:'Review'});
  expect((await call(admin.request,'PATCH',`items/${draft}`,{checked:true})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`items/${draft}`,{member:people.manager})).status).toBe(200);

  // Refused, leaving it no template: a Member, a Viewer, a value not true or false; and a board made from what is no template.
  for(const [who,method,path,body,status,said] of [
   [member,'PUT',`boards/${board}/template`,{template:true},403,{error:'adminOnly'}],
   [viewer,'PUT',`boards/${board}/template`,{template:true},403,{error:'readOnly'}],
   [admin,'PUT',`boards/${board}/template`,{template:'yes'},400,{error:'templateInvalid'}],
   [member,'POST',`boards/${board}/from-template`,{name:'Mine'},400,{error:'notTemplate'}],
  ] as const) expect(await call(who.request,method,path,body),`${method} ${path}`).toEqual({status,body:said});

  // Made a template by its Admin: an activity entry; again, nothing is written.
  expect(await call(admin.request,'PUT',`boards/${board}/template`,{template:true})).toEqual({status:200,body:{id:board,template:true}});
  expect(await call(admin.request,'PUT',`boards/${board}/template`,{template:true})).toEqual({status:200,body:{id:board,template:true}});
  expect((await activity(admin.request,board)).filter(entry=>entry.kind==='board.template').map(entry=>[entry.before,entry.after,entry.person.id]))
   .toEqual([[{template:false},{template:true},people.reviewer]]);
  expect((await call(member.request,'GET',`boards/${board}`)).body.template).toBe(true);
  expect(((await call(member.request,'GET','boards')).body as Array<{id:string,template:boolean}>).find(one=>one.id===board)?.template).toBe(true);

  for(const [who,body,status,said] of [
   [viewer,{name:'Mine'},403,{error:'readOnly'}],
   [member,{name:'  '},400,{error:'nameMissing'}],
   [member,{name:'Mine',visibility:'everyone'},400,{error:'visibilityInvalid'}],
   [member,{name:'Mine',cards:'all'},400,{error:'cardsInvalid'}],
  ] as const) expect(await call(who.request,'POST',`boards/${board}/from-template`,body),JSON.stringify(body)).toEqual({status,body:said});

  // A board made from it by a Member: its description, settings and labels, its open lists and cards with their labels
  // and checklists; nobody's name and no dates; no template itself; its maker its only member and Admin.
  const made=await call(member.request,'POST',`boards/${board}/from-template`,{name:'  December   launch ',visibility:'private'});
  expect(made.status).toBe(201);
  expect(made.body).toMatchObject({name:'December launch',visibility:'private',role:'admin',template:false});
  const read=(await call(member.request,'GET',`boards/${made.body.id}`)).body as Read;
  expect([read.template,read.description,read.settings.cardCounts]).toEqual([false,'How a launch goes.',true]);
  expect(read.labels.map(one=>[one.name,one.colour])).toEqual((await call(admin.request,'GET',`boards/${board}`)).body.labels.map((one:{name:string,colour:string})=>[one.name,one.colour]));
  expect(read.lists.map(list=>[list.name,list.cards.map(card=>card.name)])).toEqual([['Brief',['Launch post']],['Ship',['Announce']]]);
  const copied=read.lists[0].cards[0];
  expect([copied.members,copied.due,copied.start,copied.template]).toEqual([[],null,null,false]);
  expect(copied.labels.map(id=>read.labels.find(one=>one.id===id)?.name)).toEqual(['Video']);
  expect(copied.checklists.map(one=>[one.name,one.items.map(item=>[item.name,item.checked,item.member,item.due])])).toEqual([['Steps',[['Draft',true,null,null],['Review',false,null,null]]]]);
  expect((await call(member.request,'GET',`boards/${made.body.id}/members`)).body.members.map((one:{id:string,role:string})=>[one.id,one.role])).toEqual([[people.manager,'admin']]);
  const first=(await activity(member.request,made.body.id)).at(-1) as Entry;
  expect([first.kind,first.after]).toEqual(['board.created',{name:'December launch',visibility:'private',fromTemplate:board,cards:true}]);
  // Without its cards: its lists alone.
  const bare=(await call(member.request,'POST',`boards/${board}/from-template`,{name:'Bare',cards:false})).body.id as string;
  expect(((await call(member.request,'GET',`boards/${bare}`)).body as Read).lists.map(list=>[list.name,list.cards.length])).toEqual([['Brief',0],['Ship',0]]);

  // The gallery of the boards page: the template, made from there too; the template is not among the boards.
  const home=await member.request.get(`${addon}/`);
  const html=await home.text();
  expect(html).toContain(`data-template="${board}"`);
  expect(html.split('<ul class="boards">')[1]??'').not.toContain(`href="b/${board}"`);
  const form=await member.request.post(`${addon}/boards`,{form:{name:'From the gallery',visibility:'company',template:board,cards:'1'},maxRedirects:0});
  expect(form.status()).toBe(303);
  const fromGallery=/\/b\/([0-9a-f-]{36})$/.exec(form.headers().location??'')?.[1] as string;
  expect(((await call(member.request,'GET',`boards/${fromGallery}`)).body as Read).lists.map(list=>list.cards.length)).toEqual([1,1]);

  // A private template is made from by who reads it alone: to a Member of the Company not on it, it is missing.
  expect((await call(admin.request,'PATCH',`boards/${board}`,{visibility:'private'})).status).toBe(200);
  expect((await call(outsider.request,'POST',`boards/${board}/from-template`,{name:'Mine'})).status).toBe(404);
  expect(await (await outsider.request.get(`${addon}/`)).text()).not.toContain(`data-template="${board}"`);
  expect((await outsider.request.post(`${addon}/boards`,{form:{name:'Mine',template:board,cards:'1'},maxRedirects:0})).status()).toBe(400);

  // Turned back by its Admin: out of the gallery, among the boards again.
  expect(await call(admin.request,'PUT',`boards/${board}/template`,{template:false})).toEqual({status:200,body:{id:board,template:false}});
  expect((await call(member.request,'POST',`boards/${board}/from-template`,{name:'Mine'})).body).toEqual({error:'notTemplate'});
  expect(await (await admin.request.get(`${addon}/`)).text()).not.toContain(`data-template="${board}"`);
 } finally { for(const one of [admin,member,viewer,outsider]) await one.context.close(); }
});

test('through the gate, the Company\'s Members make, rename and delete collections, put boards they read in one, and filter the boards page by it',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const outsider=await signedIn(browser,'agent1@example.com');
 try {
  const open=(await call(admin.request,'POST','boards',{name:'Social'})).body.id as string;
  const secret=(await call(admin.request,'POST','boards',{name:'Hiring',visibility:'private'})).body.id as string;
  const other=(await call(admin.request,'POST','boards',{name:'Elsewhere'})).body.id as string;
  for(const [who,method,path,body,status,said] of [
   [viewer,'POST','collections',{name:'Q1'},403,{error:'readOnly'}],
   [member,'POST','collections',{name:'   '},400,{error:'nameMissing'}],
   [member,'POST','collections',{name:'x'.repeat(101)},400,{error:'nameTooLong'}],
  ] as const) expect(await call(who.request,method,path,body),JSON.stringify(body)).toEqual({status,body:said});
  const made=await call(member.request,'POST','collections',{name:'  Q1   campaigns '});
  expect(made).toEqual({status:201,body:{id:expect.any(String),name:'Q1 campaigns',boards:[]}});
  const q1=made.body.id as string;
  expect((await call(member.request,'PUT',`collections/${q1}/boards/${open}`)).body).toEqual({collection:q1,board:open,in:true});
  expect((await call(member.request,'PUT',`collections/${q1}/boards/${open}`)).status).toBe(200);
  // A board the person does not read is missing to them; a Viewer puts none in.
  expect((await call(member.request,'PUT',`collections/${q1}/boards/${secret}`)).status).toBe(404);
  expect((await call(viewer.request,'PUT',`collections/${q1}/boards/${open}`)).body).toEqual({error:'readOnly'});
  expect((await call(admin.request,'PUT',`collections/${q1}/boards/${secret}`)).status).toBe(200);
  // Each sees the boards in it that they read.
  const listed=async(who:typeof admin)=>((await call(who.request,'GET','collections')).body as Array<{id:string,name:string,boards:string[]}>).find(one=>one.id===q1)?.boards;
  expect(await listed(admin)).toEqual([open,secret]);
  expect(await listed(member)).toEqual([open]);
  expect(await listed(viewer)).toEqual([open]);
  // The boards page in it shows its boards alone.
  const page=await (await member.request.get(`${addon}/?collection=${q1}`)).text();
  expect(page).toContain(`href="b/${open}"`);
  expect(page).not.toContain(`href="b/${other}"`);
  expect(page).toContain('<option value="'+q1+'" selected>');
  // Renamed, taken out, deleted: its boards stay.
  expect((await call(member.request,'PATCH',`collections/${q1}`,{name:'Spring'})).body).toEqual({id:q1,name:'Spring'});
  expect((await call(member.request,'DELETE',`collections/${q1}/boards/${open}`)).body).toEqual({collection:q1,board:open,in:false});
  expect(await listed(member)).toEqual([]);
  // From the boards page's forms too.
  const formed=await member.request.post(`${addon}/collections`,{form:{name:'Events'},maxRedirects:0});
  expect(formed.status()).toBe(303);
  const events=/collection=([0-9a-f-]{36})$/.exec(formed.headers().location??'')?.[1] as string;
  expect((await member.request.post(`${addon}/collections/${events}`,{form:{name:'Events 2027'},maxRedirects:0})).status()).toBe(303);
  expect((await viewer.request.post(`${addon}/collections`,{form:{name:'No'},maxRedirects:0})).status()).toBe(404);
  expect((await member.request.post(`${addon}/collections`,{form:{name:' '},maxRedirects:0})).status()).toBe(400);
  expect(((await call(outsider.request,'GET','collections')).body as Array<{name:string}>).map(one=>one.name)).toEqual(['Events 2027','Spring']);
  expect((await call(member.request,'DELETE',`collections/${q1}`)).body).toEqual({id:q1});
  expect((await member.request.post(`${addon}/collections/${events}/delete`,{maxRedirects:0})).status()).toBe(303);
  expect((await call(member.request,'GET','collections')).body).toEqual([]);
  expect((await call(member.request,'GET',`boards/${open}`)).status).toBe(200);
  expect(laneRows(`select count(*)::int as n from plan_board.collection_boards where board_id in ('${open}','${secret}')`)[0].n).toBe(0);
 } finally { for(const one of [admin,member,viewer,outsider]) await one.context.close(); }
});

test('through the gate, a person\'s calendar link serves that board\'s dated cards and items with no sign-in, and stops at once when regenerated, switched off or no longer theirs to read',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const calendar=await browser.newContext();
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Content calendar',visibility:'private'})).body.id as string;
  const elsewhere=(await call(admin.request,'POST','boards',{name:'Other plan'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'December'})).body.id as string;
  const dated=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Reel, part 1'})).body.id as string;
  await call(admin.request,'POST',`lists/${list}/cards`,{name:'Someday'});
  const gone=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Archived reel'})).body.id as string;
  for(const [card,due] of [[dated,'2026-12-14T08:00:00.000Z'],[gone,'2026-12-15T08:00:00.000Z']]) {
   expect((await call(admin.request,'PATCH',`cards/${card}`,{dates:{start:null,due,repeat:null,reminder:null,zone:'Africa/Cairo'}})).status).toBe(200);
  }
  expect((await call(admin.request,'PATCH',`cards/${gone}`,{archived:true})).status).toBe(200);
  const steps=(await call(admin.request,'POST',`cards/${dated}/checklists`,{name:'Steps'})).body.made.id as string;
  const caption=(await call(admin.request,'POST',`checklists/${steps}/items`,{name:'Caption'})).body.made.id as string;
  expect((await call(admin.request,'PATCH',`items/${caption}`,{due:'2026-12-13T12:00:00.000Z'})).status).toBe(200);
  const otherList=(await call(admin.request,'POST',`boards/${elsewhere}/lists`,{name:'Theirs'})).body.id as string;
  const theirs=(await call(admin.request,'POST',`lists/${otherList}/cards`,{name:'Not this board'})).body.id as string;
  expect((await call(admin.request,'PATCH',`cards/${theirs}`,{dates:{start:null,due:'2026-12-16T08:00:00.000Z',repeat:null,reminder:null,zone:'Africa/Cairo'}})).status).toBe(200);

  // None until made; a board the person does not read has none to make.
  expect(await call(member.request,'GET',`boards/${board}/calendar`)).toEqual({status:200,body:{link:null}});
  expect((await call(viewer.request,'POST',`boards/${board}/calendar`)).status).toBe(404);
  const first=(await call(member.request,'POST',`boards/${board}/calendar`)).body.link as string;
  expect(first).toMatch(/^calendar\/[0-9a-f-]{36}\/[0-9a-f]{64}\.ics$/);
  expect(await call(member.request,'GET',`boards/${board}/calendar`)).toEqual({status:200,body:{link:first}});
  // A calendar asks with no sign-in, through the gate.
  const feed=async(link:string)=>{ const answer=await calendar.request.get(`${addon}/${link}`); return {status:answer.status(),type:answer.headers()['content-type'],text:await answer.text()}; };
  const served=await feed(first);
  expect([served.status,served.type]).toEqual([200,'text/calendar; charset=utf-8']);
  const events=served.text.replace(/\r\n /g,'');
  expect(events).toContain('X-WR-CALNAME:Content calendar');
  expect(events).toContain(`UID:card-${dated}@plan-board\r\nDTSTAMP:`);
  expect(events).toContain('DTSTART:20261214T080000Z\r\nSUMMARY:Reel\\, part 1\r\n');
  expect(events).toContain(`UID:item-${caption}@plan-board\r\n`);
  expect(events).toContain('DTSTART:20261213T120000Z\r\nSUMMARY:Caption\r\nDESCRIPTION:Reel\\, part 1\r\n');
  for(const absent of ['Someday','Archived reel','Not this board']) expect(events).not.toContain(absent);
  // Another person's link is their own: the Admin's is another, and both work.
  const admins=(await call(admin.request,'POST',`boards/${board}/calendar`)).body.link as string;
  expect(admins).not.toBe(first);
  expect((await feed(admins)).status).toBe(200);
  // A mark that is not the key's is the missing page.
  expect((await feed(first.replace(/[0-9a-f](\.ics)$/,m=>`${m[0]==='0'?'1':'0'}.ics`))).status).toBe(404);

  // Regenerated: the old link stops at once, the new one serves.
  const second=(await call(member.request,'POST',`boards/${board}/calendar`)).body.link as string;
  expect(second).not.toBe(first);
  expect((await feed(first)).status).toBe(404);
  expect((await feed(second)).status).toBe(200);
  // Switched off: it stops at once.
  expect(await call(member.request,'DELETE',`boards/${board}/calendar`)).toEqual({status:200,body:{link:null}});
  expect((await feed(second)).status).toBe(404);
  // No longer on the private board: their link stops, though its row stays theirs to switch off.
  const third=(await call(member.request,'POST',`boards/${board}/calendar`)).body.link as string;
  expect((await feed(third)).status).toBe(200);
  expect((await call(admin.request,'DELETE',`boards/${board}/members/${people.manager}`)).status).toBe(200);
  expect((await feed(third)).status).toBe(404);
  expect((await call(member.request,'DELETE',`boards/${board}/calendar`)).status).toBe(200);
  expect(laneRows(`select count(*)::int as n from plan_board.calendar_links where person_id='${people.manager}'`)[0].n).toBe(0);
  // A Company Viewer has their own to a board they read.
  expect((await call(viewer.request,'POST',`boards/${elsewhere}/calendar`)).status).toBe(201);
 } finally { for(const one of [admin,member,viewer]) await one.context.close(); await calendar.close(); }
});

test('through the gate, a board an Administrator asked to delete is neither copied nor made a board from as a template',async({browser})=>{
 const aleemId='10000000-0000-0000-0000-000000000003', aleem='/c/aleem/plan/addon';
 const there=async(request:APIRequestContext,method:string,path:string,body?:unknown)=>{
  const answer=await request.fetch(`${aleem}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
  return {status:answer.status(),body:readText(await answer.text())};
 };
 query(`insert into public.company_addons(company_id,addon,turned_on) values ('${aleemId}','plan-board',true) on conflict (company_id,addon) do update set turned_on=true`);
 const {context,request}=await signedIn(browser,'multi@example.com','/c/aleem/home');
 // Held pending, so the eraser passes it by while the store still reads it as pending (#1807).
 let hold: Awaited<ReturnType<typeof holdErasure>>|undefined;
 try {
  const going=(await there(request,'POST','boards',{name:'Going'})).body.id;
  await there(request,'POST',`boards/${going}/lists`,{name:'Its list'});
  expect((await there(request,'PUT',`boards/${going}/template`,{template:true})).status).toBe(200);
  hold=await holdErasure(aleemId,`(select made_at+interval '1 microsecond' from plan_board.boards where id='${going}')`);
  const boards=query(`select count(*) from plan_board.boards where company_id='${aleemId}'`).trim();
  expect(await there(request,'POST',`boards/${going}/from-template`,{name:'Kept'})).toEqual({status:409,body:{error:'erasing'}});
  expect(await there(request,'POST',`boards/${going}/copy`,{name:'Kept'})).toEqual({status:409,body:{error:'erasing'}});
  // Refused whole: no board is left behind outside the erasure's reach.
  expect(query(`select count(*) from plan_board.boards where company_id='${aleemId}'`).trim()).toBe(boards);
 } finally {
  await hold?.dispose();
  await context.close();
 }
});

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`an Admin makes a board a template, a Member makes boards from it, groups them in a collection and filters by it, and takes the board's calendar link, in ${language==='en'?'English':'Arabic'} (#1383)`,async({browser})=>{
  query(`update public.people set language='${language}' where id in ('${people.reviewer}','${people.manager}')`);
  const admin=await signedIn(browser,'reviewer@example.com');
  const member=await signedIn(browser,'manager@example.com');
  const calendar=await browser.newContext();
  try {
   const board=(await call(admin.request,'POST','boards',{name:`Weekly reel ${language}`})).body.id as string;
   expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
   const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Script'})).body.id as string;
   const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Hook'})).body.id as string;
   expect((await call(admin.request,'PATCH',`cards/${card}`,{dates:{start:null,due:'2026-12-18T10:00:00.000Z',repeat:null,reminder:null,zone:'Africa/Cairo'}})).status).toBe(200);

   // The Admin makes it a template from the board menu; the Member, who has it open, sees its banner come.
   await member.page.goto(`${frame}/b/${board}`);
   const theirs=member.page.frameLocator('iframe');
   await expect(theirs.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   await expect(theirs.locator('#template-banner')).toBeHidden();
   await admin.page.goto(`${frame}/b/${board}`);
   const mine=admin.page.frameLocator('iframe');
   await mine.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await mine.getByRole('button',{name:t.makeTemplate,exact:true}).click();
   await expect(mine.locator('#template-banner')).toContainText(t.templateBanner);
   await expect(mine.getByRole('button',{name:t.convertToBoard,exact:true})).toBeVisible();
   await expect(theirs.locator('#template-banner')).toContainText(t.templateBanner);
   await theirs.locator('#template-banner').screenshot({path:test.info().outputPath(`template-banner-${language}.png`)});

   // The Member makes a board from it, from the banner, and lands on it with its list and card, no date on it.
   await theirs.getByRole('button',{name:t.createBoardFromTemplate,exact:true}).click();
   const panel=theirs.getByRole('dialog',{name:t.createBoardFromTemplate});
   await expect(panel.getByText(t.fromTemplateSaid)).toBeVisible();
   await panel.getByLabel(t.boardName,{exact:true}).fill(`Reel week 1 ${language}`);
   await panel.getByRole('button',{name:t.copyBoardButton,exact:true}).click();
   await expect(theirs.locator('#board-name')).toHaveText(`Reel week 1 ${language}`);
   await expect(theirs.locator('.card').filter({hasText:'Hook'})).toBeVisible();
   await expect(theirs.locator('#template-banner')).toBeHidden();

   // The gallery on the boards page: the template, used from there.
   await member.page.goto(frame);
   const home=member.page.frameLocator('iframe');
   const tile=home.locator(`[data-template="${board}"]`);
   await expect(home.getByRole('heading',{name:t.templates})).toBeVisible();
   await expect(tile).toContainText(`Weekly reel ${language}`);
   await tile.getByText(t.useTemplate,{exact:true}).click();
   await tile.getByLabel(t.boardName,{exact:true}).fill(`Reel week 2 ${language}`);
   await home.locator('.home').screenshot({path:test.info().outputPath(`template-gallery-${language}.png`)});
   await tile.getByRole('button',{name:t.copyBoardButton,exact:true}).click();
   await expect(theirs.locator('#board-name')).toHaveText(`Reel week 2 ${language}`);

   // A collection made from the boards page, the second board put in it from its menu, and the page filtered by it.
   await member.page.goto(frame);
   await home.locator('details.collections summary').click();
   await home.getByLabel(t.collectionName,{exact:true}).fill(`Reels ${language}`);
   await home.getByRole('button',{name:t.makeCollection,exact:true}).click();
   await expect(home.locator('.boards-title')).toHaveText(`Reels ${language}`);
   await expect(home.getByText(t.noBoardsInCollection)).toBeVisible();
   await member.page.goto(frame);
   // From the Company's boards: Home lists it among the recently viewed too (#1395).
   await home.locator('ul.boards').getByRole('link',{name:new RegExp(`Reel week 2 ${language}`)}).click();
   await theirs.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await theirs.locator('#menu-collections').click();
   await theirs.getByRole('dialog',{name:t.collections}).getByLabel(`Reels ${language}`).check();
   await expect(theirs.getByRole('dialog',{name:t.collections}).getByLabel(`Reels ${language}`)).toBeChecked();
   await member.page.goto(frame);
   await home.getByLabel(t.collection,{exact:true}).selectOption({label:`Reels ${language}`});
   await home.getByRole('button',{name:t.filterBoards,exact:true}).click();
   await expect(home.locator('ul.boards a')).toHaveCount(1);
   await expect(home.locator('ul.boards a')).toHaveText(`Reel week 2 ${language}`);
   await home.locator('.home').screenshot({path:test.info().outputPath(`collection-${language}.png`)});

   // The calendar link of the template's board: made, served with no sign-in, regenerated and switched off.
   await admin.page.reload();
   await mine.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await mine.locator('#menu-calendar').click();
   const link=mine.getByRole('dialog',{name:t.calendarLink});
   await expect(link.getByText(t.calendarOff)).toBeVisible();
   await link.getByRole('button',{name:t.makeCalendarLink,exact:true}).click();
   const url=link.getByLabel(t.yourCalendarLink,{exact:true}).first();
   await expect(url).toHaveValue(/\/c\/rs-learning\/plan\/addon\/calendar\/[0-9a-f-]{36}\/[0-9a-f]{64}\.ics$/);
   await expect(url).toHaveAttribute('dir','ltr');
   const first=await url.inputValue();
   const served=await calendar.request.get(first);
   expect(served.status()).toBe(200);
   expect((await served.text()).replace(/\r\n /g,'')).toContain('DTSTART:20261218T100000Z\r\nSUMMARY:Hook\r\n');
   await link.screenshot({path:test.info().outputPath(`calendar-link-${language}.png`)});
   await link.getByRole('button',{name:t.regenerateCalendarLink,exact:true}).click();
   await expect(link.getByText(t.calendarRegenerated)).toBeVisible();
   await expect(url).not.toHaveValue(first);
   expect((await calendar.request.get(first)).status()).toBe(404);
   const second=await url.inputValue();
   expect((await calendar.request.get(second)).status()).toBe(200);
   await link.getByRole('button',{name:t.switchOffCalendar,exact:true}).click();
   await expect(link.getByText(t.calendarSwitchedOff)).toBeVisible();
   await expect(link.getByRole('button',{name:t.makeCalendarLink,exact:true})).toBeVisible();
   expect((await calendar.request.get(second)).status()).toBe(404);

   // Turned back into a board: its banner goes for everyone.
   await link.getByRole('button',{name:new RegExp(t.back)}).click();
   await mine.getByRole('button',{name:t.convertToBoard,exact:true}).click();
   await expect(mine.locator('#template-banner')).toBeHidden();
  } finally {
   for(const one of [admin,member]) await one.context.close();
   await calendar.close();
   query(`update public.people set language='en' where id in ('${people.reviewer}','${people.manager}')`);
  }
 });
}

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`the gallery's Marketing category offers every Company the built-in Campaign plan, and a Member makes a board from it with its lists in their language, in ${language==='en'?'English':'Arabic'} (#3074)`,async({browser})=>{
  query(`update public.people set language='${language}' where id='${people.manager}'`);
  const member=await signedIn(browser,'manager@example.com');
  try {
   // Filed under Marketing, ready-made, and in no other category.
   await member.page.goto(`${frame}/templates?category=design`);
   const home=member.page.frameLocator('iframe');
   await expect(home.locator('[data-template="campaign-plan"]')).toHaveCount(0);
   await member.page.goto(`${frame}/templates?category=marketing`);
   const tile=home.locator('[data-template="campaign-plan"]');
   await expect(tile).toContainText(t.builtInCampaignPlan);
   await expect(tile).toContainText(t.templateCategoryMarketing);
   // Made from it as from the Company's own template: its name and visibility, and the board opens with its lists in order.
   await tile.getByText(t.useTemplate,{exact:true}).click();
   await tile.getByLabel(t.boardName,{exact:true}).fill(`Spring launch ${language}`);
   await member.page.screenshot({path:test.info().outputPath(`campaign-plan-${language}.png`)});
   await tile.getByRole('button',{name:t.copyBoardButton,exact:true}).click();
   const board=member.page.frameLocator('iframe');
   await expect(board.locator('#board-name')).toHaveText(`Spring launch ${language}`);
   const lists=['campaignPlanGoal','campaignPlanIdeas','campaignPlanMaking','campaignPlanReview','campaignPlanScheduled','campaignPlanLive','campaignPlanResults'].map(key=>t[key]);
   const madeAt=()=>member.page.frames().map(one=>/\/addon\/b\/([0-9a-f-]{36})/.exec(one.url())?.[1]).find(Boolean);
   await expect.poll(madeAt).toBeTruthy();
   const id=madeAt()!;
   const read=(await call(member.request,'GET',`boards/${id}`)).body as {name:string,lists:{name:string,cards:unknown[]}[]};
   expect(read.name).toBe(`Spring launch ${language}`);
   // Its maker is its one member, its Admin.
   expect(query(`select person_id||' '||role from plan_board.members where board_id='${id}'`).trim()).toBe(`${people.manager} admin`);
   expect(read.lists.map(list=>[list.name,list.cards.length])).toEqual(lists.map(name=>[name,0]));
   // Its first entry names the template it was made from.
   const [made]=((await call(member.request,'GET',`boards/${id}/activity`)).body as {kind:string,after:Record<string,unknown>}[]).slice(-1);
   expect(made).toMatchObject({kind:'board.created',after:{name:`Spring launch ${language}`,visibility:'company',fromTemplate:'campaign-plan'}});
  } finally {
   await member.context.close();
   query(`update public.people set language='en' where id='${people.manager}'`);
  }
 });
}
