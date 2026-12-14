import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dbContainerOf, photosHostOf, serverLogOf } from './lane.mjs';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

// #1398: a board brought in from another product's export. The Company's Administrator reads the export, matches each of
// its people to a person of the Company, a Guest to invite or their name only before anything is written, and imports it
// as a new board: its lists, open and archived cards, positions, labels, dates, checklists, comments with their authors
// and dates, attachments, covers and Custom Field values. The attachments' files are fetched by gtmworks's gate with a key
// and a token used once and kept nowhere, from a fake source on the lane's own address (tests/lane.mjs photosHostOf, as
// the browser suite's playwright.config.ts names it). A report says what came in and what did not, and why. A Guest
// invited by the import who joins takes over what they wrote and the cards they were on. Through gtmworks's gate, in
// English and in Arabic right to left.
const people={ owner:'20000000-0000-0000-0000-000000000001', manager:'20000000-0000-0000-0000-000000000002' };
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const catalogues=cataloguesOf('addons/plan-board/messages');
const en=catalogues.en;
const ar=catalogues.ar;
const fill=(said:string,...values:Array<string|number>)=>said.replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
const fixture='tests/fixtures/plan-board-import/lab-board.json';
const exported=JSON.parse(readFileSync(fixture,'utf8'));
// The export's people as its page offers them: its members, and whoever wrote on it without being one. Read from the
// fixture itself: the Add-on's modules are imported only by the Add-on, since a spec that loads one through Playwright's
// own loader hands that copy to a later spec of the same worker that loads the Add-on's store (plan-board-erase.spec.ts).
type SourcePerson={id:string,fullName:string};
const sourcePeople=[...new Map([...exported.members as SourcePerson[],...(exported.actions as Array<{memberCreator?:SourcePerson}>).flatMap(action=>action.memberCreator?[action.memberCreator]:[])]
 .map(one=>[one.id,{id:one.id,name:one.fullName}])).values()];
const personNamed=(name:string)=>sourcePeople.find(one=>one.name===name)!.id;
/** How the export's people are matched: one to a Company person, one invited as a Guest, two by their name. */
const matches={[personNamed('Nour Adel')]:{person:people.manager},[personNamed('Karim Fawzy')]:{guest:'karim.import@example.com',role:'member'},
 [personNamed('Salma Reda')]:{name:true},[personNamed('Hady Samir')]:{name:true}};
const key='e2e-import-key-1398', token='e2e-import-token-1398';
const password='guest-password-1398';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');

// The fake source: each card's uploaded file at the path the export names, given only to the right key and token. It
// remembers what it was asked, with which authorization.
const asked:Array<{path:string,authorization:string}>=[];
let fake:Server;
test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=createServer((request,response)=>{
  const path=new URL(request.url??'/','http://source').pathname;
  const authorization=String(request.headers.authorization??'');
  asked.push({path,authorization});
  if(authorization!==`OAuth oauth_consumer_key="${key}", oauth_token="${token}"`) return response.writeHead(401).end();
  if(path.endsWith('/download/brief%20cover.png')) return response.writeHead(200,{'content-type':'image/png','content-length':String(png.length)}).end(png);
  if(path.endsWith('/download/script.pdf')) return response.writeHead(200,{'content-type':'application/pdf'}).end('%PDF-1.4 e2e');
  response.writeHead(404).end();
 });
 await new Promise<void>(resolve=>fake.listen(8646,photosHostOf(),()=>resolve()));
});
test.afterAll(async()=>{ await new Promise(resolve=>fake?.close(resolve)); });

async function signedIn(browser:Browser,email:string) {
 const context=await browser.newContext({viewport:{width:1400,height:1000}});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page,request:page.request};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown,headers:Record<string,string>={}) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:{...(body===undefined?{}:{'content-type':'application/json'}),...headers},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
const count=async (sql:string)=>Number((await laneRowsAsync(`select count(*)::int as n from ${sql}`))[0].n);
/** Claims a Guest link as a new person, as the join page's form sends it: the context is then signed in as them. */
async function claimed(browser:Browser,secret:string,name:string,email:string) {
 const context=await browser.newContext({viewport:{width:1280,height:800}});
 const answer=await context.request.post('/join/submit',{form:{code:secret,name,email,password,confirm:password,language:'en'},maxRedirects:0});
 return {context,answer};
}

test('through the gate, the Company\'s Administrator matches an export\'s people and imports it as a new board, its files fetched once with a key kept nowhere, and a Guest who joins takes over what they wrote (#1398)',async({browser})=>{
 const owner=await signedIn(browser,'omar@example.com');
 const manager=await signedIn(browser,'manager@example.com');
 const contexts=[owner.context,manager.context];
 try {
  const boards=async ()=>(await count('plan_board.boards'));
  const before=await boards();
  // Only the Company's Administrator reads or imports an export: a Manager is refused, and nothing is written.
  expect(await call(manager.request,'POST','imports/preview',exported)).toEqual({status:403,body:{error:'adminOnly'}});
  expect(await call(manager.request,'POST','imports',{exported,matches:{},name:'Lab'})).toEqual({status:403,body:{error:'adminOnly'}});

  // The preview lists every person of the export, a board's Member or someone who only wrote on it, and writes nothing.
  const preview=await call(owner.request,'POST','imports/preview',exported);
  expect(preview.status).toBe(200);
  expect(preview.body.people.map((one:{name:string})=>one.name).sort()).toEqual(['Hady Samir','Karim Fawzy','Nour Adel','Salma Reda']);
  expect(preview.body.company.map((one:{id:string})=>one.id)).toContain(people.manager);
  expect(preview.body.counts.cards).toEqual({in:7,out:0});
  // The install lists the export's host (PLAN_BOARD_IMPORT_HOSTS, playwright.config.ts): a key may go there.
  expect([preview.body.host,preview.body.keys]).toEqual(['boards.example',true]);
  expect(await boards()).toBe(before);

  // A person left unmatched, a Guest's bad email or someone of the Company named as a Guest refuse the whole import.
  expect(await call(owner.request,'POST','imports',{exported,matches:{...matches,[personNamed('Hady Samir')]:undefined},name:'Lab'})).toEqual({status:400,body:{error:'matchMissing'}});
  expect(await call(owner.request,'POST','imports',{exported,matches:{...matches,[personNamed('Karim Fawzy')]:{guest:'not an email',role:'member'}},name:'Lab'})).toEqual({status:400,body:{error:'emailInvalid'}});
  expect(await call(owner.request,'POST','imports',{exported,matches:{...matches,[personNamed('Karim Fawzy')]:{guest:'MANAGER@example.com',role:'member'}},name:'Lab'})).toEqual({status:409,body:{error:'personInCompany'}});
  expect(await boards()).toBe(before);

  const made=await call(owner.request,'POST','imports',{exported,matches,name:'Lab content plan'});
  expect(made.status).toBe(201);
  const board=made.body.board as string;
  expect(made.body.guests.map((one:{email:string,role:string})=>[one.email,one.role])).toEqual([['karim.import@example.com','member']]);
  const secret=/^\/join#code=([a-f0-9]{64})$/.exec(made.body.guests[0].link)?.[1]??'';
  expect(secret).toBeTruthy();

  // What came in: the lists (one archived) in order, the open and archived cards, labels, checklists and their items, the
  // comments at their own dates by the person they were matched to or by name, the attachments and the field values.
  const lists=(await laneRowsAsync(`select name,archived_at is not null as archived from plan_board.lists where board_id='${board}' order by position`));
  expect(lists).toEqual([{name:'Ideas',archived:false},{name:'Doing',archived:false},{name:'Review',archived:false},{name:'Old ideas',archived:true}]);
  // Doing brought a card limit, so List Limits comes in on and the limit shows as it did (#2449).
  expect((await laneRowsAsync(`select b.list_limits,l.card_limit from plan_board.boards b join plan_board.lists l on l.board_id=b.id where b.id='${board}' and l.name='Doing'`))).toEqual([{list_limits:true,card_limit:5}]);
  expect((await count(`plan_board.cards where board_id='${board}'`))).toBe(7);
  expect((await count(`plan_board.cards where board_id='${board}' and archived_at is not null`))).toBe(1);
  // A card is added when Trello says it was (#2940): Podcast idea's id holds 3 June 2025, 08:15, the time Share's footer
  // says (plan-board-card-actions.spec.ts reads it there); one whose id holds no time is added now.
  expect((await laneRowsAsync(`select to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS') as at from plan_board.cards where board_id='${board}' and name='Podcast idea'`))[0].at).toBe('2025-06-03T08:15:00');
  expect((await count(`plan_board.cards where board_id='${board}' and name='Ramadan series' and created_at > now() - interval '1 hour'`))).toBe(1);
  expect((await count(`plan_board.labels where board_id='${board}'`))).toBe(5);
  expect((await count(`plan_board.checklists where board_id='${board}'`))).toBe(2);
  expect((await count(`plan_board.attachments where board_id='${board}'`))).toBe(4);
  const comments=(await laneRowsAsync(`select c.person_id as person,c.author_name as name,c.made_at as at,c.body from plan_board.comments c where c.board_id='${board}' order by c.made_at`));
  expect(comments.map(one=>[one.person,one.name,new Date(String(one.at)).toISOString()])).toEqual([
   [null,'Karim Fawzy','2026-11-12T10:15:00.000Z'],[people.manager,null,'2026-11-13T11:00:00.000Z'],[null,'Hady Samir','2026-11-14T12:00:00.000Z'],[null,'Salma Reda','2026-11-16T09:45:00.000Z']]);
  // The Administrator who imported it is its Admin, and the person Nour was matched to is on it.
  expect((await laneRowsAsync(`select person_id as person from plan_board.members where board_id='${board}' order by person_id`)).map(one=>one.person)).toEqual([people.owner,people.manager]);
  expect((await laneRowsAsync(`select kind,after->>'from' as "from" from plan_board.activity where board_id='${board}' and kind<>'guest.invited'`))).toEqual([{kind:'board.imported',from:'Lab content plan'}]);

  // The report: counts in and out, and every item that did not come in with why.
  const report=await call(owner.request,'GET',`imports/${board}`);
  expect(report.status).toBe(200);
  expect(report.body.report.counts.comments).toEqual({in:4,out:1});
  expect(report.body.report.missed).toEqual(expect.arrayContaining([{part:'comments',name:'Deleted card',why:'noCard'},{part:'files',name:'old upload.png',why:'fileElsewhere'},
   {part:'votes',name:'Ramadan series',why:'votesOut'}]));
  expect(report.body.files).toHaveLength(2);
  const fileOf=async (name:string)=>String((await laneRowsAsync(`select id from plan_board.attachments where board_id='${board}' and name='${name}'`))[0].id);
  const [cover,script]=[await fileOf('brief cover.png'),await fileOf('script.pdf')];
  expect(report.body.files.map((file:{id:string})=>file.id).sort()).toEqual([cover,script].sort());
  expect(report.body.files.every((file:{failed:string|null})=>file.failed===null)).toBe(true);
  // Where a key given for them is sent: the host of the export's own board, shown beside the key.
  expect(report.body.host).toBe('boards.example');

  // Only the Administrator brings a file in, and only with a key and a token the gate takes.
  expect(await call(manager.request,'POST',`imports/${board}/files/${cover}`,undefined,{'x-plan-board-import-key':key,'x-plan-board-import-token':token})).toEqual({status:403,body:{error:'adminOnly'}});
  expect(await call(owner.request,'POST',`imports/${board}/files/${cover}`)).toEqual({status:400,body:{error:'importKeyInvalid'}});
  expect(await call(owner.request,'POST',`imports/${board}/files/${cover}`,undefined,{'x-plan-board-import-key':'no spaces here','x-plan-board-import-token':token})).toEqual({status:400,body:{error:'importKeyInvalid'}});
  expect(asked).toEqual([]);

  // A key the source refuses leaves that file waiting, with why its try failed; the right key brings both in, an image as its cover.
  const wrong=await call(owner.request,'POST',`imports/${board}/files/${script}`,undefined,{'x-plan-board-import-key':'wrong-key-1398','x-plan-board-import-token':token});
  expect(wrong.status).toBe(200);
  expect(wrong.body.failed).toBe('refused');
  const waitingStill=await call(owner.request,'GET',`imports/${board}`);
  expect(waitingStill.body.files).toEqual(expect.arrayContaining([{id:script,name:'script.pdf',failed:'refused'}]));
  expect(waitingStill.body.report.waiting).toBe(2);
  expect((await call(owner.request,'POST',`imports/${board}/files/${cover}`,undefined,{'x-plan-board-import-key':key,'x-plan-board-import-token':token})).status).toBe(200);
  expect((await call(owner.request,'POST',`imports/${board}/files/${script}`,undefined,{'x-plan-board-import-key':key,'x-plan-board-import-token':token})).status).toBe(200);
  const scriptPath=`/1/cards/00000000000000000000002c/attachments/000000000000000000000049/download/script.pdf`;
  expect(asked.map(one=>one.path)).toEqual([scriptPath,`/1/cards/000000000000000000000029/attachments/000000000000000000000047/download/brief%20cover.png`,scriptPath]);
  expect(asked[1].authorization).toBe(`OAuth oauth_consumer_key="${key}", oauth_token="${token}"`);
  const files=(await laneRowsAsync(`select a.name,a.file is not null as stored,a.url is null as "noLink",coalesce(c.cover_attachment=a.id,false) as cover from plan_board.attachments a join plan_board.cards c on c.id=a.card_id
   where a.board_id='${board}' and a.name in ('brief cover.png','script.pdf') order by a.name`));
  expect(files).toEqual([{name:'brief cover.png',stored:true,noLink:true,cover:true},{name:'script.pdf',stored:true,noLink:true,cover:false}]);
  const after=await call(owner.request,'GET',`imports/${board}`);
  expect(after.body.files).toEqual([]);
  expect(after.body.report.counts.files).toEqual({in:2,out:1});
  expect(after.body.report.missed).not.toEqual(expect.arrayContaining([expect.objectContaining({part:'files',name:'script.pdf'})]));
  // A file is fetched once: asked again it is no file of the import's.
  expect((await call(owner.request,'POST',`imports/${board}/files/${cover}`,undefined,{'x-plan-board-import-key':key,'x-plan-board-import-token':token})).status).toBe(404);
  expect(asked).toHaveLength(3);

  // The key and the token are kept nowhere: not in any row of the database, nor in the app's or the Add-on's log.
  const dump=(await promisify(execFile)('docker',['exec','-i',dbContainerOf(),'pg_dump','-U','supabase_admin','-d','postgres','--data-only','-n','plan_board','-n','public'],{encoding:'utf8',maxBuffer:256*1024*1024,timeout:60000})).stdout;
  expect(dump).toContain('Lab content plan');
  for(const secretPart of [key,token,'wrong-key-1398']) {
   expect(dump.includes(secretPart),secretPart).toBe(false);
   expect(readFileSync(serverLogOf(),'utf8').includes(secretPart),secretPart).toBe(false);
  }

  // A board of a host the install does not list: its files are links, and no key goes there, even sent straight to the gate.
  const elsewhere=JSON.parse(JSON.stringify(exported).replaceAll('boards.example','unlisted.example'));
  expect((await call(owner.request,'POST','imports/preview',elsewhere)).body.keys).toBe(false);
  const other=await call(owner.request,'POST','imports',{exported:elsewhere,matches:{...matches,[personNamed('Karim Fawzy')]:{name:true}},name:'Lab elsewhere'});
  expect(other.status).toBe(201);
  const otherReport=await call(owner.request,'GET',`imports/${other.body.board}`);
  expect([otherReport.body.host,otherReport.body.keys,otherReport.body.files.length]).toEqual(['unlisted.example',false,2]);
  const askedBefore=asked.length;
  expect(await call(owner.request,'POST',`imports/${other.body.board}/files/${otherReport.body.files[0].id}`,undefined,{'x-plan-board-import-key':key,'x-plan-board-import-token':token}))
   .toEqual({status:403,body:{error:'importHostNotAllowed'}});
  expect(asked).toHaveLength(askedBefore);
  expect((await call(owner.request,'GET',`imports/${other.body.board}`)).body.files).toHaveLength(2);

  // The Guest joins with their link: what they wrote is theirs, and they are on the cards they were on.
  const {context:guestContext,answer}=await claimed(browser,secret,'Karim Fawzy','karim.import@example.com');
  contexts.push(guestContext);
  expect(answer.status()).toBe(303);
  const guest=String((await laneRowsAsync(`select id from auth.users where email='karim.import@example.com'`))[0].id);
  // Their first read of the Add-on settles their arrival, as for any Guest a board invited.
  expect((await call(guestContext.request,'GET',`boards/${board}`)).status).toBe(200);
  expect((await laneRowsAsync(`select person_id as person,author_name as name,author_link as link from plan_board.comments where board_id='${board}' and made_at='2026-11-12T10:15:00Z'`)))
   .toEqual([{person:guest,name:null,link:null}]);
  expect((await count(`plan_board.card_members m join plan_board.cards c on c.id=m.card_id where c.board_id='${board}' and c.name='Ramadan series' and m.person_id='${guest}'`))).toBe(1);
  expect((await count(`plan_board.import_card_guests where board_id='${board}'`))).toBe(0);
 } finally {
  for(const context of contexts) await context.close();
 }
});

test('a Guest the import invited who is made a Member before their first request takes over what they wrote, and the cards they were on once they are on the board (#1398)',async({browser})=>{
 const owner=await signedIn(browser,'omar@example.com');
 const contexts=[owner.context];
 try {
  const email='karim.member@example.com';
  const made=await call(owner.request,'POST','imports',{exported,matches:{...matches,[personNamed('Karim Fawzy')]:{guest:email,role:'member'}},name:'Lab for a Member'});
  expect(made.status).toBe(201);
  const board=made.body.board as string;
  const secret=/^\/join#code=([a-f0-9]{64})$/.exec(made.body.guests[0].link)?.[1]??'';
  const {context,answer}=await claimed(browser,secret,'Karim Fawzy',email);
  contexts.push(context);
  expect(answer.status()).toBe(303);
  const person=String((await laneRowsAsync(`select id from auth.users where email='${email}'`))[0].id);
  const company=String((await laneRowsAsync(`select company_id from plan_board.boards where id='${board}'`))[0].company_id);
  // Made a Member before they ever reach the Plan board: no invitation puts them on the board.
  await query(`insert into public.members(company_id,person_id,role) values('${company}','${person}','contributor')`);
  const ramadan=`plan_board.card_members m join plan_board.cards c on c.id=m.card_id where c.board_id='${board}' and c.name='Ramadan series' and m.person_id='${person}'`;
  expect((await call(context.request,'GET','boards')).status).toBe(200);
  // What they wrote is theirs at once; the card they were on waits, as a card holds only people on its board.
  expect((await laneRowsAsync(`select person_id as person,author_name as name,author_link as link from plan_board.comments where board_id='${board}' and made_at='2026-11-12T10:15:00Z'`)))
   .toEqual([{person,name:null,link:null}]);
  expect((await count(`plan_board.members where board_id='${board}' and person_id='${person}'`))).toBe(0);
  expect((await count(ramadan))).toBe(0);
  expect((await count(`plan_board.import_card_guests where board_id='${board}'`))).toBe(1);
  // Added to the board, their next request puts them on that card.
  await query(`insert into plan_board.members(company_id,board_id,person_id,role,added_by) values('${company}','${board}','${person}','member','${people.owner}')`);
  expect((await call(context.request,'GET',`boards/${board}`)).status).toBe(200);
  expect((await count(ramadan))).toBe(1);
  expect((await count(`plan_board.import_card_guests where board_id='${board}'`))).toBe(0);
 } finally {
  for(const context of contexts) await context.close();
 }
});

test('on the import page, a board of a host the install does not list for keys has its key fields switched off, with why (#1398)',async({browser})=>{
 const owner=await signedIn(browser,'omar@example.com');
 try {
  const inner=owner.page.frameLocator('iframe');
  await inner.getByRole('link',{name:en.importBoard}).click();
  const elsewhere=JSON.stringify(exported).replaceAll('boards.example','unlisted.example');
  await inner.locator('#import-file').setInputFiles({name:'board.json',mimeType:'application/json',buffer:Buffer.from(elsewhere)});
  await inner.getByRole('button',{name:en.importRead}).click();
  await expect(inner.locator('#import-key-host')).toContainText('unlisted.example');
  await expect(inner.locator('#import-key-off')).toHaveText(en.importKeyNotAllowed);
  await expect(inner.locator('#import-key')).toBeDisabled();
  await expect(inner.locator('#import-token')).toBeDisabled();
 } finally {
  await owner.context.close();
 }
});

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`the Company's Administrator imports a board on its page, matching its people, and reads what came in, in ${language==='en'?'English':'Arabic'} (#1398)`,async({browser})=>{
  // The journey is 20 s on a quiet runner; the board's cold load at its end may take 45 s of its own on a loaded one.
  test.setTimeout(120_000);
  await query(`update public.people set language='${language}' where id='${people.owner}'`);
  const owner=await signedIn(browser,'omar@example.com');
  try {
   const inner=owner.page.frameLocator('iframe');
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   await inner.getByRole('link',{name:t.importBoard}).click();
   await inner.locator('#import-file').setInputFiles(fixture);
   await inner.getByRole('button',{name:t.importRead}).click();
   // Every person of the export is offered a match before anything is written.
   for(const one of sourcePeople) await expect(inner.locator(`#match-${one.id}`)).toBeVisible();
   await expect(inner.locator(`#match-${personNamed('Nour Adel')}`)).toHaveValue('name');
   await inner.locator(`#match-${personNamed('Nour Adel')}`).selectOption(`person:${people.manager}`);
   // A Guest's email is asked only of someone invited as one.
   await expect(inner.locator(`#guest-${personNamed('Karim Fawzy')}`)).toBeDisabled();
   await inner.locator(`#match-${personNamed('Karim Fawzy')}`).selectOption('guest');
   await expect(inner.locator('#import-key-host')).toContainText('boards.example');
   await expect(inner.locator('#import-key')).toBeEnabled();
   await expect(inner.locator('#import-key-off')).toHaveCount(0);
   await inner.locator(`#guest-${personNamed('Karim Fawzy')}`).fill(`karim.${language}@example.com`);
   await inner.locator('#import-name').fill(`Lab ${language}`);
   await owner.page.screenshot({path:test.info().outputPath(`import-matching-${language}.png`),fullPage:true});
   // No key: the files wait, each attachment a link until a key brings them in.
   await inner.getByRole('button',{name:t.importStart,exact:true}).click();
   await expect(inner.locator('#import-counts')).toBeVisible();
   await expect(inner.locator('#import-counts tr[data-part="cards"] td').first()).toHaveText('7');
   await expect(inner.locator('#import-guests input')).toHaveValue(/\/join#code=[a-f0-9]{64}$/);
   await expect(inner.getByText(fill(t.importWaiting,2))).toBeVisible();
   await expect(inner.locator('body')).not.toContainText('null');
   await expect(inner.getByRole('heading',{name:t.importMissedTitle})).toBeVisible();
   await expect(inner.getByText(t.importWhyNoCard,{exact:false})).toBeVisible();
   // The files brought in later with the key, which the page forgets once they are in. The report read after them is
   // lost once: the Guest's link stays on the page, shown once, with a way to read the report again.
   let reads=0;
   await owner.page.route(/\/api\/imports\/[0-9a-f-]{36}$/,route=>route.request().method()==='GET'&&++reads===2?route.abort():route.fallback());
   await inner.locator('#import-key').fill(key);
   await inner.locator('#import-token').fill(token);
   await inner.getByRole('button',{name:t.importBringFiles}).click();
   await expect(inner.getByText(t.importReportFailed)).toBeVisible();
   await expect(inner.locator('#import-guests input')).toHaveValue(/\/join#code=[a-f0-9]{64}$/);
   await expect(inner.locator('#import-key')).toHaveCount(0);
   await inner.getByRole('button',{name:t.importRetry}).click();
   await expect(inner.locator('#import-counts tr[data-part="files"] td').first()).toHaveText('2');
   await expect(inner.locator('#import-guests input')).toHaveValue(/\/join#code=[a-f0-9]{64}$/);
   await expect(inner.locator('#import-key')).toHaveCount(0);
   await owner.page.screenshot({path:test.info().outputPath(`import-report-${language}.png`),fullPage:true});
   await inner.locator('#import-open').click();
   // The board's page is read from nothing: its 137 files each go through the gate, and the board is read once the last
   // module is in. That took 9.3 to 9.8 s from this click on a shard whose four lanes ran this file together (#2686, traces
   // of run 48844935182), where every wait gets 10 s, so the first draw is given the time its own load needs.
   await expect(inner.locator('.list-name',{hasText:'Ideas'})).toBeVisible({timeout:45_000});
   for(const name of ['Doing','Review']) await expect(inner.locator('.list-name',{hasText:name})).toBeVisible();
   await expect(inner.getByText('Ramadan series')).toBeVisible();
   await owner.page.screenshot({path:test.info().outputPath(`import-board-${language}.png`)});
  } finally {
   await owner.context.close();
   await query(`update public.people set language='en' where id='${people.owner}'`);
  }
 });
}
