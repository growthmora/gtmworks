import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withNoEngine, engineServing } from './engine-records.mjs';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { readAgentFile } from '../lib/engine/files.mjs';
import { agentFilePreview } from '../lib/agent-files.mjs';
import { csvRows, csvTable, filePreviewKind } from '../lib/file-preview.mjs';
import { sheetPreview } from '../lib/attachment-preview.mjs';
import { xlsx, zip } from '../docs/engine-probes/conversation-socket/attach-files.mjs';

// A file of an Agent's Library opens in a read-only preview (#195): a raster picture, text or Markdown as plain text, a
// CSV as its first rows, or its icon and a download. The text comes from the Engine's own preview (`/api/fs/read-text`,
// 512 KB with its whole size and whether more follows) through the same path guard and the same Roles as #194, and a
// vector or page is never handed any inline content.
const company='10000000-0000-0000-0000-000000000001';
const otherCompany='10000000-0000-0000-0000-000000000002';
const agent='3a000000-0000-0000-0000-000000000021';
const otherAgent='3a000000-0000-0000-0000-000000000041';
const person='9a000000-0000-0000-0000-000000000001';
const profile=`ag-${agent.replaceAll('-','')}`;
const otherProfile=`ag-${otherAgent.replaceAll('-','')}`;
const home=`/opt/data/profiles/${profile}`;
// The Agent's own folder in the Company's work folder (#395): listed on the Engine's read-only mount, its text read in
// the work sandbox, where the folder is /work/<profile>.
const work=`/opt/data/work/${profile}`;
const sandbox=`/work/${profile}`;
// The folder the Engine writes a generated image into (#353; agent/provider_media.py, GENERATED_SUBDIR, cache_dir).
const images=`${home}/cache/generated/images`;
const mtime=1763500000;

const require=createRequire(import.meta.url);
const [permissions,service]=[await import('../lib/route-permissions.mjs'),await import('../lib/agent-files.mjs')];
// Execute a real route with only its I/O replaced; no server and no database (as agent-files.test.mjs does).
function load(file,imports,globals={}) {
 const exports={};
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 runInNewContext(outputText,{exports,require:name=>imports[name]??require(name.replace(/^@\//,'../')),URL,URLSearchParams,Error,Response,Request,Headers,process,...globals});
 return exports;
}

async function engine() {
 const fake=await engineServing(company);
 for(const name of [profile,otherProfile]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.files.set(work,[]);
 return {fake,at:{address:fake.address,managementAddress:fake.managementAddress,profile,key:'test-only-key'}};
}
const texts=fake=>fake.settings.managementRequests.filter(request=>String(request.path).startsWith('/api/fs/read-text'));

function database({role='owner',agents=[{agent,name:'Lead',connection:'c',profile,main:true,own:true}],signedIn=person,companyRow={id:company}}={}) {
 const asked=[];
 const chain=(/** @type {string} */ table)=>{ const at={select:()=>at,eq:()=>at,is:()=>at,maybeSingle:async()=>({data:table==='members'&&role?{role}:table==='companies'?companyRow:null,error:null})}; return at; };
 const db={auth:{getUser:async()=>({data:{user:signedIn?{id:signedIn}:null}})},
  from:(/** @type {string} */ table)=>chain(table),
  rpc:async(/** @type {string} */ name,/** @type {any} */ given)=>{ asked.push(name);
   if(name==='company_app_agents') return {data:given.c===company?agents:[],error:null};
   return {data:null,error:{message:`unexpected ${name}`}}; }};
 return {db,asked};
}
// One file in the work folder, with its bytes.
async function withFile(fake,name,body,type) {
 fake.settings.files.set(work,[{name,size:Buffer.byteLength(body),mtime}]);
 fake.settings.fileBytes.set(`${work}/${name}`,{body,type});
}

test('the preview kind: a raster is a picture, text and Markdown are text, a CSV is a table, and a vector or page is neither', () => {
 for(const type of ['image/png','image/jpeg','image/gif','image/webp']) assert.equal(filePreviewKind('shot',/** @type {any} */(type)),'image',type);
 assert.equal(filePreviewKind('shot.png','image/png'),'image');
 for(const name of ['note.txt','note.md','note.markdown']) assert.equal(filePreviewKind(name,'application/octet-stream'),'text',name);
 assert.equal(filePreviewKind('note.md','text/markdown'),'text');
 assert.equal(filePreviewKind('rows.csv','text/csv'),'table');
 assert.equal(filePreviewKind('rows.csv','application/octet-stream'),'table');
 // A workbook is a sheet; a vector image, a page and a JSON are downloaded only: nothing of them is ever drawn.
 assert.equal(filePreviewKind('sheet.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),'sheet');
 assert.equal(filePreviewKind('sheet.xlsx','application/octet-stream'),'sheet');
 for(const [name,type] of [['logo.svg','image/svg+xml'],['page.html','text/html'],['data.json','application/json']]) assert.equal(filePreviewKind(name,type),'none',name);
});

test('a workbook is read as its first sheet\'s rows, counted, with its date cells as the day they stand for (#1641)', async () => {
 const rows=[['Lecture','Date','Price'],...Array.from({length:19},(_,at)=>[`Lecture ${at+1}`,46026+at*7,299])];
 const sheet=await sheetPreview(new Uint8Array(xlsx(rows)),8);
 assert.deepEqual(sheet,{rows:rows.slice(0,8).map(row=>row.map(String)),total:20,sheets:1});
 // A date is a serial number whose style says it is one: the style's format draws it as its day, and a number with no
 // such style keeps the digits the file holds. The workbook has two sheets and the first one is read.
 const book=zip({
  'xl/workbook.xml':'<workbook><sheets><sheet name="Plan" sheetId="1" r:id="rId1"/><sheet name="Notes" sheetId="2" r:id="rId2"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="rId1" Target="worksheets/first.xml"/><Relationship Id="rId2" Target="worksheets/second.xml"/></Relationships>',
  'xl/styles.xml':'<styleSheet><numFmts count="2"><numFmt numFmtId="164" formatCode="0 &quot;days&quot;"/><numFmt numFmtId="165" formatCode="[h]:mm"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>',
  'xl/worksheets/first.xml':'<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Date</t></is></c><c r="B1" t="inlineStr"><is><t>Price</t></is></c></row><row r="2"><c r="A2" s="1"><v>46026</v></c><c r="B2"><v>299</v></c></row><row r="3"><c r="A3" s="2"><v>46027</v></c></row><row r="4"><c r="A4" s="3"><v>1.5</v></c></row><row r="5"><c r="A5" s="1"><v>46026.9999</v></c></row><row r="6"><c r="A6" t="inlineStr"><is><t>ok</t></is></c><c r="ZZZZZZ6"><v>1</v></c><c r="XFE6"><v>2</v></c></row></sheetData></worksheet>',
  'xl/worksheets/second.xml':'<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>',
 });
 const plan=await sheetPreview(new Uint8Array(book),8);
 assert.deepEqual(plan?.rows[1],['2026-01-04','299']);
 // The custom format's own quoted word is no date letter: its cell keeps the number.
 assert.deepEqual(plan?.rows[2],['46027']);
 // An elapsed-hour format is a duration, not the day 1899-12-30, and a date-only cell keeps its whole day when the
 // fraction would round into the next one.
 assert.deepEqual(plan?.rows[3],['1.5']);
 assert.deepEqual(plan?.rows[4],['2026-01-04']);
 // A cell past a sheet's own last column (XFD) is never made into an index of the row, so no name can grow the array.
 assert.deepEqual(plan?.rows[5],['ok']);
 assert.equal(plan?.sheets,2);
 // Bytes that are not a workbook, and a workbook with no sheet part, are not a sheet at all.
 assert.equal(await sheetPreview(new Uint8Array(Buffer.from('not a zip')),8),null);
 assert.equal(await sheetPreview(new Uint8Array(zip({'xl/workbook.xml':'<workbook/>'})),8),null);
 // A sheet whose part is larger than a preview reads, and one whose first rows hold more text than a preview draws, are
 // its icon and Download rather than a count of half of them.
 const huge='<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>';
 assert.equal(await sheetPreview(new Uint8Array(zip({'xl/workbook.xml':'<workbook><sheets><sheet r:id="rId1"/></sheets></workbook>','xl/worksheets/sheet1.xml':`${huge}${'a'.repeat(4*1024*1024+1)}</t></is></c></row></sheetData></worksheet>`})),8),null);
 assert.equal(await sheetPreview(new Uint8Array(zip({'xl/workbook.xml':'<workbook><sheets><sheet r:id="rId1"/></sheets></workbook>','xl/worksheets/sheet1.xml':`${huge}${'a'.repeat(512*1024+1)}</t></is></c></row></sheetData></worksheet>`})),8),null);
});

test('a CSV is read as its rows, quotes and all, and only its first rows are kept', () => {
 assert.deepEqual(csvRows('name,spend\nA,10\nB,20\n'),[['name','spend'],['A','10'],['B','20']]);
 assert.deepEqual(csvRows('name,note\n"Lead, Q4","says ""hi"""\n'),[['name','note'],['Lead, Q4','says "hi"']]);
 const many=Array.from({length:50},(_,at)=>`row ${at}`).join('\n');
 assert.equal(csvRows(many,5).length,5);
 assert.equal(csvRows(many,5)[4][0],'row 4');
 assert.deepEqual(csvRows(''),[]);
});

test('a CSV that starts with a byte-order mark, as one written for Excel does, has no mark in its first cell (#1605)', () => {
 assert.deepEqual(csvRows('\uFEFFالتاريخ,اليوم\n2026-12-05,السبت\n'),[['التاريخ','اليوم'],['2026-12-05','السبت']]);
 assert.deepEqual(csvRows('\uFEFF"name",spend\n'),[['name','spend']]);
 // Only the text's very first character is the mark: one inside a field is the field's own.
 assert.deepEqual(csvRows('a,\uFEFFb\n'),[['a','\uFEFFb']]);
});

test('a CSV\'s table is its header and first 7 rows, counted out of all its rows, a blank line counting for none (#1604)', () => {
 const plan = `day,post\n${Array.from({ length: 14 }, (_, at) => `d${at + 1},p${at + 1}\n`).join('')}\n`;
 const table = csvTable(plan);
 assert.deepEqual(table.head, ['day', 'post']);
 assert.deepEqual(table.rows.map(row => row[0]), ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7']);
 assert.equal(table.total, 14);
 // A week, a blank line inside it and two at its end, is drawn whole and counted as 7.
 const week = csvTable('day,post\nd1,p1\n\nd2,p2\nd3,p3\nd4,p4\nd5,p5\nd6,p6\nd7,p7\n\n\n');
 assert.equal(week.rows.length, 7);
 assert.equal(week.total, 7);
 // A record of one empty quoted field is a row, not a blank line (CodeRabbit on #1974).
 const quoted = csvTable('name\n""\na\nb\nc\nd\ne\nf\ng\n');
 assert.deepEqual(quoted.head, ['name']);
 assert.equal(quoted.total, 8);
 assert.deepEqual(quoted.rows.map(row => row[0]), ['', 'a', 'b', 'c', 'd', 'e', 'f']);
 // So is one on the last line, with no line end after it.
 const last = csvTable('name\na\nb\nc\nd\ne\nf\ng\n""');
 assert.equal(last.total, 8);
 assert.deepEqual(last.rows.map(row => row[0]), ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
 assert.equal(csvTable('name\na\n\n').total, 1);
 // One line is rows with no header; nothing is nothing.
 assert.deepEqual(csvTable('a,b\n'), { head: null, rows: [['a', 'b']], total: 1 });
 assert.deepEqual(csvTable(''), { head: null, rows: [], total: 0 });
});

test('a file\'s first part is read through the Engine, with its type, its whole size and whether more follows, and a binary has no text', async () => {
 const {fake,at}=await engine();
 try {
  const text='# Brief\n\nSell more.\n';
  await withFile(fake,'brief.md',text,'text/markdown');
  assert.deepEqual(await readAgentFile(at,{name:'brief.md'}),{state:'found',name:'brief.md',type:'text/markdown',byteSize:Buffer.byteLength(text),truncated:false,text});
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/fs/read-text?path=${encodeURIComponent(`${sandbox}/brief.md`)}&profile=${profile}`));
  // A folder inside the work folder is read by its relative name.
  fake.settings.files.set(`${work}/reports`,[{name:'q3.csv',size:9,mtime}]);
  fake.settings.fileBytes.set(`${work}/reports/q3.csv`,{body:'a,b\n1,2\n',type:'text/csv'});
  assert.equal((await readAgentFile(at,{folder:'reports',name:'q3.csv'})).state,'found');
  // A picture is binary, and its bytes are never handed on as text.
  fake.settings.files.set(work,[{name:'shot.png',size:8,mtime}]);
  fake.settings.fileBytes.set(`${work}/shot.png`,{body:new Uint8Array([137,80,78,71,0,1,2,3]),type:'image/png'});
  const shot=await readAgentFile(at,{name:'shot.png'});
  assert.deepEqual(shot,{state:'found',name:'shot.png',type:'image/png',byteSize:8,truncated:false,text:null});
  // A long file keeps its whole size and says that more follows.
  const long='a'.repeat(600*1024);
  fake.settings.files.set(work,[{name:'long.txt',size:long.length,mtime}]);
  fake.settings.fileBytes.set(`${work}/long.txt`,{body:long,type:'text/plain'});
  const cut=await readAgentFile(at,{name:'long.txt'});
  assert.equal(cut.state,'found');
  if(cut.state==='found') { assert.equal(cut.byteSize,long.length); assert.equal(cut.truncated,true); assert.equal(cut.text?.length,512*1024); }
  // A file no longer holds, an Engine that cannot be read and a refused key are each told apart from empty text.
  fake.settings.files.set(work,[]);
  assert.deepEqual(await readAgentFile(at,{name:'brief.md'}),{state:'missing'});
  assert.deepEqual(await readAgentFile({...at,key:'another-key'},{name:'brief.md'}),{state:'refused'});
  assert.deepEqual(await readAgentFile({...at,profile:'ag-nothing'},{name:'brief.md'}),{state:'missing'});
 } finally { await fake.close(); }
});

test('a file the Engine read from a path other than the one asked for is missing, and its text is never handed on', async () => {
 const {fake,at}=await engine();
 try {
  const text='# Brief\n\nSell more.\n';
  await withFile(fake,'brief.md',text,'text/markdown');
  // The link was swapped between the folder's listing and the read: the Engine says which file it actually read.
  fake.settings.resolved.set(`${sandbox}/brief.md`,'/etc/passwd');
  assert.deepEqual(await readAgentFile(at,{name:'brief.md'}),{state:'missing'});
  fake.settings.resolved.delete(`${sandbox}/brief.md`);
  assert.equal((await readAgentFile(at,{name:'brief.md'})).state,'found');
 } finally { await fake.close(); }
});

test('a path or name that could leave the work folder is refused before the Engine is asked for its text', async () => {
 const {fake,at}=await engine();
 try {
  for(const bad of ['..','../..','a/../b','/etc/passwd','C:\\\\windows','a\\\\b','.hidden','a\u0000b','x'.repeat(129),'a/b',42,null,{}]) {
   assert.deepEqual(await readAgentFile(at,{name:/** @type {any} */(bad)}),{state:'invalid'},String(bad));
  }
  for(const bad of ['..','../..','a/../b','/etc/passwd','C:\\\\windows','a\\\\b','.hidden','a\u0000b','x'.repeat(129),42,null,{}]) {
   assert.deepEqual(await readAgentFile(at,{folder:/** @type {any} */(bad),name:'brief.md'}),{state:'invalid'},String(bad));
  }
  assert.equal(texts(fake).length,0,'the Engine was never asked');
  // A link out of the folder, and a folder named as a file, are not a file to read.
  fake.settings.files.set(work,[{name:'passwd',size:9,mtime,resolves:'/etc/passwd'},{name:'reports',isFolder:true}]);
  assert.deepEqual(await readAgentFile(at,{name:'passwd'}),{state:'missing'});
  assert.deepEqual(await readAgentFile(at,{name:'reports'}),{state:'invalid'});
  assert.equal(texts(fake).length,0);
 } finally { await fake.close(); }
});

test('the preview service reads one Agent\'s file for the Company that sees it, and hands on no content it would not draw', async () => {
 const {fake,at}=await engine();
 try {
  const text='# Brief\n\nSell more.\n';
  await withFile(fake,'brief.md',text,'text/markdown');
  assert.deepEqual(await agentFilePreview(database().db,{company,agent,name:'brief.md'}),{state:'found',preview:{name:'brief.md',kind:'text',type:'text/markdown',byteSize:Buffer.byteLength(text),truncated:false,text}});
  // A CSV is a table; a picture is drawn from the download route and carries no text here.
  await withFile(fake,'q3.csv','name,spend\nA,10\n','text/csv');
  assert.equal((await agentFilePreview(database().db,{company,agent,name:'q3.csv'})).preview?.kind,'table');
  // An Excel workbook is a sheet: its first row the head, the rows under it counted, from its own bytes read whole
  // through the download's guard and never asked of the text read (#1641).
  const sheetType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const planRows=[['Lecture','Date','Price'],...Array.from({length:9},(_,at)=>[`Lecture ${at+1}`,`2027-01-0${at+1}`,String(299+at)])];
  await withFile(fake,'plan.xlsx',xlsx(planRows),sheetType);
  const sheetReads=texts(fake).length;
  const plan=await agentFilePreview(database().db,{company,agent,name:'plan.xlsx'});
  assert.equal(plan.state,'found');
  assert.equal(plan.preview?.kind,'sheet');
  assert.deepEqual(plan.preview?.sheet,{head:planRows[0],rows:planRows.slice(1,8),total:9,sheets:1});
  assert.equal(texts(fake).length,sheetReads,'a workbook is never read as text');
  // A workbook this cannot read is its icon and Download, not an error.
  await withFile(fake,'broken.xlsx','not a zip',sheetType);
  assert.equal((await agentFilePreview(database().db,{company,agent,name:'broken.xlsx'})).preview?.kind,'none');
  await withFile(fake,'shot.png',new Uint8Array([137,80,78,71,0,1]),'image/png');
  assert.deepEqual((await agentFilePreview(database().db,{company,agent,name:'shot.png'})).preview,{name:'shot.png',kind:'image',type:'image/png',byteSize:6,truncated:false,text:null});
  // A raster over the Engine's read ceiling is still drawn: its listed size answers, and no read-text is asked for it.
  fake.settings.files.set(work,[{name:'big.png',size:700*1024,mtime}]);
  const before=texts(fake).length;
  assert.deepEqual((await agentFilePreview(database().db,{company,agent,name:'big.png'})).preview,{name:'big.png',kind:'image',type:'image/png',byteSize:700*1024,truncated:false,text:null});
  assert.equal(texts(fake).length,before,'a picture is answered from the listing, with no read-text');
  // A vector image and a page are never handed content; their answer is the listing's too, so no read-text is asked.
  await withFile(fake,'logo.svg','<svg onload="alert(1)"></svg>','image/svg+xml');
  assert.deepEqual((await agentFilePreview(database().db,{company,agent,name:'logo.svg'})).preview,{name:'logo.svg',kind:'none',type:'application/octet-stream',byteSize:29,truncated:false,text:null});
  await withFile(fake,'page.html','<script>alert(1)</script>','text/html');
  assert.deepEqual((await agentFilePreview(database().db,{company,agent,name:'page.html'})).preview,{name:'page.html',kind:'none',type:'application/octet-stream',byteSize:25,truncated:false,text:null});
  assert.equal(texts(fake).length,before,'none of the three asks the Engine for text');
  // A hidden Agent, another Company's Agent and no Engine each find nothing.
  assert.deepEqual(await agentFilePreview(database({agents:[]}).db,{company,agent,name:'brief.md'}),{state:'missing',preview:null});
  assert.deepEqual(await agentFilePreview(database().db,{company:otherCompany,agent,name:'brief.md'}),{state:'missing',preview:null});
  assert.deepEqual(await withNoEngine(company,()=>agentFilePreview(database().db,{company,agent,name:'brief.md'})),{state:'missing',preview:null});
  // A generated image (#353) previews from its own root as any other raster does, with no read of its bytes.
  fake.settings.images.set(profile,[{name:'promo.png',size:8,mtime}]);
  const reads=texts(fake).length;
  assert.deepEqual((await agentFilePreview(database().db,{company,agent,root:'images',name:'promo.png'})).preview,{name:'promo.png',kind:'image',type:'image/png',byteSize:8,truncated:false,text:null});
  assert.equal(texts(fake).length,reads,'a picture is answered from the listing');
  // Text in the generated images folder is read on the Engine's own disk, where only the Engine writes, cut to the same
  // first part, and never asked of the sandbox.
  fake.settings.images.set(profile,[{name:'promo.png',size:8,mtime},{name:'prompt.txt',size:5,mtime}]);
  fake.settings.fileBytes.set(`${images}/prompt.txt`,{body:'A cat',type:'text/plain'});
  assert.deepEqual((await agentFilePreview(database().db,{company,agent,root:'images',name:'prompt.txt'})).preview,{name:'prompt.txt',kind:'text',type:'text/plain',byteSize:5,truncated:false,text:'A cat'});
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/files/download?path=${encodeURIComponent(`${images}/prompt.txt`)}`));
  assert.equal(texts(fake).length,reads,'the sandbox is never asked for a generated file');
  // A root that is neither work nor images is refused before the Engine is asked.
  assert.deepEqual(await agentFilePreview(database().db,{company,agent,root:'elsewhere',name:'promo.png'}),{state:'invalid',preview:null});
 } finally { await fake.close(); }
});

test('the read route answers an Owner and a Manager, and a Contributor, a Viewer, another Company\'s Agent and a path outside the folder get no content', async () => {
 const {fake,at}=await engine();
 try {
  const text='# Brief\n\nSell more.\n';
  await withFile(fake,'brief.md',text,'text/markdown');
  process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
  const {NextRequest}=require('next/server');
  const drivers={agentFilePreview:(/** @type {any} */ db,/** @type {any} */ request)=>service.agentFilePreview(db,{...request})};
  const route=(/** @type {any} */ db)=>load('app/api/agent-files/preview/route.ts',{
   '@/lib/supabase':{supabase:async()=>db},
   '@/lib/route-permissions.mjs':permissions,
   '@/lib/agent-files.mjs':drivers,
  }).GET;
  const ask=(/** @type {Function} */ GET,/** @type {Record<string,string>} */ query)=>GET(new NextRequest(`http://app.test/api/agent-files/preview?${new URLSearchParams(query)}`));
  for(const role of ['owner','manager']) {
   const response=await ask(route(database({role}).db),{company,agent,name:'brief.md'});
   assert.equal(response.status,200,role);
   assert.deepEqual(await response.json(),{name:'brief.md',kind:'text',type:'text/markdown',byteSize:Buffer.byteLength(text),truncated:false,text});
   assert.equal(response.headers.get('cache-control'),'no-store');
  }
  assert.equal((await ask(route(database().db),{company,agent,name:'brief.md'})).status,200);
  // An Excel workbook's first sheet is drawn as the same kind of table, through the preview route (#1641).
  await withFile(fake,'plan.xlsx',xlsx([['Lecture','Price'],['One','299'],['Two','349']]),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const sheet=await ask(route(database().db),{company,agent,name:'plan.xlsx'});
  assert.equal(sheet.status,200);
  const sheetAnswer=await sheet.json();
  assert.equal(sheetAnswer.kind,'sheet');
  assert.deepEqual(sheetAnswer.sheet,{head:['Lecture','Price'],rows:[['One','299'],['Two','349']],total:2,sheets:1});
  // An SVG's answer carries no inline content at all.
  await withFile(fake,'logo.svg','<svg onload="alert(1)"></svg>','image/svg+xml');
  const svg=await ask(route(database().db),{company,agent,name:'logo.svg'});
  assert.equal(svg.status,200);
  assert.deepEqual(await svg.json(),{name:'logo.svg',kind:'none',type:'application/octet-stream',byteSize:29,truncated:false,text:null});
  // A Contributor and a Viewer are refused before the Agent list is read.
  for(const role of ['contributor','viewer']) {
   const given=database({role});
   assert.equal((await ask(route(given.db),{company,agent,name:'brief.md'})).status,403,role);
   assert.deepEqual(given.asked,[],'a Role below Manager never reaches the Agent list');
  }
  // A signed-out reader, a hidden Agent and another Company's Agent get nothing.
  assert.equal((await ask(route(database({signedIn:null}).db),{company,agent,name:'brief.md'})).status,401);
  assert.equal((await ask(route(database({agents:[]}).db),{company,agent,name:'brief.md'})).status,404);
  const elsewhere=database({companyRow:{id:otherCompany},agents:[{agent,name:'Elsewhere',connection:'c',profile:otherProfile,main:true,own:true}]});
  assert.equal((await ask(route(elsewhere.db),{company:otherCompany,agent,name:'brief.md'})).status,404);
  // A missing name, a name that could leave the folder and a folder that could too are refused with no text read.
  const before=texts(fake).length;
  // A generated image (#353) previews by its own root, and a root that is neither of the Library's is refused with no
  // Engine answer and no text read.
  fake.settings.images.set(profile,[{name:'promo.png',size:8,mtime}]);
  const generated=await ask(route(database().db),{company,agent,root:'images',name:'promo.png'});
  assert.equal(generated.status,200);
  assert.deepEqual(await generated.json(),{name:'promo.png',kind:'image',type:'image/png',byteSize:8,truncated:false,text:null});
  assert.equal(texts(fake).length,before,'a picture is answered from the listing');
  assert.equal((await ask(route(database().db),{company,agent,root:'elsewhere',name:'promo.png'})).status,400);
  assert.equal(texts(fake).length,before);
  assert.equal((await ask(route(database().db),{company,agent})).status,400);
  assert.equal((await ask(route(database().db),{company,agent,name:'../../etc/passwd'})).status,400);
  assert.equal((await ask(route(database().db),{company,agent,folder:'../secret',name:'brief.md'})).status,400);
  assert.equal(texts(fake).length,before,'the Engine was never asked for text');
  // No answer carries an Engine address or a path on its disk.
  const answer=JSON.stringify(await (await ask(route(database().db),{company,agent,name:'brief.md'})).json());
  assert.ok(!answer.includes(fake.address)&&!answer.includes('/opt/'),'no address and no path');
  // A stopped work sandbox is named as such, apart from an Engine whose folder cannot be read at all (#395).
  await withFile(fake,'brief.md',text,'text/markdown');
  fake.settings.sandboxDown=true;
  const stopped=await ask(route(database().db),{company,agent,name:'brief.md'});
  assert.equal(stopped.status,503);
  assert.deepEqual(await stopped.json(),{error:'workSandboxNotRunning'});
  fake.settings.filesUnreadable.add(work);
  const unread=await ask(route(database().db),{company,agent,name:'brief.md'});
  assert.equal(unread.status,503);
  assert.deepEqual(await unread.json(),{error:'agentLibraryUnreadable'});
 } finally { await fake.close(); }
});
