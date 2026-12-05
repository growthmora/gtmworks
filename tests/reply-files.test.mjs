import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readReplyFile } from '../lib/reply-files.mjs';
import { anyAgent, shownReply, takeFileTags } from '../lib/media-tags.mjs';

// #708, ADR 0028: an Agent hands a file it made in its own work folder by a `MEDIA:` line in its reply. gtmworks reads
// the file from that folder only, where it lies, when its person opens it; a tag it cannot serve is named as a file that
// could not be attached, never shown as a path.
const profile='ag-2441b28395d20b822aa2dde51994e662';
const work={
 [`report:market.pdf`]:{type:'application/pdf',body:new Uint8Array([37,80,68,70])},
 [`report:page-01.jpg`]:{type:'application/octet-stream',body:new Uint8Array([255,216,255])},
 [`:big.zip`]:'tooLarge',
};
function drivers() {
 const asked=[];
 const download=async(connection,{folder,name,root})=>{
  asked.push({profile:connection.profile,folder,name,root});
  const found=work[root==='work'?`${folder}:${name}`:`${root}:${folder}:${name}`];
  if(!found) return {state:'missing'};
  if(typeof found==='string') return {state:found};
  return {state:'found',name,type:found.type,size:found.body.byteLength,body:found.body};
 };
 return {asked,download};
}
// The Agent's handle as a file route holds it: its files capability reads the stand-in work folder above.
const read=(path,d)=>readReplyFile({profile,files:{download:file=>d.download({profile},file)}},path);

test('a file in the Agent\'s own work folder is read there, a raster image served as one by its name',async()=>{
 const d=drivers();
 const pdf=await read(`/work/${profile}/report/market.pdf`,d);
 const jpg=await read(`/work/${profile}/report/page-01.jpg`,d);
 assert.deepEqual([pdf.state,pdf.state==='found'&&pdf.type,jpg.state==='found'&&jpg.type],['found','application/octet-stream','image/jpeg']);
 assert.deepEqual(d.asked.map(({profile:p,folder,name,root})=>[p,folder,name,root]),[[profile,'report','market.pdf','work'],[profile,'report','page-01.jpg','work']]);
});

test('a tag outside the Agent\'s own work folder reads nothing, and no other folder is ever asked for',async()=>{
 const d=drivers();
 for(const path of ['/opt/data/auth.json',`/work/${profile}/../ag-other/secret.pdf`,'/work/ag-00000000000000000000000000000000/report/market.pdf',`/work/${profile}/.hermes/x.pdf`])
  assert.deepEqual(await read(path,d),{state:'missing'},path);
 assert.deepEqual(d.asked,[]);
});

test('a video the Engine generated for the Agent is read from its own generated videos folder, and no other Engine path is',async()=>{
 const d=drivers();
 work['videos::openrouter_20261201_015352_6f76a9be.mp4']={type:'application/octet-stream',body:new Uint8Array([0,0,0,24])};
 work['videos::long.mp4']='tooLarge';
 try {
  // The path the Engine's video_generate hands its Agent (docs/engine-probes/toolsets.md): read through the videos root.
  const video=await read(`/opt/data/profiles/${profile}/cache/generated/videos/openrouter_20261201_015352_6f76a9be.mp4`,d);
  assert.deepEqual([video.state,video.state==='found'&&video.name,video.state==='found'&&video.type],['found','openrouter_20261201_015352_6f76a9be.mp4','application/octet-stream']);
  assert.deepEqual(await read(`/opt/data/profiles/${profile}/cache/generated/videos/long.mp4`,d),{state:'tooLarge'});
  assert.deepEqual(await read(`/opt/data/profiles/${profile}/cache/generated/videos/gone.mp4`,d),{state:'missing'});
  assert.deepEqual(d.asked.map(({profile:p,folder,name,root})=>[p,folder,name,root]),[[profile,'','openrouter_20261201_015352_6f76a9be.mp4','videos'],[profile,'','long.mp4','videos'],[profile,'','gone.mp4','videos']]);
  d.asked.length=0;
  // Another profile's videos, a folder inside the videos folder, a `..`, a hidden name and any other Engine path are not the Agent's video: nothing is asked for.
  for(const path of [
   '/opt/data/profiles/ag-00000000000000000000000000000000/cache/generated/videos/openrouter_20261201_015352_6f76a9be.mp4',
   `/opt/data/profiles/${profile}/cache/generated/videos/older/clip.mp4`,
   `/opt/data/profiles/${profile}/cache/generated/videos/../../../memories/MEMORY.md`,
   `/opt/data/profiles/${profile}/cache/generated/videos/.hidden.mp4`,
   `/opt/data/profiles/${profile}/cache/generated/videos/`,
   `/opt/data/profiles/${profile}/memories/MEMORY.md`,
   `/opt/data/profiles/${profile}/cache/generated/videos.mp4`,
   '/cache/generated/videos/openrouter_20261201_015352_6f76a9be.mp4',
  ]) assert.deepEqual(await read(path,d),{state:'missing'},path);
  assert.deepEqual(d.asked,[]);
 } finally { delete work['videos::openrouter_20261201_015352_6f76a9be.mp4']; delete work['videos::long.mp4']; }
});

test('an image the Engine generated for the Agent is read from its own generated images folder, as a video is (#1190)',async()=>{
 const d=drivers();
 work['images::fal_20261203_101500_promo.png']={type:'image/png',body:new Uint8Array([137,80,78,71])};
 work['images::huge.png']='tooLarge';
 try {
  // The path the Engine writes a generated image to: the profile's own cache/generated/images, read through the images root.
  const image=await read(`/opt/data/profiles/${profile}/cache/generated/images/fal_20261203_101500_promo.png`,d);
  assert.deepEqual([image.state,image.state==='found'&&image.name,image.state==='found'&&image.type],['found','fal_20261203_101500_promo.png','image/png']);
  assert.deepEqual(await read(`/opt/data/profiles/${profile}/cache/generated/images/huge.png`,d),{state:'tooLarge'});
  assert.deepEqual(await read(`/opt/data/profiles/${profile}/cache/generated/images/gone.png`,d),{state:'missing'});
  assert.deepEqual(d.asked.map(({profile:p,folder,name,root})=>[p,folder,name,root]),[[profile,'','fal_20261203_101500_promo.png','images'],[profile,'','huge.png','images'],[profile,'','gone.png','images']]);
  d.asked.length=0;
  for(const path of [
   '/opt/data/profiles/ag-00000000000000000000000000000000/cache/generated/images/fal_20261203_101500_promo.png',
   `/opt/data/profiles/${profile}/cache/generated/images/older/promo.png`,
   `/opt/data/profiles/${profile}/cache/generated/images/../../../memories/MEMORY.md`,
   `/opt/data/profiles/${profile}/cache/generated/images/.hidden.png`,
   `/opt/data/profiles/${profile}/cache/generated/images/`,
   `/opt/data/profiles/${profile}/cache/generated/images.png`,
   `/opt/data/profiles/${profile}/cache/images/promo.png`,
   '/opt/data/cache/generated/images/promo.png',
  ]) assert.deepEqual(await read(path,d),{state:'missing'},path);
  assert.deepEqual(d.asked,[]);
 } finally { delete work['images::fal_20261203_101500_promo.png']; delete work['images::huge.png']; }
});

test('a missing file and one over the size served are told apart from a delivered one, and a relative path is the Agent\'s own',async()=>{
 const d=drivers();
 assert.equal((await read('report/market.pdf',d)).state,'found');
 assert.deepEqual(await read('big.zip',d),{state:'tooLarge'});
 assert.deepEqual(await read('gone.pdf',d),{state:'missing'});
});

test('a reply shown later never shows a tag: what is left of one is named as a file that could not be attached',()=>{
 assert.deepEqual(shownReply(`See:\nMEDIA:/work/${profile}/report/report-page-01.jpg\nthanks`),{body:'See:\nthanks',missed:['report-page-01.jpg']});
 assert.deepEqual(shownReply('No files here: a MEDIA team.'),{body:'No files here: a MEDIA team.',missed:[]});
 assert.deepEqual(shownReply('Plan for Social MEDIA: tips, posts and ads.'),{body:'Plan for Social MEDIA: tips, posts and ads.',missed:[]},'words after the tag\'s name in a sentence are no file');
});

test('a file name with several dots is read whole, and a path with backslashes is named by its last part alone',()=>{
 assert.deepEqual(shownReply(`Here: MEDIA:/work/${profile}/report.v2.pdf.\nAnd MEDIA:C:\\private\\report.pdf`),{body:'Here:.\nAnd',missed:['report.v2.pdf','report.pdf']});
});

// #1319: an Agent that names its file by the bare path of its own work folder, with no `MEDIA:` tag, hands it all the
// same: the file is attached as a tagged one is, and the path is never shown. These are the five replies the round saw.
const own='co-agents-test';
const at=name=>`/work/${own}/${name}`;
test('a bare path in the Agent\'s own work folder is a file it hands, in each of the five replies seen (#1319)',()=>{
 const seen=[
  [`Here is the content plan for the course.\n${at('excel-accountants-content-plan.docx')}`,'Here is the content plan for the course.',[at('excel-accountants-content-plan.docx')]],
  [`الملف جاهز:\n\n${at('رسائل واتساب.txt')}`,'الملف جاهز:',[at('رسائل واتساب.txt')]],
  [`Done. ${at('leads/sheet-2026.xlsx')}`,'Done. sheet-2026.xlsx',[at('leads/sheet-2026.xlsx')]],
  [`تمام، عملت الملف.\nالمسار: ${at('WhatsApp-Excel-Course-Message.docx')}`,'تمام، عملت الملف.\nالمسار: WhatsApp-Excel-Course-Message.docx',[at('WhatsApp-Excel-Course-Message.docx')]],
  [`«الملف: ${at('اسئلة-واجوبة-Excel-للمحاسبين.pdf')}»\nMEDIA:${at('qa-preview.png')}`,'«الملف: اسئلة-واجوبة-Excel-للمحاسبين.pdf»',[at('اسئلة-واجوبة-Excel-للمحاسبين.pdf'),at('qa-preview.png')]],
 ];
 for(const [text,body,paths] of seen) assert.deepEqual(takeFileTags(text,[own]),{body,paths},text);
});

test('a bare path in backticks or with the sentence\'s punctuation is read to its extension, and named once with its tag',()=>{
 assert.deepEqual(takeFileTags(`Saved to \`${at('my report.pdf')}\`, open it.`,[own]),{body:'Saved to my report.pdf, open it.',paths:[at('my report.pdf')]});
 assert.deepEqual(takeFileTags(`MEDIA:${at('plan.docx')}\nThe file is at ${at('plan.docx')}.`,[own]),{body:'The file is at plan.docx.',paths:[at('plan.docx')]});
 assert.deepEqual(takeFileTags(`- **${at('dir.v2/plan.docx')}**`,[own]),{body:'',paths:[at('dir.v2/plan.docx')]});
 assert.deepEqual(takeFileTags(`Here are ${at('a.pdf')} and ${at('reports/b c.pdf')}.`,[own]),{body:'Here are a.pdf and b c.pdf.',paths:[at('a.pdf'),at('reports/b c.pdf')]},'two paths in one sentence are two files');
 assert.deepEqual(takeFileTags(`See ${at('a.pdf')} and notes/b.pdf`,[own]),{body:'See a.pdf and notes/b.pdf',paths:[at('a.pdf')]});
});

test('a bare path outside the Agent\'s own work folder, in a code block, or with no Agent known is left as written',()=>{
 for(const text of [
  'The config lives at /opt/data/auth.json.',
  'Another Agent made /work/ag-00000000000000000000000000000000/plan.docx',
  `A folder: ${at('reports/')}`,
  `\`\`\`\nzip -r out.zip ${at('plan.docx')}\n\`\`\``,
  `See /home${at('plan.docx')} and x${at('plan.docx')}`,
  `Files are in ${at('out')}, see report.pdf`,
  `Saved ${at('notes')} e.g. the brief`,
  `Saved in ${at('drafts')} — plan is v1.2 now`,
  `الملف${at('a.pdf')}`,
  `~~~\n${at('a.pdf')}\n\`\`\`\n${at('b.pdf')}\n~~~`,
  `\`\`\`\`md\n\`\`\`\n${at('a.pdf')}\n\`\`\` not a close\n${at('b.pdf')}\n\`\`\`\``,
 ]) assert.deepEqual(takeFileTags(text,[own]),{body:text,paths:[]},text);
 assert.deepEqual(takeFileTags(at('plan.docx')),{body:at('plan.docx'),paths:[]});
});

test('a numbered line that names only a file goes with it, and the live view hides every Agent\'s path while serving none',()=>{
 assert.deepEqual(takeFileTags(`Your files:\n1. ${at('a.pdf')}\n2. ${at('b c.xlsx')}`,[own]),{body:'Your files:',paths:[at('a.pdf'),at('b c.xlsx')]});
 assert.deepEqual(takeFileTags(`Here: /work/ag-0123/plan.docx, and /opt/x.pdf`,anyAgent).body,'Here: plan.docx, and /opt/x.pdf');
});

test('a work-folder path to a file that is missing is named as not attached and shows no path',()=>{
 assert.deepEqual(shownReply(`Ready:\n${at('gone.pdf')}`,[own]),{body:'Ready:',missed:['gone.pdf']});
});

test('a start an earlier release sent with its file note is retried with that note, which Hermes replays',async()=>{
 const { hermesEngine }=await import('../lib/engine/contract.mjs');
 const { earlierFileDeliveries }=await import('../lib/engine/runs.mjs');
 const [beforeImages,beforeVideos]=earlierFileDeliveries(undefined,profile);
 for(const [held,sent] of [[beforeImages,2],[beforeVideos,3]]) {
  const bodies=[]; const real=globalThis.fetch;
  // Hermes holds the key for the body that release sent: the note before #1190's image line, or before #1141's video line.
  globalThis.fetch=async(_url,request)=>{
   const body=JSON.parse(request.body); bodies.push(body);
   return body.instructions===held?new Response(JSON.stringify({run_id:'run_before'}),{status:202}):new Response(JSON.stringify({error:{code:'idempotency_key_conflict'}}),{status:409});
  };
  try {
   const engine=hermesEngine({address:'http://hermes:8642',key:'test-only-key',profile});
   assert.equal(await engine.start({conversation:'c',input:'Plan',idempotencyKey:'c:k',retry:true}),'run_before');
   assert.equal(bodies.length,sent,'the earlier notes replay newest first, and no body without one is sent');
  } finally { globalThis.fetch=real; }
 }
});

test('a start the previous release sent without the file note is retried with that body, which Hermes replays',async()=>{
 const { hermesEngine }=await import('../lib/engine/contract.mjs');
 const bodies=[]; const real=globalThis.fetch;
 // Hermes holds the key for the body the previous release sent: no instructions at all (api_server_runs.py, 409).
 globalThis.fetch=async(_url,request)=>{
  const body=JSON.parse(request.body); bodies.push(body);
  return body.instructions?new Response(JSON.stringify({error:{code:'idempotency_key_conflict'}}),{status:409}):new Response(JSON.stringify({run_id:'run_earlier'}),{status:202});
 };
 try {
  const engine=hermesEngine({address:'http://hermes:8642',key:'test-only-key',profile});
  const start={conversation:'c',input:'Plan',idempotencyKey:'c:k'};
  assert.equal(await engine.start({...start,retry:true}),'run_earlier');
  // This release's note (a generated video and image), the note before #1190's image line, the note before #1141's video
  // line, then none: the one Hermes holds replays the Run.
  assert.equal(bodies.length,4);
  assert.match(bodies[0].instructions,/video_generate/);
  assert.match(bodies[0].instructions,/image_generate/);
  assert.match(bodies[0].instructions,new RegExp(`/opt/data/profiles/${profile}/cache/generated/images/`));
  assert.match(bodies[1].instructions,/video_generate/);
  assert.doesNotMatch(bodies[1].instructions,/image_generate/);
  assert.match(bodies[2].instructions,/MEDIA:\/work\//);
  assert.doesNotMatch(bodies[2].instructions,/video_generate/);
  assert.deepEqual(bodies[3],{input:'Plan'});
  bodies.length=0;
  assert.equal(await engine.start(start),null,'a first start whose key is taken is refused, as before');
  assert.equal(bodies.length,1);
 } finally { globalThis.fetch=real; }
});
