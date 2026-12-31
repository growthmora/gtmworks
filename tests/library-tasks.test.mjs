import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { readCompanyBoard } from '../lib/company-board.mjs';
import { readTaskLibrary } from '../lib/company-card.mjs';

// #2786: the Library's Task files are every file an Agent made on a Card the reader sees on the Company's boards, read
// from the Engine each time: a Card of an Agent hidden from them is not read, a Card with no Agent follows their Role as
// the board does (#912), a person's own attachment and a tag outside the Agent's own folders are not listed, and Waiting
// on you is the Task's own state as the board says it of the reader.
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const [lead,ads,seo]=['3b000000-0000-0000-0000-000000000001','3b000000-0000-0000-0000-000000000011','3b000000-0000-0000-0000-000000000021'];
const profileOf=id=>`ag-${id.replaceAll('-','')}`;
const agents=[{agent:lead,name:'Lead',profile:companyProfile,main:true},{agent:ads,name:'Ads',profile:profileOf(ads),main:false}];
const [omar,mona]=['20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003'];
const members=[{person_id:omar,role:'owner',people:{name:'Omar Hale'}},{person_id:mona,role:'contributor',people:{name:'Mona'}}];
// The reader's own session: Seo is one of the Company's profiles but hidden from this reader.
const reader=(rows=[])=>({rpc:async name=>{
 if(name==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile,profileOf(ads),profileOf(seo)]}],error:null};
 if(name==='company_app_agents') return {data:agents,error:null};
 return {data:null,error:{message:`unexpected ${name}`}};
},from:table=>{
 const answer=table==='kanban_cards'?{data:rows,error:null}:table==='members'?{data:members,error:null}:{data:null,error:{message:`unexpected ${table}`}};
 const asked={};
 const read={select:()=>read,eq:(column,value)=>{ asked[column]=value; return read; },not:()=>read,is:()=>read,then:(done,failed)=>Promise.resolve(answer).then(done,failed),
  maybeSingle:async()=>({data:table==='members'?members.find(row=>row.person_id===asked.person_id)??null:null,error:null})};
 return read;
}});
const library=(db,me)=>readTaskLibrary(db,{company,me,boards:['default'],read:board=>readCompanyBoard(db,{company,me,board,includeArchived:true})});

test('a Task\'s files an Agent made are listed with their Agent, Card and time; a person\'s own, a hidden Agent\'s and an outside tag are not', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const ad=profileOf(ads);
  // Thursday's Facebook post: Lead's Card stopped after two failed tries waits on Mona, who made it, with the post as the
  // file of Lead's last Run (an Agent's question waits on every Member who may answer it, #3705, so this one is a failure).
  const post=kanban.task({title:'Facebook post for the Excel certificate',status:'blocked',assignee:companyProfile,consecutive_failures:2}).id;
  kanban.run(post,{profile:companyProfile,status:'done',outcome:'blocked',ended_at:1797000000,summary:`Here is the draft.\nMEDIA:/work/${companyProfile}/facebook-post-excel-certificate.txt`});
  const report=kanban.task({title:'Weekly report',status:'done',assignee:ad}).id;
  kanban.run(report,{profile:ad,status:'done',outcome:'completed',ended_at:1797100000,summary:`Done.\nMEDIA:/work/${ad}/weekly-report.md\nMEDIA:/opt/data/auth.json`});
  // A file of the Company's shared folder an Agent handed in is one too, and another Company's is not (#5772).
  kanban.event(report,'completed',{summary:'Done.',artifacts:[`/work/cs-${company.replaceAll('-','')}/reports/numbers.csv`,`/work/cs-${'0'.repeat(32)}/reports/theirs.csv`]});
  kanban.attach(report,{filename:'brief.txt',body:'a person\'s brief'});
  const hidden=kanban.task({title:'Keywords',status:'done',assignee:profileOf(seo)}).id;
  kanban.run(hidden,{profile:profileOf(seo),status:'done',outcome:'completed',ended_at:1797200000,summary:`MEDIA:/work/${profileOf(seo)}/keywords.csv`});
  const rows=[{task_id:post,made_by:mona},{task_id:report,made_by:omar}];
  const asMona=await library(reader(rows),mona);
  assert.equal(asMona.failed,false);
  assert.deepEqual(asMona.files.map(file=>[file.name,file.agent.name,file.card.title,file.card.board,file.waiting,typeof file.at]).sort(),[
   ['facebook-post-excel-certificate.txt','Lead','Facebook post for the Excel certificate','default',true,'number'],
   ['numbers.csv','Ads','Weekly report','default',false,'number'],
   ['weekly-report.md','Ads','Weekly report','default',false,'number'],
  ],'an Agent\'s files only, the hidden Agent\'s Card never read, Waiting on you from the Task\'s own state, each at the time the Engine gives it');
  assert.ok(!fake.settings.managementRequests.some(request=>String(request.path).includes(`/tasks/${hidden}`)),'a Card hidden from the reader is not read');
  const asOmar=await library(reader(rows),omar);
  assert.equal(asOmar.files.find(file=>file.name==='facebook-post-excel-certificate.txt').waiting,false,'a Task waiting on Mona does not wait on Omar');
  assert.equal(asOmar.files.find(file=>file.name==='facebook-post-excel-certificate.txt').at,1797000000,'a Task not done yet dates its file by the Run that wrote it');
  assert.equal(asOmar.files.find(file=>file.name==='facebook-post-excel-certificate.txt').key,'s0','its key is the Card\'s own, so its file route serves it');
 } finally { await fake.close(); }
});

test('a Card with no Agent is listed only for a reader whose Role sees it on the board (#912)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const bare=kanban.task({title:'Held by a restore',status:'todo'}).id;
  kanban.comment(bare,companyProfile,`Drafted.\nMEDIA:/work/${companyProfile}/draft.md`);
  assert.deepEqual((await library(reader(),omar)).files.map(file=>file.name),['draft.md'],'an Administrator sees it');
  assert.deepEqual((await library(reader(),mona)).files,[],'a Member without its row beside it does not');
 } finally { await fake.close(); }
});

test('a done Task the reader archives keeps its files in the Library, marked archived (#3189)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const ad=profileOf(ads);
  const report=kanban.task({title:'Weekly report',status:'done',assignee:ad}).id;
  kanban.run(report,{profile:ad,status:'done',outcome:'completed',ended_at:1797100000,summary:`Done.\nMEDIA:/work/${ad}/weekly-report.md`});
  const live=kanban.task({title:'Monthly report',status:'done',assignee:ad}).id;
  kanban.run(live,{profile:ad,status:'done',outcome:'completed',ended_at:1797200000,summary:`Done.\nMEDIA:/work/${ad}/monthly-report.md`});
  const listed=async()=>Object.fromEntries((await library(reader(),omar)).files.map(file=>[file.name,file.card.archived]));
  assert.deepEqual(await listed(),{'monthly-report.md':false,'weekly-report.md':false},'both Tasks are on the board at first');
  kanban.status(report,'archived');
  assert.deepEqual(await listed(),{'monthly-report.md':false,'weekly-report.md':true},'the archived Task keeps its file, its Card marked archived');
 } finally { await fake.close(); }
});

test('a live and archive answer that cannot be read keeps the live files and says some may be missing (#3189)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const ad=profileOf(ads);
  // The two Tasks' texts together are more than any other Engine answer may hold (4 MiB): a board's own answer grows
  // with the Company's work and is read past it.
  const live=kanban.task({title:'Monthly report',status:'done',assignee:ad,body:'x'.repeat(2*1024*1024)}).id;
  kanban.run(live,{profile:ad,status:'done',outcome:'completed',ended_at:1797200000,summary:`MEDIA:/work/${ad}/monthly-report.md`});
  const big=kanban.task({title:'Old export',status:'done',assignee:ad,body:'x'.repeat(2*1024*1024)}).id;
  kanban.run(big,{profile:ad,status:'done',outcome:'completed',ended_at:1797100000,summary:`MEDIA:/work/${ad}/old-export.md`});
  kanban.status(big,'archived');
  const whole=await library(reader(),omar);
  assert.equal(whole.failed,false,'a board larger than any other answer is read whole');
  assert.deepEqual(whole.files.map(file=>[file.name,file.card.archived]).sort(),[['monthly-report.md',false],['old-export.md',true]]);
  kanban.archiveUnread=true;
  const read=await library(reader(),omar);
  assert.equal(read.failed,true,'the Library says the archive may be missing');
  assert.deepEqual(read.files.map(file=>[file.name,file.card.archived]),[['monthly-report.md',false]],'the live Task keeps its file; the archive is what could not be read');
 } finally { await fake.close(); }
});

test('a reader without the Task\'s Agent or Role sees neither its live nor its archived files (#3189)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const seoProfile=profileOf(seo);
  const live=kanban.task({title:'Keywords live',status:'done',assignee:seoProfile}).id;
  kanban.run(live,{profile:seoProfile,status:'done',outcome:'completed',ended_at:1797100000,summary:`MEDIA:/work/${seoProfile}/keywords-live.csv`});
  const gone=kanban.task({title:'Keywords archived',status:'done',assignee:seoProfile}).id;
  kanban.run(gone,{profile:seoProfile,status:'done',outcome:'completed',ended_at:1797100000,summary:`MEDIA:/work/${seoProfile}/keywords-archived.csv`});
  kanban.status(gone,'archived');
  // A Card with no Agent, archived: the board's Role rule holds it as it held the live one.
  const bare=kanban.task({title:'Held by a restore',status:'todo'}).id;
  kanban.comment(bare,companyProfile,`Drafted.\nMEDIA:/work/${companyProfile}/draft.md`);
  kanban.status(bare,'archived');
  assert.deepEqual((await library(reader(),mona)).files,[],'Seo is hidden from Mona and the bare Card has no row beside it');
  assert.ok(!fake.settings.managementRequests.some(request=>String(request.path).includes(`/tasks/${gone}`)),'a hidden Agent\'s archived Card is not read either');
  assert.deepEqual((await library(reader(),omar)).files.map(file=>[file.name,file.card.archived]),[['draft.md',true]],
   'Seo hidden from the Administrator too, live and archived alike, and the bare archived Card is his, marked');
 } finally { await fake.close(); }
});

test('a board that cannot be read leaves its files out and says so', async () => {
 const fake=await engineServing(company);
 try {
  fake.settings.managementStatus=503;
  assert.deepEqual(await library(reader(),omar),{files:[],failed:true});
 } finally { fake.settings.managementStatus=200; await fake.close(); }
});

test('a Task given to an Agent hidden from the reader after the board was read is not listed', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const ad=profileOf(ads);
  const report=kanban.task({title:'Weekly report',status:'done',assignee:ad}).id;
  kanban.run(report,{profile:ad,status:'done',outcome:'completed',ended_at:1797100000,summary:`Done.\nMEDIA:/work/${ad}/weekly-report.md`});
  // The board shows Ads's Card; before the Library reads the Task, a member gives it to Seo, hidden from this reader.
  const db=reader();
  const files=await readTaskLibrary(db,{company,me:omar,boards:['default'],read:async board=>{
   const shown=await readCompanyBoard(db,{company,me:omar,board});
   kanban.tasks.find(task=>task.id===report).assignee=profileOf(seo);
   return shown;
  }});
  assert.deepEqual(files,{files:[],failed:false},'the Task is read as it is now, and its Agent is hidden from the reader');
 } finally { await fake.close(); }
});

test('a Task the board showed with an Agent that has none by the time it is read is listed only for a reader whose Role sees a Card with no Agent', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const ad=profileOf(ads);
  const report=kanban.task({title:'Weekly report',status:'done',assignee:ad}).id;
  kanban.run(report,{profile:ad,status:'done',outcome:'completed',ended_at:1797100000,summary:`Done.\nMEDIA:/work/${ad}/weekly-report.md`});
  // Mona sees Ads's Card; before the Library reads the Task, its Agent is taken off, and a Card with no Agent is not hers.
  const db=reader();
  const lose=reader=>readTaskLibrary(db,{company,me:reader,boards:['default'],read:async board=>{
   const shown=await readCompanyBoard(db,{company,me:reader,board});
   kanban.tasks.find(task=>task.id===report).assignee=null;
   return shown;
  }});
  assert.deepEqual(await lose(mona),{files:[],failed:false});
  // An Administrator sees every Card with no Agent on the board, so the Task's files stay theirs.
  kanban.tasks.find(task=>task.id===report).assignee=ad;
  assert.deepEqual((await lose(omar)).files.map(file=>file.name),['weekly-report.md']);
 } finally { await fake.close(); }
});
