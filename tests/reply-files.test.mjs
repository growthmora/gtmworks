import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readReplyFile } from '../lib/reply-files.mjs';
import { anyAgent, cardFileTags, replyFileTags, shownReply, takeFileTags } from '../lib/media-tags.mjs';
import { agentFileAt } from '../lib/company-card.mjs';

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
  assert.deepEqual([video.state,video.state==='found'&&video.name,video.state==='found'&&video.type],['found','openrouter_20261201_015352_6f76a9be.mp4','video/mp4'],'served as the video it is (#2481)');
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

test('an MCP tool\'s image and a picture of the Screen are read where the tool said it saved them, and no other picture of that folder',async()=>{
 const d=drivers();
 const made=['img_81772d8dd4bb.png','computer_use_76847e185ba1421886e6a44203fb1338.jpg'];
 for(const name of made) work[`toolImages::${name}`]={type:'image/png',body:new Uint8Array([137,80,78,71])};
 try {
  const cache=`/opt/data/profiles/${profile}/cache/images`;
  for(const name of made) assert.equal((await read(`${cache}/${name}`,d)).state,'found',name);
  assert.deepEqual(d.asked.map(({folder,name,root})=>[folder,name,root]),made.map(name=>['',name,'toolImages']));
  d.asked.length=0;
  // A picture a person sent lies in the same folder; another Agent's, one deeper and any other file are not this Agent's.
  for(const path of [`${cache}/upload_81772d8d.png`,`${cache}/api_81772d8dd4bb.png`,`${cache}/clip_81772d8d.png`,`${cache}/img_81772d8dd4bb.svg`,
   `${cache}/older/img_81772d8dd4bb.png`,`${cache}/../../memories/MEMORY.md`,'/opt/data/cache/images/img_81772d8dd4bb.png',
   '/opt/data/profiles/ag-00000000000000000000000000000000/cache/images/img_81772d8dd4bb.png']) assert.deepEqual(await read(path,d),{state:'missing'},path);
  assert.deepEqual(d.asked,[]);
 } finally { for(const name of made) delete work[`toolImages::${name}`]; }
});

test('an MCP tool\'s sound and file are read where the tool said it saved them, and no other name of those folders',async()=>{
 const d=drivers();
 const made=[['audio','audio_a105c772b175.mp3'],['documents','doc_8d3d3d5bd839_report.pdf']];
 const roots={audio:'audio',documents:'toolDocuments'};
 for(const [folder,name] of made) work[`${roots[folder]}::${name}`]={type:'application/octet-stream',body:new Uint8Array([1])};
 try {
  const cache=`/opt/data/profiles/${profile}/cache`;
  for(const [folder,name] of made) assert.equal((await read(`${cache}/${folder}/${name}`,d)).state,'found',name);
  assert.deepEqual(d.asked.map(({folder,name,root})=>[folder,name,root]),made.map(([folder,name])=>['',name,roots[folder]]));
  d.asked.length=0;
  for(const path of [`${cache}/audio/voice_81772d8dd4bb.ogg`,`${cache}/audio/recording.ogg`,`${cache}/documents/report.pdf`,`${cache}/documents/native-inputs/${'a'.repeat(64)}/doc_8d3d3d5bd839_x.pdf`,
   `${cache}/documents/../../memories/MEMORY.md`,'/opt/data/profiles/ag-00000000000000000000000000000000/cache/documents/doc_8d3d3d5bd839_report.pdf']) assert.deepEqual(await read(path,d),{state:'missing'},path);
  assert.deepEqual(d.asked,[]);
 } finally { for(const [folder,name] of made) delete work[`${roots[folder]}::${name}`]; }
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


// #2481: the Company's shared folder, `/work/cs-<company>/`, is where the Agents are told to work, so a path in it is a
// file the Agent hands over too, read on the shared space's own folder of the work folder.
const company='a5a2f105-2513-41ea-aae2-33f9ab9e92f7';
const space=`cs-${company.replaceAll('-','')}`;
const shared=name=>`/work/${space}/${name}`;
const readIn=(path,d,who=company)=>readReplyFile({profile,files:{download:file=>d.download({profile},file)}},path,who);
// The stand-in work folder keys a file by its folder and name; the shared space's files are keyed with the space.
function sharedDrivers() {
 const asked=[];
 const bodies={[`${space}:marketing/designs/trial:ai-standards-1.png`]:{body:new Uint8Array([137,80,78,71])},[`${space}:marketing:clip.mp4`]:{body:new Uint8Array([0,0,0,24])},[`${space}:marketing:big.mov`]:'tooLarge'};
 return {asked,download:async(_connection,{folder,name,root,space:inSpace})=>{
  asked.push({folder,name,root,space:inSpace});
  const found=bodies[`${inSpace}:${folder}:${name}`];
  if(!found) return {state:'missing'};
  if(typeof found==='string') return {state:found};
  return {state:'found',name,type:'application/octet-stream',size:found.body.byteLength,body:found.body};
 }};
}

test('a path in the Company\'s shared folder is that Agent\'s file to hand over, read on the shared space\'s own work root (#2481)',async()=>{
 const d=sharedDrivers();
 const image=await readIn(shared('marketing/designs/trial/ai-standards-1.png'),d);
 assert.deepEqual([image.state,image.state==='found'&&image.name,image.state==='found'&&image.type],['found','ai-standards-1.png','image/png']);
 const video=await readIn(shared('marketing/clip.mp4'),d);
 assert.deepEqual([video.state,video.state==='found'&&video.type],['found','video/mp4'],'a video is served as the video it is, by its name');
 assert.deepEqual(await readIn(shared('marketing/big.mov'),d),{state:'tooLarge'});
 assert.deepEqual(await readIn(shared('marketing/gone.png'),d),{state:'missing'});
 assert.deepEqual(d.asked.map(({folder,name,root,space:s})=>[folder,name,root,s]),[
  ['marketing/designs/trial','ai-standards-1.png','work',space],['marketing','clip.mp4','work',space],['marketing','big.mov','work',space],['marketing','gone.png','work',space]]);
});

test('a path in another Agent\'s folder, another Company\'s shared folder or a path that climbs out of the shared one stays refused (#2481)',async()=>{
 const d=sharedDrivers();
 for(const path of [
  '/work/ag-00000000000000000000000000000000/marketing/clip.mp4',
  `/work/cs-00000000000000000000000000000000/marketing/clip.mp4`,
  `/work/${space}/marketing/../../ag-00000000000000000000000000000000/secret.png`,
  `/work/${space}/.hidden/clip.mp4`,
  `/work/${space}/`,
  `/work/${space}`,
  `/work/${space}x/clip.mp4`,
  `/opt/data/work/${space}/marketing/clip.mp4`,
 ]) assert.deepEqual(await readIn(path,d),{state:'missing'},path);
 // A shared folder is read for the Agent's own Company alone.
 assert.deepEqual(await readIn(shared('marketing/clip.mp4'),d,'00000000-0000-4000-8000-000000000001'),{state:'missing'});
 assert.deepEqual(await readIn(shared('marketing/clip.mp4'),d,null),{state:'missing'});
 assert.deepEqual(d.asked,[]);
});

test('a bare path in the shared folder is told by the file\'s name alone, never its path (#2481)',()=>{
 const reply=`ثلاث شرائح:\n\`${shared('marketing/designs/2026-12-10/trial/ai-standards-1.png')}\`\n\`${shared('marketing/designs/2026-12-10/trial/ai-standards-2.png')}\``;
 assert.deepEqual(takeFileTags(reply,[profile]),{body:'ثلاث شرائح:',paths:[shared('marketing/designs/2026-12-10/trial/ai-standards-1.png'),shared('marketing/designs/2026-12-10/trial/ai-standards-2.png')]});
 assert.deepEqual(takeFileTags(`Done: ${shared('marketing/a.png')} and MEDIA:${shared('marketing/b.mp4')}`,[profile]).paths,[shared('marketing/b.mp4'),shared('marketing/a.png')],'a tag is taken first, then a bare path');
 assert.deepEqual(shownReply(`Ready:\n${shared('marketing/a.png')}`,[profile]),{body:'Ready:',missed:['a.png']});
 // With no Agent given nothing is read from a path alone, as before.
 assert.deepEqual(takeFileTags(shared('marketing/a.png')),{body:shared('marketing/a.png'),paths:[]});
});

test('a Card hands over a file of its own Company\'s shared folder that an Agent named on it, and of no other\'s (#5772)',()=>{
 const card=path=>agentFileAt({key:'s0',profile,path,from:'summary',at:null},company);
 assert.deepEqual(card(`/work/${profile}/report/market.pdf`),{root:'work',folder:'report',name:'market.pdf'});
 assert.deepEqual(card(shared('marketing/clip.mp4')),{root:'work',folder:'marketing',name:'clip.mp4',space});
 for(const path of ['/work/cs-00000000000000000000000000000000/marketing/clip.mp4',shared('marketing/../../x/clip.mp4'),shared('.hidden/clip.mp4'),`/work/${profile}/attachments/clip.mp4`]) assert.equal(card(path),null,path);
});

// #5772: on a Card the Agents write a path from the folder they work in. `held` is what the folders hold.
const from=[`/work/${profile}`,`/work/${space}`];
const onCard=(text,held=[],how)=>{ const {body,paths,near}=cardFileTags(text,[profile],{from,held:new Set(held)},how); return {body,paths,at:near.map(file=>file.at)}; };

test('a Card\'s relative path in backticks or alone on its line is a file when a folder holds it, and stays as written when none does (#5772)',()=>{
 const brief=shared('design/2026/brief.pdf'), own=`/work/${profile}/design/2026/brief.pdf`;
 assert.deepEqual(onCard('Check `design/2026/brief.pdf` today.',[brief]),{body:'Check brief.pdf today.',paths:[],at:[brief]});
 assert.deepEqual(onCard('Check `design/2026/brief.pdf` today.',[brief,own]).at,[own],'the Agent\'s own folder first');
 assert.deepEqual(onCard('Files:\n- `design/2026/brief.pdf`\n**design/2026/brief.pdf**\n./design/2026/brief.pdf',[brief]),{body:'Files:',paths:[],at:[brief]});
 assert.equal(onCard('Files:\n- `design/2026/brief.pdf`',[brief],{named:true}).body,'Files:\n- brief.pdf');
 for(const text of ['  Check `design/2026/brief.pdf`  \n','design/2026/brief.pdf','| `design/2026/brief.pdf` |']) assert.deepEqual(onCard(text),{body:text,paths:[],at:[null]},text);
 // Words, addresses, commands, code and a path in a sentence without backticks are not looked for.
 for(const text of ['See design/2026/brief.pdf today.','`https://x.com/a.pdf`','`../a/b.pdf`','`.git/a.pdf`','`design/`','`/etc/a.pdf`','`a/b`','```\ndesign/2026/brief.pdf\n```','`brief.pdf`','[`design/2026/brief.pdf`](https://x.com)'])
  assert.deepEqual(onCard(text,[brief]),{body:text,paths:[],at:[]},text);
});

test('a Card\'s name alone is looked for in the folder of the nearest path before it, in a sentence only in backticks (#5772)',()=>{
 const [one,two,three]=['design/a/one.pdf','design/b/two.pdf','design/b/three.md'].map(shared);
 const text='Check `design/a/one.pdf` against `design/b/two.pdf`, then read `three.md` and `four.md` in the same folder.';
 assert.deepEqual(onCard(text,[one,two,three]),{body:'Check one.pdf against two.pdf, then read three.md and `four.md` in the same folder.',paths:[],at:[one,two,three,null]});
 // The folder is the one the path before it was found in, though the Agent's own has a file of that name.
 assert.deepEqual(onCard('`design/b/two.pdf` and `three.md`',[two,three,`/work/${profile}/design/b/three.md`]).at,[two,three]);
 // Words that only look like a path from a folder leave the one before them in place, and a real folder may have a space.
 assert.deepEqual(onCard('`design/b/two.pdf` built with `node scripts/make.mjs`; see `three.md`',[two,three]).at,[two,null,three]);
 assert.deepEqual(onCard('`design/a/one.pdf`\nThe old one was design/b/two.pdf\n`three.md`',[one,shared('design/a/three.md')]).at,[one,null,shared('design/a/three.md')]);
 assert.deepEqual(onCard('`design/b/two.pdf`, `price lists/one.pdf` and `three.md`',[two,three,shared('price lists/one.pdf'),shared('price lists/three.md')]).at,[two,shared('price lists/one.pdf'),shared('price lists/three.md')]);
 // Another span in backticks before it, a tag's or a link's, does not hide the next.
 assert.deepEqual(onCard(`MEDIA:\`${two}\` then \`design/a/one.pdf\`.`,[one]).at,[one]);
 assert.deepEqual(onCard('See [`x.pdf`](https://x.com), ``b.pdf``, then `design/a/one.pdf`.',[one]).at,[one]);
 // A path alone on its line may end with the sentence's full stop.
 assert.deepEqual(onCard('Done:\ndesign/a/one.pdf.',[one]),{body:'Done:',paths:[],at:[one]});
 // A full path before it on the line, or above it, names the folder too; one after it does not.
 assert.deepEqual(onCard(`From ${two}: \`three.md\``,[three]),{body:'From two.pdf: three.md',paths:[two],at:[three]});
 assert.deepEqual(onCard(`\`design/a/one.pdf\`, \`three.md\` and ${two}\nthree.md`,[one,three]).at,[one,null,three]);
 assert.deepEqual(onCard(`${two} and \`design/a/one.pdf\`\n\`three.md\``,[one,shared('design/a/three.md')]).at,[one,shared('design/a/three.md')]);
});

test('the numbers of a Card text\'s tags are what they were, and each file named with no full path keeps its own whether or not it is there (#5772)',()=>{
 const text=`\`a/one.pdf\`\nMEDIA:${at('tagged.pdf')}\n\`a/two.pdf\`\n\`a/one.pdf\``; const [one,two]=[shared('a/one.pdf'),shared('a/two.pdf')];
 assert.deepEqual(onCard(text,[two]),{body:'`a/one.pdf`\n`a/one.pdf`',paths:[at('tagged.pdf')],at:[null,two]});
 assert.deepEqual(onCard(text,[one,two]),{body:'',paths:takeFileTags(text,[profile]).paths,at:[one,two]});
 // `MEDIA:` before backticks is a tag, as everywhere; with no folder to look in nothing is looked for.
 assert.deepEqual(onCard('MEDIA:`a/one.pdf`',[one]),{body:'',paths:['a/one.pdf'],at:[]});
 assert.deepEqual(cardFileTags('`a/one.pdf`',[profile],{from:[],held:new Set([one])}),{body:'`a/one.pdf`',paths:[],near:[]});
 assert.deepEqual(replyFileTags('`a/one.pdf`',[profile],new Set([one])),{body:'`a/one.pdf`',paths:[],beside:[]},'a chat\'s reply is read as before');
});

// Omar, 2026-12-23: a file arrives whatever way the model wrote it. Each line is one a model writes: what it says, the
// words left in the chat, and the files under them.
test('a file is handed over whatever way its line is written, and nothing of the path is left in the words',()=>{
 const p=at('a.png'), spaced=at('my report.pdf'), arabic=at('تقرير المبيعات.pdf');
 for(const [said,body,...paths] of [
  [`**MEDIA:${p}**`,'',p],[`MEDIA:**${p}**`,'',p],[`MEDIA:<${spaced}>`,'',spaced],[`[MEDIA:${p}]`,'',p],[`- MEDIA:${p}`,'',p],[`media:${p}`,'',p],[`MEDIA:file://${p}`,'',p],
  [`MEDIA:${at("Omar's plan.pdf")}`,'',at("Omar's plan.pdf")],[`MEDIA:${arabic}`,'',arabic],
  [`![Chart](${p})`,'',p],[`![Chart](<${spaced}>)`,'',spaced],[`![Chart](${p} "Sales")`,'',p],[`![Chart](${encodeURI(spaced)})`,'',spaced],[`![رسم](${arabic})`,'',arabic],['![Chart](./out/a.png)','','./out/a.png'],
  [`<img src="${p}" alt="Chart">`,'',p],[`[![Chart](${p})](${p})`,'',p],
  [`Here: [the report](${spaced})`,'Here: [the report](my%20report.pdf)',spaced],[`[Download](sandbox:${p})`,'[Download](a.png)',p],[`[Download](file://${p})`,'[Download](a.png)',p],[`[Download](MEDIA:${p})`,'[Download](a.png)',p],['[Report](report.pdf)','[Report](report.pdf)','report.pdf'],
  [`file://${p}`,'',p],[`/opt/data${p}`,'',p],[`MEDIA:/opt/data${p}`,'',p],
  [`\`\`\`\n${p}\n${spaced}\n\`\`\``,'',p,spaced],[`\`\`\`text\nMEDIA:${p}\n\`\`\``,'',p],
  [at('sales, costs — 2026.pdf'),'',at('sales, costs — 2026.pdf')],
  [`Made for you:\n1. MEDIA:${p}\n2. MEDIA:${spaced}\nTell me.`,'Made for you:\nTell me.',p,spaced],
 ]) assert.deepEqual(replyFileTags(said,[own]),{body,paths,beside:[]},said);
});

test('a link to the web, a screen of gtmworks, code and plain words are no file',()=>{
 for(const said of ['See [site](example.com), [app](/c/acme/settings.html) and [doc](https://x.com/a.pdf).','![web](https://x.com/a.png)','[q](//x.com/a.pdf)','Social MEDIA: tips','social media: خطة',
  `\`\`\`sh\ncp ${at('a.png')} /tmp\n\`\`\``,`\`\`\`python\n${at('a.png')}\n\`\`\``,'<img src="https://x.com/a.png">'])
  assert.deepEqual(replyFileTags(said,[own]),{body:said,paths:[],beside:[]},said);
});

test('a look asks whether the file is there and its size, and carries that alone to the folder\'s listing',async()=>{
 const asked=[];
 const agent={profile,files:{download:async file=>{ asked.push(file); return {state:'found',name:'a.pdf',size:250000,body:new Uint8Array(0)}; }}};
 assert.deepEqual(await readReplyFile(agent,'a.pdf',null,{look:true}),{state:'found',name:'a.pdf',type:'application/octet-stream',body:new Uint8Array(0),size:250000});
 assert.deepEqual(asked,[{root:'work',folder:'',name:'a.pdf',look:true}]);
 assert.deepEqual(await readReplyFile(agent,'/etc/passwd.txt',null,{look:true}),{state:'missing'});
 assert.equal(asked.length,1,'a path outside the Agent\'s folders is never asked for');
});

test('a voice note\'s sound is read from the audio folder Hermes keeps for the profile, and no other sound there is (#4567)',async()=>{
 const d=drivers(); const folder=`/opt/data/profiles/${profile}/cache/audio`;
 work['audio::tts_20261224_041402_1.mp3']={type:'application/octet-stream',body:new Uint8Array([73,68,51])};
 try {
  const sound=await read(`${folder}/tts_20261224_041402_1.mp3`,d);
  assert.deepEqual([sound.state,sound.state==='found'&&sound.type],['found','audio/mpeg']);
  assert.deepEqual(d.asked.map(({folder,name,root})=>[folder,name,root]),[['','tts_20261224_041402_1.mp3','audio']]);
  d.asked.length=0;
  // A sound a person sent, another profile's folder, a folder inside, and a way out of it.
  for(const path of [`${folder}/audio_9f.ogg`,`/opt/data/profiles/ag-00000000000000000000000000000000/cache/audio/tts_1.mp3`,`${folder}/tts_x/tts_1.mp3`,`${folder}/../tts_1.mp3`])
   assert.deepEqual(await read(path,d),{state:'missing'},path);
  assert.deepEqual(d.asked,[]);
 } finally { delete work['audio::tts_20261224_041402_1.mp3']; }
});
