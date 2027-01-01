import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServingWithTaskWindow as engineServing, withNoEngine } from './engine-records.mjs';
import { readCompanyCard } from '../lib/company-card.mjs';
import { limitStop } from '../lib/card-limit-stop.mjs';
import { readModelOptions, readTaskLog } from '../lib/engine/handle/task-window.mjs';
import { makeSharedSpace } from '../lib/shared-skills.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { businessLinesSkill } from '../lib/business-lines-skill.mjs';
// Built from its parts, as no test names a host outside (tests/provider-hosts.test.mjs).
/**
 * Whether an answer holds what it must not say. A number is looked for as a whole one: every answer holds times and ids,
 * and at 1798164242 a search for the digits of pid 4242 found them in the clock (CI run 51706173234, #4772).
 */
const says=(answer,secret)=>/^\d+$/.test(secret)?new RegExp(`(?<![0-9a-f])${secret}(?![0-9a-f])`).test(JSON.stringify(answer)):JSON.stringify(answer).includes(secret);
const docs=`https://${['hermes-agent','nousresearch','com'].join('.')}/docs/user-guide/features/kanban`;

// Spec #831 (#835): a Card a Member opens is read whole from the Company's Engine (GET /tasks/{id}) through the Engine
// handle, as the reader may see it: its title, description, Agent, column and symbol, what it waits for, its summary
// when done, its comments under their authors, its events in the Engine's order and its Runs. The reader's own session
// says which Agents they see: a Card of an Agent hidden from them is missing, and no answer names a profile.
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const [lead,ads,seo]=['3b000000-0000-0000-0000-000000000001','3b000000-0000-0000-0000-000000000011','3b000000-0000-0000-0000-000000000021'];
const profileOf=id=>`ag-${id.replaceAll('-','')}`;
const agents=[{agent:lead,name:'Lead',profile:companyProfile,main:true},{agent:ads,name:'Ads',profile:profileOf(ads),main:false}];
// Its row beside the Task (kanban_cards, #836, #2155): the person who made it, and nothing about a Member Assignee or a
// publishing date.
// `kept` are the Looks of removed Agents, with the name each kept (agent_looks.kept_name, #702). `role` is the reader's
// Role (members) and `rows` the ids of the Cards gtmworks keeps a row beside (kanban_cards), which show a Card with no
// Agent (#912).
const reader=(seen=agents,row=null,kept=[],{role='owner',rows=[]}={})=>({rpc:async name=>{
 if(name==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile,profileOf(ads),profileOf(seo)]}],error:null};
 if(name==='company_app_agents') return {data:seen,error:null};
 return {data:null,error:{message:`unexpected ${name}`}};
},from:table=>{
 const listed=table==='kanban_cards'?{data:rows.map(task_id=>({task_id})),error:null}:{data:null,error:{message:`unexpected ${table}`}};
 const read={select:()=>read,eq:()=>read,is:()=>read,not:()=>table==='agent_looks'?Promise.resolve({data:kept,error:null}):read,
  then:(done,failed)=>Promise.resolve(listed).then(done,failed),
  maybeSingle:async()=>table==='kanban_cards'?{data:row,error:null}:table==='members'?{data:role?{role}:null,error:null}:{data:null,error:{message:`unexpected ${table}`}}};
 return read;
}});
const omar='20000000-0000-0000-0000-000000000001', mona='20000000-0000-0000-0000-000000000002';

test('a done Card is read with its description, summary, comments under their authors, events and Runs', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Weekly report',status:'done',assignee:profileOf(ads),tenant:'November',created_by:companyProfile,
   body:'## Steps\n- [x] Read the numbers\n- [ ] Send it'}).id;
  const first=kanban.run(id,{profile:profileOf(ads),status:'blocked',outcome:'blocked',summary:'Which week?',ended_at:1});
  kanban.event(id,'claimed',{lock:'host:1',run_id:first.id},first.id);
  kanban.event(id,'blocked',{reason:'Which week?'},first.id);
  kanban.comment(id,profileOf(ads),'Which week should I cover?');
  kanban.comment(id,'Omar Hale','The last one.');
  kanban.comment(id,profileOf(seo),'I can help.');
  kanban.event(id,'unblocked',null);
  const second=kanban.run(id,{profile:profileOf(ads),status:'done',outcome:'completed',summary:'Sent the report for 29 Oct to 4 Nov.',ended_at:2});
  kanban.event(id,'spawned',{pid:42,started_at:1},second.id);
  kanban.event(id,'completed',{summary:'Sent'},second.id);
  const read=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.equal(read.state,'found');
  const card=read.card;
  assert.equal(card.id,id);
  assert.equal(card.title,'Weekly report');
  assert.equal(card.column,'done');
  assert.equal(card.description,'## Steps\n- [x] Read the numbers\n- [ ] Send it');
  assert.deepEqual(card.agent,{id:ads,name:'Ads'});
  assert.equal(card.line,null,'a Company with no lines reads no line on a Card');
  assert.deepEqual(card.madeBy,{agent:{id:lead,name:'Lead'}});
  assert.equal(card.summary,'Sent the report for 29 Oct to 4 Nov.');
  // Comments in the Engine's order, an Agent's under its Agent and a person's under the name gtmworks wrote; one of an
  // Agent hidden from the reader names no one.
  assert.deepEqual(card.comments.map(comment=>[comment.author,comment.body]),[
   [{agent:{id:ads,name:'Ads'}},'Which week should I cover?'],[{person:'Omar Hale'},'The last one.'],[{agent:null},'I can help.']]);
  // The events a person reads, with the Agent of their Run or the Agent that commented; the worker's own plumbing
  // (spawned) is not one.
  assert.deepEqual(card.activity.map(event=>[event.kind,event.agent?.name??null]),[
   ['created',null],['claimed','Ads'],['blocked','Ads'],['commented','Ads'],['commented',null],['commented',null],['unblocked',null],['completed','Ads']]);
  assert.deepEqual(card.activity.filter(event=>event.kind==='commented').map(event=>event.by??null),[null,'Omar Hale',null]);
  // Each Run with its number, its Agent, its state and its summary, the oldest first.
  assert.deepEqual(card.runs.map(run=>[run.n,run.agent?.name,run.state,run.summary]),[
   [1,'Ads','question','Which week?'],[2,'Ads','done','Sent the report for 29 Oct to 4 Nov.']]);
  // Nothing the browser is sent names a profile, the Engine or its key.
  const sent=JSON.stringify(read);
  for(const secret of [fake.settings.key,companyProfile,profileOf(ads),profileOf(seo),fake.address,fake.managementAddress,'host:1']) assert.ok(!sent.includes(secret),secret);
  // Read with the Engine's key, and nothing written.
  const asked=fake.settings.managementRequests.filter(request=>String(request.path).startsWith('/api/plugins/kanban'));
  assert.ok(asked.every(request=>request.method==='GET'&&request.authorization===`Bearer ${fake.settings.key}`));
  assert.ok(asked.some(request=>request.path===`/api/plugins/kanban/tasks/${id}?board=default`));
 } finally { await fake.close(); }
});

// #2794 (fault class L): a Run the provider's usage limit stopped is the Engine's `rate_limited`, not a finish. It reads as
// stopped by the limit, its Activity says so once (the Engine's per-tick cooldown is no step of the work), and a Run
// whose outcome gtmworks does not know reads as ended, never as finished.
test('a Run the provider\'s usage limit stopped reads so, with one Activity line, and an unknown outcome is not "Finished"', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Facebook post',status:'ready',assignee:profileOf(ads)}).id;
  const limited=kanban.run(id,{profile:profileOf(ads),status:'rate_limited',outcome:'rate_limited',error:'pid 54835 exited rate-limited (quota wall)',ended_at:1});
  kanban.event(id,'claimed',{lock:'host:1',run_id:limited.id},limited.id);
  kanban.event(id,'worker_result',{exit_code:75},limited.id);
  kanban.event(id,'rate_limited',null,limited.id);
  kanban.event(id,'respawn_guarded',{reason:'rate_limit_cooldown'});
  kanban.event(id,'respawn_guarded',{reason:'rate_limit_cooldown'});
  kanban.run(id,{profile:profileOf(ads),status:'done',outcome:'some_new_outcome',ended_at:2});
  const read=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.equal(read.state,'found');
  assert.deepEqual(read.card.runs.map(run=>[run.n,run.state]),[[1,'limited'],[2,'ended']]);
  assert.deepEqual(read.card.activity.map(event=>[event.kind,event.agent?.name??null]),[['created',null],['claimed','Ads'],['rate_limited','Ads']]);
  // The Engine's own error line names a process and is not sent.
  assert.ok(!JSON.stringify(read).includes('pid 54835'));
 } finally { await fake.close(); }
});

// #2984: a Card stopped after two failed Runs says why when the provider's usage limit stopped it, and when the limit
// resets when the Engine's error says so; any other cause reads as before. The Engine's error itself is never sent.
// The reset in the other words the Engine's providers write it (agent/error_classifier.py, agent/account_usage.py): a clock
// time with its wait beside it, and an approximate wait. The wait is read; the clock time, in a zone nobody named, is not.
test('a usage limit\'s reset is read from a wait the provider wrote beside a clock time, or as an approximate one', () => {
 const failed=(/** @type {string} */ error)=>limitStop({state:'failed',error,endedAt:1000});
 assert.deepEqual(failed('HTTP 429: usage limit reached. Limit resets at 14:05 (in 120h 58m).'),{resetsAt:1000+120*3600+58*60});
 assert.deepEqual(failed('HTTP 429: weekly usage limit, resets in ~121h'),{resetsAt:1000+121*3600});
 assert.deepEqual(failed('HTTP 429: usage limit reached. Limit resets at 14:05.'),{resetsAt:null});
});

test('a Card stopped after two failures whose last Run met the provider\'s usage limit says so, with when it resets', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const stopped=(title,last)=>{
   const id=kanban.task({title,status:'blocked',assignee:profileOf(ads),consecutive_failures:2}).id;
   kanban.run(id,{profile:profileOf(ads),status:'crashed',outcome:'crashed',error:'pid 26213 exited with code 1',ended_at:100});
   kanban.run(id,{profile:profileOf(ads),ended_at:1000,...last});
   return id;
  };
  const read=async id=>(await readCompanyCard(reader(),{company,me:omar,card:id})).card;
  // As the played-user round met it: a crash whose last output is the provider's 429, with its reset.
  const weekly=await read(stopped('Facebook post',{status:'crashed',outcome:'crashed',
   error:'pid 26214 exited with code 130 [owner admission settled interrupted] Worker\'s last output: \'HTTP 429: OpenCode Go usage limit reached (weekly, resets in 1d 14h). See https://console.example/org_123\''}));
  assert.equal(weekly.symbol.kind,'failed');
  assert.deepEqual(weekly.limit,{resetsAt:1000+86400+14*3600});
  assert.ok(!JSON.stringify(weekly).includes('org_123')&&!JSON.stringify(weekly).includes('pid 26214'));
  // The Engine's own `rate_limited` Run, with no reset in its words.
  assert.deepEqual((await read(stopped('Weekly report',{status:'rate_limited',outcome:'rate_limited',error:'pid 7 exited rate-limited (quota wall)'}))).limit,{resetsAt:null});
  // Any other cause, or a limit that is not the last Run's, says what it said before.
  assert.equal((await read(stopped('Landing page',{status:'crashed',outcome:'crashed',error:'pid 8 exited with code 1'}))).limit,null);
  // A 429 is the provider's only as an HTTP status: a traceback's line number is any other cause.
  assert.equal((await read(stopped('Email draft',{status:'crashed',outcome:'crashed',error:'Traceback: File "/opt/hermes/agent/run.py", line 429, in loop\nKeyError: \'x\''}))).limit,null);
  assert.deepEqual((await read(stopped('Ad set',{status:'crashed',outcome:'crashed',error:'provider answered status 429: Too Many Requests'}))).limit,{resetsAt:null});
  // A process's id is not a status: `pid 429` is any other cause.
  assert.equal((await read(stopped('Video',{status:'crashed',outcome:'crashed',error:'pid 429 exited with code 1'}))).limit,null);
  const earlier=kanban.task({title:'Ad copy',status:'blocked',assignee:profileOf(ads),consecutive_failures:2}).id;
  kanban.run(earlier,{profile:profileOf(ads),status:'crashed',outcome:'crashed',error:'HTTP 429: rate limit, retry after 30 s',ended_at:100});
  kanban.run(earlier,{profile:profileOf(ads),status:'timed_out',outcome:'timed_out',error:'elapsed 3600s',ended_at:200});
  assert.equal((await read(earlier)).limit,null);
 } finally { await fake.close(); }
});

// #2984 (wish #3045): a person's Complete is gtmworks's own line on the Engine's completion, "Moved to Done by <name>",
// with their note after it (where the post went), and the same line as a comment under their name. The Activity names
// them, not the Agent the closing Run was given to, and shows the note; an Agent's own completion is drawn as before. The
// summary is text an Agent writes too (kanban_complete), so the line alone proves nothing: the comment does, which an
// Agent cannot write under a person's name (the Engine's kanban_comment writes its own profile).
test('a Card completed by a person names them in its Activity with the note they wrote, and an Agent\'s completion stays its own', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const done=(/** @type {string} */ summary,/** @type {{before?:string,after?:string}} */ comment={})=>{
   const id=kanban.task({title:'Thursday post',status:'done',assignee:profileOf(ads)}).id;
   if(comment.before) kanban.comment(id,comment.before,`Moved to Done by ${comment.before}`);
   const run=kanban.run(id,{profile:profileOf(ads),status:'done',outcome:'completed',summary,ended_at:5});
   kanban.event(id,'completed',{summary:summary.split('\n')[0]},run.id);
   if(comment.after) kanban.comment(id,comment.after,`Moved to Done by ${comment.after}`);
   return id;
  };
  const completed=async id=>(await readCompanyCard(reader(),{company,me:omar,card:id})).card.activity.find(event=>event.kind==='completed');
  const noted=await completed(done('Moved to Done by Mona Adel\n\nPosted: https://www.facebook.com/safwa/posts/1',{after:'Mona Adel'}));
  assert.deepEqual([noted.agent,noted.by,noted.note],[null,'Mona Adel','Posted: https://www.facebook.com/safwa/posts/1']);
  const bare=await completed(done('Moved to Done by Mona Adel',{after:'Mona Adel'}));
  assert.deepEqual([bare.agent,bare.by,bare.note],[null,'Mona Adel',null]);
  const own=await completed(done('Wrote the post and checked it.'));
  assert.deepEqual([own.agent?.name,own.by,own.note],['Ads',undefined,undefined]);
  // An Agent's summary that copies the line is the Agent's: with no comment under that name, with one written before the
  // completion, or with one under another name, or an Agent's own.
  for(const comment of [{},{before:'Omar Hale'},{after:'Mona Adel'},{after:profileOf(seo)}]) {
   const forged=await completed(done('Moved to Done by Omar Hale\n\nhttps://example.com/elsewhere',comment));
   assert.deepEqual([forged.agent?.name,forged.by,forged.note],['Ads',undefined,undefined],JSON.stringify(comment));
  }
 } finally { await fake.close(); }
});

test('a Card names the Cards it waits for and those waiting for it, a hidden one without its title', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const page=kanban.task({title:'Course page',status:'running',assignee:profileOf(ads)}).id;
  const brief=kanban.task({title:'Brief',status:'done'}).id;
  const secret=kanban.task({title:'Seo keywords',status:'ready',assignee:profileOf(seo)}).id;
  const email=kanban.task({title:'Email after the course page',status:'todo'}).id;
  const follow=kanban.task({title:'Follow-up email',status:'todo'}).id;
  kanban.link(page,email); kanban.link(brief,email); kanban.link(secret,email); kanban.link(email,follow);
  const read=await readCompanyCard(reader(),{company,me:omar,card:email});
  assert.equal(read.state,'found');
  // It still waits for two: the Brief is done (#906).
  assert.deepEqual(read.card.symbol,{kind:'waits',count:2});
  const byId=new Map(read.card.waitsFor.map(other=>[other.id,other]));
  assert.deepEqual(byId.get(page),{id:page,title:'Course page',column:'running',done:false});
  assert.deepEqual(byId.get(brief),{id:brief,title:'Brief',column:'done',done:true});
  assert.equal(read.card.waitsFor.length,3);
  assert.deepEqual(byId.get(null),{id:null,title:null,column:null,done:false});
  assert.ok(!JSON.stringify(read).includes(secret));
  assert.ok(!JSON.stringify(read).includes('Seo keywords'));
  assert.deepEqual(read.card.waitedBy,[{id:follow,title:'Follow-up email',column:'todo',done:false}]);
  assert.equal(read.card.summary,null);
 } finally { await fake.close(); }
});

test('a Card of an Agent hidden from the reader, or not on the Engine, is missing; an Engine that does not answer is unreachable', async () => {
 const fake=await engineServing(company);
 try {
  const hidden=fake.settings.kanban.task({title:'Seo keywords',status:'ready',assignee:profileOf(seo)}).id;
  assert.deepEqual(await readCompanyCard(reader(),{company,me:omar,card:hidden}),{state:'missing'});
  assert.deepEqual(await readCompanyCard(reader(),{company,me:omar,card:'t_00000000'}),{state:'missing'});
  assert.deepEqual(await readCompanyCard(reader(),{company,me:omar,card:'../board'}),{state:'invalid'});
  fake.settings.managedFail=(method,path)=>path.startsWith('/api/plugins/kanban/tasks/')?500:null;
  assert.deepEqual(await readCompanyCard(reader(),{company,me:omar,card:hidden}),{state:'unreachable'});
 } finally { await fake.close(); }
 await withNoEngine(company,async()=>assert.deepEqual(await readCompanyCard(reader(),{company,me:omar,card:'t_00000001'}),{state:'noEngine'}));
});

test('a Card with no Agent opens as the board shows it: to an Administrator, or beside gtmworks\'s row, never once an Agent hidden from the reader had it (#912)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const bare=kanban.task({title:'Held by a restore',status:'scheduled'}).id;
  const kept=kanban.task({title:'Given to Mona',status:'todo'}).id;
  // A Card Seo once had, its Agent taken away (a refused restore leaves one so): its row is no leave.
  const was=kanban.task({title:'Seo keywords',status:'ready',assignee:profileOf(seo)}).id;
  kanban.tasks.find(task=>task.id===was).assignee=null;
  const member=reader(agents,null,[],{role:'contributor',rows:[kept,was]});
  const admin=reader(agents,null,[],{role:'owner',rows:[]});
  for(const id of [bare,kept,was]) assert.equal((await readCompanyCard(admin,{company,me:omar,card:id})).state,'found');
  assert.deepEqual(await readCompanyCard(member,{company,me:mona,card:bare}),{state:'missing'});
  assert.deepEqual(await readCompanyCard(member,{company,me:mona,card:was}),{state:'missing'});
  assert.equal((await readCompanyCard(member,{company,me:mona,card:kept})).card.title,'Given to Mona');
  // A reader who is no Member, or whose Role the database does not say, finds no such Card either.
  assert.deepEqual(await readCompanyCard(reader(agents,null,[],{role:null,rows:[kept]}),{company,me:mona,card:bare}),{state:'missing'});
  // The same rule names a linked Card with no Agent: one the board would not show the reader has no id and no title.
  const after=kanban.task({title:'Ad copy',status:'todo',assignee:profileOf(ads)}).id;
  kanban.link(bare,after); kanban.link(kept,after);
  const links=(await readCompanyCard(member,{company,me:mona,card:after})).card.waitsFor;
  assert.deepEqual(links.map(link=>link.title).sort(),['Given to Mona',null]);
  assert.ok(!JSON.stringify(links).includes(bare));
  const shown=(await readCompanyCard(admin,{company,me:omar,card:after})).card.waitsFor;
  assert.deepEqual(shown.map(link=>link.title).sort(),['Given to Mona','Held by a restore']);
  // A Card with an Agent is read as before: no Role and no rows are asked for it.
  const asked=[];
  const counting={...admin,from:table=>{ asked.push(table); return admin.from(table); }};
  const plain=kanban.task({title:'Weekly report',status:'ready',assignee:profileOf(ads)}).id;
  assert.equal((await readCompanyCard(counting,{company,me:omar,card:plain})).state,'found');
  assert.ok(!asked.includes('members'));
  // When the database does not answer, a Card with an Agent still opens, its link with no Agent named as no Card.
  const down={...admin,from:table=>table==='members'?{select:()=>down.from(table),eq:()=>down.from(table),is:()=>down.from(table),maybeSingle:async()=>({data:null,error:{message:'down'}})}:admin.from(table)};
  const opened=await readCompanyCard(down,{company,me:omar,card:after});
  assert.equal(opened.state,'found');
  assert.deepEqual(opened.card.waitsFor.map(link=>link.id),[null,null]);
  assert.deepEqual(await readCompanyCard(down,{company,me:omar,card:bare}),{state:'failed'});
 } finally { await fake.close(); }
});

test('a Task names the person who made it, from its row, and carries no Member and no publishing date (#2155)', async () => {
 const fake=await engineServing(company);
 try {
  const id=fake.settings.kanban.task({title:'Shoot the course reel',status:'todo'}).id;
  const row={made_by:omar,maker:{name:'Omar Hale'}};
  const read=await readCompanyCard(reader(agents,row),{company,me:omar,card:id});
  assert.equal(read.state,'found');
  assert.equal(read.card.agent,null);
  assert.deepEqual(read.card.madeBy,{person:{id:omar,name:'Omar Hale'}});
  assert.ok(!('person' in read.card));
  assert.ok(!('publishOn' in read.card));
  // A Task with an Agent on the Engine names its Agent.
  const given=fake.settings.kanban.task({title:'December ad copy',status:'ready',assignee:profileOf(ads)}).id;
  const agentCard=await readCompanyCard(reader(agents,row),{company,me:omar,card:given});
  assert.deepEqual(agentCard.card.agent,{id:ads,name:'Ads'});
 } finally { await fake.close(); }
});

// #843: a Card's files, both ways. A person's is a Kanban attachment on the Engine; an Agent's is named by a MEDIA line
// in the summary or one of its comments and stays in the Agent's own work folder in the work sandbox. The Card lists
// each by its name, an image as one, under who added it; no address, path or profile reaches the browser.
test('a Card lists a person\'s files and the files its Agent named, and says when the Agent\'s cannot be read now', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Course reel',status:'done',assignee:profileOf(ads)}).id;
  kanban.attach(id,{filename:'brief.pdf',body:'%PDF brief',content_type:'application/pdf',uploaded_by:'Omar Hale'});
  kanban.attach(id,{filename:'reference.png',body:'png',content_type:'image/png',uploaded_by:'Omar Hale'});
  kanban.run(id,{profile:profileOf(ads),status:'done',outcome:'completed',ended_at:3,
   summary:`The reel is cut.\nMEDIA:/work/${profileOf(ads)}/reel/final.mp4\nMEDIA:/opt/data/auth.json`});
  kanban.comment(id,profileOf(ads),`A still from it:\nMEDIA:/work/${profileOf(ads)}/reel/still.jpg`);
  kanban.comment(id,'Omar Hale','Looks good. MEDIA:/work/x.png stays as I wrote it.');
  const read=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.equal(read.state,'found');
  const files=read.card.files.map(file=>[file.name,file.from,file.image,file.state,'person' in (file.by??{})?file.by.person:file.by?.agent?.name??null]);
  assert.deepEqual(files,[
   ['brief.pdf','person',false,'ready','Omar Hale'],['reference.png','person',true,'ready','Omar Hale'],
   ['final.mp4','summary',false,'ready','Ads'],['auth.json','summary',false,'unservable','Ads'],['still.jpg','comment',true,'ready','Ads']]);
  assert.equal(new Set(read.card.files.map(file=>file.key)).size,5,'each file has a key of its own');
  // The Agent's text is read without its tags; a person's comment as they wrote it.
  assert.equal(read.card.summary,'The reel is cut.');
  assert.deepEqual(read.card.comments.map(comment=>comment.body),['A still from it:','Looks good. MEDIA:/work/x.png stays as I wrote it.']);
  // On the Runs tab a Run's words name its files where their lines were, never by path (#1435).
  assert.equal(read.card.runs.at(-1).summary,'The reel is cut.\nfinal.mp4\nauth.json');
  const sent=JSON.stringify(read);
  for(const secret of ['reel/','/opt/data','stored_path',profileOf(ads),fake.settings.key]) assert.ok(!sent.includes(secret),secret);
  // With the work sandbox stopped, the Agent's files are listed and cannot be read now; the person's still can.
  fake.settings.sandboxDown=true;
  const stopped=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.deepEqual(stopped.card.files.map(file=>file.state),['ready','ready','notNow','unservable','notNow']);
 } finally { await fake.close(); }
});

// #1099: removing an Agent deletes its profile in the Engine, and the Engine keeps its Cards, given to the profile that is
// gone (docs/engine-probes/profile-delete.md, D10). The Card's history draws the removed Agent by the name and face its
// Look kept; a profile of the Company the reader does not see stays hidden.
test('a Card of a removed Agent draws it by the name its Look kept, in the Card and its history', async () => {
 const fake=await engineServing(company);
 try {
  const gone='3b000000-0000-0000-0000-000000000031';
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Old brief',status:'ready',assignee:profileOf(gone),created_by:companyProfile}).id;
  const run=kanban.run(id,{profile:profileOf(gone),status:'done',outcome:'completed',summary:'Drafted.',ended_at:1});
  kanban.event(id,'completed',{summary:'Drafted'},run.id);
  kanban.comment(id,profileOf(gone),'Here is the draft.');
  const read=await readCompanyCard(reader(agents,null,[{agent_id:gone,kept_name:'Old writer'}]),{company,me:omar,card:id});
  assert.equal(read.state,'found');
  const removed={id:gone,name:'Old writer'};
  assert.deepEqual(read.card.agent,removed);
  assert.deepEqual(read.card.runs.map(one=>one.agent),[removed]);
  assert.deepEqual(read.card.comments.map(one=>one.author),[{agent:removed}]);
  const unread=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.equal(unread.card.agent,null,'with no kept Look it names no one, as before');
  const hidden=await readCompanyCard(reader(agents,null,[{agent_id:seo,kept_name:'SEO'}]),{company,me:omar,card:kanban.task({title:'SEO',status:'ready',assignee:profileOf(seo)}).id});
  assert.equal(hidden.state,'missing','a profile of the Company the reader does not see stays hidden');
 } finally { await fake.close(); }
});

// #1158 (spec #1050): Card details show the Card's Business line, the Engine's tenant read against the Company's lines:
// a line by its name, Whole Company with no tenant, or a name that is not a line, as it is.
test('a Card is read under its line, Whole Company or a name that is not a line', async () => {
 const fake=await engineServing(company);
 try {
  assert.equal((await makeSharedSpace(await companyEngine(company),company)).state,'provided');
  fake.settings.skills.get(`cs-${company.replaceAll('-','')}`).set('business-lines',businessLinesSkill([{slug:'pq-learning',name:'PQ Learning',description:'The platform.'}]));
  const kanban=fake.settings.kanban;
  const lineOf=async tenant=>(await readCompanyCard(reader(),{company,me:omar,card:kanban.task({title:'A card',status:'todo',assignee:profileOf(ads),...tenant?{tenant}:{}}).id})).card;
  const platform=await lineOf('pq-learning');
  assert.deepEqual(platform.line,{kind:'line',slug:'pq-learning',name:'PQ Learning'});
  assert.ok(!('project' in platform));
  assert.deepEqual((await lineOf(null)).line,{kind:'whole'});
  assert.deepEqual((await lineOf('November')).line,{kind:'other',name:'November'});
 } finally { await fake.close(); }
});

// #1357: the Engine has no move from the archive to done, so a restore (lib/engine/board.mjs restoreCard) brings a done
// Card back by clearing its Agent, moving it to ready, completing it again with its own summary and giving its Agent
// back. The Engine writes a Run for that second completion, with no profile and no claim, and five events. The Card
// window reads that as what it is: the archive and its restore, two lines, and no Run.
test('a finished Card archived and restored twice keeps its one Run, and its Activity reads Archived and Restored', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const engine=await companyEngine(company);
  const id=kanban.task({title:'Weekly report',status:'ready',assignee:profileOf(ads)}).id;
  const run=kanban.run(id,{profile:profileOf(ads)});
  kanban.event(id,'claimed',{lock:'host:1',run_id:run.id},run.id);
  Object.assign(run,{status:'done',outcome:'completed',summary:`Sent the weekly report.\nMEDIA:/work/${profileOf(ads)}/report.pdf`,ended_at:2});
  Object.assign(kanban.tasks.find(task=>task.id===id),{status:'done'});
  kanban.event(id,'completed',{summary:'Sent'},run.id);
  const before=(await readCompanyCard(reader(),{company,me:omar,card:id})).card;
  for(let time=0;time<2;time++) {
   assert.equal((await engine.board.archive(id)).state,'archived');
   assert.deepEqual(await engine.board.restore(id,{resume:true}),{state:'restored',was:'done'});
  }
  // On the Engine, as it wrote them: two more Runs and every event of both restores.
  assert.equal(kanban.runs.filter(one=>one.task_id===id).length,3);
  const {card}=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.equal(card.column,'done');
  assert.equal(card.summary,'Sent the weekly report.');
  assert.deepEqual(card.runs,before.runs,'its one real Run, as before');
  // A restore completes the Card again with its summary; the file that summary names is listed once, as before (#1435).
  const fileOf=file=>({...file,at:null});
  assert.deepEqual(card.files.map(fileOf),before.files.map(fileOf));
  assert.deepEqual(card.files.map(file=>file.name),['report.pdf']);
  assert.deepEqual(card.activity.map(event=>event.kind),[...before.activity.map(event=>event.kind),'archived','restored','archived','restored']);
  assert.deepEqual(card.activity.slice(-4).map(event=>[event.agent,event.to??null,event.by??null]),Array(4).fill([null,null,null]));
 } finally { await fake.close(); }
});

test('a Card that was not finished comes back from the archive with its Runs, and Archived and Restored in its Activity', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const engine=await companyEngine(company);
  // A planned Card, back to ready with its Agent.
  const planned=kanban.task({title:'December ad copy',status:'ready',assignee:profileOf(ads)}).id;
  // A Card stopped on a question, back stopped with its Agent; its Run stays its own.
  const asked=kanban.task({title:'Which week?',status:'ready',assignee:profileOf(ads)}).id;
  const run=kanban.run(asked,{profile:profileOf(ads)});
  kanban.event(asked,'claimed',{lock:'host:1',run_id:run.id},run.id);
  assert.equal(kanban.status(asked,'blocked'),null);
  for(const id of [planned,asked]) {
   const before=(await readCompanyCard(reader(),{company,me:omar,card:id})).card;
   assert.equal((await engine.board.archive(id)).state,'archived');
   assert.equal((await engine.board.restore(id)).state,'restored');
   const {card}=await readCompanyCard(reader(),{company,me:omar,card:id});
   assert.deepEqual(card.agent,{id:ads,name:'Ads'});
   assert.deepEqual(card.runs,before.runs);
   assert.deepEqual(card.activity.map(event=>event.kind),[...before.activity.map(event=>event.kind),'archived','restored']);
  }
  assert.equal(kanban.tasks.find(task=>task.id===asked).status,'scheduled');
 } finally { await fake.close(); }
});

// #1971: a Card the Engine handed to a person after a block loop is a question, so archived and restored it comes back
// stopped with its Agent, as a blocked Card does. Its restore is the same sequence of moves, and the Card window reads it
// as one act: Archived, then Restored, with the clearings, the move out and the park hidden (lib/company-card-restores.mjs).
test('a Card archived while waiting on a person after a block loop is restored stopped, its Activity one Restored line', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const engine=await companyEngine(company);
  const id=kanban.task({title:'Thursday hooks',status:'ready',assignee:profileOf(ads)}).id;
  kanban.dispatch();
  kanban.block(id,{reason:'Here is the first draft. OK?',kind:'needs_input'});
  kanban.status(id,'ready');
  kanban.dispatch();
  kanban.block(id,{reason:'Here is the draft with your two hooks. OK?',kind:'needs_input'});
  const before=(await readCompanyCard(reader(),{company,me:omar,card:id})).card;
  assert.equal(before.column,'triage');
  assert.deepEqual(before.symbol,{kind:'question'});
  assert.equal((await engine.board.archive(id)).state,'archived');
  assert.deepEqual(await engine.board.restore(id),{state:'restored',was:'triage'});
  const {card}=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.equal(card.column,'scheduled');
  assert.deepEqual(card.symbol,{kind:'stopped'});
  assert.deepEqual(card.agent,{id:ads,name:'Ads'});
  assert.deepEqual(card.activity.map(event=>event.kind),[...before.activity.map(event=>event.kind),'archived','restored']);
 } finally { await fake.close(); }
});

test('a Card archived and not restored reads Archived, and a later change of hands is still drawn', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const engine=await companyEngine(company);
  const id=kanban.task({title:'December ad copy',status:'ready',assignee:profileOf(ads)}).id;
  assert.equal((await engine.board.archive(id)).state,'archived');
  assert.deepEqual((await readCompanyCard(reader(),{company,me:omar,card:id})).card.activity.map(event=>event.kind),['created','archived']);
  assert.equal((await engine.board.restore(id)).state,'restored');
  assert.equal((await engine.board.assign({id,assignee:companyProfile})).state,'assigned');
  const {card}=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.deepEqual(card.activity.map(event=>[event.kind,event.to?.agent?.name??null]),[['created',null],['archived',null],['restored',null],['assigned','Lead']]);
 } finally { await fake.close(); }
});

test('a done Card whose parent opened again comes back stopped, its refused moves read as the one restore', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const engine=await companyEngine(company);
  const parent=kanban.task({title:'Brief',status:'done',assignee:profileOf(ads)}).id;
  const id=kanban.task({title:'Weekly report',status:'done',assignee:profileOf(ads)}).id;
  kanban.link(parent,id);
  const run=kanban.run(id,{profile:profileOf(ads),status:'done',outcome:'completed',summary:'Sent the weekly report.',ended_at:1});
  kanban.event(id,'completed',{summary:'Sent'},run.id);
  const before=(await readCompanyCard(reader(),{company,me:omar,card:id})).card;
  assert.equal((await engine.board.archive(id)).state,'archived');
  assert.equal(kanban.status(parent,'ready'),null);
  assert.deepEqual(await engine.board.restore(id),{state:'restored',was:'done'});
  // The Engine refused ready and done, so it cleared the Agent twice, moved the Card to todo and parked it.
  assert.equal(kanban.tasks.find(task=>task.id===id).status,'scheduled');
  assert.equal(kanban.events.filter(event=>event.task_id===id&&event.kind==='assigned'&&!event.payload.assignee).length,2);
  const {card}=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.deepEqual(card.runs,before.runs);
  assert.deepEqual(card.activity.map(event=>event.kind),[...before.activity.map(event=>event.kind),'archived','restored']);
 } finally { await fake.close(); }
});

test('what a person does to a Card long after its restore is drawn as theirs, even where the restore was cut short, which keeps its Now on no one', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  // A restore that cleared the Agent and moved the Card out, whose landing the Engine refused: it never gave the Agent back.
  const id=kanban.task({title:'Weekly report',status:'ready',assignee:profileOf(ads)}).id;
  for(const [kind,payload] of [['archived',null],['assigned',{assignee:null}],['status',{status:'ready'}]]) kanban.event(id,kind,payload);
  // At once a person gives it to Lead, another Agent than the one the restore cleared; an hour later, back to Ads.
  kanban.event(id,'assigned',{assignee:companyProfile});
  kanban.event(id,'assigned',{assignee:profileOf(ads)});
  kanban.events.at(-1).created_at+=3600;
  const {card}=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.deepEqual(card.activity.map(event=>[event.kind,event.to?.agent?.name??null]),[['created',null],['archived',null],['restored',null],['assigned',null],['assigned','Lead'],['assigned','Ads']]);
 } finally { await fake.close(); }
});

// #1562: a restore cut short never gives the Agent back, so the line saying the Card has no Agent stays, after Restored.
test('a done Card whose every landing the Engine refused reads Archived, Restored and then Now on no one', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Weekly report',status:'ready',assignee:profileOf(ads)}).id;
  const run=kanban.run(id,{profile:profileOf(ads),status:'done',outcome:'completed',summary:'Sent the weekly report.',ended_at:1});
  kanban.event(id,'completed',{summary:'Sent'},run.id);
  // The restore cleared the Agent and moved the Card out; the Engine took neither done nor a park, so it stopped there.
  for(const [kind,payload] of [['archived',null],['assigned',{assignee:null}],['status',{status:'ready'}]]) kanban.event(id,kind,payload);
  // The clearing a second before the move out, which past midnight would fall on the day before.
  kanban.events.at(-2).created_at=kanban.events.at(-1).created_at-1;
  const {card}=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.deepEqual(card.activity.map(event=>[event.kind,event.to?.agent?.name??null]),[['created',null],['completed',null],['archived',null],['restored',null],['assigned',null]]);
  assert.equal(card.activity.at(-1).at,card.activity.at(-2).at,'drawn at its restore\'s time, on its day');
 } finally { await fake.close(); }
});

test('a restore refused more than once before its move out, which gives no Agent back, keeps every clearing line', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Weekly report',status:'ready',assignee:profileOf(ads)}).id;
  const run=kanban.run(id,{profile:profileOf(ads),status:'done',outcome:'completed',summary:'Sent the weekly report.',ended_at:1});
  kanban.event(id,'completed',{summary:'Sent'},run.id);
  for(const [kind,payload] of [['archived',null],['assigned',{assignee:null}],['assigned',{assignee:null}],['status',{status:'todo'}]]) kanban.event(id,kind,payload);
  const {card}=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.deepEqual(card.activity.map(event=>[event.kind,event.to?.agent?.name??null]),[['created',null],['completed',null],['archived',null],['restored',null],['assigned',null],['assigned',null]]);
 } finally { await fake.close(); }
});

test('a Card with no Agent restored to planned and then finished by a person keeps that finish and its Run', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const engine=await companyEngine(company);
  const id=kanban.task({title:'Reel script',status:'ready'}).id;
  assert.equal((await engine.board.archive(id)).state,'archived');
  assert.deepEqual(await engine.board.restore(id),{state:'restored',was:'ready'});
  // At once a person moves it to Done: a completion of no profile that no claim names, as a restore's would be.
  assert.equal(kanban.status(id,'done',{summary:'Written by hand.'}),null);
  const {card}=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.deepEqual(card.activity.map(event=>event.kind),['created','archived','restored','completed']);
  assert.deepEqual(card.runs.map(run=>[run.n,run.state,run.summary]),[[1,'done','Written by hand.']]);
 } finally { await fake.close(); }
});

// #2158: the Task window reads every field Hermes's drawer shows from the Engine's own task: its priority, its model
// override, its workspace, its skills and goal mode, its result once done, and each child's result. An Agent's profile is
// never named; a child of an Agent the reader does not see stays hidden.
test('a Task window reads its priority, model, workspace, skills, goal mode, result and child results from the Engine', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const ad=profileOf(ads);
  const child=kanban.task({title:'Draft the copy',status:'done',assignee:ad,result:'Three ads, ready.'}).id;
  const summarised=kanban.task({title:'Wait for the photos',status:'done',assignee:ad}).id;
  kanban.run(summarised,{profile:ad,status:'done',outcome:'completed',summary:'Ten photos, sorted.'});
  const hidden=kanban.task({title:'Seo keywords',status:'done',assignee:profileOf(seo),result:'A secret.'}).id;
  const id=kanban.task({title:'Launch the course',status:'done',assignee:ad,created_by:ad,priority:7,
   workspace_kind:'worktree',workspace_path:'/work/ads/launch',skills:['copywriting','seo'],goal_mode:true,goal_max_turns:4,
   model_override:'fake-model',provider_override:'openrouter',result:'The launch is out.'}).id;
  kanban.run(id,{profile:ad,status:'done',outcome:'completed',summary:'Sent the launch email.'});
  kanban.link(id,child); kanban.link(id,summarised); kanban.link(id,hidden);
  const read=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.equal(read.state,'found');
  const card=read.card;
  assert.deepEqual([card.priority,card.workspaceKind,card.workspacePath,card.skills,card.goalMode,card.goalMaxTurns,card.modelOverride,card.providerOverride],
   [7,'worktree','/work/ads/launch',['copywriting','seo'],true,4,'fake-model','openrouter']);
  assert.equal(card.result,'The launch is out.');
  assert.equal(card.summary,'Sent the launch email.');
  assert.deepEqual(card.madeBy,{agent:{id:ads,name:'Ads'}});
  // Each child the reader sees carries what it finished with: the Agent's result, else its latest Run's summary.
  assert.deepEqual(card.childResults.map(one=>[one.title,one.status,one.result]).sort(),[['Draft the copy','done','Three ads, ready.'],['Wait for the photos','done','Ten photos, sorted.']]);
  assert.ok(!JSON.stringify(read).includes('A secret.'));
  assert.ok(!JSON.stringify(read).includes(ad),'a profile is never named');
 } finally { await fake.close(); }
});

// #2158: the model choice is the Engine's own view of what it may run, and the worker log is its last bytes, never a
// path or the Engine's address.
test('the Engine\'s model options and a Task\'s worker log are read as the Engine answers', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  assert.deepEqual(await readModelOptions(company),{state:'found',providers:[
   {slug:'openrouter',label:'OpenRouter',models:['fake-model','fake-model-pro']},
   {slug:'anthropic',label:'Anthropic',models:['claude-sonnet-4']}]});
  kanban.modelOptions=[{slug:'openrouter',label:'OpenRouter',models:['fake-model']}];
  assert.deepEqual((await readModelOptions(company)).providers,[{slug:'openrouter',label:'OpenRouter',models:['fake-model']}]);
  const id=kanban.task({title:'Launch',status:'running',assignee:profileOf(ads)}).id;
  assert.deepEqual(await readTaskLog(company,id),{state:'found',exists:false,content:'',size:0,truncated:false});
  kanban.setLog(id,'line one\nline two');
  const log=await readTaskLog(company,id,{tail:9});
  assert.deepEqual(log,{state:'found',exists:true,content:'\nline two',size:17,truncated:true});
  assert.ok(!JSON.stringify(log).includes('/opt/data'));
  assert.deepEqual(await readTaskLog(company,'t_00000000'),{state:'missing'});
 } finally { await fake.close(); }
});

// #2158: when the window's own read fails while the board's read answers, the card opens with those fields marked unread,
// never with priority 0 or a "default" model the Engine did not say.
test('a Task whose window fields cannot be read opens with those fields unread, not defaulted', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Launch the course',status:'todo',assignee:profileOf(ads),priority:3,model_override:'fake-model'}).id;
  let reads=0;
  fake.settings.managedFail=(method,path)=>method==='GET'&&path.split('?')[0]===`/api/plugins/kanban/tasks/${id}`&&++reads===2?500:null;
  const read=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.equal(read.state,'found');
  assert.equal(read.card.fieldsRead,false);
  assert.equal(reads,2);
 } finally { await fake.close(); }
});

// #4908: a failed Run says why in gtmworks's own word for the cause, worked out here from the Engine's error, which itself
// never leaves the server: it names a process, a path on the server and the provider's account.
test('each failed Run says its cause, and no process id, path or account of its error is sent', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban; const ad=profileOf(ads);
  const raw=' at /opt/data/profiles/x/run.py for org_9f8e7d (owner@example.com) https://console.example/org_9f8e7d';
  const id=kanban.task({title:'December ads',status:'blocked',assignee:ad,consecutive_failures:2}).id;
  const fail=(outcome,error)=>kanban.run(id,{profile:ad,status:outcome,outcome,error,ended_at:1000});
  const known=[
   ['crashed',`pid 26214 exited with code 1 Worker's last output: 'HTTP 429: usage limit reached'${raw}`,'limit'],
   ['crashed',`pid 26215 exited with code 1 Worker's last output: 'HTTP 401: invalid API key'${raw}`,'signIn'],
   ['spawn_failed',`authentication failed${raw}`,'signIn'],
   ['timed_out','elapsed 3601s > limit 3600s','time'],
   ['crashed',`pid 26216 not alive${raw}`,'worker'],
   ['crashed','pid 26217 killed by signal 9','worker'],
   ['crashed',`worker exited cleanly (rc=0) without kanban_complete, kanban_block or kanban_request_review — protocol violation.${raw}`,'gaveUp'],
   ['gave_up',`something nobody has seen before${raw}`,'unknown'],
   ['spawn_failed',null,'unknown'],
  ];
  for(const [outcome,error] of known) fail(outcome,error);
  kanban.run(id,{profile:ad,status:'done',outcome:'completed',summary:'Three ads.',ended_at:1001});
  const read=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.deepEqual(read.card.runs.map(run=>run.cause),[...known.map(([,,cause])=>cause),null]);
  for(const secret of ['26214','26215','26216','26217','/opt/data','org_9f8e7d','owner@example.com','console.example','elapsed','protocol','exited']) assert.ok(!says(read,secret),secret);
 } finally { await fake.close(); }
});

// A worker that broke inside itself leaves no reason in its Run (the pinned Engine, docs/engine-probes/stopped-work.md), so
// gtmworks says of an Agent with no model provider what it knows by itself.
test('a Run whose worker broke inside itself says that no provider is connected when its Agent has none now', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban; const ad=profileOf(ads);
  const broke='pid 3472 exited with code 1 [managed worker lost: managed_worker_failed] Worker\'s last output: \'Kanban owner refused: Kanban execution unknown; retained by owner\'';
  const id=kanban.task({title:'December ads',status:'blocked',assignee:ad,consecutive_failures:2}).id;
  kanban.run(id,{profile:ad,status:'crashed',outcome:'crashed',error:'pid 3470 killed by signal 9',ended_at:1000});
  kanban.run(id,{profile:ad,status:'crashed',outcome:'crashed',error:broke,ended_at:1001});
  kanban.diagnostics.set(id,[{kind:'repeated_failures',severity:'error',title:'x',detail:'x',actions:[],count:2,data:{last_error:broke,most_recent_outcome:'crashed'}}]);
  const profile={soul:'',model:'gpt-5',provider:'openai-codex',key:fake.settings.key,config:{},credentials:{}};
  fake.settings.profiles.set(ad,profile);
  fake.settings.defaultPool={};
  const causes=async()=>{ const {card}=await readCompanyCard(reader(),{company,me:omar,card:id}); return [card.cause,card.runs.map(run=>run.cause),card.diagnostics[0].cause]; };
  const gone=['noModel',['worker','noModel'],'noModel'], crashed=['worker',['worker','worker'],'worker'];
  fake.settings.profilePools.set(ad,{'openai-codex':[{id:'a1',label:'a',auth_type:'oauth',source:'manual',priority:0,access_token:'t'}]});
  assert.deepEqual(await causes(),crashed,'with an account left, a broken worker is a broken worker');
  Object.assign(profile,{model:null,provider:null});
  assert.deepEqual(await causes(),gone,'no model');
  Object.assign(profile,{model:'gpt-5',provider:'openai-codex'});
  fake.settings.profilePools.delete(ad);
  assert.deepEqual(await causes(),gone,'its provider has no account or key left');
  profile.config={fallback_providers:[{provider:'anthropic',model:'claude'}]};
  assert.deepEqual(await causes(),crashed,'a Fallback model may take the work');
 } finally { await fake.close(); }
});

test('a warning is sent as what it is, with its count and acts, and never the Engine\'s own words (#4908)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban; const ad=profileOf(ads);
  const id=kanban.task({title:'December ads',status:'blocked',assignee:ad}).id;
  const flag=(kind,fields)=>({kind,severity:'error',title:`Agent crashed: pid 4242 at /opt/data/x`,detail:'pid 4242 org_9f8e7d',actions:[],first_seen_at:1,last_seen_at:2,count:1,data:{},...fields});
  kanban.diagnostics.set(id,[
   flag('repeated_failures',{count:3,data:{last_error:'pid 4242 HTTP 401: invalid API key org_9f8e7d',most_recent_outcome:'crashed'},actions:[
    {kind:'cli_hint',label:'hermes -p x doctor',payload:{command:'hermes -p x doctor'}},{kind:'reclaim',payload:{}},{kind:'reassign',payload:{reclaim_first:true}},{kind:'unblock',payload:{}}]}),
   flag('stuck_in_blocked',{severity:'warning',data:{age_hours:30.4},actions:[{kind:'comment',payload:{}},{kind:'open_docs',payload:{url:docs}}]}),
   flag('review_dependency_deadlock',{data:{waiting_child_ids:['t_00000001','t_00000002']}}),
   flag('a_kind_of_a_later_release',{severity:'critical',actions:[{kind:'open_docs',payload:{url:'https://elsewhere.example/x'}}]}),
  ]);
  const read=await readCompanyCard(reader(),{company,me:omar,card:id});
  const none={reclaim:false,reassign:false,reclaimFirst:false,unblock:false,comment:false,docs:null};
  assert.deepEqual(read.card.diagnostics,[
   {kind:'repeated_failures',severity:'error',count:3,cause:'signIn',hours:null,tasks:null,...none,reclaim:true,reassign:true,reclaimFirst:true,unblock:true},
   {kind:'stuck_in_blocked',severity:'warning',count:1,cause:null,hours:30,tasks:null,...none,comment:true,docs:docs},
   {kind:'review_dependency_deadlock',severity:'error',count:1,cause:null,hours:null,tasks:2,...none},
   {kind:'other',severity:'critical',count:1,cause:null,hours:null,tasks:null,...none},
  ]);
  for(const secret of ['4242','/opt/data','org_9f8e7d','doctor','elsewhere','a_kind_of']) assert.ok(!says(read,secret),secret);
 } finally { await fake.close(); }
});

test('a Task not done yet carries what its Agent last said, its counts and its thinking level; a question is not said twice (#4908)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban; const ad=profileOf(ads);
  const read=async id=>(await readCompanyCard(reader(),{company,me:omar,card:id})).card;
  const going=kanban.task({title:'December ads',status:'ready',assignee:ad,reasoning_effort:'high',block_recurrences:2,consecutive_failures:1}).id;
  kanban.run(going,{profile:ad,status:'done',outcome:'reclaimed',summary:'Two ads of three.',ended_at:1000});
  const card=await read(going);
  assert.deepEqual([card.latest,card.summary,card.effort,card.blocks,card.failures],['Two ads of three.',null,'high',2,1]);
  const asks=kanban.task({title:'Which photo',status:'blocked',assignee:ad}).id;
  kanban.run(asks,{profile:ad,status:'blocked',outcome:'blocked',summary:'Which photo?',ended_at:1000});
  assert.deepEqual([(await read(asks)).question,(await read(asks)).latest],['Which photo?',null]);
  // The Engine's own line for a move from its dashboard is no word of an Agent's.
  const moved=kanban.task({title:'Moved by hand',status:'todo',assignee:ad}).id;
  kanban.run(moved,{profile:ad,status:'reclaimed',outcome:'reclaimed',summary:'status changed to todo (dashboard/direct)',ended_at:1000});
  assert.equal((await read(moved)).latest,null);
 } finally { await fake.close(); }
});

test('the dispatcher\'s own steps come apart from the Activity, in kinds alone, a repeated one once (#4908)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'December ads',status:'ready',assignee:profileOf(ads)}).id;
  kanban.event(id,'spawned',{pid:4242,started_at:'boot:1'}); kanban.event(id,'stale',{pid:4242,heartbeat_age_seconds:900});
  kanban.event(id,'claim_rejected',{reason:'parents_not_done'}); kanban.event(id,'claim_rejected',{reason:'parents_not_done'}); kanban.event(id,'a_later_kind',{path:'/opt/data'});
  const {card}=await readCompanyCard(reader(),{company,me:omar,card:id});
  assert.deepEqual(card.steps.map(step=>step.kind),['spawned','stale','claim_rejected']);
  assert.ok(!card.activity.some(event=>['spawned','stale','claim_rejected'].includes(event.kind)));
  assert.ok(!says(card,'4242'));
 } finally { await fake.close(); }
});

test('a Task a Pause cut says so in its Runs and its Activity, and one a person stopped does not (#5938)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban; const ad=profileOf(ads);
  const stopped=async reason=>{
   const id=kanban.task({title:'December ads',status:'ready',assignee:ad}).id;
   kanban.run(id,{profile:ad,status:'reclaimed',outcome:'reclaimed',error:`manual_reclaim: ${reason}`,ended_at:1000});
   kanban.event(id,'reclaimed',{manual:true,reason});
   const {card}=await readCompanyCard(reader(),{company,me:omar,card:id});
   return [card.runs[0].state,card.activity.at(-1).cut];
  };
  assert.deepEqual(await stopped('gtmworks: paused'),['cut',true]);
  assert.deepEqual(await stopped('looks stuck'),['stopped',undefined]);
 } finally { await fake.close(); }
});
