import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as fileAnswers from '../lib/reply-file-answer.mjs';
import { routePermission } from '../lib/route-permissions.mjs';
import { isUuid } from '../lib/uuid.mjs';
import { fakeHermes } from './fake-hermes.mjs';
import { findSessionMessage } from '../lib/engine/sessions.mjs';
import { readBotChat } from '../lib/engine/bot-chat.mjs';
import * as engineFiles from '../lib/engine/files.mjs';

// #4445: a Team chat hands over the files its Agents name, as a private Conversation does: drawn from the Bot Chat's session
// under each message, read with the folder of the Agent that wrote it, and served by one route to whoever may read the chat.
// The page and the route run as they are; the Engine and who sees which Agent are played (`world`).
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
const handle=new URL('lib/engine/handle.mjs',root).href;
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base?.href===handle&&/\/lib\/team-chat\.ts$/.test(context.parentURL)) return {shortCircuit:true,url:`data:text/javascript,${encodeURIComponent(`export * from ${JSON.stringify(handle)}; export const agentEngine=(db,target)=>globalThis.teamChatWorld.agentEngine(db,target); export const seenAgents=db=>globalThis.teamChatWorld.seenAgents(db);`)}`};
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {drawn,openTurn,readTeamChatFile,unansweredMessageId}=await import('../lib/team-chat.ts');
const {heldBesideIn,teamFiles}=await import('../lib/team-chat-files.ts');
const require=createRequire(import.meta.url);

const company='10000000-0000-4000-8000-000000000001';
const space=`cs-${company.replaceAll('-','')}`;
const lead={agent:'30000000-0000-4000-8000-000000000001',name:'Lead',profile:'ag-00000000000000000000000000000001'};
const reach={agent:'30000000-0000-4000-8000-000000000002',name:'Reach',profile:'ag-00000000000000000000000000000002'};
const people={member:'20000000-0000-4000-8000-000000000001',viewer:'20000000-0000-4000-8000-000000000002',hidden:'20000000-0000-4000-8000-000000000003',outsider:'20000000-0000-4000-8000-000000000004'};
const bytes=text=>new TextEncoder().encode(text);
let row=100;
const at=()=>({id:row+=10,timestamp:Date.now()/1000+row/1000});
const person=text=>({role:'user',content:`Message from Mona: ${text}`,...at()});
const reply=text=>({role:'assistant',content:text,finish_reason:'stop',...at()});
const work=(one,path)=>`/work/${one.profile}/${path}`;
const draw=(messages,{held,agents=[reach]}={})=>{
 const files=teamFiles(lead.profile,held);
 return {files,thread:drawn({messages,context:messages,from:0,newest:true,names:new Map(),agentName:'Lead',agents:new Map(agents.map(one=>[one.profile,{id:one.agent,name:one.name}])),waits:new Map(),files})};
};
/** The address part the page gives file `n` of a stored message: its key, under the id the message is drawn with. */
const keyOf=(message,n)=>`f${draw([message]).thread[0].id}-${n}`;
const told=message=>[message.body,(message.files??[]).map(each=>each.name),message.missed??[]];

test('a reply\'s files are drawn under it with no path in its words, an image an image and an HTML page a plain file',()=>{
 const {thread:[message]}=draw([reply(`The files:\n${work(lead,'design/page.html')}\nMEDIA:/work/${space}/marketing/logo.png\nMEDIA:/work/${space}/marketing/jingle.mp3`)]);
 assert.deepEqual([message.body,message.files.map(each=>[each.name,each.image??null,each.media??null])],['The files:',[['page.html',null,null],['logo.png',true,null],['jingle.mp3',null,'audio']]]);
 assert.ok(!JSON.stringify(message).includes('/work/'));
});

test('an MCP tool\'s image and a picture of the Screen are drawn as images by the path the tool gave',()=>{
 const cache=`/opt/data/profiles/${lead.profile}/cache/images`;
 const {thread:[message]}=draw([reply(`Here:\nMEDIA:${cache}/img_81772d8dd4bb.png\nMEDIA:${cache}/computer_use_76847e185ba1421886e6a44203fb1338.png`)]);
 assert.deepEqual([message.body,message.files.map(each=>each.image),message.missed??[]],['Here:',[true,true],[]]);
});

test('an MCP tool\'s sound is a player and its file a file, by the path the tool gave',()=>{
 const cache=`/opt/data/profiles/${lead.profile}/cache`;
 const {thread:[message]}=draw([reply(`Here:\nMEDIA:${cache}/audio/audio_a105c772b175.mp3\nMEDIA:${cache}/documents/doc_8d3d3d5bd839_report.pdf`)]);
 assert.deepEqual([message.body,message.files.map(each=>[each.name,each.media??null]),message.missed??[]],['Here:',[['audio_a105c772b175.mp3','audio'],['doc_8d3d3d5bd839_report.pdf',null]],[]]);
});

test('a Routine\'s result and the words of a stopped Turn hand over their files',()=>{
 const routine={role:'user',content:`[Cronjob "Weekly report" output — reply if needed.]\n${work(lead,'weekly.pdf')}`,...at()};
 const stopped={...reply(`So far ${work(lead,'draft.pdf')}`),display_metadata:{interrupted:true}};
 const {thread}=draw([routine,stopped]);
 assert.deepEqual([thread[0].kind,thread[0].to,...told(thread[0])],['routine','Weekly report','',['weekly.pdf'],[]]);
 assert.deepEqual([thread[1].stoppedBy,thread[1].files?.map(each=>each.name)],['',['draft.pdf']]);
});

test('another Agent\'s message and reply name files of its own folder, and this Agent\'s own message files of this Agent\'s',()=>{
 const from={role:'user',content:`Message from 🤖 Reach (@${reach.profile}): Leads:\n${work(reach,'leads.csv')}\n${work(lead,'mine.csv')}`,display_kind:'internal_notification',...at()};
 const to={role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id:'m1',type:'function',function:{name:'message_agent',arguments:JSON.stringify({target:reach.profile,message:`Read this:\n${work(lead,'brief.pdf')}`})}}],...at()};
 const {thread,files}=draw([from,to]);
 assert.deepEqual(thread.map(each=>[each.kind,...told(each)]),[['fromAgent',`Leads:\n${work(lead,'mine.csv')}`,['leads.csv'],[]],['toAgent','Read this:',['brief.pdf'],[]]]);
 assert.deepEqual([...files.named.values()].map(each=>each.profile),[reach.profile,lead.profile]);
 // A profile the reader is not shown hands nothing over: its line keeps the file's name.
 const unseen=draw([from],{agents:[]});
 assert.deepEqual([unseen.thread[0].author,unseen.thread[0].files,unseen.files.named.size],['engine',undefined,0]);
 assert.match(unseen.thread[0].body,/^Leads:\nleads\.csv/);
 // This Agent's own message to it hands over this Agent's file.
 const sent=draw([to],{agents:[]});
 assert.deepEqual([sent.thread[0].kind,...told(sent.thread[0]),sent.files.named.size],['profileTo','Read this:',['brief.pdf'],[],1]);
});

test('a reply of files alone is a reply: it is drawn, closes the Turn and answers the message above it',()=>{
 const asked={...person('send me the page'),platform_message_id:`bot:${'a'.repeat(32)}`}; const answer=reply(work(lead,'page.html'));
 const {thread}=draw([asked,answer]);
 assert.deepEqual(thread.map(each=>each.author),['person','agent']);
 assert.deepEqual(told(thread[1]),['',['page.html'],[]]);
 const waiting=draw([asked]).thread;
 assert.deepEqual([openTurn(waiting),openTurn(thread)],[true,false]);
 assert.deepEqual([unansweredMessageId([asked],waiting,'a'.repeat(32)),unansweredMessageId([asked,answer],thread,'a'.repeat(32))],[waiting[0].id,null]);
});

test('a file handed over beside a call is drawn under the reply that ends the Turn, once, and a path the Agent only works on is not',()=>{
 const call=text=>({role:'assistant',content:text,finish_reason:'tool_calls',tool_calls:[{id:`c${row}`,type:'function',function:{name:'terminal',arguments:'{}'}}],...at()});
 const result=()=>({role:'tool',tool_call_id:`c${row-10}`,content:'ok',...at()});
 const chart=call(`Here is the chart.\nMEDIA:${work(lead,'chart.png')}\nNow the report in ${work(lead,'report.pdf')}.`);
 const session=[person('a chart and a report'),call(`MEDIA:${work(lead,'old.pdf')}`),reply('First one.'),chart,result(),call(`MEDIA:${work(lead,'attachments/private.png')}`),result(),reply(`Done.\nMEDIA:${work(lead,'chart.png')}\nMEDIA:${work(lead,'end.pdf')}`)];
 assert.deepEqual(draw(session).thread.slice(1).map(told),[['First one.',['old.pdf'],[]],['Done.',['chart.png','end.pdf'],[]]]);
 const alone=[person('a chart'),chart,result(),reply('Done.')];
 const {thread,files}=draw(alone);
 assert.deepEqual(told(thread[1]),['Done.',['chart.png'],[]]);
 assert.equal(files.named.get(thread[1].files[0].key).path,work(lead,'chart.png'));
});

test('a file of an attachments/ folder is named as one that could not be attached, and has no key',()=>{
 const {thread:[message],files}=draw([reply(`Seen:\n${work(lead,'attachments/private.png')}\nMEDIA:attachments/two/private.pdf\nMEDIA:/work/${space}/attachments/logo.png`)]);
 assert.deepEqual(told(message),['Seen:',['logo.png'],['private.png','private.pdf']]);
 assert.deepEqual([...files.named.values()].map(each=>each.path),[`/work/${space}/attachments/logo.png`]);
});

test('names alone are looked for in the folder of the Agent that wrote them, the shared folder listed once for all of them',async()=>{
 const shared=`/work/${space}/marketing`; const asked=[];
 const from={role:'user',content:`Message from 🤖 Reach (@${reach.profile}): ${work(reach,'leads.csv')}\nleads.png\n${shared}/a.pdf\nb.pdf`,display_kind:'internal_notification',...at()};
 const session=[from,reply(`${shared}/a.pdf\nb.pdf\nc.pdf\n${work(lead,'attachments/x.png')}\ny.png`)];
 const engineOf=async profile=>({profile,files:{list:async(folder,where,sharedSpace)=>{ asked.push(`${sharedSpace??profile}:${folder}`); return {state:'found',entries:['leads.png','b.pdf','y.png'].map(name=>({name,isFolder:false}))}; }}});
 const held=await heldBesideIn(draw(session).files,company,engineOf);
 assert.deepEqual(asked.sort(),[`${reach.profile}:`,`${space}:marketing`]);
 assert.deepEqual(draw(session,{held}).thread.map(told),[['',['leads.csv','a.pdf','leads.png','b.pdf'],[]],['c.pdf\ny.png',['a.pdf','b.pdf'],['x.png']]]);
 assert.equal(await heldBesideIn(draw([reply('No file here')]).files,company,engineOf),null);
});

/** The real route, asked by `who` for `key` in the Lead's Team chat, whose session is `session`. */
function world(session,{sandbox='running',held={},unread,reads,files={}}={}) {
 const downloads=[];
 const engineOf=one=>({profile:one.profile,
  botChat:{held:async()=>({state:'found',session:'bot-1'}),read:async(_session,{offset})=>offset>=session.length?{state:'found',messages:[],prefix:[],suffix:[]}:{state:'found',messages:session,prefix:[],suffix:[],more:false}},
  sessions:{find:async(_session,match)=>{ const found=session.findIndex(match); return found<0?{state:'missing'}:{state:'found',message:session[found],offset:session.length-1-found}; }},
  ...reads,
  files:{download:async({folder,name,root:where,space:sharedSpace})=>{
   downloads.push(`${sharedSpace??one.profile}/${folder?`${folder}/`:''}${name}`);
   if(sandbox!=='running'&&where==='work') return {state:'unreachable'};
   const body=held[downloads.at(-1)]; return body?{state:'found',name,body}:{state:'missing'};
  },...files}});
 const seen=db=>db.person===people.hidden?[reach]:[lead,reach];
 globalThis.teamChatWorld={seenAgents:async db=>seen(db),
  agentEngine:async(db,{agent})=>{ if(agent===unread) return {state:'failed',agent:null,engine:null}; const one=seen(db).find(each=>each.agent===agent); return one?{state:'found',agent:one,engine:engineOf(one)}:{state:'missing',agent:null,engine:null}; }};
 const {outputText}=ts.transpileModule(readFileSync('app/c/[slug]/files/team/[agent]/[file]/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 const get=async(who,key,{agent=lead.agent,headers={},method='GET'}={})=>{
  const roles={[people.member]:'contributor',[people.viewer]:'viewer',[people.hidden]:'contributor'};
  const db={person:who,auth:{getUser:async()=>({data:{user:who?{id:who}:null}})},from:table=>{
   const chain={select:()=>chain,eq:()=>chain,is:()=>chain,maybeSingle:async()=>({error:null,data:table==='companies'?{id:company}:table==='members'&&roles[who]?{role:roles[who]}:null})};
   return chain;
  }};
  const imports={'@/lib/supabase':{supabase:async()=>db},'@/lib/route-permissions.mjs':{routePermission},'@/lib/team-chat':{readTeamChatFile},'@/lib/uuid.mjs':{isUuid},'@/lib/reply-file-answer.mjs':fileAnswers};
  const exports={};
  runInNewContext(outputText,{exports,require:name=>imports[name]??require(name),Response,Request,Headers,URL});
  const response=await exports.GET(new Request(`http://app.test/c/pq-learning/files/team/${agent}/${key}`,{headers,method}),{params:Promise.resolve({slug:'pq-learning',agent,file:key})});
  return {status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()};
 };
 return {get,downloads};
}

test('whoever may read the Team chat opens its file, a Viewer included, from the folder of the Agent that wrote the message',async()=>{
 const answer=reply(`${work(lead,'design/page.html')}\npage.png`);
 const from={role:'user',content:`Message from 🤖 Reach (@${reach.profile}): ${work(reach,'leads.csv')}`,display_kind:'internal_notification',...at()};
 const {get,downloads}=world([person('hi'),answer,from],{held:{[`${lead.profile}/design/page.html`]:bytes('<h1>Page</h1>'),[`${lead.profile}/design/page.png`]:bytes('png'),[`${reach.profile}/leads.csv`]:bytes('a,b')}});
 for(const who of [people.member,people.viewer]) {
  const page=await get(who,keyOf(answer,0));
  assert.deepEqual([page.status,page.body,page.headers['content-type'],page.headers['cache-control']],[200,'<h1>Page</h1>','application/octet-stream','private, max-age=60']);
  assert.match(page.headers['content-disposition'],/^attachment;/,'an HTML page is downloaded, never run on the app\'s address');
 }
 const image=await get(people.viewer,keyOf(answer,1));
 assert.deepEqual([image.status,image.headers['content-type'],image.headers['content-disposition'].slice(0,6)],[200,'image/png','inline']);
 assert.equal((await get(people.member,keyOf(answer,0),{headers:{'If-None-Match':(await get(people.member,keyOf(answer,0))).headers.etag}})).status,304);
 assert.deepEqual([(await get(people.member,keyOf(from,0))).body,downloads.at(-1)],['a,b',`${reach.profile}/leads.csv`]);
});

test('an outsider, a Member who is not shown the Agent, a key no message holds and a file of attachments/ find one missing page, and none is read',async()=>{
 const asked=person(`${work(lead,'design/page.html')}`);
 const answer=reply(`${work(lead,'design/page.html')}\n${work(lead,'attachments/private.png')}\nMEDIA:/etc/passwd.txt\nMEDIA:/work/cs-00000000000000000000000000000000/x.pdf`);
 const from={role:'user',content:`Message from 🤖 Reach (@${reach.profile}): ${work(lead,'design/page.html')}`,display_kind:'internal_notification',...at()};
 const {get,downloads}=world([asked,answer,from],{held:{[`${lead.profile}/design/page.html`]:bytes('x'),[`${lead.profile}/attachments/private.png`]:bytes('x')}});
 const refused=await Promise.all([
  get(people.outsider,keyOf(answer,0)),get(null,keyOf(answer,0)),get(people.hidden,keyOf(answer,0)),
  get(people.member,keyOf(answer,1)),get(people.member,keyOf(answer,2)),get(people.member,keyOf(answer,3)),get(people.member,keyOf(answer,9)),
  get(people.member,'f999999-0'),get(people.member,keyOf(asked,0)),get(people.member,keyOf(from,0)),get(people.member,keyOf(answer,0).replace('f','i')),get(people.member,'..%2Fpage.html'),
  get(people.member,keyOf(answer,0),{agent:reach.agent.replace(/2$/,'9')}),get(people.member,keyOf(answer,0),{agent:'x'})]);
 for(const [n,answered] of refused.entries()) assert.deepEqual(answered,refused[0],`refusal ${n}`);
 assert.equal(refused[0].status,404);
 assert.deepEqual(downloads,[]);
 assert.equal((await get(people.member,keyOf(answer,0))).status,200,'the file itself is there');
});

test('a file handed over beside a call opens by its key, however many calls came before the reply',async()=>{
 const call=text=>({role:'assistant',content:text,finish_reason:'tool_calls',tool_calls:[{id:'c1',type:'function',function:{name:'terminal',arguments:'{}'}}],...at()});
 const chart=call(`${work(lead,'notes.txt')} then MEDIA:${work(lead,'chart.png')}\nMEDIA:${work(lead,'attachments/private.png')}`);
 const session=[person('a chart'),chart,...Array.from({length:60},()=>call('')),reply('Done.')];
 const [,answer]=draw(session).thread;
 assert.deepEqual(answer.files.map(each=>each.name),['chart.png']);
 const {get}=world(session,{held:{[`${lead.profile}/chart.png`]:bytes('png'),[`${lead.profile}/attachments/private.png`]:bytes('x')}});
 assert.equal((await get(people.viewer,answer.files[0].key)).body,'png');
 for(const n of [0,1,2,3]) if(`f${chart.id}-${n}`!==answer.files[0].key) assert.notEqual((await get(people.member,`f${chart.id}-${n}`)).body,'x');
 assert.equal((await get(people.outsider,answer.files[0].key)).status,404);
});

test('a stopped work sandbox answers 503, never a file that is gone, and a file its folder lost 404',async()=>{
 const answer=reply(work(lead,'page.html'));
 assert.equal((await world([answer],{sandbox:'stopped'}).get(people.member,keyOf(answer,0))).status,503);
 assert.equal((await world([answer]).get(people.member,keyOf(answer,0))).status,404);
 const from={role:'user',content:`Message from 🤖 Reach (@${reach.profile}): ${work(reach,'leads.csv')}`,display_kind:'internal_notification',...at()};
 assert.equal((await world([from],{unread:reach.agent}).get(people.member,keyOf(from,0))).status,503,'the other Agent\'s place not read now');
});

// #4414: a Team chat is one chat for its Agent's whole life, and "Load earlier messages" pages back with no limit, so a file
// opens however long ago it was named: the message is found by its number, never by walking the newest pages.
test('a file named more than 1,000 messages ago is drawn on its page and opens by its key, over the Engine\'s own reads',async()=>{
 const fake=await fakeHermes();
 try {
  const answer=reply(`${work(lead,'design/page.html')}`);
  // Two Agents asked in one message: it is drawn as two lines, the second numbered after the first.
  const asks=['Hello',`Use ${work(lead,'brief.pdf')}`].map((message,n)=>({id:`m${n}`,type:'function',function:{name:'message_agent',arguments:JSON.stringify({target:reach.profile,message})}}));
  const relayed={role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:asks,...at()};
  const newer=Array.from({length:1100},(_,n)=>n%2?reply(`Answer ${n}`):person(`Question ${n}`));
  const session=[person('hi'),answer,relayed,...newer];
  fake.settings.sessions.set('bot-1',{profile:lead.profile,messages:session});
  const connection={address:fake.address,managementAddress:fake.managementAddress,profile:lead.profile,key:fake.settings.key};
  const reads={sessions:{find:(...asked)=>findSessionMessage(connection,...asked)},
   botChat:{held:async()=>({state:'found',session:'bot-1'}),read:(id,page)=>readBotChat(connection,id,page)}};
  const page=await reads.botChat.read('bot-1',{offset:1100,limit:50});
  const {thread,files}=draw(page.messages);
  const shown=thread.find(each=>each.files?.some(one=>one.name==='page.html'));
  assert.ok(shown,'the page of 1,100 messages ago draws the file');
  const {get}=world([],{reads,held:{[`${lead.profile}/design/page.html`]:bytes('<h1>Page</h1>'),[`${lead.profile}/brief.pdf`]:bytes('pdf')}});
  fake.settings.managementRequests.length=0;
  const opened=await get(people.member,shown.files[0].key);
  assert.deepEqual([opened.status,opened.body],[200,'<h1>Page</h1>']);
  assert.equal(fake.settings.managementRequests.length,1,'found in one read');
  const handed=[...files.named].find(([,one])=>one.path.endsWith('brief.pdf'));
  assert.ok(handed,'a message to another Agent hands its file over');
  assert.equal((await get(people.member,handed[0])).body,'pdf');
  assert.equal((await get(people.member,'f999999-0')).status,404,'a number no message has');
 } finally { await fake.close(); }
});

// #4534: what a Member sends with a Team chat message opens for everyone who reads the chat, by a key under that stored message,
// from the Agent's `attachments/` on the Engine's own disk, which also holds what its private Conversations carried (#3558).
const staged=(one,name)=>`/opt/data/profiles/${one.profile}/attachments/${name}`;
const sent=(paths,text)=>({role:'user',content:`${paths.map(path=>`@file:${/\s/.test(path)?`\`${path}\``:path}`).join('\n')}\n\nMessage from Mona: ${text}`,...at()});

test('a Member\'s stored image and file have a key under their message, which reads each from the Engine\'s own attachments, for a Viewer too',async()=>{
 const fake=await fakeHermes();
 try {
  const connection={address:fake.address,managementAddress:fake.managementAddress,profile:lead.profile,key:fake.settings.key};
  fake.settings.profiles.set(lead.profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  const odd=`at 10:30 ${'shop '.repeat(30)}.png`;
  const held={'store front.png':'png','sheet.csv':'a,b','page.html':'<h1>x</h1>',[odd]:'odd','private.png':'secret'};
  fake.settings.files.set(staged(lead,'').slice(0,-1),Object.keys(held).map(name=>({name,size:held[name].length})));
  for(const [name,body] of Object.entries(held)) fake.settings.fileBytes.set(staged(lead,name),{body});
  // As the pinned Engine names one, by its path from its home or from the profile's, and as an absolute path.
  const asked=sent([staged(lead,'store front.png'),`profiles/${lead.profile}/attachments/sheet.csv`,'attachments/page.html',`attachments/${odd}`],'Look at these');
  const {thread:[message]}=draw([asked]);
  assert.deepEqual([message.body,message.files.map(each=>[each.name,each.image??null,/^f\d+-\d$/.test(each.key)])],['Look at these',[['store front.png',true,true],['sheet.csv',null,true],['page.html',null,true],[odd,true,true]]]);
  assert.ok(message.files.every(each=>!each.key.includes('/')),'a key carries no path');
  const {get,downloads}=world([person('hi'),asked],{files:{attached:(path,how)=>engineFiles.readAttachedFile(connection,path,how)}});
  for(const who of [people.member,people.viewer]) {
   const image=await get(who,message.files[0].key);
   assert.deepEqual([image.status,image.body,image.headers['content-type'],image.headers['content-disposition'].slice(0,6)],[200,'png','image/png','inline']);
  }
  assert.equal((await get(people.member,message.files[1].key)).body,'a,b');
  const page=await get(people.member,message.files[2].key);
  assert.deepEqual([page.body,page.headers['content-type'],page.headers['content-disposition'].slice(0,10)],['<h1>x</h1>','application/octet-stream','attachment'],'a page is downloaded, never run on the app\'s address');
  assert.equal((await get(people.member,message.files[3].key)).body,'odd','a name the Library refuses, a colon and more than 128 characters, is the message\'s all the same');
  assert.deepEqual(downloads,[],'never read as a file an Agent named');
  // HEAD tells its size from the folder's listing, with none of its bytes read (#4549).
  fake.settings.managementRequests.length=0;
  const size=await get(people.viewer,message.files[1].key,{method:'HEAD'});
  assert.deepEqual([size.status,size.body,size.headers['x-file-size']],[200,'','3']);
  const looked=fake.settings.managementRequests.length; await get(people.viewer,message.files[1].key);
  assert.equal(fake.settings.managementRequests.length,looked*2+1,'the bytes are one request more');
  // Whoever is not shown the chat, and an image the Engine no longer holds, find the missing page.
  for(const who of [people.outsider,people.hidden,null]) assert.equal((await get(who,message.files[0].key)).status,404);
  fake.settings.files.set(staged(lead,'').slice(0,-1),[]);
  assert.equal((await get(people.member,message.files[0].key)).status,404);
 } finally { await fake.close(); }
});

test('an image a private Conversation carried is refused by every key: only the file lines gtmworks wrote over a Member\'s words name one, and only in the chat\'s own Agent\'s attachments',async()=>{
 const asked=[]; const attached=async path=>{ asked.push(path); return {state:'found',name:'private.png',body:bytes('secret')}; };
 const own=sent([staged(lead,'mine.png')],`Look\n@file:${staged(lead,'private.png')}`);
 const session=[own,
  person(`@file:${staged(lead,'private.png')}\n\nMessage from Mona: hers`),
  {role:'user',content:`@file:${staged(lead,'private.png')}\n\nno head of a Member's`,...at()},
  sent([staged(reach,'private.png'),work(lead,'attachments/private.png'),`/opt/data/profiles/${lead.profile}/attachments/../memories/x.png`,`/opt/data/profiles/${lead.profile}/images/private.png`,'attachments/deep/private.png','/etc/private.png'],'Not these'),
  reply(`${staged(lead,'private.png')}\nMEDIA:attachments/private.png\n@file:${staged(lead,'private.png')}`)];
 const {files,thread}=draw(session);
 assert.deepEqual([...files.named.values()].map(each=>each.path),[staged(lead,'mine.png')]);
 assert.deepEqual(thread.find(each=>each.body==='Not these').files.map(each=>[each.name,each.key,each.image]),['private.png','private.png','x.png','private.png','private.png','private.png'].map(name=>[name,undefined,undefined]),'named, as before, and never opened');
 const {get,downloads}=world(session,{files:{attached}});
 for(const message of session) for(const letter of ['f','i']) for(const n of [0,1,2,3,4,5]) {
  const key=keyOf(message,n).replace('f',letter);
  assert.equal((await get(people.member,key)).status,message===own&&key===keyOf(own,0)?200:404,key);
 }
 assert.deepEqual([asked,downloads],[[staged(lead,'mine.png')],[]],'nothing else is asked of the Engine');
});

test('an Engine that cannot be read now answers a Member\'s image 503, never gone, and one too large 413',async()=>{
 const asked=sent([staged(lead,'mine.png')],'Look');
 for(const [state,status] of [['unreachable',503],['refused',503],['tooLarge',413],['missing',404]]) assert.equal((await world([asked],{files:{attached:async()=>({state})}}).get(people.member,keyOf(asked,0))).status,status,state);
});

// #4567: a voice note is drawn from the row of the tool that recorded it, with the words its call carried, and its sound is
// read by a key that names that row alone.
const note=(text,names,{answer={success:true,voice_note:names},bridge=true}={})=>{
 const id=`v${row}`; const call=bridge?{name:'tool_call',arguments:JSON.stringify({name:'gtmworks_voice_note',arguments:{text}})}:{name:'gtmworks_voice_note',arguments:JSON.stringify({text})};
 return [{role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id,type:'function',function:call}],...at()},{role:'tool',tool_call_id:id,tool_name:'gtmworks_voice_note',content:JSON.stringify(answer),...at()}];
};
test('a voice note is drawn once with its reply, playable and with its words, and one that was not recorded is not',()=>{
 const failed=note('Never said',[],{answer:{success:false,error:'The voice did not answer.'}});
 const session=[person('by voice please'),...note('Good morning, Mona',['tts_1.mp3']),reply(`Here it is.\nMEDIA:/opt/data/profiles/${lead.profile}/cache/audio/tts_1.mp3`),
  person('and in English'),...failed,...note('Good morning',['tts_2.part01.mp3','tts_2.part02.mp3'],{bridge:false}),reply('Done.')];
 const {thread}=draw(session);
 const notes=message=>(message.files??[]).map(({name,media,said,key})=>[name,media,said,key]);
 assert.deepEqual(notes(thread[1]),[['tts_1.mp3','audio','Good morning, Mona',`v${draw([{...session[2],role:'user',content:'Message from Mona: x'}]).thread[0].id}-0`]]);
 assert.deepEqual(notes(thread[3]).map(each=>each.slice(0,3)),[['tts_2.part01.mp3','audio','Good morning'],['tts_2.part02.mp3','audio','']]);
 assert.ok(!JSON.stringify(thread).includes('/opt/data'));
});
test('its sound opens for whoever may read the chat, from the Agent\'s own audio folder, and for nobody else; no other name opens',async()=>{
 const own=note('Hello',['tts_1.mp3']); const outside=note('x',['../../auth.json','voice_a_person_sent.ogg','tts_/x.mp3']);
 const session=[person('by voice'),...own,...outside,reply('Here.')];
 const key=draw(session).thread[1].files[0].key;
 assert.equal(draw(session).thread[1].files.length,1);
 const {get,downloads}=world(session,{held:{[`${lead.profile}/tts_1.mp3`]:bytes('ID3')}});
 for(const who of [people.member,people.viewer]) { const sound=await get(who,key); assert.deepEqual([sound.status,sound.body,sound.headers['content-type'],sound.headers['content-disposition'].slice(0,6)],[200,'ID3','audio/mpeg','inline']); }
 downloads.length=0;
 const other=draw([{...outside[1],role:'user',content:'Message from Mona: x'}]).thread[0].id;
 for(const [who,asked] of [[people.outsider,key],[null,key],[people.hidden,key],[people.member,key.replace(/0$/,'1')],[people.member,`v${other}-0`],[people.member,`v${other}-1`],[people.member,'v1-0']]) assert.equal((await get(who,asked)).status,404);
 assert.deepEqual(downloads,[]);
});
test('an Agent\'s reaction is drawn on the Member\'s message it is kept on, one of the six alone',()=>{
 const marked=(message,emoji)=>({...message,display_metadata:{reactions:[{emoji,author:'agent'}]}});
 const {thread}=draw([marked(person('thanks'),'❤️'),marked(person('again'),'🎉'),person('and this')]);
 assert.deepEqual(thread.map(each=>each.reaction??null),[{mine:null,agent:'love'},null,null]);
});
