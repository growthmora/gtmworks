import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServingWithTaskWindow as engineServing } from './engine-records.mjs';
import { addCardFile, previewCardFile, readCardFile, removeCardFile, cardFileLimit } from '../lib/company-card-files.mjs';
import { agentFileAt, readCompanyCard } from '../lib/company-card.mjs';

// Spec #831 (#843): a person adds a file to a Card, and every Member who sees the Card reads it back; a file the Agent
// named by a MEDIA line is read from its own work folder in the work sandbox, and says it cannot be read now when the
// sandbox is stopped. Both through gtmworks, by the file's key on the Card, never a path or an Engine address.
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const [lead,ads,seo]=['3b000000-0000-0000-0000-000000000001','3b000000-0000-0000-0000-000000000011','3b000000-0000-0000-0000-000000000021'];
const profileOf=id=>`ag-${id.replaceAll('-','')}`;
const agents=[{agent:lead,name:'Lead',profile:companyProfile,main:true},{agent:ads,name:'Ads',profile:profileOf(ads),main:false}];
const omar='20000000-0000-0000-0000-000000000001', mona='20000000-0000-0000-0000-000000000002';
// `role` is the reader's Role and `rows` the Cards gtmworks keeps a row beside, which show a Card with no Agent (#912).
const reader=({role='owner',rows=[]}={})=>({rpc:async name=>{
 if(name==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile,profileOf(ads),profileOf(seo)]}],error:null};
 if(name==='company_app_agents') return {data:agents,error:null};
 return {data:null,error:{message:`unexpected ${name}`}};
},from:table=>{
 const listed=table==='kanban_cards'?{data:rows.map(task_id=>({task_id})),error:null}:{data:null,error:{message:table}};
 const read={select:()=>read,eq:()=>read,is:()=>read,then:(done,failed)=>Promise.resolve(listed).then(done,failed),
  maybeSingle:async()=>table==='kanban_cards'?{data:null,error:null}:table==='people'?{data:{name:'Omar Hale'},error:null}:table==='members'?{data:{role},error:null}:{data:null,error:{message:table}}};
 return read;
}});
const text=bytes=>new TextDecoder().decode(bytes);

test('a person\'s file is added to the Card on the Engine under their name, and read back by its key', async () => {
 const fake=await engineServing(company);
 try {
  const id=fake.settings.kanban.task({title:'Course reel',status:'ready',assignee:profileOf(ads)}).id;
  const body=new TextEncoder().encode('the brief');
  assert.deepEqual(await addCardFile(reader(),{company,card:id,person:omar,file:{name:'brief.txt',type:'text/plain',body}}),{state:'attached'});
  const [kept]=fake.settings.kanban.attachments;
  assert.equal(kept.filename,'brief.txt');
  assert.equal(kept.uploaded_by,'Omar Hale');
  assert.equal(text(kept.body),'the brief');
  const card=(await readCompanyCard(reader(),{company,card:id})).card;
  const listed=card.files.find(file=>file.name==='brief.txt');
  assert.deepEqual(listed.by,{person:'Omar Hale'});
  const read=await readCardFile(reader(),{company,card:id,file:listed.key});
  assert.equal(read.state,'found');
  assert.equal(read.name,'brief.txt');
  assert.equal(read.type,'application/octet-stream','anything but a raster image downloads');
  assert.equal(text(read.body),'the brief');
  // A picture is served as one, so it is drawn as a thumbnail.
  assert.deepEqual(await addCardFile(reader(),{company,card:id,person:omar,file:{name:'still.png',type:'image/png',body}}),{state:'attached'});
  assert.equal((await readCardFile(reader(),{company,card:id,file:'a2'})).type,'image/png');
 } finally { await fake.close(); }
});

test('a Card with no Agent the board would not show the reader has no file for them to add or read; an Administrator has both (#912)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const bare=kanban.task({title:'Held by a restore',status:'scheduled'}).id;
  kanban.attach(bare,{filename:'brief.txt',body:'the brief'});
  const kept=kanban.task({title:'Given to Mona',status:'todo'}).id;
  kanban.attach(kept,{filename:'notes.txt',body:'the notes'});
  const member=reader({role:'contributor',rows:[kept]});
  const body=new TextEncoder().encode('more');
  assert.deepEqual(await readCardFile(member,{company,card:bare,me:mona,file:'a1'}),{state:'missing'});
  assert.deepEqual(await addCardFile(member,{company,card:bare,person:mona,file:{name:'more.txt',type:'text/plain',body}}),{state:'missing'});
  assert.equal(kanban.attachments.length,2,'nothing was added');
  assert.equal(text((await readCardFile(member,{company,card:kept,me:mona,file:'a2'})).body),'the notes');
  assert.equal(text((await readCardFile(reader(),{company,card:bare,me:omar,file:'a1'})).body),'the brief');
  assert.deepEqual(await addCardFile(reader(),{company,card:bare,person:omar,file:{name:'more.txt',type:'text/plain',body}}),{state:'attached'});
 } finally { await fake.close(); }
});

test('a file past the Engine\'s cap is refused before anything is sent, and no key reads what the Card does not hold', async () => {
 const fake=await engineServing(company);
 try {
  const id=fake.settings.kanban.task({title:'Course reel',status:'ready',assignee:profileOf(ads)}).id;
  const other=fake.settings.kanban.task({title:'Seo keywords',status:'ready',assignee:profileOf(seo)}).id;
  fake.settings.kanban.attach(other,{filename:'keywords.csv',body:'a,b'});
  const before=fake.settings.managementRequests.length;
  assert.equal(cardFileLimit,25*1024*1024);
  assert.deepEqual(await addCardFile(reader(),{company,card:id,person:omar,file:{name:'film.mov',type:'video/quicktime',body:new Uint8Array(cardFileLimit+1)}}),{state:'tooLarge'});
  assert.equal(fake.settings.managementRequests.length,before,'nothing reached the Engine');
  assert.equal(fake.settings.kanban.attachments.length,1);
  // Another Card's file by its id, a Card of an Agent hidden from the reader, and a key of no shape are all missing.
  assert.deepEqual(await readCardFile(reader(),{company,card:id,file:'a1'}),{state:'missing'});
  assert.deepEqual(await readCardFile(reader(),{company,card:other,file:'a1'}),{state:'missing'});
  assert.deepEqual(await readCardFile(reader(),{company,card:id,file:'a1/../2'}),{state:'missing'});
  assert.ok(!fake.settings.managementRequests.some(request=>String(request.path).startsWith('/api/plugins/kanban/attachments/')));
  assert.deepEqual(await addCardFile(reader(),{company,card:other,person:omar,file:{name:'x.txt',type:'text/plain',body:new Uint8Array(1)}}),{state:'missing'});
 } finally { await fake.close(); }
});

test('a file the Agent named is read from its own work folder in the sandbox, and cannot be read now while it is stopped', async () => {
 const fake=await engineServing(company);
 try {
  const ad=profileOf(ads);
  fake.settings.profiles.set(ad,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.files.set(`/opt/data/work/${ad}`,[{name:'reel',isFolder:true}]);
  fake.settings.files.set(`/opt/data/work/${ad}/reel`,[{name:'final.mp4',size:9}]);
  fake.settings.fileBytes.set(`/opt/data/work/${ad}/reel/final.mp4`,{body:'the reel!',type:'video/mp4'});
  const id=fake.settings.kanban.task({title:'Course reel',status:'done',assignee:ad}).id;
  fake.settings.kanban.run(id,{profile:ad,status:'done',outcome:'completed',ended_at:3,summary:`Cut.\nMEDIA:/work/${ad}/reel/final.mp4\nMEDIA:/opt/data/auth.json`});
  const read=await readCardFile(reader(),{company,card:id,file:'s0'});
  assert.equal(read.state,'found');
  assert.equal(read.name,'final.mp4');
  assert.equal(text(read.body),'the reel!');
  assert.ok(fake.settings.managementRequests.some(request=>String(request.path).startsWith('/api/fs/download?')&&String(request.path).includes(encodeURIComponent(`/work/${ad}/reel/final.mp4`))),'read in the sandbox');
  // A tag outside the Agent's own folder is never asked for.
  assert.deepEqual(await readCardFile(reader(),{company,card:id,file:'s1'}),{state:'missing'});
  assert.ok(!fake.settings.managementRequests.some(request=>String(request.path).includes('auth.json')));
  fake.settings.sandboxDown=true;
  assert.deepEqual(await readCardFile(reader(),{company,card:id,file:'s0'}),{state:'notNow'});
 } finally { await fake.close(); }
});

test('a bare path in the Agent\'s own work folder, in a Card\'s note or comment, is its file as a tag is, and shows no path (#1319)', async () => {
 const fake=await engineServing(company);
 try {
  const ad=profileOf(ads);
  fake.settings.profiles.set(ad,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.files.set(`/opt/data/work/${ad}`,[{name:'Łódź content plan.docx',size:4}]);
  fake.settings.fileBytes.set(`/opt/data/work/${ad}/Łódź content plan.docx`,{body:'plan',type:'application/octet-stream'});
  const id=fake.settings.kanban.task({title:'Content plan',status:'done',assignee:ad}).id;
  fake.settings.kanban.run(id,{profile:ad,status:'done',outcome:'completed',ended_at:3,
   summary:`The plan is ready.\nPath: /work/${ad}/Łódź content plan.docx\nMEDIA:/work/${ad}/Łódź content plan.docx\nThe key is in /opt/data/auth.json`});
  fake.settings.kanban.comment(id,ad,`Also:\n/work/${ad}/gone.pdf`);
  const {card}=await readCompanyCard(reader(),{company,card:id});
  // Named once though written bare and by a tag; the comment's missing file is listed, and read as missing.
  assert.deepEqual(card?.files.map(file=>[file.key,file.name,file.state]),[['s0','Łódź content plan.docx','ready'],[`c${card?.comments[0]?.id}-0`,'gone.pdf','ready']]);
  assert.equal(card?.summary,'The plan is ready.\nPath: Łódź content plan.docx\nThe key is in /opt/data/auth.json');
  assert.equal(card?.comments[0]?.body,'Also:');
  const read=await readCardFile(reader(),{company,card:id,file:'s0'});
  assert.equal(read.state,'found');
  assert.equal(text(read.body),'plan');
  assert.deepEqual(await readCardFile(reader(),{company,card:id,file:`c${card?.comments[0]?.id}-0`}),{state:'missing'});
 } finally { await fake.close(); }
});

test('a bare path an earlier Run wrote in its Agent\'s own work folder is listed as its tag would be, and its words name the file (#1319, #1435)', async () => {
 const fake=await engineServing(company);
 try {
  const ad=profileOf(ads);
  fake.settings.profiles.set(ad,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.files.set(`/opt/data/work/${ad}`,[{name:'draft.pdf',size:9}]);
  fake.settings.fileBytes.set(`/opt/data/work/${ad}/draft.pdf`,{body:'the draft',type:'application/pdf'});
  const id=fake.settings.kanban.task({title:'Course brochure',status:'done',assignee:ad}).id;
  const first=fake.settings.kanban.run(id,{profile:ad,status:'done',outcome:'review_requested',ended_at:3,
   summary:`The draft is here: /work/${ad}/draft.pdf\n/work/${ad}/draft.pdf\nThe key is in /opt/data/auth.json`});
  fake.settings.kanban.run(id,{profile:ad,status:'done',outcome:'completed',ended_at:5,summary:'Done.'});
  const card=(await readCompanyCard(reader(),{company,card:id})).card;
  assert.deepEqual(card.files.map(file=>[file.key,file.name,file.from,file.state]),[[`r${first.id}-0`,'draft.pdf','run','ready']]);
  // Each place the path was keeps the file's name; a path outside the work folder stays as written.
  assert.equal(card.runs[0].summary,'The draft is here: draft.pdf\ndraft.pdf\nThe key is in /opt/data/auth.json');
  assert.ok(!JSON.stringify(card).includes('/work/'),'no work path reaches the browser');
  const read=await readCardFile(reader(),{company,card:id,file:`r${first.id}-0`});
  assert.equal(read.state,'found');
  assert.equal(text(read.body),'the draft');
 } finally { await fake.close(); }
});

test('a video the Engine generated for the Agent is read from its own generated videos folder, and another Agent\'s is not', async () => {
 const fake=await engineServing(company);
 try {
  const ad=profileOf(ads);
  fake.settings.profiles.set(ad,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  // #1141: video_generate saves its result under the profile's own cache/generated/videos on the Engine's disk.
  const videos=`/opt/data/profiles/${ad}/cache/generated/videos`;
  fake.settings.videos.set(ad,[{name:'openrouter_1.mp4',size:7}]);
  fake.settings.fileBytes.set(`${videos}/openrouter_1.mp4`,{body:'a video',type:'video/mp4'});
  const id=fake.settings.kanban.task({title:'Course teaser',status:'done',assignee:ad}).id;
  fake.settings.kanban.run(id,{profile:ad,status:'done',outcome:'completed',ended_at:3,
   summary:`Made it.\nMEDIA:${videos}/openrouter_1.mp4\nMEDIA:/opt/data/profiles/${profileOf(seo)}/cache/generated/videos/openrouter_1.mp4`});
  const card=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(card.card?.files.map(file=>[file.key,file.name,file.state]),[['s0','openrouter_1.mp4','ready'],['s1','openrouter_1.mp4','unservable']]);
  const read=await readCardFile(reader(),{company,card:id,file:'s0'});
  assert.equal(read.state,'found');
  assert.equal(read.name,'openrouter_1.mp4');
  assert.equal(text(read.body),'a video');
  // It is read on the Engine's own disk, never in the sandbox, and the other Agent's folder is never asked about.
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/files/download?path=${encodeURIComponent(`${videos}/openrouter_1.mp4`)}`));
  assert.ok(!fake.settings.managementRequests.some(request=>String(request.path).startsWith('/api/fs/download')));
  assert.deepEqual(await readCardFile(reader(),{company,card:id,file:'s1'}),{state:'missing'});
  assert.ok(!fake.settings.managementRequests.some(request=>String(request.path).includes(profileOf(seo))));
  // #1421: with the work sandbox stopped it is still ready and still read, and a Card naming no work-folder file never
  // asks the sandbox.
  fake.settings.sandboxDown=true;
  fake.settings.managementRequests.length=0;
  const stopped=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(stopped.card?.files.map(file=>file.state),['ready','unservable']);
  assert.ok(!fake.settings.managementRequests.some(request=>String(request.path).startsWith('/api/fs/')),'the sandbox is not asked');
  assert.equal((await readCardFile(reader(),{company,card:id,file:'s0'})).state,'found');
  // A file of its work folder beside it waits on the sandbox; the generated one does not.
  fake.settings.kanban.comment(id,ad,`The cut too:\nMEDIA:/work/${ad}/reel/cut.mp4`);
  const both=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(both.card?.files.map(file=>[file.name,file.state]),[['openrouter_1.mp4','ready'],['openrouter_1.mp4','unservable'],['cut.mp4','notNow']]);
 } finally { await fake.close(); }
});

test('a file an earlier Run named is listed once on the Card and opens, and that Run\'s words name it with no path (#1435)', async () => {
 const fake=await engineServing(company);
 try {
  const ad=profileOf(ads);
  fake.settings.profiles.set(ad,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.files.set(`/opt/data/work/${ad}`,[{name:'draft.pdf',size:9},{name:'final.pdf',size:9}]);
  fake.settings.fileBytes.set(`/opt/data/work/${ad}/draft.pdf`,{body:'the draft',type:'application/pdf'});
  fake.settings.fileBytes.set(`/opt/data/work/${ad}/final.pdf`,{body:'the final',type:'application/pdf'});
  const id=fake.settings.kanban.task({title:'Course brochure',status:'done',assignee:ad}).id;
  const first=fake.settings.kanban.run(id,{profile:ad,status:'done',outcome:'review_requested',ended_at:3,
   summary:`A first draft, see MEDIA:/work/${ad}/draft.pdf.\nMEDIA:/work/${ad}/final.pdf\nMEDIA:/opt/data/auth.json`});
  fake.settings.kanban.run(id,{profile:ad,status:'done',outcome:'completed',ended_at:5,summary:`Done.\nMEDIA:/work/${ad}/final.pdf`});
  const card=(await readCompanyCard(reader(),{company,card:id})).card;
  // The latest summary's file once, then the earlier Run's that it did not name: one outside the Agent's folders by name only.
  assert.deepEqual(card.files.map(file=>[file.key,file.name,file.from,file.state]),
   [['s0','final.pdf','summary','ready'],[`r${first.id}-0`,'draft.pdf','run','ready'],[`r${first.id}-2`,'auth.json','run','unservable']]);
  assert.equal(card.files[1].run,first.id);
  assert.deepEqual(card.files[1].by,{agent:{id:ads,name:'Ads'}});
  // The Runs tab: the earlier Run's text names each file where its tag was, inline too, and no path.
  assert.equal(card.runs[0].summary,'A first draft, see draft.pdf.\nfinal.pdf\nauth.json');
  assert.equal(card.runs[1].summary,'Done.\nfinal.pdf');
  assert.ok(!JSON.stringify(card).includes('/work/')&&!JSON.stringify(card).includes('/opt/data'),'no path reaches the browser');
  const read=await readCardFile(reader(),{company,card:id,file:`r${first.id}-0`});
  assert.equal(read.state,'found');
  assert.equal(read.name,'draft.pdf');
  assert.equal(text(read.body),'the draft');
  assert.deepEqual(await readCardFile(reader(),{company,card:id,file:`r${first.id}-2`}),{state:'missing'});
  assert.ok(!fake.settings.managementRequests.some(request=>String(request.path).includes('auth.json')));
  // A person of another Company has no Engine here, so no key opens the file for them.
  const outsider={...reader(),rpc:async()=>({data:[],error:null})};
  assert.deepEqual(await readCardFile(outsider,{company,card:id,file:`r${first.id}-0`}),{state:'noEngine'});
 } finally { await fake.close(); }
});

// #2158: a person removes one of their own files from a Task; an Agent's file named in a summary is no file the Engine
// holds, and a key of another Task's file is missing, as the Card's own list is what the window offers.
test('a person removes their own file from the Task on the Engine; an Agent\'s named file stays', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Course reel',status:'ready',assignee:profileOf(ads)}).id;
  kanban.attach(id,{filename:'brief.txt',body:'the brief'});
  assert.deepEqual(await removeCardFile(reader(),{company,card:id,person:omar,file:'a1'}),{state:'removed'});
  assert.equal(kanban.attachments.length,0);
  assert.deepEqual(kanban.comments.filter(comment=>comment.task_id===id).map(comment=>[comment.author,comment.body]),[
   ['Omar Hale','File removed: brief.txt by Omar Hale']]);
  assert.ok(!(await readCompanyCard(reader(),{company,card:id})).card.files.some(file=>file.name==='brief.txt'));
  // A named Agent file is listed but is not a person's attachment to remove.
  const named=kanban.task({title:'Course post',status:'done',assignee:profileOf(ads)}).id;
  kanban.run(named,{profile:profileOf(ads),status:'done',outcome:'completed',summary:'Done.\nMEDIA:/work/x/final.mp4'});
  assert.deepEqual(await removeCardFile(reader(),{company,card:named,person:omar,file:'s0'}),{state:'invalid'});
  // A key of another Card's file, or a Card hidden from the reader, removes nothing.
  kanban.attach(id,{filename:'notes.txt',body:'more'});
  const other=kanban.task({title:'Another reel',status:'todo'}).id;
  assert.deepEqual(await removeCardFile(reader(),{company,card:other,person:omar,file:'a2'}),{state:'missing'});
  const hidden=kanban.task({title:'Seo keywords',status:'todo',assignee:profileOf(seo)}).id;
  kanban.attach(hidden,{filename:'secret.txt',body:'secret'});
  assert.deepEqual(await removeCardFile(reader(),{company,card:hidden,person:omar,file:'a3'}),{state:'missing'});
  assert.equal(kanban.attachments.length,2);
 } finally { await fake.close(); }
});

// #2984: a file a worker hands in with kanban_complete(artifacts=[…]) from the work sandbox. The Engine copies an artifact
// into the Task's attachments only from the Task's scratch folder, so a `/work` path stays a string on the `completed`
// event. The Card lists each one in the Company's work folder and reads it where it lies, through the guarded work-folder
// read the Agents' other files use; nothing is copied. A path outside the work folder, or in another Agent's own folder, is
// named and cannot be read, as a reply's is; one the Engine already made an attachment is listed once, as that attachment.
test('a file a worker hands in from the work sandbox reaches its Card and is read where it lies; one outside the work folder is refused', async () => {
 const fake=await engineServing(company);
 try {
  const ad=profileOf(ads); const kanban=fake.settings.kanban;
  fake.settings.profiles.set(ad,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  const id=kanban.task({title:'Landing page headlines',status:'done',assignee:ad}).id;
  fake.settings.files.set('/opt/data/work',[{name:id,isFolder:true},{name:ad,isFolder:true}]);
  fake.settings.fileBytes.set(`/opt/data/work/${id}/landing-headlines-ar.txt`,{body:'Łódź: save two hours a week',type:'text/plain'});
  fake.settings.files.set(`/opt/data/work/${id}`,[{name:'landing-headlines-ar.txt',size:23},{name:'cta.txt',size:8}]);
  fake.settings.fileBytes.set(`/opt/data/work/${id}/cta.txt`,{body:'Łódź: sign up now',type:'text/plain'});
  fake.settings.files.set(`/opt/data/work/${profileOf(seo)}`,[{name:'secret.txt',size:6}]);
  // Another Task's own folder in the same work folder, which its own Card's readers may see and this one's may not.
  const other=kanban.task({title:'Pricing page',status:'done',assignee:ad}).id;
  fake.settings.files.set(`/opt/data/work/${other}`,[{name:'pricing.txt',size:6}]);
  fake.settings.fileBytes.set(`/opt/data/work/${other}/pricing.txt`,{body:'pricey',type:'text/plain'});
  kanban.attach(id,{filename:'brief.txt',body:'the brief'});
  const run=kanban.run(id,{profile:ad,status:'done',outcome:'completed',ended_at:3,summary:'Three headlines, attached as a text file.'});
  kanban.event(id,'completed',{summary:'Three headlines, attached as a text file.',artifacts:[`/work/${id}/landing-headlines-ar.txt`,'/opt/data/auth.json',
   `/work/${profileOf(seo)}/secret.txt`,`/opt/data/kanban/attachments/${id}/brief.txt`,`/opt/data/work/${id}/cta.txt`,`/work/${other}/pricing.txt`]},run.id);
  const done=kanban.events.at(-1);
  const {card}=await readCompanyCard(reader(),{company,card:id});
  const handed=`h${done.id}`;
  assert.deepEqual(card.files.map(file=>[file.key,file.name,file.from,file.state]),[['a1','brief.txt','person','ready'],
   [`${handed}-0`,'landing-headlines-ar.txt','run','ready'],[`${handed}-1`,'auth.json','run','unservable'],[`${handed}-2`,'secret.txt','run','unservable'],
   [`${handed}-4`,'cta.txt','run','ready'],[`${handed}-5`,'pricing.txt','run','unservable']]);
  assert.deepEqual(card.files[1].by,{agent:{id:ads,name:'Ads'}});
  assert.ok(!JSON.stringify(card).includes('/work/'),'no path is sent');
  const read=await readCardFile(reader(),{company,card:id,file:`${handed}-0`});
  assert.equal(read.state,'found');
  assert.equal(read.name,'landing-headlines-ar.txt');
  assert.equal(text(read.body),'Łódź: save two hours a week');
  assert.ok(fake.settings.managementRequests.some(request=>String(request.path).startsWith('/api/fs/download?')&&String(request.path).includes(encodeURIComponent(`/work/${id}/landing-headlines-ar.txt`))),'read in the sandbox');
  // The Engine's own name for the work folder is the same file, read in the sandbox.
  assert.equal(text((await readCardFile(reader(),{company,card:id,file:`${handed}-4`})).body),'Łódź: sign up now');
  // Outside the work folder, in another Agent's own folder, or in another Task's: never asked for.
  for(const n of [1,2,5]) assert.deepEqual(await readCardFile(reader(),{company,card:id,file:`${handed}-${n}`}),{state:'missing'});
  assert.ok(!fake.settings.managementRequests.some(request=>/auth\.json|secret\.txt|pricing\.txt/.test(decodeURIComponent(String(request.path)))));
  // Nothing is copied: the Engine holds no new attachment, and gtmworks wrote nothing.
  assert.equal(kanban.attachments.length,1);
  fake.settings.sandboxDown=true;
  assert.equal((await readCompanyCard(reader(),{company,card:id})).card.files[1].state,'notNow');
  assert.deepEqual(await readCardFile(reader(),{company,card:id,file:`${handed}-0`}),{state:'notNow'});
 } finally { await fake.close(); }
});

// #2984 (wish #3097): a Card's file the Library previews (text, Markdown as text, CSV, Excel) opens in the same read-only
// preview, read through the Card's own file reader; anything else stays a download.
test('a Card\'s text, Markdown and CSV files are read for the Library\'s preview, and any other file is not drawn', async () => {
 const fake=await engineServing(company);
 try {
  const id=fake.settings.kanban.task({title:'Landing page',status:'ready',assignee:profileOf(ads)}).id;
  const add=(name,body)=>addCardFile(reader(),{company,card:id,person:omar,file:{name,type:'application/octet-stream',body:new TextEncoder().encode(body)}});
  await add('headlines.txt','Łódź headlines\nTwo');
  await add('notes.md','# Plan\n- one');
  await add('leads.csv','name,city\nMona,Cairo\n');
  await add('brief.pdf','%PDF-1.4');
  const preview=file=>previewCardFile(reader(),{company,card:id,me:omar,file});
  const size=words=>new TextEncoder().encode(words).byteLength;
  const type='application/octet-stream';
  assert.deepEqual(await preview('a1'),{state:'found',preview:{name:'headlines.txt',kind:'text',type,byteSize:size('Łódź headlines\nTwo'),truncated:false,text:'Łódź headlines\nTwo'}});
  assert.deepEqual((await preview('a2')).preview,{name:'notes.md',kind:'text',type,byteSize:size('# Plan\n- one'),truncated:false,text:'# Plan\n- one'});
  assert.deepEqual((await preview('a3')).preview,{name:'leads.csv',kind:'table',type,byteSize:size('name,city\nMona,Cairo\n'),truncated:false,text:'name,city\nMona,Cairo\n'});
  assert.deepEqual((await preview('a4')).preview,{name:'brief.pdf',kind:'none',type,byteSize:8,truncated:false,text:null});
  assert.deepEqual(await preview('a9'),{state:'missing',preview:null});
 } finally { await fake.close(); }
});

// A path the Run's own words named (`MEDIA:`) and also handed in keeps its one entry, its key and its words, and is read
// where it lies like any handed-in file (CodeRabbit on #3108).
test('a file a Run both named and handed in is listed once, under its first key, and opens', async () => {
 const fake=await engineServing(company);
 try {
  const ad=profileOf(ads); const kanban=fake.settings.kanban;
  fake.settings.profiles.set(ad,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  const id=kanban.task({title:'Landing page plan',status:'done',assignee:ad}).id;
  fake.settings.files.set('/opt/data/work',[{name:id,isFolder:true}]);
  fake.settings.files.set(`/opt/data/work/${id}`,[{name:'plan.txt',size:4}]);
  fake.settings.fileBytes.set(`/opt/data/work/${id}/plan.txt`,{body:'plan',type:'text/plain'});
  const run=kanban.run(id,{profile:ad,status:'done',outcome:'completed',ended_at:3,summary:`The plan.\nMEDIA:/work/${id}/plan.txt`});
  kanban.event(id,'completed',{summary:'The plan.',artifacts:[`/work/${id}/plan.txt`]},run.id);
  const {card}=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(card.files.map(file=>[file.key,file.name,file.state]),[['s0','plan.txt','ready']]);
  assert.equal(text((await readCardFile(reader(),{company,card:id,file:'s0'})).body),'plan');
 } finally { await fake.close(); }
});

test('a Card hands over no copy of what a person sent in a private Conversation, by any spelling of its path', () => {
 const profile=`ag-${'0'.repeat(32)}`;
 const at=(/** @type {string} */ path,/** @type {string} */ [handed]=[])=>agentFileAt({key:'s0',path,profile,from:'summary',at:null,...handed?{handed:'t_00000000'}:{}},company);
 for(const path of [`/work/${profile}/attachments/salaries.csv`,'attachments/salaries.csv','./attachments/salaries.csv']) assert.equal(at(path),null,path);
 for(const path of [`/work/${profile}/attachments/salaries.csv`,`/opt/data/work/${profile}/attachments/salaries.csv`]) assert.equal(at(path,'h'),null,path);
 assert.equal(at(`/work/${profile}/reports/salaries.csv`)?.name,'salaries.csv');
});

// #5772: the Agents work in the Company's shared folder, so the files they hand in lie there, and the paths in their
// comments start at the folder they work in.
const space=`cs-${company.replaceAll('-','')}`;
/** A Task of Ads on an Engine whose shared folder holds these files, each by its path there. */
async function withShared(names,run,own=[]) {
 const fake=await engineServing(company);
 try {
  const ad=profileOf(ads);
  fake.settings.profiles.set(ad,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  for(const [home,held] of [[space,names],[ad,own]]) for(const name of held) {
   const cut=name.lastIndexOf('/'); const folder=`/opt/data/work/${home}/${name.slice(0,cut)}`;
   fake.settings.files.set(folder,[...fake.settings.files.get(folder)??[],{name:name.slice(cut+1),size:4}]);
   fake.settings.fileBytes.set(`/opt/data/work/${home}/${name}`,{body:`${home===ad?'own':'shared'} ${name}`,type:'application/octet-stream'});
  }
  const id=fake.settings.kanban.task({title:'Course brochure',status:'done',assignee:ad}).id;
  const listed=()=>fake.settings.managementRequests.filter(request=>String(request.path).startsWith('/api/files?')).map(request=>decodeURIComponent(String(request.path).split('path=')[1]));
  await run({fake,ad,id,kanban:fake.settings.kanban,listed,card:async()=>(await readCompanyCard(reader(),{company,card:id})).card,read:file=>readCardFile(reader(),{company,card:id,file})});
 } finally { await fake.close(); }
}

test('a file of the Company\'s shared folder handed in with kanban_complete or kanban_request_review opens from its Card; another Company\'s, another Agent\'s, a hidden name, a `..` and an attachment copy stay refused (#5772)',()=>
 withShared(['marketing/brochure.pdf','marketing/draft.pdf'],async({fake,ad,id,kanban,card,read})=>{
  const elsewhere=`cs-${'0'.repeat(32)}`;
  const refused=[`/work/${elsewhere}/marketing/brochure.pdf`,`/work/${profileOf(seo)}/marketing/brochure.pdf`,`/work/${space}/.keys/brochure.pdf`,`/work/${space}/marketing/../../${profileOf(seo)}/brochure.pdf`,`/work/${ad}/attachments/brochure.pdf`];
  const first=kanban.run(id,{profile:ad,status:'done',outcome:'review_requested',ended_at:3,summary:'Ready to review.'});
  kanban.event(id,'review_requested',{summary:'Ready to review.',artifacts:[`/work/${space}/marketing/draft.pdf`]},first.id);
  const review=`h${kanban.events.at(-1).id}`;
  const last=kanban.run(id,{profile:ad,status:'done',outcome:'completed',ended_at:5,summary:'Done.'});
  kanban.event(id,'completed',{summary:'Done.',artifacts:[`/opt/data/work/${space}/marketing/brochure.pdf`,...refused]},last.id);
  const done=`h${kanban.events.at(-1).id}`;
  assert.deepEqual((await card()).files.map(file=>[file.key,file.name,file.state]),[[`${review}-0`,'draft.pdf','ready'],[`${done}-0`,'brochure.pdf','ready'],
   ...refused.map((_,n)=>[`${done}-${n+1}`,'brochure.pdf','unservable'])]);
  assert.equal(text((await read(`${review}-0`)).body),'shared marketing/draft.pdf');
  const got=await read(`${done}-0`);
  assert.deepEqual([got.state,got.name,text(got.body)],['found','brochure.pdf','shared marketing/brochure.pdf']);
  fake.settings.managementRequests.length=0;
  for(const n of refused.keys()) assert.deepEqual(await read(`${done}-${n+1}`),{state:'missing'},refused[n]);
  assert.ok(!fake.settings.managementRequests.some(request=>/^\/api\/f/.test(String(request.path))),'no file is asked of the Engine for them');
  assert.ok(!JSON.stringify(await card()).includes('/work/'));
 }));

test('an Agent\'s comment that names files by their paths in the shared folder, and one by its name beside them, has a chip for each that is there (#5772)',()=>
 withShared(['design/a/one.pdf','design/b/two.pdf','design/b/notes.md'],async({ad,id,kanban,listed,card,read,fake})=>{
  kanban.comment(id,ad,'Compare `design/a/one.pdf` with `design/b/two.pdf`; `notes.md` is in the same folder, and `gone.md` was.');
  kanban.comment(id,ad,'It was `design/c/lost.pdf`.');
  const shown=await card(); const [said,lost]=shown.comments; const key=n=>`c${said.id}-${n}`;
  assert.deepEqual(shown.comments.map(comment=>comment.body),['Compare one.pdf with two.pdf; notes.md is in the same folder, and `gone.md` was.','It was `design/c/lost.pdf`.']);
  assert.deepEqual(shown.files.map(file=>[file.key,file.name,file.comment,file.state]),[[key(0),'one.pdf',said.id,'ready'],[key(1),'two.pdf',said.id,'ready'],[key(2),'notes.md',said.id,'ready']]);
  assert.equal(shown.files.filter(file=>file.comment===lost.id).length,0);
  const asked=listed(); assert.equal(asked.length,new Set(asked).size,'each folder is listed once');
  for(const [n,name] of ['a/one.pdf','b/two.pdf','b/notes.md'].entries()) assert.equal(text((await read(key(n))).body),`shared design/${name}`);
  assert.deepEqual(await read(key(3)),{state:'missing'});
  assert.deepEqual(await read(`c${lost.id}-0`),{state:'missing'});
  fake.settings.sandboxDown=true;
  assert.deepEqual((await card()).files.map(file=>file.state),['notNow','notNow','notNow'],'listed by the Engine, and read once the sandbox runs');
 }));

test('a relative path is the Agent\'s own file first, a summary\'s and a Run\'s too, and a person\'s own comment is never read this way (#5772)',()=>
 withShared(['design/one.pdf','design/two.pdf'],async({ad,id,kanban,listed,card,read})=>{
  kanban.comment(id,'Omar Hale','See `design/two.pdf`.');
  assert.deepEqual([(await card()).files,(await card()).comments[0].body,listed()],[[],'See `design/two.pdf`.',[]]);
  const first=kanban.run(id,{profile:ad,status:'done',outcome:'review_requested',ended_at:3,summary:'Draft: `design/two.pdf`'});
  const last=kanban.run(id,{profile:ad,status:'done',outcome:'completed',ended_at:5,summary:`Made \`design/one.pdf\` from the draft.\nMEDIA:/work/${ad}/design/tagged.pdf`});
  kanban.event(id,'completed',{summary:'Done.',artifacts:[`/work/${space}/design/two.pdf`]},last.id);
  const handed=`h${kanban.events.at(-1).id}-0`;
  const shown=await card();
  // Handed in, the draft keeps the key it had; its Run's words name it.
  assert.deepEqual(shown.files.map(file=>[file.key,file.name,file.from]),[['s0','tagged.pdf','summary'],[handed,'two.pdf','run'],['s1','one.pdf','summary']]);
  assert.equal(shown.summary,'Made one.pdf from the draft.');
  assert.deepEqual(shown.runs.map(run=>[run.id,run.summary]),[[first.id,'Draft: two.pdf'],[last.id,'Made one.pdf from the draft.\ntagged.pdf']]);
  assert.equal(text((await read('s1')).body),'own design/one.pdf');
  // Named again in a comment it has its chip there, and is in the list once.
  kanban.comment(id,ad,'`design/one.pdf` is the last one.');
  assert.deepEqual((await card()).files.filter(file=>file.name==='one.pdf').map(file=>[file.from,!!file.again]),[['summary',false],['comment',true]]);
 },['design/one.pdf','design/tagged.pdf']));

test('a file the summary names by its relative path and that was handed in too keeps its chip in the result, and is in the list once (#5772)',()=>
 withShared(['design/two.pdf'],async({ad,id,kanban,card,read})=>{
  const last=kanban.run(id,{profile:ad,status:'done',outcome:'completed',ended_at:5,summary:'`design/two.pdf`'});
  kanban.event(id,'completed',{summary:'Done.',artifacts:[`/work/${space}/design/two.pdf`]},last.id);
  assert.deepEqual((await card()).files.map(file=>[file.key,file.from,!!file.again]),[[`h${kanban.events.at(-1).id}-0`,'run',false],['s0','summary',true]]);
  assert.equal(text((await read('s0')).body),'shared design/two.pdf');
 }));

test('a relative path names no private attachment copy, and nothing for an Agent hidden from the reader (#5772)',()=>
 withShared(['design/one.pdf'],async({ad,id,kanban,card})=>{
  kanban.comment(id,ad,'See `attachments/salaries.csv`.');
  kanban.comment(id,profileOf(seo),'See `design/one.pdf`.');
  const shown=await card();
  assert.deepEqual([shown.files,shown.comments.map(comment=>comment.body)],[[],['See `attachments/salaries.csv`.','See `design/one.pdf`.']]);
 },['attachments/salaries.csv']));

test('a folder listing that fails, or takes over two seconds, leaves the Card drawn with the comment as written (#5772)',()=>
 withShared(['design/one.pdf'],async({fake,ad,id,kanban,card})=>{
  kanban.comment(id,ad,'See `design/one.pdf`.');
  const written=async()=>{ const shown=await card(); return [shown.title,shown.files.length,shown.comments[0].body]; };
  assert.deepEqual(await written(),['Course brochure',1,'See one.pdf.']);
  fake.settings.filesUnreadable.add(`/opt/data/work/${space}/design`);
  assert.deepEqual(await written(),['Course brochure',0,'See `design/one.pdf`.']);
  fake.settings.filesUnreadable.clear();
  // The Engine answers everything else at once, and this folder never.
  const real=globalThis.fetch; let held=0;
  globalThis.fetch=(input,init)=>decodeURIComponent(String(input)).includes(`/api/files?path=/opt/data/work/${space}/design`)?(held++,new Promise(()=>{})):real(input,init);
  try {
   const started=performance.now();
   assert.deepEqual(await written(),['Course brochure',0,'See `design/one.pdf`.']);
   assert.ok(held===1&&performance.now()-started<4000,`${held} held, ${performance.now()-started} ms`);
  } finally { globalThis.fetch=real; }
 }));
