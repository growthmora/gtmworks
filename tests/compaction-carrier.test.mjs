import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// #4624: when the Engine compacts a chat it may fold its summary into a message it carries forward. Its display read then
// answers the row with `content` as stored and the words a person should see in `display_content`, and no `display_kind`. Both
// chats draw the summary as the one folded line and the words as the message they are, and a request the Engine wrote again
// after the compaction is not shown a second time. The rows are in the shapes the pinned Engine's own compressor and display
// read gave (v0.23.0).
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {drawn,openTurn,unansweredMessageId}=await import('../lib/team-chat.ts');
const {teamFiles}=await import('../lib/team-chat-files.ts');
const {pageMessages}=await import('../lib/conversation-messages.ts');
const {liveRows,wantsOriginal}=await import('../lib/compaction-carrier.mjs');
const {sameMessage}=await import('../lib/conversation-same-message.mjs');
const {runSteps}=await import('../lib/plan-board-run.mjs');

const start=Date.UTC(2026,11,24,10,0,0)/1000;
const summary='[CONTEXT COMPACTION — REFERENCE ONLY] Earlier turns were compacted into the summary below. ## Historical Task Snapshot\nThey planned the launch.';
const end='--- END OF CONTEXT SUMMARY — respond to the message below, not the summary above ---';
const header='[STILL IN PROGRESS — this is the active request, restated after the compaction boundary because it was not finished yet. Continue it; do not start over.]';
let row=0;
const at=(role,content,more={})=>({id:++row,message_uid:`uid-${row}`,role,content,timestamp:start+row,...more});
const person=(words,more)=>at('user',words,more);
const reply=(words,more)=>at('assistant',words,{finish_reason:'stop',...more});
const step=(id,tool='terminal')=>[at('assistant','',{finish_reason:'tool_calls',tool_calls:[{id,type:'function',function:{name:tool,arguments:'{"command":"ls"}'}}]}),at('tool','{"output":"ok"}',{tool_call_id:id,tool_name:tool})];
/** The summary in front of the live words, as the Engine folds it into a `user` row. */
const leading=(live,more)=>person(`${summary}\n\n${end}\n\n${live}`,{display_content:live,_compressed_summary:true,...more});
/** The summary behind the words, as the Engine folds it into the first row of the tail it keeps. */
const trailing=(role,live,more)=>at(role,`[PRIOR CONTEXT — for reference only; not a new message]\n${live}\n\n[END OF PRIOR CONTEXT — COMPACTION SUMMARY BELOW]\n\n${summary}\n\n${end}`,{display_content:live,_compressed_summary:true,finish_reason:'stop',...more});
const alone=()=>person(`${summary}\n\n${end}`,{display_kind:'hidden',_compressed_summary:true});
/** The summary alone in a row of the Agent's, as the Engine writes it after a person's message it kept from the chat's start. */
const aloneAsAgent=()=>at('assistant',`${summary}\n\n${end}`,{display_kind:'hidden',_compressed_summary:true});

const delivery='a'.repeat(32);
const team=(rows,page=rows,from=0)=>drawn({messages:page,context:rows,from,newest:true,names:new Map([[delivery,'Nour']]),agentName:'Mona',agents:new Map(),waits:new Map(),files:teamFiles('co-test')});
const conversation=rows=>pageMessages(rows,[],[],'Mona',{profile:'co-test'},true);
const said=thread=>thread.map(({author,kind,body})=>[kind??author,body]);
const folded='Earlier turns were compacted into the summary below. ## Historical Task Snapshot\nThey planned the launch.';
/** No row of a thread says any of the Engine's own words but its folded summary, and no two share an id. */
const clean=thread=>{
 for(const message of thread) assert.doesNotMatch(message.body,message.kind==='summary'?/STILL IN PROGRESS|END OF CONTEXT|respond to the message/:/CONTEXT COMPACTION|CONTEXT SUMMARY|PRIOR CONTEXT|STILL IN PROGRESS|Historical Task/);
 assert.equal(new Set(thread.map(message=>message.id)).size,thread.length);
};

test('a Member\'s message the Engine carried behind its summary is drawn as theirs, once, under the folded line',()=>{
 const carrier=leading('Message from Nour: and the budget?',{platform_message_id:`bot:${delivery}`});
 const rows=[person('Message from Omar: plan the launch'),reply('Here is the plan.'),carrier,reply('Fifteen thousand.')];
 const thread=team(rows); clean(thread);
 assert.deepEqual(said(thread),[['person','plan the launch'],['agent','Here is the plan.'],['summary',folded],['person','and the budget?'],['agent','Fifteen thousand.']]);
 assert.equal(thread[3].author_name,'Nour');
 // The words keep the row's own number, so a mark, a file or a reaction still finds them; the line has one of its own.
 const plain=team([{...carrier,content:'Message from Nour: and the budget?',display_content:undefined}]);
 assert.equal(thread[3].id,plain[0].id);
 assert.equal(team(rows)[2].id,thread[2].id);
 assert.equal(unansweredMessageId(rows,thread,delivery),null);
 const failed=rows.slice(0,3);
 assert.equal(unansweredMessageId(failed,team(failed),delivery),thread[3].id);
 // A carrier that lost its delivery id is a Member's with no name, as any such message is.
 assert.equal(team([leading('Message from Nour: hi')])[1].author_name,'');
});

test('a carried message keeps its files and its Outside assistant\'s mark',()=>{
 const thread=team([leading('@file:attachments/brief.pdf\n\nMessage from Nour via Claude: read this')]); clean(thread);
 assert.deepEqual(thread[1].files?.map(each=>each.name),['brief.pdf']);
 const same=team([person('@file:attachments/brief.pdf\n\nMessage from Nour via Claude: read this')])[0];
 assert.deepEqual([thread[1].body,thread[1].via],[same.body,same.via]);
});

test('a request restated after a compaction is not shown again while its original is in the chat, and the Turn keeps every Step',()=>{
 const asked=person('Message from Nour: the big job',{platform_message_id:`bot:${delivery}`});
 const again=leading(`${header}\nMessage from Nour: the big job`,{absorbed_message_uids:JSON.stringify([asked.message_uid])});
 const working=[asked,...step('a'),again];
 const open=team(working); clean(open);
 assert.deepEqual(said(open),[['person','the big job'],['summary',folded]]);
 const now=Date.now()/1000;
 assert.equal(openTurn(team(working.map(each=>({...each,timestamp:now-20})))),true,'the Agent is still at it');
 assert.equal(unansweredMessageId(working,open,delivery),open[0].id,'and has not answered it');
 const thread=team([...working,...step('b'),reply('Done.')]); clean(thread);
 assert.deepEqual(said(thread),[['person','the big job'],['summary',folded],['agent','Done.']]);
 assert.equal(thread[2].steps?.list.length,2,'the Steps from before the compaction too');
 // The original is told by its uid, though the Engine wrote it again in other words, or by its words when no uid is told.
 assert.deepEqual(said(team([{...asked,content:'Message from Nour: the big job\n[image]'},again])).map(([kind])=>kind),['person','summary']);
 assert.deepEqual(said(team([asked,{...again,absorbed_message_uids:null}])).map(([kind])=>kind),['person','summary']);
 // Read from the page's context, though the page itself starts after it.
 assert.deepEqual(said(team(working,working.slice(3),3)).map(([kind])=>kind),['summary']);
});

test('a restated request whose original is gone is drawn once, without the Engine\'s header, however often it was restated',()=>{
 const first=leading(`${header}\nMessage from Nour: the big job`,{compacted:1}); const second=leading(`${header}\nMessage from Nour: the big job`);
 const thread=team([first,...step('a'),second,reply('Done.')]); clean(thread);
 assert.deepEqual(said(thread),[['summary',folded],['person','the big job'],['summary',folded],['agent','Done.']]);
});

test('a request the Engine restated in a row of its own is not shown twice either',()=>{
 const asked=person('Message from Nour: the big job'); const restated={display_metadata:{compaction_inflight_task_restatement:true}};
 const thread=team([asked,alone(),{...person(`${header}\nMessage from Nour: the big job`,restated),message_uid:asked.message_uid}]); clean(thread);
 assert.deepEqual(said(thread),[['person','the big job']]);
 assert.deepEqual(said(team([person(`${header}\nMessage from Nour: the big job`,restated)])),[['person','the big job']]);
});

test('an Agent\'s words carried with the summary are its reply alone, and a summary alone draws nothing in a Team chat',()=>{
 const thread=team([person('Message from Omar: hi'),trailing('assistant','Hello, how can I help?')]); clean(thread);
 assert.deepEqual(said(thread),[['person','hi'],['agent','Hello, how can I help?']]);
 assert.deepEqual(team([alone()]),[]);
});

test('a request the Engine wrote again in a row of the Agent\'s is not the Agent\'s words',()=>{
 const asked=person('Message from Omar: hi'); const folded=trailing('assistant',`${header}\nMessage from Omar: hi`);
 assert.deepEqual(said(team([asked,folded])),[['person','hi']]);
 assert.deepEqual(said(conversation([person('hi'),folded,reply('Hello.')])),[['person','hi'],['agent','Hello.']]);
});

test('a Member\'s message the Engine carried in front of its summary is theirs too',()=>{
 const thread=team([trailing('user','Message from Omar: hi')]); clean(thread);
 assert.deepEqual(said(thread),[['summary',folded],['person','hi']]);
});

test('a restated request is told from another message with the same words by the uid the Engine names',()=>{
 const asked=person('Message from Nour: go on'); const other=person('Message from Nour: go on');
 const again=leading(`${header}\nMessage from Nour: go on`,{absorbed_message_uids:JSON.stringify([asked.message_uid])});
 assert.equal(wantsOriginal([other,...step('a'),again]),false,'it names its own, which the Engine answers in no page (#5220)');
 assert.equal(wantsOriginal([other,...step('a'),leading(`${header}\nMessage from Nour: something else`)]),true,'one that names none has its own on an older page');
 assert.deepEqual(said(team([other,...step('a'),again])),[['person','go on'],['summary',folded],['person','go on']]);
 assert.equal(wantsOriginal([asked,other,again]),false);
 assert.deepEqual(said(team([asked,other,again])),[['person','go on'],['person','go on'],['summary',folded]]);
 // Restated twice, the second naming the first's row or the original's.
 for(const named of [again.message_uid,asked.message_uid]) assert.equal(said(team([again,leading(`${header}\nMessage from Nour: go on`,{absorbed_message_uids:JSON.stringify([named])})])).filter(([kind])=>kind==='person').length,1);
});

test('only the Engine\'s own header is taken off, once: other words in its shape are the writer\'s',()=>{
 const heading='[STILL IN PROGRESS — the rollout] Two of five are done.';
 assert.deepEqual(said(team([trailing('assistant',heading)])),[['agent',heading]]);
 assert.deepEqual(said(team([leading(`Message from Omar: ${heading}`)]))[1],['person',heading]);
 const quoting=leading(`${header}\n${header} what is this?`);
 assert.deepEqual(said(conversation(liveRows([quoting])))[1],['person',`${header} what is this?`]);
});

test('a private Conversation draws the same rows the same way',()=>{
 const a=conversation([person('Plan the launch'),reply('Here is the plan.'),leading('And the budget?'),reply('Fifteen thousand.')]); clean(a);
 assert.deepEqual(said(a),[['person','Plan the launch'],['agent','Here is the plan.'],['summary',folded],['person','And the budget?'],['agent','Fifteen thousand.']]);
 const asked=person('The big job');
 const b=conversation([asked,...step('a'),leading(`${header}\nThe big job`,{absorbed_message_uids:JSON.stringify([asked.message_uid])}),...step('b'),reply('Done.')]); clean(b);
 assert.deepEqual(said(b),[['person','The big job'],['summary',folded],['agent','Done.']]);
 assert.equal(b[2].steps?.list.length,2); assert.equal(b[2].turn,b[0].turn,'one Turn, not cut by the compaction');
 const c=conversation([person('Hi'),trailing('assistant','Hello, how can I help?')]); clean(c);
 assert.deepEqual(said(c),[['person','Hi'],['agent','Hello, how can I help?']]);
 assert.deepEqual(said(conversation([alone()])),[['summary',folded]],'a summary alone keeps its line there');
});

test('a summary alone in a row of the Agent\'s is no reply: nothing in a Team chat, the folded line in a private Conversation',()=>{
 const rows=words=>[person(`${words}plan the launch`),...step('a'),aloneAsAgent(),...step('b'),reply('Done.')];
 const thread=team(rows('Message from Omar: ')); clean(thread);
 assert.deepEqual(said(thread),[['person','plan the launch'],['agent','Done.']]);
 assert.equal(thread[1].steps?.list.length,2,'the reply keeps the Steps from before it');
 const made=[person('Message from Omar: draw it'),at('assistant','MEDIA:/work/plan.png',{finish_reason:'tool_calls',tool_calls:[{id:'m',type:'function',function:{name:'terminal',arguments:'{}'}}]}),aloneAsAgent()];
 assert.deepEqual(said(team(made)),[['person','draw it']],'nor does a file made before it give it a line');
 const own=conversation(rows('')); clean(own);
 assert.deepEqual(said(own),[['person','plan the launch'],['summary',folded],['agent','Done.']]);
 assert.equal(own[2].steps?.list.length,2); assert.equal(own[2].turn,own[0].turn);
 // The newest row of a Turn still at work: the Turn is open, not answered by it, and the Conversation draws no reply for it.
 const now=Date.now()/1000; const working=rows('Message from Omar: ').slice(0,4).map(each=>({...each,timestamp:now-20}));
 assert.equal(openTurn(team(working)),true);
 // A Turn that ended there (cut off before it replied) is still drawn with its Steps.
 const cut=conversation([...rows('').slice(0,4),person('Still there?'),reply('Yes.')]); clean(cut);
 assert.deepEqual(said(cut).filter(([kind])=>kind!=='agent'),[['person','plan the launch'],['summary',folded],['person','Still there?']]);
 assert.ok(cut.some(message=>message.steps?.list.length===1&&!message.body),'the Steps of the Turn that was cut off');
});

test('a person who quotes the Engine\'s words is drawn as they wrote it',()=>{
 for(const words of ['[CONTEXT COMPACTION what is this?',`Why do I see "${summary}"?`,`${header} what is this?`]) {
  assert.deepEqual(said(team([person(`Message from Omar: ${words}`)])),[['person',words]]);
  assert.deepEqual(said(conversation([person(words)])),[['person',words]]);
  // The Engine sends `display_content` for other rows too: a steered message is no carrier, and is read as its own words.
  const steered=person(`[OUT-OF-BAND USER MESSAGE] ${words}`,{display_kind:'steer',display_content:words});
  const {display_content:_shown,...row}=steered; assert.deepEqual(liveRows([steered]),[{...row,content:words}]);
 }
});

test('the readers that ask what a chat\'s newest message is read a carrier as its live words',()=>{
 const rows=liveRows([person('Message from Omar: hi'),reply('Hello.'),leading('Message from Omar: and now?')]);
 assert.deepEqual(runSteps(liveRows([leading('Look at this card'),trailing('assistant','Looked.')])),[{kind:'asked',text:'Look at this card'},{kind:'said',text:'Looked.'}]);
 assert.deepEqual(liveRows(rows),rows,'rows read twice are the same');
});

// #5220: the Engine's display read answers the restated request alone, in its original's place, so the original is on no page.
// What named the original (the live read's `sent` line, a retry, a writer) finds the row that stands for it.
test('a restated request read without its original is one message, known by the original\'s row and uid, and asks for no older page',()=>{
 const asked=person('The big job');
 for(const again of [leading(`${header}\nThe big job`,{absorbed_message_uids:JSON.stringify([asked.message_uid])}),
  {...person(`${header}\nThe big job`,{display_metadata:{compaction_inflight_task_restatement:true}}),message_uid:asked.message_uid}]) {
  const page=[again,...step('a')];
  const people=conversation(page).filter(message=>message.author==='person');
  assert.deepEqual(people.map(message=>message.body),['The big job']);
  assert.equal(sameMessage(people[0],{row:asked.id,uid:asked.message_uid}),true);
  assert.equal(sameMessage({row:asked.id,uid:asked.message_uid},people[0]),true);
  assert.equal(sameMessage(people[0],{row:again.id,uid:again.message_uid}),true,'and by its own');
  assert.equal(sameMessage(people[0],{row:9999,uid:'uid-of-another'}),false);
  assert.equal(wantsOriginal(page),false);
 }
 // A person's own message that absorbed others is no restatement: it is known by its own uid alone.
 const own=conversation([person('Hi',{absorbed_message_uids:JSON.stringify(['uid-other'])})])[0];
 assert.equal(sameMessage(own,{row:9999,uid:'uid-other'}),false);
});

test('a person\'s message the Engine compacted out of its history is marked, so it is not edited or run again',()=>{
 const rows=[person('Old words',{compacted:1,active:0}),reply('Old reply',{compacted:1,active:0}),alone(),person('New words'),reply('New reply')];
 assert.deepEqual(conversation(rows).filter(message=>message.author==='person').map(message=>[message.body,!!message.archived]),[['Old words',true],['New words',false]]);
});
