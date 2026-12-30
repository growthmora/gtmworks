import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHermes } from './fake-hermes.mjs';
import { markSession, readNamedSessions, readNewestSessions, readSessionList, storeSince, titleSession } from '../lib/engine/sessions.mjs';
import { withoutPreviewedCopies, withWorkCopies } from '../lib/team-chat-words.mjs';

// #881 on the fake Engine server, which serves a profile's sessions as the pinned release lists them
// (hermes_cli/web_routers/sessions.py get_sessions) and takes a session's title and archived mark on the API listener
// (gateway/platforms/api_server.py _handle_patch_session): the list is one read per profile, newest activity first,
// archived ones beside the rest, each with its title, its preview and its last activity, and the tokens the Engine counted
// on it (#1495: its own input and output tokens; none when it does not count them), and the session a branch was made
// from, with when the branch started (#1491).
const profile='co-list';
const connection=(/** @type {Awaited<ReturnType<typeof fakeHermes>>} */ fake)=>({address:fake.address,managementAddress:fake.managementAddress,profile,key:fake.settings.key});
const user=(/** @type {number} */ timestamp,/** @type {string} */ content)=>({role:'user',content,timestamp});
const replied=(/** @type {number} */ timestamp,/** @type {string} */ content)=>({role:'assistant',content,timestamp});

test('a profile\'s sessions are listed newest activity first, archived ones beside the rest, by title or preview',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.sessions.set('older',{profile,messages:[user(1000,'Plan the spring ads\nwith a long second line'),replied(1001,'Done.')],input_tokens:'many',output_tokens:3});
  fake.settings.sessions.set('newer',{profile,messages:[user(2000,'Write the newsletter'),replied(2002,'Here it is.')],input_tokens:48000,output_tokens:210,parent_session_id:'older',branched_from:'older'});
  fake.settings.sessions.set('elsewhere',{profile:'co-other',messages:[user(3000,'Not this profile')]});
  fake.settings.sessionTitles.set(`${profile}:newer`,'Newsletter');
  fake.settings.archivedSessions.add(`${profile}:older`);
  const read=await readSessionList(connection(fake));
  assert.equal(read.state,'found');
  assert.deepEqual(read.state==='found'&&read.sessions,[
   {id:'newer',title:'Newsletter',preview:'Write the newsletter',at:new Date(2002000).toISOString(),archived:false,messages:2,tokens:48210,parent:'older',branchedFrom:'older',started:new Date(2000000).toISOString()},
   {id:'older',title:null,preview:'Plan the spring ads with a long second line',at:new Date(1001000).toISOString(),archived:true,messages:2,tokens:null,parent:null,branchedFrom:null,started:new Date(1000000).toISOString()}]);
  assert.equal(read.state==='found'&&read.total,2);
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/sessions?profile=${profile}&order=recent&archived=include&limit=100&offset=0`),'one read of the profile, archived ones included');
 } finally { await fake.close(); }
});

// #1494: a message with attachments opens with its `@file:` and `@url:` lines, which the Engine keeps in the text it
// previews; the preview is read from its words, else from what the message carries when it is those lines alone.
test('a session\'s preview leaves out the attachment lines its first message opens with',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.sessions.set('files',{profile,messages:[user(3000,'@file:attachments/a.pdf\n@file:`attachments/b 1.csv`\n\nTop shop?')]});
  // The Engine cuts its preview at 60 characters, lines and all, so long lines leave fewer of the words.
  fake.settings.sessions.set('cut',{profile,messages:[user(2500,'@file:attachments/brief.pdf\n@file:attachments/week1.csv\n\nWhich shop sold the most?')]});
  fake.settings.sessions.set('link',{profile,messages:[user(2000,'@url:https://tidewater.example/launch')]});
  fake.settings.sessions.set('file',{profile,messages:[user(1000,'@file:attachments/brief.pdf')]});
  fake.settings.sessions.set('words',{profile,messages:[user(500,'Email @file:attachments/a.txt to Omar')]});
  // A staged file's whole path is longer than the preview: the reference cut short is left out, and so is the preview.
  fake.settings.sessions.set('long',{profile,messages:[user(250,'@file:/opt/data/profiles/co-10000000000000000000000000000001/attachments/brief.pdf\n\nWhich shop?')]});
  fake.settings.sessions.set('long-then',{profile,messages:[user(125,'@url:https://a.example/x @file:/opt/data/profiles/co-10000000000000000000000000000001/attachments/brief.pdf')]});
  const read=await readSessionList(connection(fake));
  assert.deepEqual(read.state==='found'&&read.sessions.map(session=>session.preview),['Top shop?','Which s...','tidewater.example/launch','brief.pdf','Email @file:attachments/a.txt to Omar','','a.example/x']);
 } finally { await fake.close(); }
});

// gtmworks tells the Agent where its copies of a message's files are, in a block after the words (#3255). A chat that began
// with a photo carried it in its name: "See this photo --- Your copies of ...".
test('a session\'s preview leaves out gtmworks\'s own block of copies, whole or cut short, and keeps a person\'s own rule',()=>{
 const opening=words=>{ const line=withWorkCopies(words,['/work/ag-1/attachments/café.jpg']).replace(/\s+/g,' ').trim(); return line.length>60?`${line.slice(0,60)}...`:line; };
 for(const words of ['See this photo','Read this report, Lead and say what you think','A question that leaves room for the heading start x']) assert.equal(withoutPreviewedCopies(opening(words)),words);
 assert.equal(withoutPreviewedCopies(opening('')),'');
 for(const own of ['Two parts --- first the plan','Rules --- ...','Your copies of the attached files','A long one that the Engine cut in the middle of its own wor...']) assert.equal(withoutPreviewedCopies(own),own);
});

// #4477: a model switched before anyone wrote leaves the Engine's own note as the session's first `user` row, which the Engine
// previews: it is no one's words, whole or cut short.
test('a session whose first row is the Engine\'s own note is previewed by nothing, and a person\'s own words in brackets stay',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.sessions.set('model',{profile,messages:[user(3000,'[System: The active model for this chat has changed to other-model.]')]});
  fake.settings.sessions.set('words',{profile,messages:[user(2000,'[System: down] what now?')]});
  const read=await readSessionList(connection(fake));
  assert.deepEqual(read.state==='found'&&read.sessions.map(session=>session.preview),['','[System: down] what now?']);
 } finally { await fake.close(); }
});

// #5068: the Engine stores the whole prompt a command or a Skill writes, and previews its opening words.
test('a session that opened with a command is previewed by the command, never by the prompt it wrote',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  const opened=['[/plan — plan mode]\nFor this turn, you are in PLAN MODE — planning only.\n\nTask to plan:\nthe launch week',
   '[/learn] The user wants you to learn a reusable skill from the request below.\n\nTHE REQUEST:\nour launch checklist',
   '[IMPORTANT: The user has invoked the "launch-report" skill, indicating they want you to follow its instructions.]',
   '[IMPORTANT: The user has invoked the "a-skill-with-a-very-long-name-indeed" skill, indicating they want you to follow it.]',
   '[/plan b] is what I would call it'];
  opened.forEach((words,i)=>fake.settings.sessions.set(`s${i}`,{profile,messages:[user(5000-i,words)]}));
  const read=await readSessionList(connection(fake)); const previews=read.state==='found'?read.sessions.map(session=>session.preview):[];
  assert.deepEqual([previews[0],previews[1],previews[2],previews[4]],['/plan','/learn','/launch-report','[/plan b] is what I would call it']);
  assert.match(previews[3]??'',/^\/a-skill-with[\w-]*\.\.\.$/);
 } finally { await fake.close(); }
});

test('a deleted profile lists missing, and a busy or stopped Engine unreachable',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.sessions.set('kept',{profile,messages:[user(1000,'Hello')]});
  fake.settings.sessionListStatus=503;
  assert.equal((await readSessionList(connection(fake))).state,'unreachable');
  fake.settings.sessionListStatus=null;
  const removed=await fetch(`${fake.managementAddress}/api/profiles/${profile}`,{method:'DELETE',headers:{authorization:`Bearer ${fake.settings.key}`}});
  assert.equal(removed.status,200);
  assert.equal((await readSessionList(connection(fake))).state,'missing','its sessions went with it');
  assert.equal((await readSessionList({...connection(fake),key:'wrong'})).state,'refused');
 } finally { await fake.close(); }
 const gone=await readSessionList({address:'http://127.0.0.1:9',managementAddress:'http://127.0.0.1:9',profile,key:'k'});
 assert.equal(gone.state,'unreachable');
});

// The sidebar reads every Agent's list each 15 s and the worker each 5 s, and most Agents did nothing in between: the read
// names the store it last saw, and one not written since answers so, with no list. One tab open on 11 idle Agents moved
// 21 MB off the Engine in 90 s.
test('the newest sessions come in one answer, then as unchanged until something is written, and page by page from a plugin without the route',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  for(let at=0;at<130;at++) fake.settings.sessions.set(`s${String(at).padStart(3,'0')}`,{profile,messages:[user(1000+at,`Chat ${at}`)]});
  const paths=()=>fake.settings.managementRequests.splice(0).map(request=>String(request.path).split('?')[0]);
  const first=await readNewestSessions(connection(fake),{limit:1000});
  assert.deepEqual([first.state,first.state==='found'&&first.sessions.length,first.state==='found'&&first.total],['found',130,130]);
  assert.deepEqual(paths(),['/api/plugins/gtmworks/session-list'],'one answer');
  const mark=first.state==='found'?first.mark:'';
  assert.ok(mark);
  assert.deepEqual(await readNewestSessions(connection(fake),{limit:1000,mark}),{state:'unchanged'});
  fake.settings.sessions.get('s000').messages.push(replied(9000,'Written since.'));
  const again=await readNewestSessions(connection(fake),{limit:100,mark});
  assert.deepEqual([again.state==='found'&&again.sessions[0].id,again.state==='found'&&again.sessions.length,again.state==='found'&&again.total],['s000',100,130],'read again once written');
  fake.settings.pluginRouteGone=true; paths();
  const paged=await readNewestSessions(connection(fake),{limit:1000,mark});
  assert.deepEqual(paged.state==='found'&&paged.sessions,(await readNewestSessions(connection(fake),{limit:1000})).sessions);
  assert.deepEqual([paged.state==='found'&&paged.sessions.length,paged.state==='found'&&paged.mark],[130,''],'the Engine\'s own list, whole, with nothing to name next time');
  assert.deepEqual(paths().slice(0,3),['/api/plugins/gtmworks/session-list','/api/sessions','/api/sessions']);
  fake.settings.pluginRouteGone=false;
  assert.equal((await readNewestSessions({...connection(fake),profile:'co-nobody'})).state,'missing','a profile the Engine does not know');
 } finally { await fake.close(); }
});

// An Agent whose Routines run for a year has thousands of sessions newer than a Conversation, and than its Bot Chat.
test('a session is read by its id with its title and archived mark however many are newer, and the Bot Chat comes with every list',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.sessions.set('old',{profile,messages:[user(1000,'Plan the season'),replied(1001,'Done.')]});
  fake.settings.sessions.set('chat',{profile,messages:[user(1002,'Hello team')]});
  fake.settings.sessionTitles.set(`${profile}:old`,'Pomegranate season'); fake.settings.sessionTitles.set(`${profile}:chat`,'Bot Chat');
  fake.settings.archivedSessions.add(`${profile}:old`);
  for(let at=0;at<5;at++) fake.settings.sessions.set(`run${at}`,{profile,source:'cron',messages:[user(2000+at,'Run')]});
  const list=await readNewestSessions(connection(fake),{limit:3});
  assert.deepEqual(list.state==='found'&&list.sessions.map(session=>session.id),['run4','run3','run2']);
  assert.deepEqual(list.state==='found'&&[list.chat?.id,list.chat?.messages],['chat',1]);
  const named=await readNamedSessions(connection(fake),['old','gone','run0','old']);
  assert.deepEqual(named.state==='found'&&named.sessions.map(session=>[session.id,session.title,session.archived]).sort(),[['old','Pomegranate season',true],['run0',null,false]],'the one the Engine does not hold is absent');
  assert.equal((await readNamedSessions({...connection(fake),profile:'co-nobody'},['old'])).state,'missing');
  fake.settings.sessionListStatus=503;
  assert.equal((await readNamedSessions(connection(fake),['old'])).state,'unreachable');
 } finally { await fake.close(); }
});

test('a session is renamed and archived on the Engine, and a title another session holds is refused',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.sessions.set('one',{profile,messages:[user(1000,'First')]});
  fake.settings.sessions.set('two',{profile,messages:[user(2000,'Second')]});
  assert.equal(await titleSession(connection(fake),'one','  Spring ads  '),'marked');
  assert.equal(fake.settings.sessionTitles.get(`${profile}:one`),'Spring ads');
  assert.deepEqual(fake.settings.sessionMarks.at(-1)?.body,{title:'Spring ads'},'the title is the only field sent');
  assert.equal(await titleSession(connection(fake),'two','Spring ads'),'invalid');
  assert.equal(await titleSession(connection(fake),'two','   '),'invalid');
  assert.equal(await titleSession(connection(fake),'nobody','Anything'),'missing');
  assert.equal(await markSession(connection(fake),'one',true),'marked');
  const read=await readSessionList(connection(fake));
  assert.deepEqual(read.state==='found'&&read.sessions.map(({id,title,archived})=>({id,title,archived})),[{id:'two',title:null,archived:false},{id:'one',title:'Spring ads',archived:true}]);
 } finally { await fake.close(); }
});

// #4510: the sidebar and the worker ask it of every Agent in the same moment, and most did nothing in between.
test('whether many Agents wrote since is one read, and only one that did is listed again',async()=>{
 const fake=await fakeHermes();
 try {
  const names=['a','b','c'].map(one=>`ag-${one.repeat(32)}`); const on=(/** @type {string} */ name)=>({...connection(fake),profile:name});
  for(const name of names) { fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}}); fake.settings.sessions.set(`s-${name}`,{profile:name,messages:[user(1000,'Hello')]}); }
  const paths=()=>fake.settings.managementRequests.splice(0).map(request=>String(request.path).split('?')[0].split('/').at(-1));
  const marks=await Promise.all(names.map(async name=>{ const read=await readNewestSessions(on(name)); return read.state==='found'?read.mark:''; }));
  assert.ok(marks.every(Boolean)); assert.deepEqual(paths(),['session-list','session-list','session-list'],'nothing is asked of a store never read');
  const again=()=>Promise.all(names.map((name,at)=>readNewestSessions(on(name),{mark:marks[at]})));
  assert.deepEqual((await again()).map(read=>read.state),['unchanged','unchanged','unchanged']);
  assert.deepEqual(paths(),['session-marks']);
  fake.settings.sessions.get(`s-${names[1]}`).messages.push(replied(9000,'Written since.'));
  assert.deepEqual((await again()).map(read=>read.state),['unchanged','found','unchanged']);
  assert.deepEqual(paths(),['session-marks','session-list']);
  // Two readers of one Agent from two moments: only the one that saw the newest is told nothing changed.
  assert.deepEqual(await Promise.all([storeSince(on(names[0]),marks[0]),storeSince(on(names[0]),'1.1')]),['unchanged','written']);
  assert.deepEqual(await Promise.all([storeSince(on(names[0]),'1.1'),storeSince(on(names[0]),marks[0])]),['written','written']);
  paths();
  // An Agent the Engine lost is said so by its own read, as before.
  fake.settings.profiles.delete(names[2]); fake.settings.sessions.delete(`s-${names[2]}`);
  assert.deepEqual((await again()).map(read=>read.state),['unchanged','found','missing']);
  // Another key's Engine is never asked in the same read, and an Engine that is away is not asked once more for each Agent.
  paths();
  assert.deepEqual(await Promise.all([storeSince(on(names[0]),marks[0]),storeSince({...on(names[1]),key:'other'},marks[1])]),['written','written']);
  assert.deepEqual(paths(),[],'one asked alone is answered by its own list');
  const gone={address:'http://127.0.0.1:9',managementAddress:'http://127.0.0.1:9',key:'k'};
  assert.deepEqual((await Promise.all(names.map(name=>readNewestSessions({...gone,profile:name},{mark:'1.1'})))).map(read=>read.state),['unreachable','unreachable','unreachable']);
  // A plugin that cannot tell of many: each list is asked, as before.
  fake.settings.marksGone=true;
  assert.deepEqual((await Promise.all(names.slice(0,1).concat(names[0]).map(name=>readNewestSessions(on(name),{mark:marks[0]})))).map(read=>read.state),['unchanged','unchanged']);
  assert.deepEqual(paths(),['session-marks','session-list','session-list']);
 } finally { await fake.close(); }
});
