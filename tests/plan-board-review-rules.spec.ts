import { test, expect, freshSeed, laneHeld, laneRowsAsync as rows } from './fresh-seed';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { APIRequestContext } from '@playwright/test';
import { answerRule, ruleSets, setRules } from '../addons/plan-board/public/rule-sets.mjs';
import { answer, attach, boardWith, call, cardIn, contentOf, people, pictureOf, signedIn, submitted, waitingOn } from './content-lane';
import { dbContainerOf } from './lane.mjs';

// #5841: a rule or a button sends a card's content to the board's reviewer as it stands, once for the same content, and says
// on the card and in its log what was missing; the ready-made sets make plain rules on lists of any name. Through the gate
// and the worker's own passes on the real database. plan-board-review-rules-page.spec.ts opens the board and Automation.
type Run={rule:string,card:string|null,outcome:string,why:string|null,about?:{channel?:string,attachment?:string},did:string[]};
type Standing={state?:string,why?:string,about?:{channel?:string}};
type Entering={rules:{id:string}[],cards:Record<string,Standing>}|null;
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

const sends=(list:string|null,more:object={})=>({trigger:{kind:'card',event:'added',list,by:'anyone'},actions:[{do:'submitContent',...more}]});
const made=async(admin:APIRequestContext,board:string,name:string,rule:object)=>{
 const answered=await call(admin,'POST',`boards/${board}/rules`,{name,...rule});
 expect(answered.status,JSON.stringify(answered.body)).toBe(201);
 return answered.body.id as string;
};
const listOf=async(admin:APIRequestContext,board:string,name:string)=>(await call(admin,'POST',`boards/${board}/lists`,{name})).body.id as string;
const moved=async(request:APIRequestContext,card:string,list:string)=>expect((await call(request,'PATCH',`cards/${card}`,{list,position:1})).status).toBe(200);
const write=async(request:APIRequestContext,card:string,name:string,text:string)=>expect((await call(request,'POST',`cards/${card}/content/channels`,{name,text})).status).toBe(201);
const logOf=async(request:APIRequestContext,board:string,rule:string)=>((await call(request,'GET',`boards/${board}/rules/log`)).body as Run[]).filter(run=>run.rule===rule);
const ran=async(request:APIRequestContext,board:string,rule:string,times:number)=>{
 await expect.poll(async()=>(await logOf(request,board,rule)).length,{timeout:30000}).toBe(times);
 return (await logOf(request,board,rule))[0];
};
const enteringOf=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/entering`)).body.entering as Entering;
const standing=async(request:APIRequestContext,board:string,card:string)=>(await enteringOf(request,board))?.cards[card];
const listNow=async(request:APIRequestContext,card:string)=>(await call(request,'GET',`cards/${card}`)).body.list.id as string;
const versions=async(request:APIRequestContext,card:string)=>(await contentOf(request,card)).submissions;

test('through the gate, a card moved into a list is sent once for the same content, one with something missing is not and says what, and no rule touches an answer (#5841)',async({browser})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com'), member=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,list:start}=await boardWith(admin.request,'Harbour news'), lantern=await listOf(admin.request,board,'Lantern room');
  const rule=await made(admin.request,board,'Send',sends(lantern));
  const me=((await call(admin.request,'GET',`boards/${board}`)).body.people as {id:string,name:string}[]).find(one=>one.id===people.manager)!.name;
  const card=await cardIn(admin.request,start,'Lighthouse open day');
  await write(admin.request,card,'Harbour radio','On the air'); await write(admin.request,card,'Pigeon post','');

  // One channel has neither words nor a file: nothing is sent, and the card, its history and the log name the channel.
  await moved(admin.request,card,lantern);
  expect(await ran(admin.request,board,rule,1)).toMatchObject({card,outcome:'failed',why:'contentNoText',about:{channel:'Pigeon post'}});
  expect([await versions(admin.request,card),await standing(admin.request,board,card)]).toEqual([[],{why:'contentNoText',about:{channel:'Pigeon post'}}]);
  const feed=(await call(member.request,'GET',`boards/${board}/content`)).body;
  expect([feed.waiting,feed.unsent]).toEqual([[],[{card,name:'Lighthouse open day',why:'contentNoText',about:{channel:'Pigeon post'}}]]);

  // Written and moved in again, it is sent as it stands, checked by who moved it.
  const pigeon=(await call(admin.request,'GET',`cards/${card}/content`)).body.channels.find((one:{name:string})=>one.name==='Pigeon post');
  expect((await call(admin.request,'PATCH',`cards/${card}/content/channels/${pigeon.id}`,{opened:{name:pigeon.name,platform:null,text:'',attachments:[]},text:'Coo'})).status).toBe(200);
  await moved(admin.request,card,start); await moved(admin.request,card,lantern);
  expect(await ran(admin.request,board,rule,2)).toMatchObject({outcome:'done',did:['submitContent']});
  expect(await versions(admin.request,card)).toMatchObject([{version:1,state:'waiting',checkedBy:me,channels:[{name:'Harbour radio',text:'On the air'},{name:'Pigeon post',text:'Coo'}]}]);
  expect(await standing(admin.request,board,card)).toEqual({state:'waiting'});
  expect((await call(member.request,'GET',`boards/${board}/content`)).body).toMatchObject({waiting:[{card}],unsent:[]});

  // In again with the same content, by someone else too: one submission.
  await moved(member.request,card,start); await moved(member.request,card,lantern);
  expect(await ran(admin.request,board,rule,3)).toMatchObject({outcome:'done',did:['submitRepeated']});
  expect(await versions(admin.request,card)).toHaveLength(1);

  // The same after changes were requested: the answer stands, and the card says nothing changed since.
  expect((await answer(member.request,(await waitingOn(member.request,board))[0].id,'changes',{note:'Name the pier'})).status).toBe(200);
  // It was submitted by who moved it, so they hear the answer.
  const told=(await call(admin.request,'GET','notifications')).body.notifications as {kind:string,card:{id:string}|null}[];
  expect(told.filter(note=>note.kind==='contentAnswered'&&note.card?.id===card)).toHaveLength(1);
  const answered=(await versions(admin.request,card))[0].answer;
  await moved(admin.request,card,start); await moved(admin.request,card,lantern);
  expect(await ran(admin.request,board,rule,4)).toMatchObject({outcome:'done',did:['submitRepeated']});
  expect(await standing(admin.request,board,card)).toEqual({why:'same'});
  expect((await versions(admin.request,card)).map(one=>one.answer)).toEqual([answered]);

  // Changed, it is the next version; rejected, no rule sends it again and the answer is as it was.
  await write(admin.request,card,'Street notice','At the north pier');
  await moved(admin.request,card,start); await moved(admin.request,card,lantern);
  await ran(admin.request,board,rule,5);
  expect((await versions(admin.request,card)).map(one=>[one.version,one.answer?.answer??null])).toEqual([[2,null],[1,'changes']]);
  expect((await answer(member.request,(await waitingOn(member.request,board))[0].id,'rejected')).status).toBe(200);
  const before=(await versions(admin.request,card)).map(one=>one.answer);
  await moved(admin.request,card,start); await moved(admin.request,card,lantern);
  expect(await ran(admin.request,board,rule,6)).toMatchObject({outcome:'failed',why:'contentRejected'});
  expect((await versions(admin.request,card)).map(one=>one.answer)).toEqual(before);
  expect(await standing(admin.request,board,card)).toEqual({why:'contentRejected'});
  // Moved to another board before the rule ran: neither card nor board there is told of it.
  const away=await boardWith(admin.request,'Away'), gone=await cardIn(admin.request,start,'Gone by then');
  await laneHeld(`select pg_advisory_xact_lock(hashtext('plan_board.rule_run'),hashtext('${rule}:${gone}'))`,async({pid})=>{
   await moved(admin.request,gone,lantern);
   await expect.poll(async()=>Number((await rows<{n:number}>(`select count(*)::int as n from pg_locks w join pg_locks h on h.locktype='advisory' and w.locktype='advisory' and h.classid=w.classid and h.objid=w.objid and h.objsubid=w.objsubid where h.pid=${pid} and h.granted and not w.granted`))[0].n),{timeout:20000}).toBe(1);
   expect((await call(admin.request,'PATCH',`cards/${gone}`,{board:away.board,list:away.list,position:1})).status).toBe(200);
  });
  expect((await ran(admin.request,board,rule,7)).outcome).toBe('failed');
  expect((await rows<{n:number}>(`select count(*)::int as n from plan_board.activity where card_id='${gone}' and kind='card.content_unsent'`))[0].n).toBe(0);
  // An answer is no action of a rule at all.
  for(const wrong of ['answerContent','acceptContent']) expect((await call(admin.request,'POST',`boards/${board}/rules`,{name:'x',trigger:sends(lantern).trigger,actions:[{do:wrong,answer:'accepted'}]})).status).toBe(400);

  // Its name for who checked is used when it has one; a card with no channel, and one whose file is gone, say so.
  expect((await call(admin.request,'PATCH',`rules/${rule}`,{name:'Send',...sends(lantern,{checkedBy:'The night desk'})})).status).toBe(200);
  const named=await cardIn(admin.request,start,'Tide table'), bare=await cardIn(admin.request,start,'Bare');
  await write(admin.request,named,'Harbour radio','High at nine');
  await moved(member.request,named,lantern); await ran(admin.request,board,rule,8);
  expect(await versions(admin.request,named)).toMatchObject([{checkedBy:'The night desk',by:{id:people.reviewer}}]);
  await moved(admin.request,bare,lantern);
  expect(await ran(admin.request,board,rule,9)).toMatchObject({outcome:'failed',why:'contentNoChannels'});
  expect(await standing(admin.request,board,bare)).toEqual({why:'contentNoChannels'});
  // A template is no piece until it is sent, and a mirror is sent from the card it shows.
  expect((await call(admin.request,'PATCH',`cards/${bare}`,{template:true})).status).toBe(200);
  const mirror=(await call(admin.request,'POST',`cards/${named}/mirror`,{board,list:lantern,position:1})).body.id as string;
  expect([await standing(admin.request,board,bare),await standing(admin.request,board,mirror)]).toEqual([undefined,{why:'contentMirror'}]);
  expect((await call(member.request,'GET',`boards/${board}/content`)).body.unsent).toContainEqual({card:mirror,name:'Tide table',why:'contentMirror'});
 } finally { for(const one of [admin,member]) await one.context.close(); }
});

test('through the gate, a card another rule or a button moves in is not sent and says so, rules that send to each other end, and a button sends the cards it can (#5841)',async({browser})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com'), member=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,list:start}=await boardWith(admin.request,'Round and round'), east=await listOf(admin.request,board,'East'), west=await listOf(admin.request,board,'West');
  const to=(list:string)=>({do:'move',list,at:'bottom'});
  const first=await made(admin.request,board,'East to West',{trigger:sends(east).trigger,actions:[{do:'submitContent'},to(west)]});
  const second=await made(admin.request,board,'West to East',{trigger:sends(west).trigger,actions:[{do:'submitContent'},to(east)]});
  const card=await cardIn(admin.request,start,'Ferry times');
  await write(admin.request,card,'Harbour radio','Every hour');
  await moved(admin.request,card,east);
  await ran(admin.request,board,first,1);
  expect(await listNow(admin.request,card)).toBe(west);
  // A later change of a person has been heard by both rules, and the second never ran on the first one's move.
  const other=await cardIn(admin.request,start,'Later');
  await moved(admin.request,other,west);
  expect(await ran(admin.request,board,second,1)).toMatchObject({card:other,why:'contentNoChannels'});
  expect([(await logOf(admin.request,board,first)).length,await listNow(admin.request,card),(await versions(admin.request,card)).length]).toEqual([1,west,1]);

  // Moved in by a rule that sends nothing, or by a button: not sent, and the card says so.
  const attic=await listOf(admin.request,board,'Attic'), desk=await listOf(admin.request,board,'Desk');
  const quiet=await made(admin.request,board,'On to the desk',{trigger:sends(attic).trigger,actions:[to(desk)]}), sender=await made(admin.request,board,'Desk sends',sends(desk));
  const press=await made(admin.request,board,'To the desk',{trigger:{kind:'button',on:'card',icon:'arrow',zone:'UTC'},actions:[to(desk)]});
  const byRule=await cardIn(admin.request,start,'By rule'), byButton=await cardIn(admin.request,start,'By button');
  for(const one of [byRule,byButton]) await write(admin.request,one,'Harbour radio','Ready');
  await moved(admin.request,byRule,attic); await ran(admin.request,board,quiet,1);
  expect((await call(member.request,'POST',`rules/${press}/press`,{card:byButton})).body.outcome).toBe('done');
  for(const one of [byRule,byButton]) expect([await standing(admin.request,board,one),await versions(admin.request,one)]).toEqual([{why:'byRule'},[]]);
  const person=await cardIn(admin.request,start,'By hand');
  await write(admin.request,person,'Harbour radio','Ready'); await moved(admin.request,person,desk);
  await expect.poll(()=>standing(admin.request,board,person)).toEqual({state:'waiting'});
  expect(await logOf(admin.request,board,sender)).toHaveLength(1);

  // A card button sends its card, checked by who pressed; one with nothing to send answers why.
  const button=await made(admin.request,board,'Send this',{trigger:{kind:'button',on:'card',icon:'check',zone:'UTC'},actions:[{do:'submitContent'}]});
  const who=((await call(admin.request,'GET',`boards/${board}`)).body.people as {id:string,name:string}[]).find(one=>one.id===people.reviewer)!.name;
  expect((await call(member.request,'POST',`rules/${button}/press`,{card:byRule})).body).toMatchObject({outcome:'done',did:['submitContent']});
  expect(await versions(admin.request,byRule)).toMatchObject([{checkedBy:who}]);
  await call(admin.request,'POST',`cards/${byButton}/content/channels`,{name:'Pigeon post',text:''});
  expect((await call(member.request,'POST',`rules/${button}/press`,{card:byButton})).body).toMatchObject({outcome:'failed',why:'contentNoText',about:{channel:'Pigeon post'}});
  // A board button sends the ready cards of its list and says how many it left.
  const shelf=await listOf(admin.request,board,'Shelf'), ready=await cardIn(admin.request,shelf,'Ready one'), empty=await cardIn(admin.request,shelf,'Empty one');
  await write(admin.request,ready,'Harbour radio','Ready');
  const all=await made(admin.request,board,'Send the shelf',{trigger:{kind:'button',on:'board',list:shelf,icon:'check',zone:'UTC'},actions:[{do:'submitContent'}]});
  expect((await call(admin.request,'POST',`rules/${all}/press`,{})).body).toMatchObject({outcome:'done',unsent:1});
  expect([(await versions(admin.request,ready)).length,(await versions(admin.request,empty)).length]).toEqual([1,0]);
  expect((await logOf(admin.request,board,all)).map(run=>[run.card,run.outcome,run.why]).sort()).toEqual([[empty,'failed','contentNoChannels'],[null,'done',null]].sort());
 } finally { for(const one of [admin,member]) await one.context.close(); }
});

test('through the gate, a rule that hears content submitted runs for a person\'s submission and never for a rule\'s (#5841)',async({browser})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const {board,list}=await boardWith(admin.request,'Heard'), desk=await listOf(admin.request,board,'Desk');
  const hears=await made(admin.request,board,'Submitted',{trigger:{kind:'card',event:'contentSubmitted',list:null,by:'anyone'},actions:[{do:'complete',on:true}]}), send=await made(admin.request,board,'Send',sends(desk));
  const one=await cardIn(admin.request,list,'By a rule'), two=await cardIn(admin.request,list,'By hand');
  await write(admin.request,one,'Harbour radio','Ready');
  await moved(admin.request,one,desk); await ran(admin.request,board,send,1);
  await submitted(admin.request,two);
  expect(await ran(admin.request,board,hears,1)).toMatchObject({card:two,outcome:'done'});
  expect((await call(admin.request,'GET',`cards/${one}`)).body.complete).toBe(false);
 } finally { await admin.context.close(); }
});

test('through the gate, no rule that sends to review is saved on a board without a reviewer, and one whose reviewer left says so (#5841)',async({browser})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const bare=(await call(admin.request,'POST','boards',{name:'Nobody yet',visibility:'private'})).body.id as string, desk=await listOf(admin.request,bare,'Desk');
  expect(await call(admin.request,'POST',`boards/${bare}/rules`,{name:'Send',...sends(desk)})).toMatchObject({status:409,body:{error:'contentNoReviewer'}});
  const plain=await made(admin.request,bare,'Plain',{trigger:sends(desk).trigger,actions:[{do:'complete',on:true}]});
  expect(await call(admin.request,'PATCH',`rules/${plain}`,{name:'Plain',...sends(desk)})).toMatchObject({status:409,body:{error:'contentNoReviewer'}});

  const {board,list}=await boardWith(admin.request,'Somebody'), to=await listOf(admin.request,board,'Desk'), rule=await made(admin.request,board,'Send',sends(to));
  const card=await cardIn(admin.request,list,'Left alone');
  await write(admin.request,card,'Harbour radio','Ready');
  expect((await call(admin.request,'DELETE',`boards/${board}/members/${people.reviewer}`)).status).toBeLessThan(300);
  await moved(admin.request,card,to);
  expect(await ran(admin.request,board,rule,1)).toMatchObject({outcome:'failed',why:'contentNoReviewer'});
  expect(await standing(admin.request,board,card)).toEqual({why:'contentNoReviewer'});
 } finally { await admin.context.close(); }
});

test('through the gate, each ready-made set makes its rules on lists of any name, all or none, and a board has none until one is added (#5841)',async({browser})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com'), member=await signedIn(browser,'reviewer@example.com');
 const setOf=(key:string)=>ruleSets.find(one=>one.key===key)!;
 const body=(key:string,lists:Record<string,string>,more={})=>({rules:setRules(setOf(key),lists,more).map(({trigger,actions},at)=>({name:`${key} ${at}`,trigger,actions}))});
 const rulesOn=async(board:string)=>(await call(admin.request,'GET',`boards/${board}/rules`)).body.rules as {name:string}[];
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Sets',visibility:'private'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.reviewer,role:'member'})).status).toBe(201);
  const names=['طاولة المراجعة','Blue shelf','Seven','Quay','Lantern','Cellar','Loft'], [check,out,back,done,client,approved,start]=await Promise.all(names.map(name=>listOf(admin.request,board,name)));
  expect([await rulesOn(board),await enteringOf(admin.request,board)]).toEqual([[],null]);
  // The team's alone: a card is marked complete, and nothing of reviews is on the board.
  expect((await call(admin.request,'POST',`boards/${board}/rules/set`,body('team',{done}))).status).toBeLessThan(300);
  const task=await cardIn(admin.request,start,'Paint the door');
  await moved(admin.request,task,done);
  await expect.poll(async()=>(await call(admin.request,'GET',`cards/${task}`)).body.complete,{timeout:30000}).toBe(true);
  const shown=(await call(admin.request,'GET',`boards/${board}`)).body;
  expect([shown.content?.reviewer??null,shown.entering.cards]).toEqual([null,{}]);

  // A set that sends, with no reviewer, makes none of its rules; named with it, all three; a second reviewer is refused.
  const content=body('content',{review:check,scheduled:out,changes:back});
  expect(await call(admin.request,'POST',`boards/${board}/rules/set`,content)).toMatchObject({status:409,body:{error:'contentNoReviewer'}});
  expect(await rulesOn(board)).toHaveLength(1);
  expect((await call(member.request,'POST',`boards/${board}/rules/set`,{...content,reviewer:people.reviewer})).status).toBe(403);
  expect((await call(admin.request,'POST',`boards/${board}/rules/set`,{...content,reviewer:people.reviewer})).status).toBeLessThan(300);
  expect(await call(admin.request,'POST',`boards/${board}/rules/set`,{...body('client',{client,approved}),reviewer:people.manager})).toMatchObject({status:409,body:{error:'contentReviewerNamed'}});
  expect(await rulesOn(board)).toHaveLength(4);
  expect((await call(admin.request,'POST',`boards/${board}/rules/set`,body('client',{client,approved}))).status).toBeLessThan(300);

  // Each does what its row says, on the answers of its own list; an answer no rule routes moves nothing until one does.
  const through=async(name:string,list:string,given:string)=>{
   const card=await cardIn(admin.request,start,name);
   await write(admin.request,card,'Harbour radio','Ready'); await moved(admin.request,card,list);
   await expect.poll(async()=>(await waitingOn(member.request,board)).some(one=>one.card===card),{timeout:30000}).toBe(true);
   expect((await answer(member.request,(await waitingOn(member.request,board)).find(one=>one.card===card)!.id,given)).status).toBe(200);
   return card;
  };
  const at=(card:string,list:string)=>expect.poll(()=>listNow(admin.request,card),{timeout:30000}).toBe(list);
  await at(await through('Accepted',check,'accepted'),out);
  await at(await through('Changes',check,'changes'),back);
  const no=await through('Rejected',check,'rejected');
  await at(await through('Client yes',client,'accepted'),approved);
  expect(await listNow(admin.request,no)).toBe(check);
  const lost=await listOf(admin.request,board,'Lost');
  expect((await call(admin.request,'POST',`boards/${board}/rules/set`,{rules:[{name:'Rejected',...answerRule('rejected',lost)}]})).status).toBeLessThan(300);
  await at(await through('Rejected again',check,'rejected'),lost);
  // Two things missing of one set leave it out whole.
  const had=(await rulesOn(board)).length;
  expect((await call(admin.request,'POST',`boards/${board}/rules/set`,{rules:[{name:'Good',...sends(check)},{name:'Bad',...sends('x')}]})).status).toBe(400);
  expect(await rulesOn(board)).toHaveLength(had);
 } finally { for(const one of [admin,member]) await one.context.close(); }
});

/** A script run through psql in the lane's database; what its queries print, one row a line. */
const psql=(script:string)=>new Promise<string>((done,failed)=>{
 const run=spawn('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-q','-At'],{stdio:['pipe','pipe','pipe']});
 let out='', err='';
 run.stdout.on('data',part=>{ out+=part; });
 run.stderr.on('data',part=>{ err+=part; });
 run.on('close',code=>code===0?done(out.trim()):failed(new Error(err)));
 run.stdin.end(script);
});
test('the migration moves no card and changes no submission, answer, rule or log of the version before, which read as they did (#5841)',async({browser})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com'), member=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,list}=await boardWith(admin.request,'Before'), after=await listOf(admin.request,board,'After'), card=await cardIn(admin.request,list,'Old piece');
  const rule=await made(admin.request,board,'Old rule',{trigger:{kind:'card',event:'contentAccepted',list:null,by:'anyone'},actions:[{do:'move',list:after,at:'bottom'}]});
  const file=await attach(admin.request,card,'kept.png','image/png',await pictureOf(admin.page,40,40));
  expect((await answer(member.request,await submitted(admin.request,card,[{name:'Harbour radio',text:'First',attachments:[file.id]}]),'accepted')).status).toBe(200);
  await ran(admin.request,board,rule,1);
  // The rows as the version before left them (its column and its activity kind are taken away) meet the migration, which the test takes back.
  const every=(table:string)=>`(select coalesce(json_agg(row_to_json(x) order by x.id),'[]') from ${table} x where x.board_id='${board}')`;
  const state=(name:string,runs:string)=>`select '${name}',(select json_agg(row_to_json(s) order by s.id) from plan_board.content_submissions s where s.card_id='${card}'),${every('plan_board.cards')},${every('plan_board.rules')},${every(runs)};`;
  const kinds=(await rows<{def:string}>(`select pg_get_constraintdef(oid) as def from pg_constraint where conname='activity_kind_check'`))[0].def.replace(/,?\s*'card\.content_unsent'::text/,'');
  const old=`(select id,board_id,rule_id,card_id,card_name,at,outcome,why,did,pressed_by,maker from plan_board.rule_runs)`;
  const said=Object.fromEntries((await psql(`begin;
   alter table plan_board.rule_runs drop column about;
   alter table plan_board.activity drop constraint activity_kind_check; delete from plan_board.activity where kind='card.content_unsent'; alter table plan_board.activity add constraint activity_kind_check ${kinds};
   ${state('before',old)}
   set local role plan_board;
   ${readFileSync('addons/plan-board/migrations/0052_rule_sends_review.sql','utf8')}
   reset role;
   ${state('after',old)}
   select 'about',count(*) from plan_board.rule_runs where board_id='${board}' and about is not null;
   rollback;`)).split('\n').map(line=>[line.slice(0,line.indexOf('|')),line.slice(line.indexOf('|')+1)]));
  expect(said.before).toContain('Old rule');
  expect([said.after,said.about]).toEqual([said.before,'0']);
  const [run]=await logOf(admin.request,board,rule);
  expect([run.outcome,'about' in run,await listNow(admin.request,card),(await versions(admin.request,card))[0].answer?.answer,await enteringOf(admin.request,board)]).toEqual(['done',false,after,'accepted',null]);
 } finally { for(const one of [admin,member]) await one.context.close(); }
});
