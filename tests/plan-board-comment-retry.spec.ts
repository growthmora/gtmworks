import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import { spawn } from 'node:child_process';
import http from 'node:http';
import type { APIRequestContext, Browser, Route } from '@playwright/test';
import { signIn } from './sign-in';
import { portOf } from './lane.mjs';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { exactlyOnce, refusedWithNothing } from '../scripts/comment-retry-verdict.mjs';

// #3522 (parent #3498, the NO-GO of #3502): a comment whose answer was lost is sent again without writing it twice. Each
// comment a Member means to write carries one request key from its page through gtmworks's gate to the Add-on's store,
// which writes it once for that key in the comment's own transaction and answers every later attempt with the comment it
// wrote; what it wrote is counted here on the real database, apart from what each attempt was answered: the comments,
// their history entries (the activity, which the board's socket and every rule read) and the notifications they told.
// Synthetic people of the seed alone, the lane's own database, no outside delivery. The fixture is fixed (no randomness
// but the keys, which are made here and named in the run's notes by their order alone), and replays with
// `npx playwright test tests/plan-board-comment-retry.spec.ts`; the install's pair proof (scripts/check-install-pair-handoff.mjs)
// sends its lost acknowledgement with the same key contract on real ingress.
const people={
 omar:'20000000-0000-0000-0000-000000000001', manager:'20000000-0000-0000-0000-000000000002', reviewer:'20000000-0000-0000-0000-000000000003',
};
const aleem='10000000-0000-0000-0000-000000000003';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const en=cataloguesOf('addons/plan-board/messages').en;
const fillIn=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame) {
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page,request:page.request};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown,base=addon) {
 const answer=await request.fetch(`${base}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
/** An answer's JSON, or its text when it is none (the gate's missing page). */
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
type Answer=Awaited<ReturnType<typeof call>>;
/**
 * One attempt replayed through a fresh Add-on store process on the lane's database, with the Add-on's own role
 * (scripts/comment-retry-replay.mjs): the Add-on as it is after a restart, with nothing of an earlier attempt in memory.
 */
function afterRestart(attempt:{by:{company:string,person:string,role:string},card:string,body:{body:string,request:string}}) {
 return new Promise<{status:number,answer?:Record<string,unknown>,error?:string}>((resolve,reject)=>{
  const child=spawn(process.execPath,['scripts/comment-retry-replay.mjs',`postgresql://plan_board:plan-board-local@127.0.0.1:${portOf('db')}/postgres`],{stdio:['pipe','pipe','inherit']});
  let out='';
  child.stdout.on('data',chunk=>{ out+=chunk; });
  child.on('error',reject);
  child.on('exit',code=>{ if(code===0) resolve(JSON.parse(out)); else reject(new Error(`the replay exited ${code}`)); });
  child.stdin.end(JSON.stringify(attempt));
 });
}
/** A text as an SQL literal that needs no escaping. */
const literal=(text:string)=>`$said$${text}$said$`;
/**
 * What the comments with these words on this card wrote, read on the database in a session of its own: the comments, the
 * history entries that recorded them (`comment.added`) and the notifications those entries told.
 */
async function effects(card:string,words:string) {
 const [row]=await laneRowsAsync<{comments:number,history:number,told:number}>(`with c as (select id from plan_board.comments where card_id='${card}' and body=${literal(words)}),
  a as (select id from plan_board.activity where kind='comment.added' and card_id='${card}' and after->>'comment' in (select id::text from c))
  select (select count(*) from c)::int as comments,(select count(*) from a)::int as history,
   (select count(*) from plan_board.notifications where activity_id in (select id from a))::int as told`);
 return row;
}
/** What an attempt was answered, as the verdicts read it (scripts/comment-retry-verdict.mjs): its status and the comment it names. */
const answered=(one:Answer)=>({status:one.status,comment:typeof one.body?.id==='string'?one.body.id as string:null,body:one.body});
/** What one comment wrote, by its id: itself, its `comment.added` history entries and the notifications they told. */
async function effectsOf(comment:string) {
 const [row]=await laneRowsAsync<{comments:number,history:number,told:number}>(`with a as (select id from plan_board.activity where kind='comment.added' and after->>'comment'='${comment}')
  select (select count(*) from plan_board.comments where id='${comment}')::int as comments,(select count(*) from a)::int as history,
   (select count(*) from plan_board.notifications where activity_id in (select id from a))::int as told`);
 return row;
}
/** Each attempt and what it was answered, in order, with its key named by the order it was first sent in: no id or text. */
function attemptsLog() {
 const keys=new Map<string,string>();
 const lines:string[]=[];
 return {lines,
  keyOf:(key:string)=>{ if(!keys.has(key)) keys.set(key,`k${keys.size+1}`); return keys.get(key) as string; },
  note(line:string) { lines.push(line); },
  /** A verdict, noted with its name and reason, as its word. */
  judged(name:string,{verdict,reason}:{verdict:string,reason:string}) { lines.push(`${name}: ${verdict.toUpperCase()}, ${reason}`); return verdict; },
 };
}

test('through the gate, a comment sent again with its key is written once and answered with the first, a key is the person\'s own for one card and one text, and access is asked on every attempt',async({browser},testInfo)=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 // The same Member from a second browser: a reconnect, a new session of the same person.
 const again=await signedIn(browser,'manager@example.com');
 const outsider=await signedIn(browser,'multi@example.com');
 const log=attemptsLog();
 try {
  // A private board: its Admin, and a Member who comments. A Contributor of the Company is not on it.
  const board=(await call(admin.request,'POST','boards',{name:'Retry',visibility:'private'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Brief'})).body.id as string;
  const second=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Second'})).body.id as string;
  // The comment mentions the Admin, so writing it tells one person: its fan-out, counted with it.
  const words=`Ready for review, [@مراجع](mention:${people.reviewer})`;

  // The baseline, as before #3522 and as a page older than it still sends (no key): an answer lost and the comment sent
  // again writes it twice, its history twice and its notification twice. This is the duplicate the check must catch.
  const baseline=`${words} (no key)`;
  const plain=[];
  for(let attempt=0;attempt<2;attempt++) plain.push(answered(await call(member.request,'POST',`cards/${card}/comments`,{body:baseline})));
  expect(plain.map(one=>one.status)).toEqual([201,201]);
  expect(await effects(card,baseline)).toEqual({comments:2,history:2,told:2});
  expect(log.judged('broken fixture, no key (the baseline)',exactlyOnce({toldEach:1,attempts:plain,durable:await effects(card,baseline)}))).toBe('fail');

  // With a key: the second attempt, as after a lost answer, is answered with the comment the first wrote, and says it
  // changed nothing (entries 0), so the page counts no change of it on the socket.
  const key=crypto.randomUUID();
  const first=await call(member.request,'POST',`cards/${card}/comments`,{body:words,request:key});
  expect(first.status).toBe(201);
  expect(first.body).toMatchObject({card,body:words,person:{id:people.manager},mentions:[{id:people.reviewer}]});
  expect(first.body.entries).toBeUndefined();
  const retried=await call(member.request,'POST',`cards/${card}/comments`,{body:words,request:key});
  expect(retried.status).toBe(201);
  expect(retried.body).toEqual({...first.body,entries:0});
  expect(await effects(card,words)).toEqual({comments:1,history:1,told:1});
  expect(log.judged(`${log.keyOf(key)}, sent again after its answer`,exactlyOnce({toldEach:1,attempts:[first,retried].map(answered),durable:await effects(card,words)}))).toBe('pass');

  // From a reconnect (another session of the Member) and many at once: every attempt is answered with that comment.
  const sends=await Promise.all([member,again,member,again,member,again].map(one=>call(one.request,'POST',`cards/${card}/comments`,{body:words,request:key})));
  expect(sends.map(one=>[one.status,one.body.id])).toEqual(Array(6).fill([201,first.body.id]));
  expect(await effects(card,words)).toEqual({comments:1,history:1,told:1});
  expect(log.judged(`${log.keyOf(key)}, 6 more at once from 2 sessions`,exactlyOnce({toldEach:1,attempts:[first,retried,...sends].map(answered),durable:await effects(card,words)}))).toBe('pass');

  // A broken fixture: the comment's history entry written a second time, as a store that recorded a repeat would. The
  // check catches it on the database, and the entry is taken out again.
  const extra=await query(`insert into plan_board.activity(company_id,board_id,list_id,card_id,person_id,kind,before,after)
   select company_id,board_id,list_id,card_id,person_id,kind,before,after from plan_board.activity where kind='comment.added' and after->>'comment'='${first.body.id}' returning id`);
  expect(log.judged('broken fixture, its history entry twice',exactlyOnce({toldEach:1,attempts:[first,retried].map(answered),durable:await effects(card,words)}))).toBe('fail');
  await query(`delete from plan_board.activity where id=${Number(extra)}`);
  expect(await effects(card,words)).toEqual({comments:1,history:1,told:1});

  // A retry that races the first attempt's commit: another transaction holds the board until a fresh key's first attempt
  // and its retry are both seen waiting on it (or 20 s pass); they then take the board one after the other, and the retry
  // is answered with what the first committed, never written again. Each step waits on the database's own state.
  const raced=crypto.randomUUID(), racedWords=`${words} (raced)`;
  const waiting=`(select count(*) from pg_stat_activity where wait_event_type='Lock' and query like '%plan_board.boards%')`;
  // One psql call is one transaction: the board stays held until the function returns how many attempts it saw waiting.
  const held=query(`create function pg_temp.hold_board() returns int language plpgsql as $hold$ declare since timestamptz:=clock_timestamp(); begin
   perform 1 from plan_board.boards where id='${board}' for update;
   -- The activity a transaction reads is a snapshot of its first read: cleared each round, so new waiters are seen.
   loop perform pg_stat_clear_snapshot(); exit when ${waiting}>=2 or clock_timestamp()-since>interval '20 seconds'; perform pg_sleep(0.05); end loop;
   return ${waiting}; end $hold$; select pg_temp.hold_board();`)
  // The holder has the board: its statement is running, so the requests below find the board taken.
  await expect.poll(async()=>(await laneRowsAsync<{n:number}>(`select count(*)::int as n from pg_stat_activity where state='active' and pid<>pg_backend_pid()
   and query like '%pg_temp.hold'||'_board()%'`))[0].n).toBe(1);
  const racing=await Promise.all([member,again].map(one=>call(one.request,'POST',`cards/${card}/comments`,{body:racedWords,request:raced})));
  expect(Number(await held)).toBe(2);
  expect(racing.map(one=>one.status)).toEqual([201,201]);
  expect(racing[0].body.id).toBe(racing[1].body.id);
  expect(racing.filter(one=>one.body.entries===0)).toHaveLength(1);
  expect(await effects(card,racedWords)).toEqual({comments:1,history:1,told:1});
  expect(log.judged(`${log.keyOf(raced)}, a retry racing the first attempt's commit`,exactlyOnce({toldEach:1,attempts:racing.map(answered),durable:await effects(card,racedWords)}))).toBe('pass');

  // The same words written again on purpose are another comment: the page makes a new key for each comment it means.
  const twice=await call(member.request,'POST',`cards/${card}/comments`,{body:words,request:crypto.randomUUID()});
  expect(twice.status).toBe(201);
  expect(twice.body.id).not.toBe(first.body.id);
  expect(await effects(card,words)).toEqual({comments:2,history:2,told:2});
  expect(log.judged('the same words again with a new key',exactlyOnce({meant:2,toldEach:1,attempts:[first,twice].map(answered),durable:await effects(card,words)}))).toBe('pass');
  /**
   * An attempt that must be refused, judged with the counts read around it: those of the card and the words it was sent
   * with, so a comment it wrote anywhere it was aimed is seen.
   */
  const refusedAs=async(name:string,attempt:()=>Promise<Answer>,on=card,attempted=words)=>{
   const before=await effects(on,attempted), sent=await attempt();
   expect(log.judged(name,refusedWithNothing({attempt:answered(sent),before,after:await effects(on,attempted)}))).toBe('pass');
   return sent;
  };

  // A key sent with other words, or for another card, is refused and answers nothing of what it wrote.
  for(const [body,on] of [[{body:`${words}!`,request:key},card],[{body:words,request:key},second]] as const) {
   const refused=await refusedAs(`${log.keyOf(key)} with ${on===card?'other words':'another card'}`,()=>call(member.request,'POST',`cards/${on}/comments`,body),on,body.body);
   expect(refused).toEqual({status:409,body:{error:'requestReused'}});
  }
  expect((await call(member.request,'POST',`cards/${card}/comments`,{body:words,request:'not-a-key'}))).toEqual({status:400,body:{error:'requestInvalid'}});
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.comments where card_id='${second}'`))).toEqual([{n:0}]);

  // Another person's attempt with the Member's key is their own comment: it neither reads nor repeats the Member's.
  const theirs=await call(admin.request,'POST',`cards/${card}/comments`,{body:words,request:key});
  expect(theirs.status).toBe(201);
  expect(theirs.body.id).not.toBe(first.body.id);
  expect(theirs.body.person.id).toBe(people.reviewer);
  expect(theirs.body.entries).toBeUndefined();
  await call(admin.request,'DELETE',`comments/${theirs.body.id}`);
  log.note(`${log.keyOf(key)} sent by another person: their own new comment (201), none of the Member's`);

  // Someone who does not read the private board, or reads it in another Company, is refused before the key is looked at
  // (a Company Viewer writes no comment anywhere, refused before any board is read).
  expect((await refusedAs(`${log.keyOf(key)} from a Contributor off the private board`,()=>call(outsider.request,'POST',`cards/${card}/comments`,{body:words,request:key}))).status).toBe(404);
  await query(`insert into public.company_addons (company_id,addon,turned_on,changed_by) values ('${aleem}','plan-board',true,'${people.omar}')
   on conflict (company_id,addon) do update set turned_on=true`);
  const elsewhere=await signedIn(browser,'omar@example.com','/c/aleem/plan');
  try {
   const crossed=await refusedAs(`${log.keyOf(key)} from another Company`,()=>call(elsewhere.request,'POST',`cards/${card}/comments`,{body:words,request:key},'/c/aleem/plan/addon'));
   expect(crossed.status).toBe(404);
   expect(JSON.stringify(crossed.body)).not.toContain(first.body.id);
  } finally { await elsewhere.context.close(); }

  // An attempt that fails before its commit holds no key: a comment mentioning someone not on the board is refused after
  // its key was taken, and once that person is on the board the same key and words write it.
  const early=crypto.randomUUID(), earlyWords=`Over to [@عمر](mention:${people.omar})`;
  expect(await call(member.request,'POST',`cards/${card}/comments`,{body:earlyWords,request:early})).toEqual({status:400,body:{error:'mentionInvalid'}});
  expect(await effects(card,earlyWords)).toEqual({comments:0,history:0,told:0});
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.comment_requests where card_id='${card}' and comment_id is null`))).toEqual([{n:0}]);
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.omar,role:'observer'})).status).toBe(201);
  const later=await call(member.request,'POST',`cards/${card}/comments`,{body:earlyWords,request:early});
  expect(later.status).toBe(201);
  expect(later.body.entries).toBeUndefined();
  expect(await effects(card,earlyWords)).toEqual({comments:1,history:1,told:1});
  log.note(`${log.keyOf(early)}: refused before its commit (400), then the same key written (201); durable 1, 1, 1`);

  // After a restart: a fresh Add-on store process, with nothing of the first attempts in memory, answers the key with the
  // comment it wrote and writes nothing again.
  const rs='10000000-0000-0000-0000-000000000001';
  const restarted=await afterRestart({by:{company:rs,person:people.manager,role:'manager'},card,body:{body:words,request:key}});
  expect(restarted).toEqual({status:201,answer:{...first.body,entries:0}});
  expect(log.judged(`${log.keyOf(key)}, after a restart`,exactlyOnce({toldEach:1,attempts:[first,retried,{status:201,body:restarted.answer}].map(answered),
   durable:await effectsOf(first.body.id)}))).toBe('pass');
  expect(await effects(card,words)).toEqual({comments:2,history:2,told:2});

  // Two writers at once on the one pinned board, as two app generations reach the one Add-on during a switch: a fresh
  // key's attempts race through the gate (the app's routing) and through two other Add-on store processes together; then,
  // with those gone (routed back), once more through the gate. One comment, and every attempt answered with it.
  const paired=crypto.randomUUID(), pairedWords=`${words} (two writers)`;
  const sent={by:{company:rs,person:people.manager,role:'manager'},card,body:{body:pairedWords,request:paired}};
  const both=await Promise.all([
   ...[member,again,member].map(one=>call(one.request,'POST',`cards/${card}/comments`,sent.body)),
   ...[0,1].map(async()=>{ const replayed=await afterRestart(sent); return {status:replayed.status,body:replayed.answer??replayed.error}; }),
  ]);
  const routedBack=await call(member.request,'POST',`cards/${card}/comments`,sent.body);
  expect([...both,routedBack].map(one=>[one.status,(one.body as {id?:string}).id])).toEqual(Array(6).fill([201,both[0].body.id]));
  expect([...both,routedBack].filter(one=>(one.body as {entries?:number}).entries===undefined)).toHaveLength(1);
  expect(log.judged(`${log.keyOf(paired)}, through the gate and two other store processes at once, then the gate again`,
   exactlyOnce({toldEach:1,attempts:[...both,routedBack].map(answered),durable:await effects(card,pairedWords)}))).toBe('pass');

  // Access is asked again on every attempt: once the Member is off the board, their own key answers nothing.
  expect((await call(admin.request,'DELETE',`boards/${board}/members/${people.manager}`)).status).toBe(200);
  expect((await refusedAs(`${log.keyOf(key)} after the Member was removed from the board`,()=>call(member.request,'POST',`cards/${card}/comments`,{body:words,request:key}))).status).toBe(404);
  expect(await effects(card,words)).toEqual({comments:2,history:2,told:2});
  const removed=await afterRestart({by:{company:rs,person:people.manager,role:'manager'},card,body:{body:words,request:key}});
  expect(removed).toEqual({status:404,error:'notFound'});
  expect(await effects(card,words)).toEqual({comments:2,history:2,told:2});

  // Read fresh, as a new page and a new database session read them: each meant comment once, in order.
  const history=await call(admin.request,'GET',`cards/${card}/history`);
  const bodies=(history.body.comments as Array<{body:string}>).map(one=>one.body);
  expect(bodies.filter(one=>one===words)).toHaveLength(2);
  expect(bodies.filter(one=>one===racedWords)).toHaveLength(1);
  expect(bodies.filter(one=>one===earlyWords)).toHaveLength(1);
  const added=await laneRowsAsync<{comment:string}>(`select after->>'comment' as comment from plan_board.activity where card_id='${card}' and kind='comment.added' order by id`);
  expect(new Set(added.map(one=>one.comment)).size).toBe(added.length);
 } finally {
  await testInfo.attach('attempts-and-effects.txt',{body:log.lines.join('\n'),contentType:'text/plain'});
  for(const one of [admin,member,again,outsider]) await one.context.close().catch(()=>{});
 }
});

test('in the browser, a comment whose answer is lost after it was saved is sent again once and shown once; one lost twice is said maybe saved, shown from a fresh read, and Comment again answers it, as it does after a retry refused, and the same words again are another comment',async({browser},testInfo)=>{
 const author=await signedIn(browser,'manager@example.com');
 const reader=await signedIn(browser,'reviewer@example.com');
 const log=attemptsLog();
 try {
  const board=(await call(reader.request,'POST','boards',{name:'Lost answers'})).body.id as string;
  expect((await call(reader.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const list=(await call(reader.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(reader.request,'POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string;

  // The other person's page counts each comment that reaches it on the board's socket.
  const socketFrames:string[]=[];
  reader.page.on('websocket',socket=>socket.on('framereceived',({payload})=>{ if(typeof payload==='string'&&payload.includes('comment.added')) socketFrames.push(payload); }));
  for(const one of [author,reader]) await one.page.goto(`${frame}/c/${card}`);
  const mine=author.page.frameLocator('iframe'), theirs=reader.page.frameLocator('iframe');
  const open=mine.getByRole('dialog',{name:'Launch post'}), seen=theirs.getByRole('dialog',{name:'Launch post'});
  await expect(open.getByText(en.noComments)).toBeVisible();

  // The comment's request reaches the Add-on and is saved; its answer is then cut off on its way back, as a dropped
  // connection would, `drops` times.
  const attempts:Array<{request:string,body:string}>=[];
  // What each attempt was answered as the page saw it: lost (the answer dropped), or its status and the comment it names.
  const seenAs:Array<{status:number|'lost',comment?:string|null}>=[];
  let drops=1, refusals=0;
  const lose=async(route:Route)=>{
   if(route.request().method()!=='POST') return route.continue();
   const sent=route.request().postDataJSON() as {request:string,body:string};
   attempts.push(sent);
   // Once the drops are spent, an attempt may be refused before it reaches the Add-on, as a closed card would refuse it.
   if(drops===0&&refusals>0) {
    refusals--; seenAs.push({status:403,comment:null});
    log.note(`${log.keyOf(sent.request)}: refused 403 before it reached the Add-on`);
    return route.fulfill({status:403,json:{error:'forbidden'}});
   }
   const answer=await route.fetch();
   const named=(await answer.json().catch(()=>null))?.id??null;
   seenAs.push(drops>0?{status:'lost'}:{status:answer.status(),comment:named});
   if(drops>0) { drops--; log.note(`${log.keyOf(sent.request)}: answered ${answer.status()} after the save, the answer dropped`); return route.abort('connectionreset'); }
   log.note(`${log.keyOf(sent.request)}: answered ${answer.status()}, delivered`);
   return route.fulfill({response:answer});
  };
  await author.page.route('**/plan/addon/api/cards/*/comments',lose);
  const write=async(text:string)=>{
   const box=open.getByRole('textbox',{name:en.writeComment});
   // The box opens on its button (#2355), and closes to it once a comment is saved (#5455); one not saved stays.
   if(!await box.isVisible()) await open.getByRole('button',{name:en.writeComment}).click();
   await box.fill(text);
   await box.press('Control+Enter');
   return box;
  };

  // Lost once: sent again a second later with the same key, answered with the comment the first saved; shown once, with
  // nothing said failed.
  const words='Copy is final';
  const box=await write(words);
  await expect(box).toHaveCount(0);
  await expect(open.locator('.history-item.comment')).toHaveCount(1);
  await expect(open.locator('.history-item.comment').first()).toContainText(words);
  await expect(seen.locator('.history-item.comment')).toHaveCount(1);
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
  await expect(mine.getByText(en.saveFailed)).toHaveCount(0);
  expect(await effects(card,words)).toEqual({comments:1,history:1,told:0});
  expect(log.judged('lost once, sent again by the page',exactlyOnce({toldEach:0,attempts:seenAs.slice(0,2),durable:await effects(card,words)}))).toBe('pass');
  expect(socketFrames.filter(one=>one.includes(card))).toHaveLength(1);

  // Lost twice, the retry too: the page says the comment may have been saved, reads the card's history again (which shows
  // it), and keeps the words. Comment again sends the same key, and is answered with the comment the first attempt saved.
  const lostTwice='Publish on Monday';
  drops=2;
  await write(lostTwice);
  await expect(mine.getByText(en.commentUnconfirmed)).toBeVisible();
  await expect(box).toHaveValue(lostTwice);
  // The keyboard, which went to the card as the comment was sent, is back on the words that wait (#5455).
  await expect(box).toBeFocused();
  expect(await effects(card,lostTwice)).toEqual({comments:1,history:1,told:0});
  // The history read again shows it was saved, once, while the words wait in the box.
  await expect(open.locator('.history-item.comment').filter({hasText:lostTwice})).toHaveCount(1);
  await open.getByRole('button',{name:en.postComment,exact:true}).click();
  await expect(box).toHaveCount(0);
  await expect(open.locator('.history-item.comment').filter({hasText:lostTwice})).toHaveCount(1);
  expect(attempts.slice(2).map(one=>one.request)).toEqual(Array(3).fill(attempts[2].request));
  expect(attempts[2].request).not.toBe(attempts[0].request);
  expect(await effects(card,lostTwice)).toEqual({comments:1,history:1,told:0});
  expect(log.judged('lost twice, then Comment again',exactlyOnce({toldEach:0,attempts:seenAs.slice(2,5),durable:await effects(card,lostTwice)}))).toBe('pass');

  // Lost once, and its retry refused (as if the card were closed to comments meanwhile): whether the first attempt was
  // saved is still unknown, so the words keep their key through every refused press, and Comment again, once allowed, is
  // answered with the comment it saved.
  const refusedRetry='Ship the teaser';
  drops=1; refusals=1;
  await write(refusedRetry);
  await expect.poll(()=>seenAs.length).toBe(7);
  await expect(box).toHaveValue(refusedRetry);
  expect(await effects(card,refusedRetry)).toEqual({comments:1,history:1,told:0});
  // Comment pressed again while still refused: refused once more, and the key is still kept with the words.
  refusals=1;
  await open.getByRole('button',{name:en.postComment,exact:true}).click();
  await expect.poll(()=>seenAs.length).toBe(8);
  await expect(box).toHaveValue(refusedRetry);
  await open.getByRole('button',{name:en.postComment,exact:true}).click();
  await expect(box).toHaveCount(0);
  await expect(open.locator('.history-item.comment').filter({hasText:refusedRetry})).toHaveCount(1);
  expect(attempts.slice(5).map(one=>one.request)).toEqual(Array(4).fill(attempts[5].request));
  expect(await effects(card,refusedRetry)).toEqual({comments:1,history:1,told:0});
  expect(log.judged('lost once, its retry and the next press refused, then Comment again',exactlyOnce({toldEach:0,attempts:seenAs.slice(5,9),durable:await effects(card,refusedRetry)}))).toBe('pass');

  // The same words written again on purpose: another key, another comment.
  await write(words);
  await expect(box).toHaveCount(0);
  await expect(open.locator('.history-item.comment').filter({hasText:words})).toHaveCount(2);
  expect(attempts.at(-1)?.request).not.toBe(attempts[0].request);
  expect(await effects(card,words)).toEqual({comments:2,history:2,told:0});

  // Read again from the start, on both pages: each comment as many times as it was meant, no more.
  await author.page.unroute('**/plan/addon/api/cards/*/comments',lose);
  for(const one of [author,reader]) await one.page.reload();
  for(const view of [open,seen]) {
   await expect(view.locator('.history-item.comment').filter({hasText:words})).toHaveCount(2);
   await expect(view.locator('.history-item.comment').filter({hasText:lostTwice})).toHaveCount(1);
   await expect(view.locator('.history-item.comment').filter({hasText:refusedRetry})).toHaveCount(1);
  }
  expect(socketFrames.filter(one=>one.includes(card))).toHaveLength(4);
  log.note('after a fresh read of both pages: the first words twice (meant twice), the others once each; comment.added frames on the other page\'s socket: 4');
 } finally {
  await testInfo.attach('attempts-and-effects.txt',{body:log.lines.join('\n'),contentType:'text/plain'});
  for(const one of [author,reader]) await one.context.close().catch(()=>{});
 }
});

/**
 * A loopback server that answers each request with what it is handed (#3613): the status and headers of the Add-on's own
 * answer, its Content-Length the whole JSON's, then only the start of the JSON, and the connection closed before the rest,
 * as a network that cuts a 201 short after its headers. The browser reads the body and fails (ERR_CONTENT_LENGTH_MISMATCH).
 */
async function cutter() {
 const handed:Array<{status:number,json:string}>=[];
 const server=http.createServer((request,response)=>{
  request.resume();
  const {status,json}=handed.shift() as {status:number,json:string};
  response.writeHead(status,{'content-type':'application/json','content-length':String(Buffer.byteLength(json))});
  response.write(json.slice(0,Math.floor(json.length/2)));
  setTimeout(()=>response.socket?.destroy(),50);
 });
 await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));
 const {port}=server.address() as import('node:net').AddressInfo;
 return {
  /** The request let through to the Add-on (where it is saved), and its answer then cut short on its way back. */
  async cut(route:Route) {
   const answer=await route.fetch();
   handed.push({status:answer.status(),json:await answer.text()});
   return route.continue({url:`http://127.0.0.1:${port}/cut`});
  },
  close:()=>new Promise<void>(done=>server.close(()=>done())),
 };
}

test('in the browser, a comment whose 201 is cut after its headers is sent again once and shown once, with or without earlier comments, and the box stays usable; one cut twice is said maybe saved, words changed while it saves are kept, and an intact answer is drawn as it is (#3613)',async({browser},testInfo)=>{
 const author=await signedIn(browser,'manager@example.com');
 const reader=await signedIn(browser,'reviewer@example.com');
 const log=attemptsLog();
 const loopback=await cutter();
 const faults:string[]=[];
 author.page.on('pageerror',error=>faults.push(error.message));
 try {
  const board=(await call(reader.request,'POST','boards',{name:'Cut answers'})).body.id as string;
  expect((await call(reader.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const list=(await call(reader.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(reader.request,'POST',`lists/${list}/cards`,{name:'Launch reel'})).body.id as string;

  for(const one of [author,reader]) await one.page.goto(`${frame}/c/${card}`);
  const mine=author.page.frameLocator('iframe'), theirs=reader.page.frameLocator('iframe');
  const open=mine.getByRole('dialog',{name:'Launch reel'}), seen=theirs.getByRole('dialog',{name:'Launch reel'});
  await expect(open.getByText(en.noComments)).toBeVisible();

  const attempts:Array<{request:string,body:string}>=[];
  // How many of the next attempts are cut after their headers, and a promise an attempt waits on before it is let through.
  let cuts=0, holding:Promise<void>|null=null;
  const answerOf=async(route:Route)=>{
   if(route.request().method()!=='POST') return route.continue();
   const sent=route.request().postDataJSON() as {request:string,body:string};
   attempts.push(sent);
   if(holding) await holding;
   if(cuts>0) { cuts--; log.note(`${log.keyOf(sent.request)}: saved, its 201 cut after the headers`); return loopback.cut(route); }
   log.note(`${log.keyOf(sent.request)}: delivered whole`);
   return route.continue();
  };
  await author.page.route('**/plan/addon/api/cards/*/comments',answerOf);
  const box=open.getByRole('textbox',{name:en.writeComment});
  const write=async(text:string)=>{
   if(!await box.isVisible()) await open.getByRole('button',{name:en.writeComment}).click();
   await box.fill(text);
   await box.press('Control+Enter');
  };
  const comments=open.locator('.history-item.comment');

  // No earlier comment on the card: the first 201 cut, the page sends the same key again a second later, and draws the
  // comment the store answers it with, once.
  const first='Reel cut is approved';
  cuts=1;
  await write(first);
  await expect(box).toHaveCount(0);
  await expect(comments).toHaveCount(1);
  await expect(comments.first()).toContainText(first);
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
  const [saved]=await laneRowsAsync<{id:string}>(`select id from plan_board.comments where card_id='${card}' and body=${literal(first)}`);
  await expect(comments.first()).toHaveAttribute('data-comment',saved.id);
  expect(await effects(card,first)).toEqual({comments:1,history:1,told:0});
  await expect(seen.locator('.history-item.comment')).toHaveCount(1);
  await expect(mine.getByText(en.saveFailed)).toHaveCount(0);

  // With an earlier comment: the same, and the new one drawn first, above it.
  const second='Captions go in on Tuesday';
  cuts=1;
  await write(second);
  await expect(box).toHaveCount(0);
  await expect(comments).toHaveCount(2);
  await expect(comments.nth(0)).toContainText(second);
  await expect(comments.nth(1)).toContainText(first);
  expect(attempts.slice(2).map(one=>one.request)).toEqual(Array(2).fill(attempts[2].request));
  expect(attempts[2].request).not.toBe(attempts[0].request);
  const [savedSecond]=await laneRowsAsync<{id:string}>(`select id from plan_board.comments where card_id='${card}' and body=${literal(second)}`);
  await expect(comments.nth(0)).toHaveAttribute('data-comment',savedSecond.id);
  await expect(seen.locator('.history-item.comment')).toHaveCount(2);
  expect(await effects(card,second)).toEqual({comments:1,history:1,told:0});

  // Cut twice, the retry too: said maybe saved, the words kept with their key, the history read again shows it once, and
  // Comment again is answered with it.
  const third='Music is licensed';
  cuts=2;
  await write(third);
  await expect(mine.getByText(en.commentUnconfirmed)).toBeVisible();
  await expect(box).toHaveValue(third);
  await expect(comments.filter({hasText:third})).toHaveCount(1);
  await expect(box).toBeEditable();
  await open.getByRole('button',{name:en.postComment,exact:true}).click();
  await expect(box).toHaveCount(0);
  await expect(comments.filter({hasText:third})).toHaveCount(1);
  expect(attempts.slice(4).map(one=>one.request)).toEqual(Array(3).fill(attempts[4].request));
  expect(await effects(card,third)).toEqual({comments:1,history:1,told:0});

  // Words changed while a cut comment is saved: the comment sent is saved once, and the new words stay in the box, to be
  // sent as another comment with a key of their own.
  const fourth='Thumbnail is ready', changed='Thumbnail is ready, and the title card';
  let letGo=()=>{};
  holding=new Promise<void>(done=>{ letGo=done; });
  cuts=1;
  await write(fourth);
  await expect.poll(()=>attempts.length).toBe(8);
  await box.fill(changed);
  holding=null; letGo();
  // Sent again with its key, a second later, and drawn as saved.
  await expect.poll(()=>attempts.length).toBe(9);
  expect(attempts[8].request).toBe(attempts[7].request);
  await expect(comments.filter({hasText:fourth}).and(open.locator('[aria-busy="true"]'))).toHaveCount(0);
  await expect(comments.filter({hasText:fourth})).toHaveCount(1);
  await expect(box).toHaveValue(changed);
  await box.press('Control+Enter');
  await expect(box).toHaveCount(0);
  await expect(comments.filter({hasText:changed})).toHaveCount(1);
  expect(attempts.at(-1)?.request).not.toBe(attempts[7].request);
  expect(await effects(card,fourth)).toEqual({comments:1,history:1,told:0});

  // An intact 201: one attempt, drawn as it came.
  const before=attempts.length;
  await write(first);
  await expect(box).toHaveCount(0);
  await expect(comments.filter({hasText:first})).toHaveCount(2);
  expect(attempts).toHaveLength(before+1);
  expect(attempts.at(-1)?.request).not.toBe(attempts[0].request);
  expect(await effects(card,first)).toEqual({comments:2,history:2,told:0});

  // Nothing thrown on the page, and read again from the start: each comment as many times as it was meant, and the card's
  // count of comments the store's.
  expect(faults).toEqual([]);
  await author.page.unroute('**/plan/addon/api/cards/*/comments',answerOf);
  for(const one of [author,reader]) await one.page.reload();
  for(const view of [open,seen]) {
   await expect(view.locator('.history-item.comment')).toHaveCount(6);
   await expect(view.locator('.history-item.comment').filter({hasText:first})).toHaveCount(2);
  }
  await author.page.keyboard.press('Escape');
  await expect(mine.locator(`#canvas [data-card="${card}"]`).getByRole('img',{name:fillIn(en.commentsBadge,'6')})).toBeVisible();
  expect(faults).toEqual([]);
 } finally {
  await testInfo.attach('attempts-and-effects.txt',{body:log.lines.join('\n'),contentType:'text/plain'});
  await loopback.close();
  for(const one of [author,reader]) await one.context.close().catch(()=>{});
 }
});
