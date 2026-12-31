import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { heldFiles, listOnce } from '../lib/held-files.mjs';
import { replyFileTags, takeFileTags } from '../lib/media-tags.mjs';

// #4445: a model that has written one full path names the next files alone, "in the same folder". A line that is only a
// file's name is looked for in the folder of the nearest full path above it, and is a file only when that folder holds it.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {filesNamed}=await import('../lib/reply-message-files.ts');
const {heldBeside,pageMessages}=await import('../lib/conversation-messages.ts');

const profile='ag-8823e92ef312f4867aa523e5d9fd5108';
const company='a5a2f105-2513-41ea-ae23-3ac77b92f26a';
const space=`cs-${company.replaceAll('-','')}`;
const at=`/work/${profile}/design`;
const read=(text,held=[])=>replyFileTags(text,[profile],new Set(held));
/** The files folder listing of an Engine that holds `held`, and the folders it was asked for. */
const folders=held=>{ const asked=[]; return {asked,files:{list:async(folder,where,shared)=>{
 asked.push(`${shared??where}:${folder}`);
 const names=held[`${shared??where}:${folder}`];
 return names?{state:'found',entries:names.map(name=>typeof name==='string'?{name,isFolder:false}:name)}:{state:'missing',entries:null};
}}}; };

test('a name alone on its line, a list mark, bold or backticks round it, is a file of the folder of the full path above it',()=>{
 const text=`The page:\n${at}/page.html\nIn the same folder:\npage.png\n- \`page.pdf\`\n2. **Łódź page.png**\nThat is all.`;
 const beside=['page.png','page.pdf','Łódź page.png'].map(name=>`${at}/${name}`);
 const got=read(text,beside);
 assert.deepEqual(got,{paths:[`${at}/page.html`],beside,body:'The page:\nIn the same folder:\nThat is all.'});
 assert.deepEqual(read(`MEDIA:${at}/a.png\nb.png`,[`${at}/b.png`]).body,'','a tag\'s path is a full path too');
});

test('a name the folder does not hold stays exactly as written, and is no file that could not be attached',()=>{
 const text=`${at}/page.html\n\n  - **page.png**  \npage.pdf`;
 const got=read(text,[`${at}/page.pdf`]);
 assert.equal(got.body,'- **page.png**');
 assert.equal(read(`${at}/page.html\nSee:\n  - **page.png**  \nend`).body,'See:\n  - **page.png**  \nend');
 assert.deepEqual(filesNamed(7,got,{profile,held:new Set([`${at}/page.pdf`])}),{missed:[],files:[
  {id:0,name:'page.html',key:'f7-0',work:true},{id:2,name:'page.pdf',key:'f7-2',work:true}]});
});

test('a name with no full path in the reply, one above the path, one in a sentence and one in a code block are left alone',()=>{
 for(const text of ['page.png\npage.pdf',`page.png\n${at}/page.html`,`${at}/page.html\nOpen page.png first`,`${at}/page.html\n\`\`\`\npage.png\n\`\`\``,`${at}/page.html\n~~~sh\npage.png\n~~~\nDone`]) {
  assert.deepEqual(read(text,[`${at}/page.png`,`${at}/page.pdf`]).beside,[],text);
  assert.match(read(text,[`${at}/page.png`,`${at}/page.pdf`]).body,/page\.png/,text);
 }
 // Two names on one line are looked for as one, which the folder does not hold, so the line stays.
 assert.equal(read(`${at}/page.html\npage.png, page.pdf`,[`${at}/page.png`,`${at}/page.pdf`]).body,'page.png, page.pdf');
 // Outside the folders a bare path is read in, a path names no folder to look in; nor does a relative tag.
 for(const text of ['/etc/page.html\npasswd.txt','MEDIA:/opt/data/config.yaml\nauth.json','MEDIA:design/page.html\npage.png']) assert.deepEqual(read(text).beside,[],text);
});

test('words, folders and paths that are no plain file name are not looked for',()=>{
 for(const line of ['1. Done.','etc.','v2.1','design/page.png','../page.png','.env','https://example.com','page','**','- ','page.png page.pdf now'])
  assert.deepEqual(read(`${at}/page.html\n${line}`).beside,[],line);
});

test('two folders in one reply: each name is looked for in the folder of the nearest path above it',()=>{
 const shared=`/work/${space}/marketing`;
 const got=read(`${at}/page.html\none.png\n${shared}/brief.pdf\ntwo.png`);
 assert.deepEqual(got.beside,[`${at}/one.png`,`${shared}/two.png`]);
});

test('the numbers of the files named by a tag or a full path are what they were, and those named alone come after them',()=>{
 const text=`MEDIA:${at}/a.png\nb.png\n${at}/c.pdf\nd.png\nMEDIA:/etc/passwd.txt`;
 const got=read(text,[`${at}/b.png`,`${at}/d.png`]);
 assert.deepEqual(got.paths,takeFileTags(text,[profile]).paths);
 assert.deepEqual(filesNamed(3,got,{profile,held:new Set([`${at}/b.png`,`${at}/d.png`])}).files.map(each=>[each.name,each.key]),
  [['a.png','f3-0'],['c.pdf','f3-1'],['b.png','f3-3'],['d.png','f3-4']]);
 // A folder that lost one file moves no other file's number.
 assert.deepEqual(filesNamed(3,read(text,[`${at}/d.png`]),{profile,held:new Set([`${at}/d.png`])}).files.map(each=>each.key),['f3-0','f3-1','f3-4']);
 // A name given again beside its own full path is one file.
 const twice=read(`${at}/a.png\n${at}/b.png\na.png`,[`${at}/a.png`]);
 assert.deepEqual([twice.body,filesNamed(4,twice,{profile,held:new Set([`${at}/a.png`])}).files.map(each=>each.key)],['',['f4-0','f4-1']]);
 // A key's number has two digits: names past it stay words.
 const many=read([`${at}/page.html`,...Array.from({length:120},(_,n)=>`p${n}.png`)].join('\n'));
 assert.equal(many.paths.length+many.beside.length,100);
});

test('each folder is listed once, a folder of that name is no file, and a listing that fails holds nothing',async()=>{
 const shared=`/work/${space}/marketing`; const other='/work/cs-00000000000000000000000000000000/x';
 const {asked,files}=folders({'work:design':['one.png',{name:'pages.d',isFolder:true}],[`${space}:marketing`]:['two.png']});
 const held=await heldFiles([`${at}/one.png`,`${at}/gone.png`,`${at}/pages.d`,`${shared}/two.png`,`${other}/three.png`],files,{profile,company});
 assert.deepEqual([...held],[`${at}/one.png`,`${shared}/two.png`]);
 assert.deepEqual(asked,['work:design',`${space}:marketing`],'one listing a folder, and none of another Company\'s space');
 assert.deepEqual([...await heldFiles([`${at}/one.png`],{list:async()=>{ throw new Error('down'); }},{profile,company})],[]);
 assert.deepEqual([...await heldFiles([`${at}/one.png`],files,{profile,company,refuses:()=>true})],[]);
 const started=performance.now();
 assert.deepEqual([...await heldFiles([`${at}/one.png`],{list:()=>new Promise(()=>{})},{profile,company})],[]);
 assert.ok(performance.now()-started<10000,'a listing that never answers does not hold the chat back');
 const once=folders({'work:design':['one.png']}); const list=listOnce({profile,files:once.files});
 await list('design','work'); await list('design','work');
 assert.equal(once.asked.length,1);
});

let row=0;
const stored=text=>[{role:'user',content:'show me',id:++row,timestamp:1700000000+row},{role:'assistant',content:text,finish_reason:'stop',id:++row,timestamp:1700000000+row}];
test('a private Conversation\'s reply hands over the files its folder holds by their names, and asks for no folder when no line is a name alone',async()=>{
 const messages=stored(`The page is ready:\n${at}/page.html\nIn the same folder:\npage.png\nmissing.pdf`);
 const {asked,files}=folders({'work:design':['page.html','page.png']});
 const held=await heldBeside(messages,{profile,files},company);
 assert.deepEqual([[...held],asked],[[`${at}/page.png`],['work:design']]);
 const message=pageMessages(messages,[],[],'Lead',{profile,held,socket:true},true).find(each=>each.author==='agent');
 assert.equal(message.body,'The page is ready:\nIn the same folder:\nmissing.pdf');
 assert.deepEqual(message.files.map(each=>[each.name,!!each.image]),[['page.html',false],['page.png',true]]);
 assert.deepEqual(message.missed??[],[]);
 const plain=folders({});
 assert.equal((await heldBeside(stored(`Here: ${at}/page.html and no more`),{profile,files:plain.files},company)).size,0);
 assert.deepEqual(plain.asked,[]);
});
