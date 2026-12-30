import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing, withNoEngine } from './engine-records.mjs';
import { agentsByProfile, readCompanyBoard, readTasksSeen } from '../lib/company-board.mjs';
import { readArchivedCards } from '../lib/company-board-archive.mjs';
import { readTaskIds } from '../lib/engine/board.mjs';
import { makeSharedSpace } from '../lib/shared-skills.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { businessLinesSkill } from '../lib/business-lines-skill.mjs';

// Spec #831 (#834): the board a Member reads is the Company's Engine's own Kanban board, read through the Engine handle
// on the management listener, every Card in its column with its title, its Agent and its symbol. The reader's own
// session says which Agents they see: a Card of an Agent hidden from them is not on their board.
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const space=`cs-${company.replaceAll('-','')}`;
const [lead,ads,seo]=['3b000000-0000-0000-0000-000000000001','3b000000-0000-0000-0000-000000000011','3b000000-0000-0000-0000-000000000021'];
const profileOf=id=>`ag-${id.replaceAll('-','')}`;
const agents=[{agent:lead,name:'Lead',profile:companyProfile,main:true},{agent:ads,name:'Ads',profile:profileOf(ads),main:false}];
// The reader's own session: the Company's profiles (company_engine_target) and the Agents they see (company_app_agents),
// Seo among the Company's profiles but hidden from this reader.
// Its rows beside the Tasks (kanban_cards, #836, #2155): who made each; no Member Assignee and no publishing date.
// The Company's active Members (#841), whom a Task may wait on.
const [omar,sara,mona,vic]=['20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000004'];
const members=[{person_id:omar,role:'owner',people:{name:'Omar Abdo'}},{person_id:sara,role:'manager',people:{name:'Sara'}},{person_id:mona,role:'contributor',people:{name:'Mona'}},{person_id:vic,role:'viewer',people:{name:'Vic'}}];
const reader=(seen=agents,rows=[],people=members)=>({rpc:async name=>{
 if(name==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile,profileOf(ads),profileOf(seo)]}],error:null};
 if(name==='company_app_agents') return {data:seen,error:null};
 return {data:null,error:{message:`unexpected ${name}`}};
},from:table=>{
 const answer=table==='kanban_cards'?{data:rows,error:null}:table==='members'?(people?{data:people,error:null}:{data:null,error:{message:'down'}}):{data:null,error:{message:`unexpected ${table}`}};
 const read={select:()=>read,eq:()=>read,not:()=>read,is:()=>read,then:(done,failed)=>Promise.resolve(answer).then(done,failed)};
 return read;
}});

test('every Card on the Engine is in its column with its title, its Agent and its symbol', async () => {
 const fake=await engineServing(company);
 try {
  const card=fields=>fake.settings.kanban.task(fields).id;
  const idea=card({title:'Reel: a day in an accountant\'s life',status:'triage'});
  const todo=card({title:'Email to old subscribers',status:'todo'});
  const waits=card({title:'Email after the course page',status:'todo'});
  fake.settings.kanban.link(todo,waits);
  const ready=card({title:'December ad copy',status:'ready',assignee:profileOf(ads)});
  const running=card({title:'Meta campaign',status:'running',assignee:profileOf(ads)});
  const question=card({title:'Google Ads numbers',status:'blocked',assignee:companyProfile});
  const failed=card({title:'October report',status:'blocked',assignee:profileOf(ads),consecutive_failures:2});
  const review=card({title:'SEO article',status:'review',assignee:profileOf(ads)});
  const done=card({title:'Weekly report',status:'done',assignee:companyProfile});
  fake.settings.kanban.comment(done,'Omar','Sent to the team.');
  card({title:'Old webinar',status:'archived'});
  const read=await readCompanyBoard(reader(),{company,me:omar});
  assert.equal(read.state,'found');
  const shown=Object.fromEntries(read.cards.map(found=>[found.id,found]));
  const columnOf=id=>shown[id]?.column;
  assert.deepEqual([idea,todo,waits,ready,running,question,failed,review,done].map(columnOf),['triage','todo','todo','ready','running','blocked','blocked','review','done']);
  // The columns, their order, their labels and the moves are the Engine's own workflow, carried with the board.
  assert.deepEqual(read.columns.map(column=>column.key),['triage','todo','scheduled','ready','running','blocked','review','done']);
  assert.equal(read.columns.find(column=>column.key==='running').label,'Running');
  assert.deepEqual(read.manual.ready,['triage','todo','scheduled','blocked','review','done']);
  assert.equal(shown[running].title,'Meta campaign');
  assert.deepEqual(shown[running].agent,{id:ads,name:'Ads'});
  assert.deepEqual(shown[question].agent,{id:lead,name:'Lead'});
  assert.equal(shown[idea].agent,null);
  assert.deepEqual(shown[running].symbol,{kind:'working'});
  assert.deepEqual(shown[question].symbol,{kind:'question'});
  assert.deepEqual(shown[failed].symbol,{kind:'failed'});
  assert.deepEqual(shown[review].symbol,{kind:'review'});
  assert.deepEqual(shown[waits].symbol,{kind:'waits',count:1});
  assert.equal(shown[ready].symbol,null);
  assert.equal(shown[done].comments,1);
  // The main Agent, whom an empty board names.
  assert.deepEqual(read.main,{id:lead,name:'Lead'});
  // An archived Card is on no column.
  assert.equal(read.cards.length,9);
  // The answer names no profile and no key: the browser never learns how the Engine is reached.
  const sent=JSON.stringify(read);
  for(const secret of [fake.settings.key,companyProfile,profileOf(ads),fake.address,fake.managementAddress]) assert.ok(!sent.includes(secret),secret);
  // The board was read on the management listener with the Engine's key, and nothing was written there: the board, and
  // the Card that may wait for another, with every such Card in one read, for the Cards it still waits for (#906, #4510),
  // the one blocked after failed Runs among them, for whether it was its review that failed (#5018).
  const asked=fake.settings.managementRequests.filter(request=>/^\/api\/plugins\/(?:kanban|gtmworks\/cards)/.test(String(request.path)));
  assert.deepEqual(asked.map(request=>`${request.method} ${request.path}`).sort(),['GET /api/plugins/kanban/board?board=default','GET /api/plugins/kanban/orchestration','GET /api/plugins/kanban/workflow?board=default',`GET /api/plugins/gtmworks/cards?task=${waits}&task=${failed}&board=default`].sort());
  for(const request of asked) assert.equal(request.authorization,`Bearer ${fake.settings.key}`);
 } finally { await fake.close(); }
});

// #3339: Numbers' agents' week reads the board with `week`: each stopped Card whole for when the Engine stopped it (its
// latest `blocked` event, not its warning, which the Engine recomputes at every read), and the Engine's archived list for
// the Tasks finished this week a person has since archived. A read that does not show the week pays for neither.
test('the week read dates a stop by its own event and keeps a finished Task once archived (#3339)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const question=kanban.task({title:'Which month?',status:'ready',assignee:profileOf(ads)}).id;
  kanban.block(question,{reason:'Which month should the campaign start?',kind:'needs_input'});
  const stopped=kanban.events.filter(event=>event.task_id===question&&event.kind==='blocked').at(-1).created_at;
  const done=kanban.task({title:'Weekly report',status:'done',assignee:profileOf(ads)}).id;
  kanban.status(done,'archived');
  // The board alone says nothing of a stop or of the archive.
  const plain=await readCompanyBoard(reader(),{company,me:omar});
  assert.equal(plain.archivedDone,undefined);
  assert.equal(plain.cards.find(card=>card.id===question).stoppedAt,null);
  // The week reads both from one Engine answer, and a stopped Card's time is the Engine's own stop, never its warning's.
  const read=await readCompanyBoard(reader(),{company,me:omar,week:true});
  assert.equal(read.cards.find(card=>card.id===question).stoppedAt,stopped);
  assert.deepEqual(read.archivedDone.map(({id,column,completedAt,agent})=>[id,column,!!completedAt,agent?.name]),[[done,'done',true,'Ads']]);
  const asked=fake.settings.managementRequests.map(request=>`${request.method} ${request.path}`);
  assert.ok(asked.includes(`GET /api/plugins/gtmworks/cards?task=${question}&board=default`),'the stopped Card is read for its stop');
  assert.ok(asked.includes('GET /api/plugins/kanban/board?include_archived=true&board=default'),'live and archived membership come from one answer');
 } finally { await fake.close(); }
});

test('a Card of an Agent hidden from the reader is not on their board; a Card for a profile no Agent of theirs runs shows no Agent', async () => {
 const fake=await engineServing(company);
 try {
  const hidden=fake.settings.kanban.task({title:'Seo keywords',status:'ready',assignee:profileOf(seo)}).id;
  const root=fake.settings.kanban.task({title:'Made on the Engine itself',status:'ready',assignee:'default'}).id;
  const seen=fake.settings.kanban.task({title:'Ads budget',status:'ready',assignee:profileOf(ads)}).id;
  const read=await readCompanyBoard(reader(),{company,me:omar});
  assert.deepEqual(read.cards.map(card=>card.id).sort(),[root,seen].sort());
  assert.equal(read.cards.find(card=>card.id===root).agent,null);
  assert.ok(!read.cards.some(card=>card.id===hidden));
 } finally { await fake.close(); }
});

// #5283: what a line of the Activity log may open. The reader's board and its archive, a board at a time; a board that did
// not answer is left out rather than read as one with no Task.
test('the Tasks a reader may see on the boards named are read archived ones too, and a board that does not answer is left out (#5283)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  kanban.makeBoard({slug:'launch',name:'Launch'});
  const live=kanban.task({title:'Ads budget',status:'ready',assignee:profileOf(ads)}).id;
  const archived=kanban.task({title:'Old budget',status:'archived',assignee:profileOf(ads)}).id;
  const hidden=kanban.task({title:'Seo keywords',status:'ready',assignee:profileOf(seo)}).id;
  const loose=kanban.task({title:'Nobody has it',status:'todo'}).id;
  const there=kanban.on('launch').task({title:'Launch post',status:'todo',assignee:profileOf(ads)}).id;
  const seen=await readTasksSeen(reader(),{company,me:omar,boards:['default','launch'],wait:5000});
  assert.deepEqual([...seen.keys()].sort(),['default','launch']);
  assert.deepEqual([...seen.get('default')].sort(),[live,archived,loose].sort());
  assert.ok(!seen.get('default').has(hidden));
  assert.deepEqual([...seen.get('launch')],[there]);
  // A Viewer does not see a Task with no Agent that no row of gtmworks's vouches for.
  assert.ok(!(await readTasksSeen(reader(),{company,me:vic,boards:['default'],wait:5000})).get('default').has(loose));
  // A board removed from the Engine has no Task to open; one that is slow holds back no answer already in.
  const gone=await readTasksSeen(reader(),{company,me:omar,boards:['launch','removed'],wait:5000});
  assert.deepEqual([gone.get('removed').size,[...gone.get('launch')]],[0,[there]]);
  const slow=reader(); const stuck={...slow,from:table=>{ const read=slow.from(table); let launch=false;
   if(table!=='kanban_cards') return read;
   const eq=read.eq; read.eq=(column,value)=>{ launch||=column==='board'&&value==='launch'; if(launch) read.then=()=>{}; return eq(column,value); }; return read; }};
  assert.deepEqual([...(await readTasksSeen(stuck,{company,me:omar,boards:['default','launch'],wait:1500})).keys()],['default']);
  // A reader the database answers nothing for, and an Engine that does not answer, name no board at all.
  assert.equal((await readTasksSeen(reader(agents,[],null),{company,me:omar,boards:['default'],wait:5000})).size,0);
 } finally { await fake.close(); }
 assert.equal((await readTasksSeen(reader(),{company,me:omar,boards:['default','launch'],wait:5000})).size,0);
});

test('a Task is given to an Agent only: the board names no Member for it and no publishing date (#2155)', async () => {
 const fake=await engineServing(company);
 try {
  const bare=fake.settings.kanban.task({title:'Shoot the reel',status:'ready'}).id;
  const taken=fake.settings.kanban.task({title:'Ad copy',status:'ready',assignee:profileOf(ads)}).id;
  const read=await readCompanyBoard(reader(agents,[{task_id:bare,made_by:mona}]),{company,me:omar});
  const shown=Object.fromEntries(read.cards.map(found=>[found.id,found]));
  assert.equal(shown[bare].agent,null);
  assert.deepEqual(shown[taken].agent,{id:ads,name:'Ads'});
  for(const card of read.cards) {
   assert.ok(!('person' in card),'no Member is a Task\'s Assignee');
   assert.ok(!('publishOn' in card),'no publishing date is read');
  }
 } finally { await fake.close(); }
});

test('every column keeps the Engine\'s own order, Done newest finished first', async () => {
 const fake=await engineServing(company);
 try {
  const card=fields=>fake.settings.kanban.task(fields).id;
  const older=card({title:'Older question',status:'blocked',created_at:1000});
  const newer=card({title:'Newer review',status:'review',created_at:3000});
  const middle=card({title:'Middle question',status:'blocked',created_at:2000});
  const first=card({title:'Finished first',status:'done',completed_at:1000});
  const last=card({title:'Finished last',status:'done',completed_at:5000});
  const read=await readCompanyBoard(reader(),{company,me:omar});
  assert.deepEqual(read.cards.filter(found=>found.column==='blocked').map(found=>found.id),[older,middle]);
  assert.deepEqual(read.cards.filter(found=>found.column==='review').map(found=>found.id),[newer]);
  assert.deepEqual(read.cards.filter(found=>found.column==='done').map(found=>found.id),[last,first]);
 } finally { await fake.close(); }
});

// #841: who each Task waits on, as this reader reads it; ADR 0050 item 5: only a question or a review. A question waits
// on the person who made the Task, else on every Administrator and Manager; a review on those who may decide it, every
// Member who may write, a Contributor included (#3678). A Task
// moving by itself, or one a person gave to nobody, waits on no one.
test('each Task says whom it waits on and whether that is the reader', async () => {
 const fake=await engineServing(company);
 try {
  const card=fields=>fake.settings.kanban.task(fields).id;
  const asked=card({title:'Asks a question',status:'blocked',assignee:profileOf(ads)});
  const failed=card({title:'Failed twice, made by Mona',status:'blocked',assignee:profileOf(ads),consecutive_failures:2});
  const open=card({title:'Failed twice, made by nobody',status:'blocked',consecutive_failures:2});
  const review=card({title:'Needs a decision',status:'review',assignee:profileOf(ads)});
  const idle=card({title:'Nobody on it',status:'ready'});
  const later=card({title:'Made by Mona, worked by nobody',status:'todo'});
  const rows=[{task_id:asked,made_by:mona},{task_id:failed,made_by:mona},{task_id:review,made_by:mona},{task_id:idle,made_by:omar},{task_id:later,made_by:mona}];
  const as=async me=>Object.fromEntries((await readCompanyBoard(reader(agents,rows),{company,me})).cards.map(found=>[found.id,found.waits]));
  const byMona={mine:false,person:{id:mona,name:'Mona'}}, leads={mine:false,person:null}, writers={...leads,writers:true};
  // An Agent's question waits on everyone who may answer it (#3705): it is in the Inbox of every Member who may write.
  assert.deepEqual(await as(omar),{[asked]:{...writers,mine:true},[failed]:byMona,[open]:{...leads,mine:true},[review]:{...writers,mine:true},[idle]:null,[later]:null});
  // A Task with no Agent and no row is the Administrator's alone to see (#842): a Manager and below do not read it.
  assert.deepEqual(await as(sara),{[asked]:{...writers,mine:true},[failed]:byMona,[review]:{...writers,mine:true},[idle]:null,[later]:null});
  assert.deepEqual(await as(mona),{[asked]:{...writers,mine:true},[failed]:{...byMona,mine:true},[review]:{...writers,mine:true},[idle]:null,[later]:null});
  assert.deepEqual(await as(vic),{[asked]:writers,[failed]:byMona,[review]:writers,[idle]:null,[later]:null});
  // A reader the board does not know is waited on by nothing; a Members read that fails gives no board.
  assert.deepEqual(Object.values(await as(undefined)).filter(waits=>waits?.mine),[]);
  assert.deepEqual(await readCompanyBoard(reader(agents,rows,null),{company,me:omar}),{state:'failed'});
 } finally { await fake.close(); }
});

// The Engine answers a board with every Task's whole description and result, so a year's Tasks are more than any other
// answer may hold (lib/engine/transport.mjs bodyLimit): the board, its archive and its search still read them all.
test('a board whose Tasks\' texts come to more than any other Engine answer may hold is read whole', async () => {
 const fake=await engineServing(company);
 try {
  const text='x'.repeat(2*1024*1024);
  for(const title of ['One','Two','Three']) fake.settings.kanban.task({title,status:'done',assignee:companyProfile,body:text});
  const gone=fake.settings.kanban.task({title:'Four',status:'archived',assignee:companyProfile,body:text}).id;
  const read=await readCompanyBoard(reader(),{company,me:omar});
  assert.equal(read.state,'found');
  assert.deepEqual(read.cards.map(card=>card.title).sort(),['One','Three','Two']);
  assert.deepEqual((await readArchivedCards(reader(),{company,me:omar})).cards.map(card=>card.id),[gone]);
  assert.equal((await readTaskIds({address:fake.address,key:'test-only-key'})).ids?.size,4);
 } finally { await fake.close(); }
});

test('an Engine that does not answer reads unreachable, one that refuses its key refused, and a Company with no Engine noEngine', async () => {
 const fake=await engineServing(company);
 try {
  fake.settings.managementStatus=503;
  assert.deepEqual(await readCompanyBoard(reader(),{company}),{state:'unreachable'});
  fake.settings.managementStatus=401;
  assert.deepEqual(await readCompanyBoard(reader(),{company}),{state:'refused'});
  fake.settings.managementStatus=200;
  assert.deepEqual(await withNoEngine(company,()=>readCompanyBoard(reader(),{company})),{state:'noEngine'});
  await fake.close();
  assert.deepEqual(await readCompanyBoard(reader(),{company}),{state:'unreachable'});
 } finally { await fake.close().catch(()=>{}); }
});

test('a reader the database answers nothing for gets no board', async () => {
 const fake=await engineServing(company);
 try {
  fake.settings.kanban.task({title:'Anything',status:'ready'});
  const failing={rpc:async()=>({data:null,error:{message:'down'}})};
  assert.deepEqual(await readCompanyBoard(failing,{company}),{state:'noEngine'});
  assert.deepEqual(await readCompanyBoard(reader(),{company:'not a company'}),{state:'noEngine'});
 } finally { await fake.close(); }
});

// #1158 (spec #1050): a Card's Business line is the Engine's `tenant`. The board reads the Company's lines from the
// business-lines Skill of its shared space and maps each Card's tenant to a line, to Whole Company (no tenant) or to "not
// a line" (any other name, shown as it is). The answer carries every line, so the filter offers one no Card holds yet. A
// name only a hidden Agent's Cards hold is not in the reader's answer.
const withLines=async(fake,lines)=>{
 assert.equal((await makeSharedSpace(await companyEngine(company),company)).state,'provided');
 fake.settings.skills.get(space).set('business-lines',businessLinesSkill(lines));
};
const rsLearning={slug:'rs-learning',name:'RS Learning',description:'The online platform.'};
const courses={slug:'courses',name:'Offline and live courses',description:'Workshops in Cairo.'};

test('each Card is read under its line, Whole Company or a name that is not a line, and the answer carries every line', async () => {
 const fake=await engineServing(company);
 try {
  await withLines(fake,[rsLearning,courses]);
  const card=fields=>fake.settings.kanban.task(fields).id;
  const platform=card({title:'January offer',status:'todo',tenant:'rs-learning'});
  const whole=card({title:'Odoo invoices',status:'todo'});
  const old=card({title:'Launch ads',status:'todo',tenant:'Spring launch'});
  card({title:'Seo keywords',status:'ready',assignee:profileOf(seo),tenant:'Secret project'});
  const read=await readCompanyBoard(reader(),{company,me:omar});
  assert.equal(read.state,'found');
  const shown=Object.fromEntries(read.cards.map(found=>[found.id,found]));
  assert.deepEqual(shown[platform].line,{kind:'line',slug:'rs-learning',name:'RS Learning'});
  assert.deepEqual(shown[whole].line,{kind:'whole'});
  assert.deepEqual(shown[old].line,{kind:'other',name:'Spring launch'});
  assert.deepEqual(read.lines,[{slug:'rs-learning',name:'RS Learning'},{slug:'courses',name:'Offline and live courses'}]);
  assert.ok(!JSON.stringify(read).includes('Secret project'));
  assert.ok(!JSON.stringify(read).includes('Workshops in Cairo'),'a line\'s description stays in its Skill');
  for(const found of read.cards) assert.ok(!('project' in found),'the word Project leaves the board');
 } finally { await fake.close(); }
});

test('a Company with no lines reads no line on any Card, whatever its tenant', async () => {
 for(const made of [false,true]) {
  const fake=await engineServing(company);
  try {
   if(made) await withLines(fake,[]);
   const old=fake.settings.kanban.task({title:'Launch ads',status:'todo',tenant:'Spring launch'}).id;
   const read=await readCompanyBoard(reader(),{company,me:omar});
   assert.equal(read.state,'found');
   assert.deepEqual(read.lines,[]);
   assert.equal(read.cards.find(found=>found.id===old).line,null);
  } finally { await fake.close(); }
 }
});

test('a line made in settings is on the next board read, with no Card under it', async () => {
 const fake=await engineServing(company);
 try {
  await withLines(fake,[rsLearning]);
  assert.deepEqual((await readCompanyBoard(reader(),{company,me:omar})).lines,[{slug:'rs-learning',name:'RS Learning'}]);
  fake.settings.skills.get(space).set('business-lines',businessLinesSkill([rsLearning,courses]));
  assert.deepEqual((await readCompanyBoard(reader(),{company,me:omar})).lines.map(line=>line.slug),['rs-learning','courses']);
 } finally { await fake.close(); }
});

// #906: "Waits for N" counts the Cards a Card still waits for, not every Card it was linked to: one done or archived is
// waited for no more, on the board and in the Card's window.
test('a Card waits for its open parents only', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const card=fields=>kanban.task(fields).id;
  const parents=[card({title:'Brief',status:'done'}),card({title:'Photos',status:'done'}),card({title:'Prices',status:'ready'})];
  const waits=card({title:'Launch post',status:'todo'});
  for(const parent of parents) kanban.link(parent,waits);
  // A Card whose parents are all done, which the Engine has not promoted yet: it waits for none.
  const free=card({title:'Thank-you email',status:'todo'});
  kanban.link(parents[0],free); kanban.link(parents[1],free);
  const shown=Object.fromEntries((await readCompanyBoard(reader(),{company,me:omar})).cards.map(found=>[found.id,found.symbol]));
  assert.deepEqual(shown[waits],{kind:'waits',count:1});
  assert.equal(shown[free],null);
  const { readCompanyCard }=await import('../lib/company-card.mjs');
  const windowReader={...reader(),from:table=>{ const read={select:()=>read,eq:()=>read,is:()=>read,order:()=>read,maybeSingle:async()=>({data:table==='members'?{role:'owner'}:null,error:null}),then:(done,failed)=>Promise.resolve({data:table==='members'?members:[],error:null}).then(done,failed)}; return read; }};
  assert.deepEqual((await readCompanyCard(windowReader,{company,me:omar,card:waits})).card.symbol,{kind:'waits',count:1});
  assert.equal((await readCompanyCard(windowReader,{company,me:omar,card:free})).card.symbol,null);
  // A Card the Engine does not answer for whole waits for one, never the board's count of every link.
  fake.settings.managedFail=(method,path)=>path.startsWith('/api/plugins/gtmworks/cards')||path.startsWith(`/api/plugins/kanban/tasks/${waits}`)?500:null;
  const unread=Object.fromEntries((await readCompanyBoard(reader(),{company,me:omar})).cards.map(found=>[found.id,found.symbol]));
  assert.deepEqual(unread[waits],{kind:'waits',count:1});
  kanban.link(card({title:'Logo',status:'ready'}),waits);
  assert.deepEqual(Object.fromEntries((await readCompanyBoard(reader(),{company,me:omar})).cards.map(found=>[found.id,found.symbol]))[waits],{kind:'waits',count:1});
 } finally { await fake.close(); }
});

// #905: the board, the archived list and the Card window read one map from an Engine profile to the Agent the reader
// sees, and one test of a profile whose Agent is hidden from them.
test('the Agents a reader sees are read by profile, and a Company profile with no seen Agent is hidden', () => {
 const read=agentsByProfile([...agents,{agent:seo,name:'Seo again',profile:profileOf(ads)},{agent:seo,name:'No profile',profile:null}],[companyProfile,profileOf(ads),profileOf(seo)]);
 assert.deepEqual([...read.byProfile],[[companyProfile,{id:lead,name:'Lead'}],[profileOf(ads),{id:ads,name:'Ads'}]]);
 assert.equal(read.hidden(profileOf(seo)),true);
 for(const shown of [companyProfile,profileOf(ads),'hermes',null,undefined,'']) assert.equal(read.hidden(shown),false,String(shown));
 assert.deepEqual([...read.companyProfiles],[companyProfile,profileOf(ads),profileOf(seo)]);
 assert.equal(agentsByProfile([{agent:lead,name:null,profile:companyProfile}],[]).byProfile.get(companyProfile)?.name,'');
});

// #4251: an Agent removed for good leaves its Tasks with a profile the Engine no longer has, which the dispatcher passes
// over: a Ready one says it needs an Agent, as one given to nobody does.
test('a Ready Task whose Agent was removed says it needs one, and one whose Agent is there does not (#4251)', async () => {
 const fake=await engineServing(company);
 try {
  const task=(fields)=>fake.settings.kanban.task(fields).id;
  const gone=`ag-${'d'.repeat(32)}`;
  const left=task({title:'Its Agent is gone',status:'ready',assignee:gone});
  const waiting=task({title:'Gone, and not Ready',status:'todo',assignee:gone});
  const held=task({title:'Its Agent is here',status:'ready',assignee:profileOf(ads)});
  const engines=task({title:'On a profile of the Engine\'s own',status:'ready',assignee:'default'});
  const read=await readCompanyBoard(reader(),{company,me:omar});
  const shown=Object.fromEntries(read.cards.map(card=>[card.id,card]));
  assert.deepEqual([left,waiting,held,engines].map(id=>shown[id].needsAssignee),[true,false,false,false]);
  assert.equal(shown[left].agent,null);
 } finally { await fake.close(); }
});

// #2156: a Task's face is the Engine's own read of it: its priority, its children done of all, the Tasks it is linked to,
// its warnings, "Needs an Agent", the border its age earns it, and its description, result and latest summary for search
// (#2941); each from the Engine's
// answer, none kept in gtmworks.
test('each Task carries what the Engine\'s own face shows: priority, progress, links, warnings, needs-assignee, stale border and description', async () => {
 const fake=await engineServing(company);
 try {
  const card=fields=>fake.settings.kanban.task(fields).id;
  const day=24*60*60, now=Math.floor(Date.now()/1000);
  const parent=card({title:'Launch the course',body:'Everything for the December launch',status:'running',assignee:profileOf(ads),priority:3,created_at:now-2*day,started_at:now-11*60,
   warnings:{count:3,kinds:{stale_running:1,repeated_failures:2},latest_at:now-60,highest_severity:'error'}});
  const one=card({title:'Write the page',status:'done',assignee:profileOf(ads),result:'Page written with the walrus headline.',latest_summary:'Wrote the sales page.'});
  const two=card({title:'Record the video',status:'todo'});
  fake.settings.kanban.link(parent,one); fake.settings.kanban.link(parent,two);
  const loose=card({title:'Pick a venue',status:'ready',created_at:now-2*day});
  const fresh=card({title:'Brand new',status:'ready',assignee:profileOf(ads),created_at:now-5});
  const read=await readCompanyBoard(reader(),{company,me:omar});
  const shown=Object.fromEntries(read.cards.map(found=>[found.id,found]));
  assert.equal(shown[parent].priority,3);
  assert.deepEqual(shown[parent].progress,{done:1,total:2});
  assert.equal(shown[parent].linked,2);
  assert.deepEqual(shown[parent].warnings,{count:3,severity:'error',kinds:['stale_running','repeated_failures'],latestAt:now-60});
  assert.equal(shown[parent].description,'Everything for the December launch');
  // #2941: its result and its latest Run's summary, which search reads as the Engine's own page does; empty when it has none.
  assert.equal(shown[one].result,'Page written with the walrus headline.');
  assert.equal(shown[one].summary,'Wrote the sales page.');
  assert.equal(shown[parent].result,'');
  assert.equal(shown[parent].summary,'');
  // A file the Agent named, as a tag or a bare path in its own work folder, is out of both, as the Task window has it: the
  // board names no path and no profile (lib/company-card.mjs withoutFiles).
  const filed=card({title:'Cut the reel',status:'done',assignee:profileOf(ads),result:`Cut.\nMEDIA:/work/${profileOf(ads)}/reel/final.mp4`,
   latest_summary:`Saved in /work/${profileOf(ads)}/reel/final.mp4 today.`});
  const again=Object.fromEntries((await readCompanyBoard(reader(),{company,me:omar})).cards.map(found=>[found.id,found]));
  assert.equal(again[filed].result,'Cut.');
  assert.equal(again[filed].summary,'Saved in final.mp4 today.');
  assert.ok(!JSON.stringify(again[filed]).includes(profileOf(ads)),'no profile in the board\'s Task');
  // A path an earlier Agent wrote before the Task was given to another is out too, and a long result is cut after its paths
  // are out, so no half of one is left at the cut.
  const handed=card({title:'Reassigned',status:'done',assignee:profileOf(ads),latest_summary:`Draft in /work/${profileOf(seo)}/draft.docx now.`});
  const long=card({title:'Long hand-off',status:'done',assignee:profileOf(ads),result:`${'x'.repeat(19990)} /work/${profileOf(ads)}/reel/final.mp4 end.`});
  const third=Object.fromEntries((await readCompanyBoard(reader(),{company,me:omar})).cards.map(found=>[found.id,found]));
  assert.equal(third[handed].summary,'Draft in draft.docx now.');
  assert.equal(third[long].result,`${'x'.repeat(19990)} final.mp4 end.`.slice(0,20000));
  assert.ok(!third[long].result.includes('/work/'),'no part of a path at the cut');
  // A Running Task's border counts from its current Run's start (10 minutes: amber); a Ready one from when it was made.
  assert.equal(shown[parent].stale,'amber');
  assert.equal(shown[loose].stale,'red');
  assert.equal(shown[fresh].stale,null);
  // "Needs an Agent": Ready with no Agent. A Task of an Agent, or one that is not Ready, never says it.
  assert.equal(shown[loose].needsAssignee,true);
  assert.equal(shown[fresh].needsAssignee,false);
  assert.equal(shown[two].needsAssignee,false);
  assert.equal(shown[one].progress,null);
  assert.equal(shown[one].warnings,null);
  assert.equal(shown[one].priority,0);
  // The answer to the browser still names no profile and no key.
  const sent=JSON.stringify(read);
  for(const secret of [fake.settings.key,companyProfile,profileOf(ads),fake.address,fake.managementAddress]) assert.ok(!sent.includes(secret),secret);
 } finally { await fake.close(); }
});

// #4249: the database answers a thousand rows at most, and a Company makes more Tasks than that in a year, its archived ones
// counted: the rows past the first thousand are read too, so a new Task with no Agent is on a Manager's board and says who made it.
test('a Task with no Agent made after a thousand others is on the board of a Member who is no Owner (#4249)', async () => {
 const fake=await engineServing(company);
 try {
  const late=fake.settings.kanban.task({title:'Ideas for spring',status:'todo'}).id;
  const rows=[...Array.from({length:2300},(_,n)=>({task_id:`t_${n.toString(16).padStart(8,'0')}`,made_by:omar})),{task_id:late,made_by:sara}];
  const session=reader(agents);
  const capped={...session,from:table=>{
   if(table!=='kanban_cards') return session.from(table);
   let first=0,last=999,held=rows;
   const read={select:()=>read,eq:()=>read,order:key=>{ held=[...held].sort((one,two)=>one[key]<two[key]?-1:1); return read; },
    range:(from,to)=>{ first=from; last=Math.min(to,from+999); return read; },
    then:(done,failed)=>Promise.resolve({data:held.slice(first,last+1),error:null}).then(done,failed)};
   return read;
  }};
  const read=await readCompanyBoard(capped,{company,me:sara});
  assert.equal(read.state,'found');
  assert.deepEqual(read.cards.map(card=>card.id),[late]);
 } finally { await fake.close(); }
});

// #4908: a tile says how long its Run has worked, whether that Run has gone quiet, and what holds a blocked Task, each from
// the Engine's own fields; and the board is read again when a Run is due to be called quiet.
test('a Running Task carries when its Run began and whether it went quiet, and a blocked one the kind of its block (#4908)', async () => {
 const fake=await engineServing(company);
 try {
  const { kanban }=fake.settings; const now=Math.floor(Date.now()/1000);
  const running=(title,beat)=>{ const task=kanban.task({title,status:'running',assignee:profileOf(ads),started_at:now-9000,last_heartbeat_at:beat}); task.current_run_id=kanban.run(task.id,{started_at:now-300}).id; return task.id; };
  const [quiet,beating,silent]=[running('Quiet',now-130),running('Beating',now-20),running('No beat yet',null)];
  const blocked=['needs_input','capability','transient','dependency','a kind of tomorrow',null].map(kind=>kanban.task({title:String(kind),status:'blocked',assignee:profileOf(ads),block_kind:kind}).id);
  const done=kanban.task({title:'Unblocked and ready',status:'ready',assignee:profileOf(ads),block_kind:'needs_input',last_heartbeat_at:now-900}).id;
  const shown=Object.fromEntries((await readCompanyBoard(reader(),{company,me:omar})).cards.map(card=>[card.id,card]));
  assert.deepEqual([quiet,beating,silent,done].map(id=>[shown[id].runAt,shown[id].quiet]),[[now-300,true],[now-300,false],[now-300,false],[null,false]]);
  assert.ok(shown[beating].staleIn<=101&&shown[beating].staleIn>90,String(shown[beating].staleIn));
  assert.deepEqual(blocked.map(id=>shown[id].blockKind),['needs_input','capability','transient','dependency',null,null]);
  assert.equal(shown[done].blockKind,null);
 } finally { await fake.close(); }
});

// #4908: the Engine gives a Ready Task with no Agent to the board's default Agent when one is set (its orchestration
// settings' default_assignee), so only a board with none says the Task needs one. And every Role reads whether the
// Orchestrator breaks new Tasks up by itself.
test('a Ready Task with no Agent names the default Agent that will take it, and needs one only when there is none (#4908)', async () => {
 const fake=await engineServing(company);
 try {
  const { kanban }=fake.settings;
  const loose=kanban.task({title:'Pick a venue',status:'ready'}).id; const left=kanban.task({title:'Its Agent is gone',status:'ready',assignee:`ag-${'d'.repeat(32)}`}).id;
  const todo=kanban.task({title:'Not Ready',status:'todo'}).id;
  const read=async()=>{ const board=await readCompanyBoard(reader(),{company,me:omar}); return {board,shown:Object.fromEntries(board.cards.map(card=>[card.id,card]))}; };
  let {board,shown}=await read();
  assert.deepEqual([shown[loose].needsAssignee,shown[loose].taker],[true,null]);
  assert.deepEqual(board.orchestrator,{auto:true});
  Object.assign(kanban.orchestration,{default_assignee:profileOf(ads),auto_decompose:false});
  ({board,shown}=await read());
  assert.deepEqual([shown[loose].needsAssignee,shown[loose].taker],[false,{id:ads,name:'Ads'}]);
  // The dispatcher gives the default Agent only a Task with none: one left with a removed Agent still needs one.
  assert.deepEqual([shown[left].needsAssignee,shown[left].taker],[true,null]);
  assert.deepEqual([shown[todo].needsAssignee,shown[todo].taker],[false,null]);
  assert.deepEqual(board.orchestrator,{auto:false});
  // A default Agent hidden from the reader takes it all the same, and is not named.
  kanban.orchestration.default_assignee=profileOf(seo);
  ({board,shown}=await read());
  assert.deepEqual([shown[loose].needsAssignee,shown[loose].taker],[false,{id:'',name:''}]);
  assert.ok(!JSON.stringify(board).includes(seo.replaceAll('-','')));
  // One removed for good takes nothing: the Task needs an Agent.
  kanban.orchestration.default_assignee=`ag-${'d'.repeat(32)}`;
  ({board,shown}=await read());
  assert.deepEqual([shown[loose].needsAssignee,shown[loose].taker],[true,null]);
  // Settings the Engine does not answer leave the board as it is, saying nothing of either.
  fake.settings.managedFail=(method,path)=>path.startsWith('/api/plugins/kanban/orchestration')?500:null;
  ({board,shown}=await read());
  assert.equal(board.state,'found'); assert.equal(board.orchestrator,null);
  assert.deepEqual([shown[loose].needsAssignee,shown[loose].taker],[false,null]);
 } finally { await fake.close(); }
});
