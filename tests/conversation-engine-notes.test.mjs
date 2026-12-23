import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// #4477: the notes the Engine writes for the Agent as `user` rows of its own (a model switched, a personality set) are no
// one's words. A reader draws none of them, starts no turn at one, and does not take one as the person writing again.
// The session reader imports its neighbours without `.ts`, as Next resolves them, and `server-only` is Next's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {pageMessages}=await import('../lib/conversation-messages.ts');
const {drawn,delegationOpen}=await import('../lib/team-chat.ts');
const {questionsAt}=await import('../lib/conversation-questions.ts');
const {ownMessageHits}=await import('../lib/conversation-search.mjs');
const {runMessages,runSteps}=await import('../lib/plan-board-run.mjs');
const {replyWaiting}=await import('../lib/engine/bot-chat.mjs');

let row=0;
const at=()=>({id:++row,message_uid:`uid-${row}`,timestamp:1700000000+row});
const person=text=>({role:'user',content:text,...at()});
const reply=text=>({role:'assistant',content:text,finish_reason:'stop',...at()});
// The two notes in the pinned Engine's own words (tui_gateway/server.py _append_model_switch_marker, agent_callbacks.py).
const model=()=>({role:'user',display_kind:'model_switch',content:'[System: The active model for this chat has changed to big-model via provider custom. From this point forward, use this runtime metadata when answering questions about what model/provider is active.]',...at()});
const personality=()=>({role:'user',display_kind:'personality_switch',content:"[System: The user has changed the assistant's personality. From this point forward, adopt the following persona and respond accordingly: Be brief.]",...at()});
const read=(session,prefix=[])=>pageMessages(session,prefix,[],'Lead',{profile:'co-test',socket:true},true);

test('a model switch and a personality switch between a reply and the person\'s message draw nothing, and the message starts one turn',()=>{
 const shown=read([person('Plan the week'),reply('Planned.'),model(),personality(),person('And the next one'),reply('Done.')]);
 assert.deepEqual(shown.map(message=>[message.author,message.body]),[['person','Plan the week'],['agent','Planned.'],['person','And the next one'],['agent','Done.']]);
 assert.equal(new Set(shown.map(message=>message.turn)).size,2);
 assert.equal(shown[2].turn,shown[3].turn);
 assert.ok(!JSON.stringify(shown).includes('[System:'));
});

test('a note the Engine wrote in the middle of a Turn leaves its steps and its reply the person\'s one turn, and a note after a reply leaves the Turn answered',()=>{
 const call={role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id:'c1',type:'function',function:{name:'skills_list',arguments:'{}'}}],...at()};
 const result={role:'tool',tool_call_id:'c1',tool_name:'skills_list',content:'{}',...at()};
 const session=[person('Which Skills are there?'),call,result,model(),reply('Two.'),personality()];
 const shown=read(session);
 assert.deepEqual(shown.map(message=>[message.author,message.body]),[['person','Which Skills are there?'],['agent','Two.']]);
 assert.equal(shown[1].steps?.list.length,1);
 // The page that starts at the note is still that Turn's.
 assert.deepEqual(read(session.slice(3),session.slice(0,3)).map(message=>[message.author,message.body,message.steps?.list.length]),[['agent','Two.',1]]);
});

test('a question the Agent asked still waits after a note, and is closed only once someone wrote',()=>{
 const asked={role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id:'q1',type:'function',function:{name:'clarify',arguments:JSON.stringify({question:'Which one?',choices:['A','B']})}}],...at()};
 assert.equal(questionsAt([asked,model()],0,true)[0]?.state,questionsAt([asked],0,true)[0]?.state);
 assert.notEqual(questionsAt([asked,person('Never mind')],0,true)[0]?.state,questionsAt([asked],0,true)[0]?.state);
});

test('a Team chat draws no note, and one does not end a wait',()=>{
 const messages=[model(),reply('Hello'),personality()];
 const shown=drawn({messages,context:messages,from:0,newest:true,names:new Map(),agentName:'Ads',agents:new Map(),waits:new Map(),files:{profile:'ag-test'}});
 assert.deepEqual(shown.map(message=>message.body),['Hello']);
 const now=()=>({id:++row,timestamp:Date.now()/1000});
 const back={role:'user',display_kind:'async_delegation_complete',content:'result',...now()};
 assert.equal(delegationOpen([back,{...model(),...now()}]),delegationOpen([back]));
 // Another Agent's reply that came back still waits for its answer after a note, so the Agent is woken for it.
 const notice=JSON.parse(readFileSync(new URL('./fixtures/agent-reply-notice.json',import.meta.url),'utf8')).messages[4];
 assert.ok(replyWaiting([notice]));
 assert.equal(replyWaiting([notice,model()]),replyWaiting([notice]));
});

test('a Plan card\'s Run shows no note as what it was asked',async()=>{
 const messages=[model(),person('Draft the post'),reply('Drafted.')];
 assert.deepEqual(runSteps(messages).map(step=>[step.kind,step.text]),[['asked','Draft the post'],['said','Drafted.']]);
 assert.equal((await runMessages({sessions:{messages:async()=>({state:'found',messages,prefix:[]})}},'s-1'))?.length,3);
});

test('search lists no hit on a note\'s words, and still finds a person\'s own',()=>{
 const chats=[{id:'one',session:'s-1',archived:false},{id:'two',session:'s-2',archived:false},{id:'three',session:'s-3',archived:false},{id:'four',session:'s-4',archived:false}];
 const hit=(session,snippet,role='user')=>({session,root:session,snippet,role});
 const {items}=ownMessageHits([{state:'found',hits:[
  hit('s-1','[System: The active model for this chat has changed to big-model via provider custom. From this point...'),
  hit('s-2','...metadata when answering questions about what model/provider is active.]'),
  hit('s-3',"[System: The user has changed the assistant's personality. From this point forward, adopt..."),
  hit('s-4','Which model is active for this chat?'),
 ]}],chats);
 assert.deepEqual(items.map(item=>item.id),['four']);
});
