import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing, withNoEngine } from './engine-records.mjs';
import { readCompanyCard } from '../lib/company-card.mjs';
import { readCompanyBoard } from '../lib/company-board.mjs';
import { commentLimit, commentOnCard, continueCard, stopCard } from '../lib/company-card-talk.mjs';
import { isEngineRead } from './fake-hermes.mjs';

// Spec #831 (#838): a person talks to the work on a Card, on the Company's fake Engine through the Engine handle. A
// comment is the Engine's own, under the writer's name, which gtmworks writes as its author because the Engine records
// no identity of its own; an answer to an Agent's question is that comment, then a move to ready and a dispatcher tick,
// so the Agent's next Run reads it; Stop ends the Card's open Run and holds the Card until a person lets it go on; and
// Continue asks the Engine to try a Card stopped after two failures again. The reader's own session says which Agents
// they see: a Card of an Agent hidden from them is missing, and nothing is written to it.
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const [lead,ads,seo]=['3b000000-0000-0000-0000-000000000001','3b000000-0000-0000-0000-000000000011','3b000000-0000-0000-0000-000000000021'];
const profileOf=id=>`ag-${id.replaceAll('-','')}`;
const agents=[{agent:lead,name:'Lead',profile:companyProfile,main:true},{agent:ads,name:'Ads',profile:profileOf(ads),main:false}];
const omar='20000000-0000-0000-0000-000000000001', mona='20000000-0000-0000-0000-000000000002';
// The signed-in person's own session: the Engine's target, the Agents they see, their own name and the Card's row.
// `role` is the writer's Role and `rows` the Cards gtmworks keeps a row beside, which show a Card with no Agent (#912).
const reader=({name='Omar Abdo',seen=agents,role='owner',rows=[]}={})=>({rpc:async name=>{
 if(name==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile,profileOf(ads),profileOf(seo)]}],error:null};
 if(name==='company_app_agents') return {data:seen,error:null};
 return {data:null,error:{message:`unexpected ${name}`}};
},from:table=>{
 const listed=table==='kanban_cards'?{data:rows.map(task_id=>({task_id})),error:null}:{data:null,error:{message:`unexpected ${table}`}};
 const read={select:()=>read,eq:()=>read,is:()=>read,then:(done,failed)=>Promise.resolve(listed).then(done,failed),
  maybeSingle:async()=>table==='people'?{data:name===null?null:{name},error:null}:table==='kanban_cards'?{data:null,error:null}:table==='members'?{data:{role},error:null}:{data:null,error:{message:`unexpected ${table}`}}};
 return read;
}});
// The reader's session for the board read: the Card rows and the active Members as well.
const boardReader=()=>({rpc:reader().rpc,from:()=>{ const read={select:()=>read,eq:()=>read,not:()=>read,is:()=>read,then:(done,failed)=>Promise.resolve({data:[],error:null}).then(done,failed)}; return read; }});
const writes=fake=>fake.settings.managed.filter(request=>!isEngineRead(request)&&String(request.path).startsWith('/api/plugins/kanban'));

test('a comment shows under the writer\'s name for every reader, and a Card that is not stopped stays where it is', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'December ad copy',status:'running',assignee:profileOf(ads)}).id;
  const ticks=kanban.ticks;
  assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:id,body:'  Keep the price in every ad.  '}),{state:'commented'});
  const read=await readCompanyCard(reader({name:'Someone else'}),{company,card:id});
  assert.deepEqual(read.card.comments.map(comment=>[comment.author,comment.body]),[[{person:'Omar Abdo'},'Keep the price in every ad.']]);
  // A comment starts nothing: the Card keeps its status and no tick was asked for.
  assert.equal(kanban.tasks.find(task=>task.id===id).status,'running');
  assert.equal(kanban.ticks,ticks);
  assert.deepEqual(writes(fake).map(request=>request.method+' '+request.path),[`POST /api/plugins/kanban/tasks/${id}/comments?board=default`]);
 } finally { await fake.close(); }
});

test('an answer to a Card stopped on a question is the comment, a move to ready and a tick: the Agent\'s next Run reads it', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Meta campaign',status:'blocked',assignee:profileOf(ads),body:'Plan the December campaign.'}).id;
  kanban.run(id,{profile:profileOf(ads),status:'blocked',outcome:'blocked',summary:'Which angle should the ads take?',ended_at:1});
  // The question is the reason its Agent stopped with, which the Card window shows above its answer box.
  const asked=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(asked.card.symbol,{kind:'question'});
  assert.equal(asked.card.question,'Which angle should the ads take?');
  // A plain comment on it is only a comment: the Card still waits.
  assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:id,body:'Looking at it.'}),{state:'commented'});
  assert.equal(kanban.tasks.find(task=>task.id===id).status,'blocked');
  const ticks=kanban.ticks;
  assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:id,body:'The accountant who works from home.',answer:true}),{state:'answered'});
  assert.equal(kanban.ticks,ticks+1);
  const read=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(read.card.symbol,{kind:'working'});
  assert.equal(read.card.column,'running');
  // The Agent's next Run, on its own profile, is given the answer under the person's name.
  const next=kanban.prompts.at(-1);
  assert.equal(next.task,id);
  assert.equal(next.profile,profileOf(ads));
  assert.match(next.prompt,/comment from worker `Omar Abdo`:\nThe accountant who works from home\./);
 } finally { await fake.close(); }
});

// #1883: an Agent that asks for the same OK again (a draft, Karim's change, the redone draft) is routed by the Engine to
// `triage` "for a human" with `block_loop_detected` (kanban_db.py _route_block). The Card still waits on a person: it is
// a question in Waiting on you, its window asks the latest blocked Run's question, a plain comment leaves it waiting, and
// an answer is the comment and a move to ready, so its Agent takes it up again. A Card in triage with no such event is an
// idea.
test('a Card whose Agent asks a second time waits on you as a question, and an answer sends it back to its Agent', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Thursday hooks',status:'ready',assignee:profileOf(ads)}).id;
  const idea=kanban.task({title:'A podcast',status:'triage',assignee:profileOf(ads)}).id;
  kanban.dispatch();
  kanban.block(id,{reason:'Here is the first draft. OK?',kind:'needs_input'});
  assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:id,body:'Add two more hooks.',answer:true}),{state:'answered'});
  kanban.block(id,{reason:'Here is the draft with your two hooks. OK?',kind:'needs_input'});
  assert.equal(kanban.tasks.find(task=>task.id===id).status,'triage');
  const board=async()=>Object.fromEntries((await readCompanyBoard(boardReader(),{company,me:omar})).cards.map(card=>[card.id,[card.column,card.symbol?.kind??null]]));
  assert.deepEqual(await board(),{[id]:['triage','question'],[idea]:['triage',null]});
  const asked=(await readCompanyCard(reader(),{company,card:id})).card;
  assert.equal(asked.column,'triage');
  assert.deepEqual(asked.symbol,{kind:'question'});
  assert.equal(asked.question,'Here is the draft with your two hooks. OK?');
  // The Activity says the Agent stopped on the same question again and the Engine handed it to a person, as its Agent's.
  assert.deepEqual(asked.activity.filter(event=>event.kind==='block_loop_detected').map(event=>event.agent),[{id:ads,name:'Ads'}]);
  assert.equal((await readCompanyCard(reader(),{company,card:idea})).card.column,'triage');
  // A plain comment is only a comment: the Card still waits on you.
  assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:id,body:'Looking at it.'}),{state:'commented'});
  assert.deepEqual((await board())[id],['triage','question']);
  // An idea asks nothing.
  assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:idea,body:'Go.',answer:true}),{state:'notAsking'});
  const ticks=kanban.ticks;
  assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:id,body:'Approved.',answer:true}),{state:'answered'});
  assert.equal(kanban.ticks,ticks+1);
  assert.deepEqual(kanban.patches.filter(patch=>patch.id===id).at(-1).body,{status:'ready'});
  assert.equal(kanban.tasks.find(task=>task.id===id).status,'running');
  assert.match(kanban.prompts.at(-1).prompt,/comment from worker `Omar Abdo`:\nApproved\./);
  // A person's own move into Ideas after the hand-over makes it an idea, though the Engine keeps its count of blocks.
  const moved=kanban.task({title:'Friday hooks',status:'ready',assignee:profileOf(ads)}).id;
  kanban.dispatch(); kanban.block(moved,{reason:'OK?'}); kanban.status(moved,'ready'); kanban.dispatch(); kanban.block(moved,{reason:'OK now?'});
  assert.deepEqual((await board())[moved],['triage','question']);
  assert.equal(kanban.status(moved,'triage'),null);
  assert.deepEqual((await board())[moved],['triage',null]);
 } finally { await fake.close(); }
});

test('a comment past 20,000 characters is too long and writes nothing; one of exactly 20,000 after trimming is posted (#1745)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'December ad copy',status:'running',assignee:profileOf(ads)}).id;
  const before=writes(fake).length;
  assert.equal(commentLimit,20000);
  // The comment and the answer to a question use the same limit and the same refusal: neither reaches the Engine.
  for(const answer of [false,true]) assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:id,body:'x'.repeat(commentLimit+1),answer}),{state:'tooLong'});
  assert.equal(writes(fake).length,before,'nothing was written');
  // The limit is the trimmed text's: the spaces around exactly 20,000 characters are not counted.
  assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:id,body:`  ${'x'.repeat(commentLimit)}  `}),{state:'commented'});
  assert.equal(kanban.comments.filter(comment=>comment.task_id===id).at(-1).body.length,commentLimit);
 } finally { await fake.close(); }
});

test('an answer to a Card that asks nothing, an empty comment, and a Card of an Agent hidden from the writer write nothing', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const working=kanban.task({title:'December ad copy',status:'running',assignee:profileOf(ads)}).id;
  const failed=kanban.task({title:'Google Ads numbers',status:'blocked',assignee:profileOf(ads),consecutive_failures:2}).id;
  const hidden=kanban.task({title:'Seo keywords',status:'blocked',assignee:profileOf(seo)}).id;
  assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:working,body:'Go on.',answer:true}),{state:'notAsking'});
  assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:failed,body:'Go on.',answer:true}),{state:'notAsking'});
  assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:working,body:'   '}),{state:'invalid'});
  assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:hidden,body:'Hello.'}),{state:'missing'});
  assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:'t_00000000',body:'Hello.'}),{state:'missing'});
  assert.deepEqual(await stopCard(reader(),{company,person:omar,card:hidden}),{state:'missing'});
  assert.deepEqual(await continueCard(reader(),{company,card:hidden}),{state:'missing'});
  assert.deepEqual(writes(fake),[]);
 } finally { await fake.close(); }
 await withNoEngine(company,async()=>assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:'t_00000001',body:'Hello.'}),{state:'noEngine'}));
});

test('a Card with no Agent the board would not show the writer takes no comment, answer, Stop or Continue from them; an Administrator\'s it takes (#912)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const bare=kanban.task({title:'Held by a restore',status:'blocked'}).id;
  kanban.run(bare,{profile:profileOf(ads),status:'blocked',outcome:'blocked',summary:'Which angle?',ended_at:1});
  const kept=kanban.task({title:'Given to Mona',status:'todo'}).id;
  const member=reader({role:'contributor',rows:[kept]});
  const before=writes(fake).length;
  assert.deepEqual(await commentOnCard(member,{company,person:mona,card:bare,body:'Go on.'}),{state:'missing'});
  assert.deepEqual(await commentOnCard(member,{company,person:mona,card:bare,body:'This angle.',answer:true}),{state:'missing'});
  assert.deepEqual(await stopCard(member,{company,person:mona,card:bare}),{state:'missing'});
  assert.deepEqual(await continueCard(member,{company,person:mona,card:bare}),{state:'missing'});
  assert.equal(writes(fake).length,before,'nothing was written');
  assert.deepEqual(await commentOnCard(member,{company,person:mona,card:kept,body:'Mine now.'}),{state:'commented'});
  assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:bare,body:'This angle.',answer:true}),{state:'answered'});
 } finally { await fake.close(); }
});

test('Stop ends the Card\'s open Run and holds the Card stopped, where no tick starts it, until Continue lets it go on', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'December ad copy',status:'ready',assignee:profileOf(ads)}).id;
  kanban.dispatch();
  assert.equal(kanban.tasks.find(task=>task.id===id).status,'running');
  assert.deepEqual(await stopCard(reader(),{company,person:omar,card:id}),{state:'stopped'});
  let read=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(read.card.symbol,{kind:'stopped'});
  assert.deepEqual(read.card.runs.map(run=>run.state),['stopped']);
  // The Engine's own next tick does not start it again.
  kanban.dispatch();
  assert.equal(kanban.tasks.find(task=>task.id===id).status,'scheduled');
  // A Card with no open Run has nothing to stop.
  assert.deepEqual(await stopCard(reader(),{company,person:omar,card:id}),{state:'idle'});
  const ticks=kanban.ticks;
  assert.deepEqual(await continueCard(reader(),{company,card:id}),{state:'continued'});
  assert.equal(kanban.ticks,ticks+1);
  read=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(read.card.symbol,{kind:'working'});
  assert.deepEqual(read.card.runs.map(run=>run.state),['stopped','running']);
 } finally { await fake.close(); }
});

// #1178: the Engine's dispatcher can claim the Card again between the reclaim and the park. The park names the Card's
// own Agent as it parks it, which the Engine refuses while a Run is claimed, so that Run is stopped too and never left
// working a Card the board shows parked.
test('Stop holds the Card even when the Engine starts it again between its stop and the hold', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'December ad copy',status:'ready',assignee:profileOf(ads)}).id;
  kanban.dispatch();
  let ticks=0;
  kanban.afterReclaim=()=>{ if(ticks++<1) kanban.dispatch(); };
  assert.deepEqual(await stopCard(reader(),{company,person:omar,card:id}),{state:'stopped'});
  const task=kanban.tasks.find(found=>found.id===id);
  assert.deepEqual([task.status,task.assignee,task.claim_lock],['scheduled',profileOf(ads),null]);
  assert.deepEqual(kanban.patches.filter(patch=>patch.id===id).map(patch=>patch.body),[{assignee:profileOf(ads),status:'scheduled'},{assignee:profileOf(ads),status:'scheduled'}]);
  // Both Runs were stopped by the Engine's own stop, which ends their workers; none was ended by the park.
  const read=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(read.card.runs.map(run=>run.state),['stopped','stopped']);
  assert.deepEqual(read.card.symbol,{kind:'stopped'});
  // The Agent named again is the hold's own step, not a change of hands the person reads.
  assert.ok(!read.card.activity.some(event=>event.kind==='assigned'),JSON.stringify(read.card.activity));
  kanban.dispatch();
  assert.equal(task.status,'scheduled');
  assert.deepEqual(await continueCard(reader(),{company,card:id}),{state:'continued'});
  assert.equal(task.status,'running');
 } finally { await fake.close(); }
});

test('Stop of a reviewing Agent\'s Run leaves the Card in review, with its Agent', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'December ad copy',status:'ready',assignee:profileOf(ads)}).id;
  kanban.dispatch();
  kanban.requestReview(id,'Draft ready');
  kanban.claimReview(id);
  assert.deepEqual(await stopCard(reader(),{company,person:omar,card:id}),{state:'stopped'});
  const task=kanban.tasks.find(found=>found.id===id);
  assert.deepEqual([task.status,task.assignee,task.claim_lock],['review',profileOf(ads),null]);
  const read=await readCompanyCard(reader(),{company,card:id});
  assert.ok(!read.card.activity.some(event=>event.kind==='assigned'),JSON.stringify(read.card.activity));
 } finally { await fake.close(); }
});

test('Continue asks the Engine to try a Card stopped after two failures again; a Card that is not stopped is left as it is', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Google Ads numbers',status:'blocked',assignee:profileOf(ads),consecutive_failures:2}).id;
  kanban.run(id,{profile:profileOf(ads),status:'crashed',outcome:'crashed',ended_at:1});
  kanban.run(id,{profile:profileOf(ads),status:'crashed',outcome:'crashed',ended_at:2});
  assert.deepEqual((await readCompanyCard(reader(),{company,card:id})).card.symbol,{kind:'failed'});
  assert.deepEqual(await continueCard(reader(),{company,card:id}),{state:'continued'});
  const task=kanban.tasks.find(found=>found.id===id);
  assert.equal(task.status,'running');
  assert.equal(task.consecutive_failures,0);
  const asking=kanban.task({title:'Meta campaign',status:'blocked',assignee:profileOf(ads)}).id;
  assert.deepEqual(await continueCard(reader(),{company,card:asking}),{state:'notStopped'});
  assert.equal(kanban.tasks.find(found=>found.id===asking).status,'blocked');
 } finally { await fake.close(); }
});

// #906: a person's Stop and an Agent's own kanban_schedule both leave a Card `scheduled`. The Engine's `scheduled` event
// tells them apart: an Agent's names the Run it ended, a person's Stop follows the Engine's reclaim and ends none. A Card
// its Agent scheduled reads scheduled on the board and in its window, and Continue leaves its schedule as it is.
test('a Card its Agent scheduled for later is not stopped, and Continue does not cancel the Agent\'s schedule', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const later=kanban.task({title:'Post on Friday',status:'ready',assignee:profileOf(ads)}).id;
  const stopped=kanban.task({title:'December ad copy',status:'ready',assignee:profileOf(ads)}).id;
  kanban.dispatch();
  kanban.schedule(later,'Publish when the sale opens on Friday');
  assert.deepEqual(await stopCard(reader(),{company,person:omar,card:stopped}),{state:'stopped'});
  assert.deepEqual((await readCompanyCard(reader(),{company,card:later})).card.symbol,{kind:'scheduled'});
  assert.deepEqual((await readCompanyCard(reader(),{company,card:stopped})).card.symbol,{kind:'stopped'});
  const board=await readCompanyBoard(boardReader(),{company,me:omar});
  assert.deepEqual(Object.fromEntries(board.cards.map(card=>[card.id,card.symbol])),{[later]:{kind:'scheduled'},[stopped]:{kind:'stopped'}});
  const ticks=kanban.ticks;
  assert.deepEqual(await continueCard(reader(),{company,card:later}),{state:'notStopped'});
  assert.equal(kanban.tasks.find(task=>task.id===later).status,'scheduled');
  assert.equal(kanban.ticks,ticks);
 } finally { await fake.close(); }
});

// #1822: an Agent that makes a Card already waiting (kanban_create with initial_status="blocked", which "parks it for
// human ops") leaves no Run and no question; the Engine's `blocked` event says `initial_status`. What the Card waits on is
// the latest comment its Agent wrote on it; with none, there is no question line. Its Activity says it was made waiting,
// and an answer still lets it go on as an answer to a question does.
test('a Card its Agent made already waiting shows its Agent\'s latest comment as what it waits on, reads "made waiting" and goes on with an answer (#1822)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Instagram post: 20% off',status:'blocked',assignee:companyProfile,created_by:companyProfile}).id;
  kanban.event(id,'blocked',{reason:'initial_status'});
  kanban.comment(id,'Omar Abdo','Make it short.');
  const bare=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(bare.card.symbol,{kind:'question'},'it waits on a person');
  assert.equal(bare.card.question,null,'a person\'s comment is not what it waits on');
  kanban.comment(id,companyProfile,'Here is the draft. Approve it before anything is published.');
  kanban.comment(id,profileOf(ads),'I can help.');
  const read=await readCompanyCard(reader(),{company,card:id});
  assert.equal(read.card.question,'Here is the draft. Approve it before anything is published.');
  assert.deepEqual(read.card.activity.map(event=>event.kind),['created','madeWaiting','commented','commented','commented']);
  assert.deepEqual(await commentOnCard(reader(),{company,person:omar,card:id,body:'Approved.',answer:true}),{state:'answered'});
  const after=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(after.card.symbol,{kind:'working'});
  assert.deepEqual(after.card.comments.at(-1),{...after.card.comments.at(-1),author:{person:'Omar Abdo'},body:'Approved.'});
 } finally { await fake.close(); }
});

test('a Card stopped on a real question still asks its Run\'s summary and reads "blocked" in its Activity (#1822)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Meta campaign',status:'blocked',assignee:profileOf(ads)}).id;
  const run=kanban.run(id,{profile:profileOf(ads),status:'blocked',outcome:'blocked',summary:'Which angle should the ads take?',ended_at:1});
  kanban.event(id,'blocked',{reason:'Which angle should the ads take?'},run.id);
  kanban.comment(id,profileOf(ads),'Asked in the summary.');
  const read=await readCompanyCard(reader(),{company,card:id});
  assert.equal(read.card.question,'Which angle should the ads take?');
  assert.deepEqual(read.card.activity.map(event=>event.kind),['created','blocked','commented']);
 } finally { await fake.close(); }
});
