import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkReferences, prepareReferences, toolsOf, workEntries } from '../lib/conversation-references.mjs';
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
 assert.equal(referenceText('url','https://example.com/x'),'@url:https://example.com/x');
});

test('a path outside the Agent\'s own folder is refused, and git, diff and staged wait for their lock',()=>{
 for(const raw of ['@file:/etc/passwd','@file:../other/MEMORY.md','@folder:reports/../..','@file:.env','@image:a\\b.png'])
  assert.equal(checkReferences(`look at ${raw}`).state,'outside',raw);
 for(const raw of ['@git:3','@diff','@staged']) assert.equal(checkReferences(`${raw} now`).state,'locked',raw);
 assert.equal(checkReferences('@url:javascript:alert(1)').state,'invalid');
 assert.equal(checkReferences('@image:brief.md').state,'invalid');
 const ok=checkReferences('@file:plans/brief.md @folder:reports @image:shots/a.png @url:https://example.com @tool:web words');
 assert.equal(ok.state,'ok');
});

const files=(tree)=>({
 list:async folder=>folder in tree?{state:'found',entries:tree[folder]}:{state:'missing',entries:null},
 download:async({folder,name})=>{ const entry=(tree[folder]??[]).find(each=>each.name===name&&!each.isFolder); return entry?{state:'found',name,type:entry.type??'text/markdown',size:entry.body.length,body:new TextEncoder().encode(entry.body)}:{state:'missing'}; },
});

test('a file and a folder are staged on the Engine and named by the reference it answered; an image goes with the Turn; a link and a tool stay',async()=>{
 const tree={'':[{name:'plans',isFolder:true,size:null,time:null}],plans:[{name:'brief.md',isFolder:false,size:9,time:null,body:'REPLY yes'},{name:'a.png',isFolder:false,size:3,time:null,type:'image/png',body:'png'}]};
 const staged=[];
 const attach=async item=>{ staged.push({...item,body:new TextDecoder().decode(item.body)}); return {state:'attached',ref:item.image?null:`@file:/opt/data/profiles/p/attachments/${item.name}`}; };
 const ready=await prepareReferences({files:files(tree),attach},'@file:plans/brief.md @folder:plans @image:plans/a.png @url:https://example.com/x @tool:web read these');
 assert.deepEqual(ready,{state:'ready',text:'@file:/opt/data/profiles/p/attachments/brief.md @file:/opt/data/profiles/p/attachments/plans-folder.txt @image:plans/a.png @url:https://example.com/x @tool:web read these'});
 assert.deepEqual(staged.map(each=>[each.name,each.image]),[['a.png',true],['plans-folder.txt',false],['brief.md',false]]);
 assert.match(staged[1].body,/The folder plans\/ of your work folder holds:\n- brief.md \(9 B\)\n- a.png/);
 // A file the folder no longer holds is not sent; nor is a path outside it, which is never read.
 assert.equal((await prepareReferences({files:files(tree),attach},'@file:plans/gone.md')).state,'missing');
 let read=false;
 assert.equal((await prepareReferences({files:{list:async()=>{ read=true; return {state:'found',entries:[]}; },download:async()=>{ read=true; return {state:'missing'}; }},attach},'@file:../x')).state,'outside');
 assert.equal(read,false);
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
});

test('a message the Engine keeps with a staged reference is the one the page sent, and is named by its words',()=>{
 const kept='@file:/opt/data/profiles/co-1/attachments/brief-2.md @url:https://example.com/a when is the launch?';
 assert.equal(sameSentWords(kept,'@file:plans/brief.md @url:https://example.com/a when is the launch?'),true);
 assert.equal(sameSentWords(kept,'@file:plans/brief.md @url:https://example.com/a something else'),false);
 assert.equal(sameSentWords(kept,'@folder:plans @url:https://example.com/a when is the launch?'),false);
 assert.equal(sameSentWords('Yes','Yes'),true);
 assert.equal(sameSentWords('Yes','No'),false);
 assert.equal(referenceWords(kept),'when is the launch?');
 assert.equal(referenceWords('@file:/opt/data/profiles/co-1/attachments/plans-folder.txt'),'plans');
 assert.equal(conversationTitle({body:`${kept}\nmore`,agent:'Ads'}),'when is the launch?');
 assert.equal(conversationTitle({body:'plain words',agent:'Ads'}),'plain words');
});
