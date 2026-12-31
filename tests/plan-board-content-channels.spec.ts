import { test, expect, freshSeed, laneRowsAsync as rows, laneRunAsync as query } from './fresh-seed';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { APIRequestContext } from '@playwright/test';
import { answer, attach, boardWith, call, cardIn, clip, company, contentOf, people, pictureOf, signedIn, submitted, waitingOn, type Attachment, type Submission } from './content-lane';
import { dbContainerOf } from './lane.mjs';
import { laneHermes } from './lane-hermes';

// #5840: a Plan card's Content section, through the gate and in the database: each channel is written alone, before a
// submission and after it, one answer covers them all, a version keeps what it held, and a card submitted before the
// section was there reads as it did. plan-board-content-section.spec.ts opens the card itself.
const nour={id:'a5840000-0000-4000-8000-000000000001',name:'Nour',profile:'ag-a5840000000040008000000000000001'};
type Channel={id:string,name:string,platform?:string,text:string,attachments:string[]};
type Read={channels:Channel[],edited:boolean,submissions:(Submission&{changed:boolean})[],may:Record<string,boolean>,reviewer:{id:string}|null};
let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(nour.profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${nour.id}','${company}','${nour.name}',false,'${nour.profile}') on conflict (id) do nothing;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${people.manager}','${nour.id}') on conflict do nothing;`);
});
test.afterAll(async()=>{ await fake?.close(); });

/** One call of the member tools' route, as the plugin makes it from the Engine. */
async function tool(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const given=await request.fetch(`/api/plan-board/member/${path}`,{method,headers:{authorization:`Bearer ${fake.settings.key}`,'x-gtmworks-profile':nour.profile,...body?{'content-type':'application/json'}:{}},data:body?JSON.stringify(body):undefined});
 return {status:given.status(),body:await given.json()};
}
const readOf=async(request:APIRequestContext,card:string)=>await contentOf(request,card) as unknown as Read;
const add=(request:APIRequestContext,card:string,channel:unknown)=>call(request,'POST',`cards/${card}/content/channels`,channel);
const change=(request:APIRequestContext,card:string,had:Channel,to:unknown)=>call(request,'PATCH',`cards/${card}/content/channels/${had.id}`,{opened:{name:had.name,platform:had.platform??null,text:had.text,attachments:had.attachments},...to as object});
const words=(channels:{name:string,text:string}[])=>channels.map(one=>[one.name,one.text]);

test('through the gate, people and a member Agent write a card\'s channels before it is submitted, two at once lose nothing, and one written over is refused with what it says now (#5840)',async({browser,request})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com'), member=await signedIn(browser,'reviewer@example.com'), viewer=await signedIn(browser,'viewer@example.com');
 try {
  const {board,list}=await boardWith(admin.request,'Together');
  for(const one of [{agent:nour.id,role:'member'},{person:people.viewer,role:'observer'}]) expect((await call(admin.request,'POST',`boards/${board}/members`,one)).status).toBe(201);
  const card=await cardIn(admin.request,list,'Spring piece');
  expect((await call(admin.request,'PATCH',`cards/${card}`,{description:'The brief'})).status).toBe(200);
  // Two people add two channels at once, named as nothing the code knows, and an Agent a third.
  const both=await Promise.all([add(admin.request,card,{name:'Harbour radio',text:''}),add(member.request,card,{name:'Street notice',platform:'email',text:'Hello'})]);
  expect(both.map(one=>one.status)).toEqual([201,201]);
  expect((await tool(request,'POST',`cards/${card}/content/channels`,{name:'Pigeon post',text:'Coo'})).status).toBe(201);
  let now=await readOf(admin.request,card);
  expect(now.channels.map(one=>one.name).sort()).toEqual(['Harbour radio','Pigeon post','Street notice']);
  expect(now).toMatchObject({edited:true,submissions:[],may:{write:true,submit:true}});
  expect((await call(admin.request,'GET',`cards/${card}`)).body.description).toBe('The brief');
  expect(await waitingOn(member.request,board)).toEqual([]);

  // Two people change two channels at once, each having read both: nothing of either is lost.
  const of=(name:string)=>now.channels.find(one=>one.name===name)!;
  expect((await Promise.all([change(admin.request,card,of('Harbour radio'),{text:'On the air'}),change(member.request,card,of('Street notice'),{text:'Hello, neighbours'})])).map(one=>one.status)).toEqual([200,200]);
  const before=now;
  now=await readOf(admin.request,card);
  expect(Object.fromEntries(words(now.channels))).toEqual({'Harbour radio':'On the air','Street notice':'Hello, neighbours','Pigeon post':'Coo'});
  // Two on one channel: the later one is refused with the words it did not see, and nothing is written; saved over them, it is.
  const late=await change(member.request,card,before.channels.find(one=>one.name==='Harbour radio')!,{text:'Off the air'});
  expect(late).toMatchObject({status:409,body:{error:'contentChannelChanged',now:{text:'On the air'}}});
  expect(of('Harbour radio').text).toBe('On the air');
  const read=(await tool(request,'GET',`cards/${card}`)).body.content as Read;
  expect(words(read.channels)).toEqual(words(now.channels));
  const pigeon=read.channels.find(one=>one.name==='Pigeon post')!;
  expect((await tool(request,'PATCH',`cards/${card}/content/channels/${pigeon.id}`,{text:'Coo coo',opened:{...pigeon,text:'Not what it says'}})).body.error).toBe('contentChannelChanged');
  // A picture a person added is no word the Agent read: its change, and its taking the channel away, are refused too.
  const picture=await attach(admin.request,card,'added.png','image/png',await pictureOf(admin.page,40,40));
  expect((await change(admin.request,card,pigeon,{attachments:[picture.id]})).status).toBe(200);
  for(const blind of [{attachments:[]},{remove:true}]) expect((await tool(request,'PATCH',`cards/${card}/content/channels/${pigeon.id}`,{...blind,opened:pigeon})).body.error).toBe('contentChannelChanged');
  for(const opened of [{},{text:'Coo'}]) expect((await tool(request,'PATCH',`cards/${card}/content/channels/${pigeon.id}`,{text:'x',opened})).body.error).toBe('contentChannelInvalid');
  expect((await tool(request,'PATCH',`cards/${card}/content/channels/${pigeon.id}`,{text:'Coo coo',opened:{...pigeon,attachments:[picture.id]}})).status).toBe(200);

  // A name twice, an unknown platform, a file of another card, a change that names nothing it read: refused in words.
  expect((await add(admin.request,card,{name:'harbour RADIO',text:'x'})).body.error).toBe('contentChannelTwice');
  expect((await add(admin.request,card,{name:'New',platform:'pinterest'})).body.error).toBe('contentPlatformUnknown');
  const other=await cardIn(admin.request,list,'Other'), theirs=await attach(admin.request,other,'theirs.png','image/png',await pictureOf(admin.page,40,40));
  expect((await add(admin.request,card,{name:'New',attachments:[theirs.id]})).body.error).toBe('contentAttachmentMissing');
  expect((await call(admin.request,'PATCH',`cards/${card}/content/channels/${pigeon.id}`,{text:'x'})).body.error).toBe('contentChannelInvalid');
  // An Observer reads it and writes nothing.
  expect((await add(viewer.request,card,{name:'Mine',text:'x'})).status).toBe(403);
  expect((await readOf(viewer.request,card)).may.write).toBe(false);

  // Submitted by an Agent with a channel's words it never read: refused, naming the section's first such channel (either of the two added at once may stand first). With none, what the section says is submitted.
  now=await readOf(admin.request,card);
  const blind=await tool(request,'POST',`cards/${card}/content`,{channels:[{name:'Harbour radio',text:'My own'}],checkedBy:'Nour'});
  expect(blind).toMatchObject({status:409,body:{error:'contentUnsent',channel:now.channels[0].name}});
  // A page submits what it shows: a channel changed, added or removed since is said, and nothing is sent or brought back.
  for(const opened of [now.channels.map((one,at)=>at?one:{...one,text:'Older'}),now.channels.slice(1),[...now.channels,{name:'Removed since',text:'Mine',attachments:[]}]]) {
   const stale=await call(admin.request,'POST',`cards/${card}/content`,{opened,checkedBy:'Sami'});
   expect(stale).toMatchObject({status:409,body:{error:'contentUnsent'}});
  }
  expect((await readOf(admin.request,card)).submissions).toEqual([]);
  expect((await tool(request,'POST',`cards/${card}/content`,{checkedBy:'Nour'})).status).toBe(201);
  const sent=await readOf(admin.request,card);
  expect(words(sent.submissions[0].channels)).toEqual(words(now.channels));
  expect(sent).toMatchObject({edited:false});
  expect(sent.channels).toEqual(now.channels);
  // Written after it: what waited is changed content, and says to submit again; the version still holds what it held.
  expect((await change(admin.request,card,sent.channels[0],{remove:true})).status).toBe(200);
  const after=await readOf(admin.request,card);
  expect(after).toMatchObject({edited:true,submissions:[{state:'changed'}]});
  expect([after.channels.length,after.submissions[0].channels.length]).toEqual([2,3]);
  expect(await waitingOn(member.request,board)).toEqual([]);
  // Taken away by someone while another wrote it: said, and nothing is written.
  expect((await change(member.request,card,sent.channels[0],{text:'x'})).body.error).toBe('contentChannelGone');
 } finally { for(const one of [admin,member,viewer]) await one.context.close(); }
});

test('through the gate, one answer covers every channel of a piece, a rule on it runs once, and it stands only for the channels it was given for (#5840)',async({browser})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,list}=await boardWith(admin.request,'One answer');
  const done=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Out of the door'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/rules`,{name:'Move it',trigger:{kind:'card',event:'contentAccepted',list:null},actions:[{do:'move',list:done,at:'top'}]})).status).toBe(201);
  const card=await cardIn(admin.request,list,'Piece');
  for(const name of ['Harbour radio','Pigeon post','Street notice']) expect((await add(admin.request,card,{name,text:`For ${name}`})).status).toBe(201);
  const made=await call(admin.request,'POST',`cards/${card}/content`,{checkedBy:'Sami'});
  expect(made.status).toBe(201);
  // The reviewer has one piece of three channels, and answers it in one press.
  const [waits,...rest]=await waitingOn(reviewer.request,board);
  expect([rest.length,waits.channels.map(one=>one.name)]).toEqual([0,['Harbour radio','Pigeon post','Street notice']]);
  expect((await answer(reviewer.request,waits.id,'accepted')).status).toBe(200);
  expect(await waitingOn(reviewer.request,board)).toEqual([]);
  await expect.poll(async()=>(await call(admin.request,'GET',`cards/${card}`)).body.list.id,{timeout:20000}).toBe(done);
  const log=(await call(admin.request,'GET',`boards/${board}/rules/log`)).body as {card:string,outcome:string}[];
  expect(log.map(run=>[run.card,run.outcome])).toEqual([[card,'done']]);
  const read=await readOf(admin.request,card);
  expect(read.submissions.map(one=>[one.state,one.answer?.answer,one.channels.length])).toEqual([['accepted','accepted',3]]);
  // One channel written since: the answer is still the version's, and the card says it is not what it holds now.
  expect((await change(admin.request,card,read.channels[1],{text:'Newer'})).status).toBe(200);
  expect((await readOf(admin.request,card)).submissions[0]).toMatchObject({state:'accepted',changed:true,channels:[{},{text:'For Pigeon post'},{}]});
 } finally { for(const one of [admin,reviewer]) await one.context.close(); }
});

test('through the gate, a file of two versions is one file, taking it out of the present content leaves the older version whole, and a copy of the card has its channels with files of its own (#5840)',async({browser})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const {list}=await boardWith(admin.request,'Files'), card=await cardIn(admin.request,list,'Piece');
  const shared=await attach(admin.request,card,'shared.png','image/png',await pictureOf(admin.page,60,60)), video=await attach(admin.request,card,'clip.mp4','video/mp4',clip), loose=await attach(admin.request,card,'brief.png','image/png',await pictureOf(admin.page,50,50));
  await submitted(admin.request,card,[{name:'Harbour radio',text:'One',attachments:[shared.id,video.id]}]);
  await submitted(admin.request,card,[{name:'Harbour radio',text:'Two',attachments:[shared.id]}]);
  const files=()=>rows<{id:string,file:string}>(`select id,file from plan_board.attachments where card_id='${card}' order by id`), kept=await files();
  expect(kept.map(one=>one.id).sort()).toEqual([shared.id,video.id,loose.id].sort());
  // The board's row of the card says which files its content holds: the versions' and the section's, not the brief's.
  const inContent=async()=>((await call(admin.request,'GET',`cards/${card}`)).body.contentFiles as string[]).sort();
  expect(await inContent()).toEqual([shared.id,video.id].sort());
  let now=await readOf(admin.request,card);
  expect((await change(admin.request,card,now.channels[0],{attachments:[]})).status).toBe(200);
  now=await readOf(admin.request,card);
  expect(now.channels[0].attachments).toEqual([]);
  expect(now.submissions.map(one=>one.channels[0].attachments)).toEqual([[shared.id],[shared.id,video.id]]);
  expect(await files()).toEqual(kept);
  expect(await inContent()).toEqual([shared.id,video.id].sort());
  const at=(await call(admin.request,'GET',`cards/${card}`)).body.attachments as Attachment[];
  expect(at.map(one=>one.id).sort()).toEqual([shared.id,video.id,loose.id].sort());

  // Its copy: the channels as they are now, with the copy's own files, and no version, for nobody was sent it.
  expect((await change(admin.request,card,now.channels[0],{attachments:[video.id]})).status).toBe(200);
  const copy=(await call(admin.request,'POST',`cards/${card}/copy`,{list,position:1,name:'Copy',keep:['attachments']})).body.id as string;
  const copied=await readOf(admin.request,copy), [own]=(await call(admin.request,'GET',`cards/${copy}`)).body.attachments.filter((one:Attachment)=>one.name==='clip.mp4') as Attachment[];
  expect(copied).toMatchObject({submissions:[],channels:[{name:'Harbour radio',text:'Two',attachments:[own.id]}]});
  expect(own.id).not.toBe(video.id);
  // A file deleted from the card leaves the present channel by itself; the version goes on naming what it held.
  expect((await call(admin.request,'DELETE',`attachments/${video.id}`)).status).toBe(200);
  now=await readOf(admin.request,card);
  expect([now.channels[0].attachments,now.submissions[1].channels[0].attachments]).toEqual([[],[shared.id,video.id]]);
 } finally { await admin.context.close(); }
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
test('the migration gives a card submitted before it the channels of its newest version, and moves no card and changes no submission or answer (#5840)',async({browser})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,list}=await boardWith(admin.request,'Before'), card=await cardIn(admin.request,list,'Old piece'), plain=await cardIn(admin.request,list,'Never submitted');
  const picture=await pictureOf(admin.page,40,40), kept=await attach(admin.request,card,'kept.png','image/png',picture), gone=await attach(admin.request,card,'gone.png','image/png',picture);
  const first=await submitted(admin.request,card,[{name:'Harbour radio',text:'First',attachments:[kept.id]}]);
  expect((await answer(reviewer.request,first,'changes',{note:'Shorter'})).status).toBe(200);
  await submitted(admin.request,card,[{name:'Street notice',platform:'email',text:'Second notice',attachments:[gone.id,kept.id]},{name:'Harbour radio',text:'Second'}]);
  expect((await call(admin.request,'DELETE',`attachments/${gone.id}`)).status).toBe(200);
  // The rows as the version before left them (its table and triggers are taken away) meet the migration, which the test takes back.
  const every=`select coalesce(json_agg(row_to_json(x) order by x.id),'[]') from`, state=(name:string)=>`select '${name}',(${every} plan_board.content_submissions x),(select json_agg(json_build_array(c.id,c.list_id,c.position,c.archived_at,c.description) order by c.id) from plan_board.cards c where c.board_id='${board}');`;
  const kinds=(await rows<{def:string}>(`select pg_get_constraintdef(oid) as def from pg_constraint where conname='activity_kind_check'`))[0].def.replace(/,?\s*'card\.content_written'::text/,'');
  const out=await psql(`begin;
   drop trigger content_section_submits on plan_board.content_submissions; drop trigger content_section_file_goes on plan_board.attachments; drop trigger content_section_file_moves on plan_board.attachments;
   drop function plan_board.content_section_submitted(); drop function plan_board.content_section_file_gone(); drop table plan_board.content_channels;
   delete from plan_board.activity where kind='card.content_written';
   alter table plan_board.activity drop constraint activity_kind_check; alter table plan_board.activity add constraint activity_kind_check ${kinds};
   ${state('before')}
   set local role plan_board;
   ${readFileSync('addons/plan-board/migrations/0051_content_channels.sql','utf8')}
   reset role;
   ${state('after')}
   select 'forced',bool_and(relforcerowsecurity) from pg_class where oid in ('plan_board.content_submissions'::regclass,'plan_board.attachments'::regclass,'plan_board.content_channels'::regclass);
   select 'section',json_agg(json_build_array(name,platform,text,attachments,position) order by position) from plan_board.content_channels where card_id='${card}';
   select 'plain',count(*) from plan_board.content_channels where card_id='${plain}';
   rollback;`);
  const said=Object.fromEntries(out.split('\n').map(line=>[line.slice(0,line.indexOf('|')),line.slice(line.indexOf('|')+1)]));
  expect(said.after).toBe(said.before);
  expect(said.before).toContain('Shorter');
  expect(said.forced).toBe('t');
  expect(said.plain).toBe('0');
  expect(JSON.parse(said.section)).toEqual([['Street notice','email','Second notice',[kept.id],1],['Harbour radio',null,'Second',[],2]]);
  // What is read of them is what was read: each version with its answer.
  expect((await readOf(admin.request,card)).submissions.map(one=>[one.version,one.answer?.note??null,words(one.channels)])).toEqual([[2,null,[['Street notice','Second notice'],['Harbour radio','Second']]],[1,'Shorter',[['Harbour radio','First']]]]);
 } finally { for(const one of [admin,reviewer]) await one.context.close(); }
});
