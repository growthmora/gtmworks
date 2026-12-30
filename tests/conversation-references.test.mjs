import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkReferences, letImagesGo, oneSendAtATime, prepareAttachments, prepareReferences, referenceEngine, stagedReferences, toolsOf, workEntries } from '../lib/conversation-references.mjs';
import { leadingReferences, referenceText, referenceWords, referencesIn, sameSentWords } from '../lib/reference-text.mjs';
import { conversationTitle } from '../lib/conversation-title.mjs';

// "@" in a private Conversation (#1501): a reference is written as the Engine's own (agent/context_references.py's
// REFERENCE_PATTERN, with Desktop's @image: and @tool:), a path is one inside the Agent's own work folder or is refused,
// @git:, @diff and @staged wait for their lock, and a file or folder reaches the Engine staged with its own file.attach.

test('a reference is read as Hermes reads it: quoted values, trailing punctuation and an unbalanced closer left out',()=>{
 assert.deepEqual(referencesIn('see @file:brief.md, then @url:https://example.com/a).').map(each=>[each.kind,each.target,each.raw]),
  [['file','brief.md','@file:brief.md'],['url','https://example.com/a','@url:https://example.com/a']]);
 assert.deepEqual(referencesIn('@file:`spring plan/notes (v2).md` please').map(each=>each.target),['spring plan/notes (v2).md']);
 assert.deepEqual(referencesIn('mail me at omar@file:x and @diff and @staged').map(each=>each.kind),['diff','staged']);
 assert.equal(referenceText('file','spring plan/a.md'),'@file:`spring plan/a.md`');
 assert.equal(referenceText('folder','reports/'),'@folder:reports');
 // A value whose end Hermes would leave out is quoted, so it is read back whole.
 for(const value of ['https://example.com/report!','https://example.com/a)']) {
  assert.equal(referencesIn(referenceText('url',value))[0].target,value);
 }
 assert.equal(referenceText('url','https://example.com/report'),'@url:https://example.com/report');
 assert.equal(referenceText('url','https://example.com/x'),'@url:https://example.com/x');
});

test('a path outside the Agent\'s own folder is refused, and git, diff and staged wait for their lock; Try again keeps the files the Engine staged',()=>{
 for(const raw of ['@file:/etc/passwd','@file:../other/MEMORY.md','@folder:reports/../..','@file:.env','@image:a\\b.png'])
  assert.equal(checkReferences(`look at ${raw}`).state,'outside',raw);
 for(const raw of ['@git:3','@diff','@staged']) assert.equal(checkReferences(`${raw} now`).state,'locked',raw);
 assert.equal(checkReferences('@url:javascript:alert(1)').state,'invalid');
 assert.equal(checkReferences('@image:brief.md').state,'invalid');
 // Try again sends the Conversation's own stored message, whose files the Engine staged: those stay as the Engine named
 // them, and are neither read nor staged again; any other absolute path is still refused, a new message's staged path too.
 const stored='@file:/opt/data/profiles/co-1/attachments/brief.md @image:shots/a.png what does it say?';
 assert.equal(checkReferences(stored).state,'outside');
 assert.deepEqual(checkReferences(stored,{kept:true}).state==='ok'&&checkReferences(stored,{kept:true}).references.map(each=>each.kind),['image']);
 assert.equal(checkReferences('@file:/etc/passwd again',{kept:true}).state,'outside');
 assert.deepEqual(checkReferences('@file:attachments/brief.md again',{kept:true}).state==='ok'&&checkReferences('@file:attachments/brief.md again',{kept:true}).references,[]);
 // An edit keeps only the staged files its stored row named (#1504): those stay as they are, wherever they are in the
 // words; another staged path is refused, and a relative path is a new reference of the work folder.
 const row=new Set(['/opt/data/profiles/co-1/attachments/brief.md']);
 assert.deepEqual(stagedReferences('@file:attachments/a.md words @file:/opt/data/profiles/co-1/attachments/brief.md @url:https://example.com'),new Set(['attachments/a.md',...row]));
 assert.deepEqual(checkReferences('new words @file:/opt/data/profiles/co-1/attachments/brief.md',{kept:row}).state==='ok'&&checkReferences('new words @file:/opt/data/profiles/co-1/attachments/brief.md',{kept:row}).references,[]);
 assert.equal(checkReferences('@file:/opt/data/profiles/co-1/attachments/other.md',{kept:row}).state,'outside');
 assert.deepEqual(checkReferences('@file:attachments/brief.md again',{kept:row}).state==='ok'&&checkReferences('@file:attachments/brief.md again',{kept:row}).references.map(each=>each.target),['attachments/brief.md']);
 const ok=checkReferences('@file:plans/brief.md @folder:reports @image:shots/a.png @url:https://example.com @tool:web words');
 assert.equal(ok.state,'ok');
});

const files=(tree)=>({
 list:async folder=>folder in tree?{state:'found',entries:tree[folder]}:{state:'missing',entries:null},
 download:async({folder,name})=>{ const entry=(tree[folder]??[]).find(each=>each.name===name&&!each.isFolder); return entry?{state:'found',name,type:entry.type??'text/markdown',size:entry.body.length,body:new TextEncoder().encode(entry.body)}:{state:'missing'}; },
});

test('a file and a folder are staged on the Engine and named by the reference it answered; an image goes with the Turn, last; a link and a tool stay',async()=>{
 const tree={'':[{name:'plans',isFolder:true,size:null,time:null}],plans:[{name:'brief.md',isFolder:false,size:9,time:null,body:'REPLY yes'},{name:'a.png',isFolder:false,size:3,time:null,type:'image/png',body:'png'}]};
 const staged=[];
 const attach=async item=>{ staged.push({...item,body:new TextDecoder().decode(item.body)}); return {state:'attached',ref:item.image?`/opt/data/profiles/p/images/${item.name}`:`@file:/opt/data/profiles/p/attachments/${item.name}`}; };
 const detach=async()=>{};
 const ready=await prepareReferences({files:files(tree),attach,detach},'@file:plans/brief.md @folder:plans @image:plans/a.png @url:https://example.com/x @tool:web read these');
 assert.deepEqual(ready,{state:'ready',text:'@file:/opt/data/profiles/p/attachments/brief.md @file:/opt/data/profiles/p/attachments/plans-folder.txt @image:plans/a.png @url:https://example.com/x @tool:web read these',images:['/opt/data/profiles/p/images/a.png'],
  names:new Map([['@file:plans/brief.md','@file:/opt/data/profiles/p/attachments/brief.md'],['@folder:plans','@file:/opt/data/profiles/p/attachments/plans-folder.txt']])});
 assert.deepEqual(staged.map(each=>[each.name,each.image]),[['brief.md',false],['plans-folder.txt',false],['a.png',true]]);
 assert.match(staged[1].body,/The folder plans\/ of your work folder holds:\n- brief.md \(9 B\)\n- a.png/);
 // A file the folder no longer holds is not sent; nor is a path outside it, which is never read.
 // Every reference is read before anything is staged: a file the folder no longer holds stages nothing, an image
 // before it included, so no image waits for the next message.
 staged.length=0;
 assert.equal((await prepareReferences({files:files(tree),attach,detach},'@image:plans/a.png @file:plans/gone.md')).state,'missing');
 assert.deepEqual(staged,[]);
 // A retry scheduled at a rate limit's reset is let go before an image is staged, so it never carries the message's
 // image (#1501, Codex); a message with no image leaves it scheduled.
 const order=[]; const held={...files(tree)};
 const holding=async item=>{ order.push(item.name); return attach(item); };
 await prepareReferences({files:held,attach:holding,detach,hold:()=>{ order.push('hold'); }},'@file:plans/brief.md @image:plans/a.png look');
 assert.deepEqual(order,['brief.md','hold','a.png']);
 order.length=0;
 await prepareReferences({files:held,attach:holding,detach,hold:()=>{ order.push('hold'); }},'@file:plans/brief.md look');
 assert.deepEqual(order,['brief.md']);
 // The Conversation's staging lets go of its own Conversation's retry.
 const asked=[];
 referenceEngine({files:{list:async()=>null,download:async()=>null},turns:{attach:async()=>null,detach:async()=>null,letRetryGo:held=>{ asked.push(held); }}},'c-1').hold();
 assert.deepEqual(asked,[{conversation:'c-1'}]);
 staged.length=0;
 // An image the Engine would not take lets go of those it took for the same message.
 const letGo=[]; let images=0;
 const half=async item=>item.image&&++images>1?{state:'refused'}:attach(item);
 const tree2={...tree,plans:[...tree.plans,{name:'b.png',isFolder:false,size:3,time:null,type:'image/png',body:'png'}]};
 assert.equal((await prepareReferences({files:files(tree2),attach:half,detach:async path=>{ letGo.push(path); }},'@image:plans/a.png @image:plans/b.png look')).state,'unreachable');
 assert.deepEqual(letGo,['/opt/data/profiles/p/images/a.png']);
 let read=false;
 assert.equal((await prepareReferences({files:{list:async()=>{ read=true; return {state:'found',entries:[]}; },download:async()=>{ read=true; return {state:'missing'}; }},attach,detach},'@file:../x')).state,'outside');
 assert.equal(read,false);
 // The same file named again is read and staged once; what one message reads is bounded in all, not only each file.
 let downloads=0; staged.length=0;
 const counted={...files(tree),download:async file=>{ downloads++; return files(tree).download(file); }};
 const twice=await prepareReferences({files:counted,attach,detach},'@file:plans/brief.md and @file:plans/brief.md');
 assert.equal(twice.state==='ready'&&twice.text,'@file:/opt/data/profiles/p/attachments/brief.md and @file:/opt/data/profiles/p/attachments/brief.md');
 assert.equal(downloads,1); assert.equal(staged.length,1);
 const big='x'.repeat(3*1024*1024);
 const large={'':[1,2,3,4,5,6].map(n=>({name:`${n}.md`,isFolder:false,size:big.length,time:null,body:big}))};
 staged.length=0;
 const all=await prepareReferences({files:files(large),attach,detach},[1,2,3,4,5,6].map(n=>`@file:${n}.md`).join(' '));
 assert.deepEqual(all,{state:'tooLarge',raw:'@file:6.md'});
 assert.deepEqual(staged,[]);
 // A folder's listing counts toward it too.
 const listed={'':[...large[''],{name:'plans',isFolder:true,size:null,time:null}],plans:Array.from({length:30000},(_,n)=>({name:`file-${n}-${'y'.repeat(40)}.md`,isFolder:false,size:1,time:null,body:'y'}))};
 assert.deepEqual(await prepareReferences({files:files(listed),attach,detach},'@file:1.md @file:2.md @file:3.md @file:4.md @file:5.md @folder:plans'),{state:'tooLarge',raw:'@folder:plans'});
 // A detach the Engine refuses does not stop the others being let go.
 const tried=[];
 await letImagesGo(async path=>{ tried.push(path); if(path==='a') throw new Error('gone'); },['a','b']);
 assert.deepEqual(tried,['a','b']);
});

// What a person attached in the box (#1494) is staged the same way: files and links head the words, the images go last.
// #3612 (Omar, 2026-12-17: keep a sent image's copy, remove a refused send's new ones): the copies the staging wrote are
// named in the answer, so a send that does not go takes them back, and an image the Engine refuses takes them back at once;
// a copy found already there (an earlier message's) is never named.
test('the copies a staging wrote are named, and an image the Engine refuses takes them back, never one found already there',async()=>{
 const uncopied=[];
 const engine={attach:async staged=>({state:'attached',ref:`/i/${staged.name}`}),detach:async()=>{},
  copy:async files=>({state:'copied',paths:files.map(file=>`/work/ag-x/attachments/${file.name}`),made:[{name:'new.png',digest:'d1'}]}),uncopy:async names=>{ uncopied.push(...names); }};
 const body=new Uint8Array([1]);
 const files=[{name:'new.png',type:'image/png',body},{name:'kept.png',type:'image/png',body}];
 const ready=await prepareAttachments(engine,{text:'Two',files,links:[],refs:[]});
 assert.equal(ready.state,'ready');
 assert.deepEqual(ready.state==='ready'&&ready.copies,[{name:'new.png',digest:'d1'}]);
 assert.deepEqual(uncopied,[]);
 const refusing={...engine,attach:async staged=>staged.name==='kept.png'?{state:'refused'}:engine.attach(staged)};
 assert.deepEqual(await prepareAttachments(refusing,{text:'Two',files,links:[],refs:[]}),{state:'refused'});
 assert.deepEqual(uncopied,[{name:'new.png',digest:'d1'}]);
});

test('a message\'s attached files and links head its words as the Engine\'s references; its images are staged last, after the retry is let go',async()=>{
 const order=[]; const detached=[];
 const engine={attach:async staged=>{ order.push(`${staged.image?'image':'file'} ${staged.name}`); return staged.image?{state:'attached',ref:`/i/${staged.name}`}:{state:'attached',ref:`@file:/a/${staged.name}`}; },
  detach:async path=>{ detached.push(path); },hold:()=>{ order.push('hold'); }};
 const body=new Uint8Array([1]);
 const ready=await prepareAttachments(engine,{text:'What sold best?',files:[{name:'shot.png',type:'image/png',body},{name:'week1.csv',type:'text/csv',body}],links:['https://a.example/(x)'],refs:['@file:/a/kept.txt']});
 assert.deepEqual(ready,{state:'ready',text:'@file:/a/kept.txt\n@file:/a/week1.csv\n@url:`https://a.example/(x)`\n\nWhat sold best?',images:['/i/shot.png'],copies:[]});
 assert.deepEqual(order,['file week1.csv','hold','image shot.png']);
 // Images alone go with the Engine's own words for them; nothing attached leaves the words as they are.
 assert.deepEqual(await prepareAttachments(engine,{text:'',files:[{name:'a.png',type:'image/png',body}],links:[],refs:[]}),{state:'ready',text:'What do you see in this image?',images:['/i/a.png'],copies:[]});
 assert.deepEqual(await prepareAttachments(engine,{text:'hello',files:[],links:[],refs:[]}),{state:'ready',text:'hello',images:[],copies:[]});
 // A file the Engine refuses sends nothing, and the images already staged for the message are let go.
 const refusing={...engine,attach:async staged=>staged.name==='b.png'?{state:'refused'}:engine.attach(staged)};
 assert.deepEqual(await prepareAttachments(refusing,{text:'two',files:[{name:'a.png',type:'image/png',body},{name:'b.png',type:'image/png',body}],links:[],refs:[]}),{state:'refused'});
 assert.deepEqual(detached,['/i/a.png']);
 const lost={...engine,attach:async()=>({state:'unreachable'})};
 assert.deepEqual(await prepareAttachments(lost,{text:'one',files:[{name:'c.csv',type:'text/csv',body}],links:[],refs:[]}),{state:'unreachable'});
});

test('"@" lists one folder of the Agent\'s own work folder, newest first, images told apart; tools as the Engine lists them',async()=>{
 const tree={'':[{name:'old.md',isFolder:false,size:1,time:'2026-01-01T00:00:00Z'},{name:'new.png',isFolder:false,size:1,time:'2026-02-01T00:00:00Z'},{name:'plans',isFolder:true,size:null,time:null}]};
 const listed=await workEntries(files(tree),'');
 assert.deepEqual(listed.state==='listed'&&listed.entries.map(each=>[each.kind,each.path]),[['image','new.png'],['file','old.md'],['folder','plans']]);
 assert.equal((await workEntries(files(tree),'../x')).state,'invalid');
 assert.deepEqual(toolsOf([{name:'web',description:'Search',enabled:true},{name:'browser',description:'x',enabled:true},{name:'tts',enabled:false}]),[{name:'web',description:'Search'}]);
});

test('a sent message\'s leading references are drawn as chips by name, a staged file and folder by their own',()=>{
 assert.deepEqual(leadingReferences('@file:/opt/data/profiles/co-1/attachments/brief.md @file:/opt/data/profiles/co-1/attachments/plans-folder.txt @url:https://example.com/a @tool:web what do they say? @file:x.md'),
  {references:[{kind:'file',name:'brief.md'},{kind:'folder',name:'plans'},{kind:'url',name:'example.com/a'},{kind:'tool',name:'web'}],words:'what do they say? @file:x.md'});
 assert.deepEqual(leadingReferences('no references here'),{references:[],words:'no references here'});
 // A title names a staged file by its name wherever it is in the words.
 assert.equal(referenceWords('summarize @file:/opt/data/profiles/co-1/attachments/brief.md please'),'summarize brief.md please');
 assert.equal(referenceWords('look at @file:/opt/data/profiles/co-1/attachments/plans-folder-2.txt'),'look at plans');
 // A folder listed again is staged under a name the Engine made free (`-2`), and the Engine may name a staged file from
 // the session's working folder: each is still the folder, or the file, it was.
 assert.deepEqual(leadingReferences('@file:/opt/data/profiles/co-1/attachments/plans-folder-2.txt @file:attachments/brief-2.md @file:profiles/co-1/attachments/notes.md look').references,
  [{kind:'folder',name:'plans'},{kind:'file',name:'brief-2.md'},{kind:'file',name:'notes.md'}]);
 assert.equal(sameSentWords('@file:/opt/data/profiles/co-1/attachments/plans-folder-2.txt look','@folder:plans look'),true);
});

test('a message the Engine keeps with a staged reference is the one the page sent, and is named by its words',()=>{
 const kept='@file:/opt/data/profiles/co-1/attachments/brief-2.md @url:https://example.com/a when is the launch?';
 assert.equal(sameSentWords(kept,'@file:plans/brief.md @url:https://example.com/a when is the launch?'),true);
 assert.equal(sameSentWords(kept,'@file:plans/brief.md @url:https://example.com/a something else'),false);
 assert.equal(sameSentWords(kept,'@folder:plans @url:https://example.com/a when is the launch?'),false);
 assert.equal(sameSentWords('Yes','Yes'),true);
 // A reference after the words is staged too, and the message is still the one sent.
 assert.equal(sameSentWords('summarize @file:/opt/data/profiles/co-1/attachments/brief.md please','summarize @file:plans/brief.md please'),true);
 assert.equal(sameSentWords('summarize @file:/opt/data/profiles/co-1/attachments/brief.md please','summarize @folder:plans please'),false);
 assert.equal(sameSentWords('Yes','No'),false);
 // Another message with a reference of the same kind is not this one: a staged file is matched by its own name, a
 // name taken already by its "-2", and a file named like a folder's listing as the file it is.
 const at='@file:/opt/data/profiles/co-1/attachments/';
 assert.equal(sameSentWords(`read ${at}fast.md`,'read @file:slow.md'),false);
 assert.equal(sameSentWords(`read ${at}fast-2.md`,'read @file:plans/fast.md'),true);
 assert.equal(sameSentWords(`read ${at}plans-folder.txt`,'read @file:plans-folder.txt'),true);
 assert.equal(sameSentWords(`read ${at}plans-folder.txt`,'read @folder:other'),false);
 assert.equal(sameSentWords('read @url:https://example.com/a','read @url:https://example.com/b'),false);
 assert.equal(referenceWords(kept),'when is the launch?');
 assert.equal(referenceWords('[from Claude]\nwhen is the launch?'),'when is the launch?');
 assert.equal(referenceWords('@file:/opt/data/profiles/co-1/attachments/plans-folder.txt'),'plans');
 assert.equal(conversationTitle({body:`${kept}\nmore`,agent:'Ads'}),'when is the launch?');
 assert.equal(conversationTitle({body:'plain words',agent:'Ads'}),'plain words');
});

test('a Conversation stages and sends one message at a time, so no other send takes the images staged for one',async()=>{
 const order=[]; let release; const held=new Promise(resolve=>{ release=resolve; });
 const first=oneSendAtATime('c-1',async()=>{ order.push('first stages'); await held; order.push('first sends'); return 1; });
 const second=oneSendAtATime('c-1',async()=>{ order.push('second'); return 2; });
 const elsewhere=oneSendAtATime('c-2',async()=>{ order.push('elsewhere'); return 3; });
 assert.equal(await elsewhere,3);
 assert.deepEqual(order,['first stages','elsewhere']);
 release();
 assert.deepEqual(await Promise.all([first,second]),[1,2]);
 assert.deepEqual(order,['first stages','elsewhere','first sends','second']);
 // One that fails lets the next go.
 await assert.rejects(oneSendAtATime('c-1',async()=>{ throw new Error('lost'); }),/lost/);
 assert.equal(await oneSendAtATime('c-1',async()=>4),4);
});

// #4633: the Engine stages a file on its own disk, which the Agent's tools cannot open, so each one is copied to its work folder.
test('every file a person sent is copied where the Agent\'s tools open it, files first, a long paste left out, and a file the Engine refuses takes the copies back',async()=>{
 const uncopied=[]; const asked=[]; const body=new Uint8Array([1]);
 const engine={attach:async staged=>({state:'attached',ref:staged.image?`/i/${staged.name}`:`@file:/a/${staged.name}`}),detach:async()=>{},
  copy:async files=>{ asked.push(files.map(file=>file.name)); return {state:'copied',paths:files.map(file=>`/work/ag-x/attachments/${file.name}`),made:files.map(file=>({name:file.name,digest:'d'}))}; },uncopy:async copies=>{ uncopied.push(...copies.map(copy=>copy.name)); }};
 const files=[{name:'shot.png',type:'image/png',body},{name:'week prices.xlsx',type:'application/octet-stream',body},{name:'pasted_content_20261224_101500_ab12.txt',type:'text/plain',body},{name:'brief.zip',type:'application/zip',body}];
 const ready=await prepareAttachments(engine,{text:'Raise every price',files,links:[],refs:[]});
 assert.deepEqual(asked,[['week prices.xlsx','brief.zip','shot.png']]);
 assert.ok(ready.state==='ready'&&ready.text.endsWith('\n- /work/ag-x/attachments/week prices.xlsx\n- /work/ag-x/attachments/brief.zip\n- /work/ag-x/attachments/shot.png'),JSON.stringify(ready));
 assert.deepEqual(ready.state==='ready'&&ready.copies.map(copy=>copy.name),['week prices.xlsx','brief.zip','shot.png']);
 for(const state of ['refused','unreachable']) {
  uncopied.length=0;
  const failing={...engine,attach:async staged=>staged.name==='brief.zip'?{state}:engine.attach(staged)};
  assert.deepEqual(await prepareAttachments(failing,{text:'two',files,links:[],refs:[]}),{state});
  assert.deepEqual(uncopied,['week prices.xlsx','brief.zip','shot.png'],'nothing of a message that did not go stays in the work folder');
 }
 // A copy that cannot be made sends the message all the same, with no path; a message sent again tells the paths it already had.
 const without=await prepareAttachments({...engine,copy:async()=>({state:'unreachable'})},{text:'read it',files:files.slice(3),links:[],refs:[]});
 assert.equal(without.state==='ready'&&without.text,'@file:/a/brief.zip\n\nread it');
 const again=await prepareAttachments(engine,{text:'read it',files:files.slice(0,1),links:[],refs:['@file:/a/kept.csv'],paths:['/work/ag-x/attachments/kept.csv']});
 assert.ok(again.state==='ready'&&again.text.endsWith('\n- /work/ag-x/attachments/kept.csv\n- /work/ag-x/attachments/shot.png'));
});
