import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { foldedStretches, turnStretches, withoutQuestions } from '../lib/conversation-stretches.mjs';
import { withThought } from '../lib/live-steps.mjs';

// #5523: a Turn's thinking and Steps are drawn in the order they happened. The Engine keeps each stretch of reasoning on the row of
// the calls it led to; a private Conversation's reader and a Team chat's both read their places from those rows, and gtmworks keeps none.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {pageMessages}=await import('../lib/conversation-messages.ts');
const {drawn}=await import('../lib/team-chat.ts');
const {teamFiles}=await import('../lib/team-chat-files.ts');

const start=Date.UTC(2026,11,30,10,0,0)/1000;
/** A session's rows, each its number of seconds after the start, numbered as the Engine does. */
const session=rows=>rows.map(({s,...row},at)=>({id:at+1,row_id:at+1,timestamp:start+s,...row}));
const person=(s,text)=>({s,role:'user',content:text});
const calls=(s,names,more={})=>({s,role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:names.map(name=>({id:`${name}-${s}`,type:'function',function:{name,arguments:'{}'}})),...more});
const answer=(s,name,made,content={success:true})=>({s,role:'tool',tool_call_id:`${name}-${made}`,tool_name:name,content:JSON.stringify(content)});
const words=(s,text,more={})=>({s,role:'assistant',content:text,finish_reason:'stop',...more});
const conversation=(rows,times)=>pageMessages(session(rows),[],[],'Ads',{profile:'co-test'},true,times?()=>times:undefined).findLast(message=>message.author==='agent');
const teamChat=rows=>drawn({messages:session(rows),context:session(rows),from:0,newest:true,names:new Map(),agentName:'Ads',agents:new Map(),waits:new Map(),files:teamFiles('co-test')}).findLast(message=>message.author==='agent');
/** What a person sees of the reply from top to bottom. */
const sequence=reply=>[...turnStretches(reply.steps?.list??[],reply.thoughts).flatMap(stretch=>[...(stretch.thought?[stretch.thought.text]:[]),...(stretch.steps.length?[stretch.steps.map(step=>step.tool)]:[])]),reply.body];

const turn=[person(0,'Plan the campaign'),
 calls(4,['web_search'],{reasoning:'Look for it first.'}),answer(6,'web_search',4),
 calls(7,['read_file']),answer(9,'read_file',7),
 calls(15,['terminal','skills_list'],{reasoning:'Now the totals.'}),answer(18,'terminal',15),answer(20,'skills_list',15),
 words(25,'Here is the plan.')];
for(const [name,read] of [['a private Conversation',conversation],['a Team chat',teamChat]]) {
 test(`${name}'s stored reply reads thinking, its two calls, thinking, its two calls, then the words`,()=>{
  const reply=read(turn);
  assert.deepEqual(sequence(reply),['Look for it first.',['web_search','read_file'],'Now the totals.',['terminal','skills_list'],'Here is the plan.']);
  assert.deepEqual(reply.steps.took,[5,5],'each group has the time from its first call to its last answer');
  assert.equal(reply.steps.seconds,25,'and the Turn its own');
 });
 test(`${name}: calls with no thinking between them are one group, which says the Turn's time`,()=>{
  const reply=read([person(0,'Go'),calls(1,['web_search'],{reasoning:'Look.'}),answer(2,'web_search',1),calls(3,['read_file']),answer(4,'read_file',3),calls(5,['terminal']),answer(6,'terminal',5),words(8,'Done.')]);
  assert.deepEqual(sequence(reply),['Look.',['web_search','read_file','terminal'],'Done.']);
  assert.equal('took' in reply.steps,false);
 });
 test(`${name}: calls made before any thinking come first, and the thinking that led to the words alone comes last`,()=>{
  assert.deepEqual(sequence(read([person(0,'Go'),calls(1,['web_search']),answer(2,'web_search',1),words(8,'Done.',{reasoning:'That is enough.'})])),[['web_search'],'That is enough.','Done.']);
  assert.deepEqual(sequence(read([person(0,'Go'),words(8,'Done.',{reasoning:'Easy.'})])),['Easy.','Done.']);
  assert.equal('thoughts' in read([person(0,'Go'),calls(1,['web_search']),answer(2,'web_search',1),words(8,'Done.')]),false);
 });
 test(`${name}: a question between two stretches of thinking is its card and no Step, so they are one piece`,()=>{
  const reply=read([person(0,'Go'),calls(1,['clarify'],{reasoning:'Which plan?'}),answer(3,'clarify',1,{responses:[{question:'Which?',status:'answered',user_response:'A'}]}),
   calls(5,['web_search'],{reasoning:'Plan A then.'}),answer(6,'web_search',5),words(8,'Done.')]);
  assert.deepEqual(sequence(reply).slice(-3),['Which plan?\n\nPlan A then.',['web_search'],'Done.']);
 });
}

test('each stored piece says how long it took when the holder of the Turn heard the same pieces, and no time otherwise',()=>{
 assert.deepEqual(conversation(turn,[4000,6000]).thoughts.map(each=>each.ms),[4000,6000]);
 assert.deepEqual(conversation(turn,[4000]).thoughts.map(each=>each.ms),[undefined,undefined]);
 assert.deepEqual(conversation(turn).thoughts.map(each=>each.ms),[undefined,undefined]);
});

test('a Turn a steer landed in keeps the times of its thinking, each part its own, by the message that began it',()=>{
 const rows=[person(0,'Go'),calls(1,['web_search'],{reasoning:'Look first.'}),answer(3,'web_search',1),{...person(4,'Totals only'),display_kind:'steer'},
  calls(5,['read_file'],{reasoning:'Now the totals.'}),answer(6,'read_file',5),words(8,'Done.',{reasoning:'That is all.'})];
 const times=heard=>pageMessages(session(rows),[],[],'Ads',{profile:'co-test'},true,named=>named.row===1?heard:null).filter(message=>message.author==='agent').map(message=>message.thoughts.map(each=>each.ms));
 assert.deepEqual(times([1000,2000,3000]),[[1000],[2000,3000]]);
 assert.deepEqual(times([1000,2000]),[[undefined],[undefined,undefined]],'none when the holder heard others');
});

test('live words of thought go on in one piece until a call comes between, each with its own part of the time',()=>{
 let held=[];
 for(const line of [{thought:'\nLook ',after:0,ms:1000},{thought:'first.',after:0,ms:3000},{thought:'Now the totals.',after:2,ms:8000}]) held=withThought(held,line);
 assert.deepEqual(held,[{text:'Look first.',after:0,ms:3000},{text:'Now the totals.',after:2,ms:5000}]);
 // A page of the release before reads a line with no place as going on where the thinking stood.
 assert.deepEqual(withThought(held,{thought:' More.'}).map(each=>[each.text,each.after]),[['Look first.',0],['Now the totals. More.',2]]);
});

test('a Turn shows its newest stretches, and one of a hundred model calls folds the rest behind one line',()=>{
 assert.deepEqual([0,1,4,5,120].map(foldedStretches),[0,0,0,2,117]);
 const steps=Array.from({length:120},(_,n)=>n); const thoughts=steps.map(n=>({text:`t${n}`,after:n}));
 assert.equal(turnStretches(steps,thoughts).length,120);
 assert.deepEqual(turnStretches(steps,thoughts).flatMap(stretch=>stretch.steps),steps,'no call is lost or drawn twice');
 assert.deepEqual(turnStretches([1],[{text:'ahead',after:5}]).map(stretch=>[stretch.thought?.text??null,stretch.steps]),[[null,[1]],['ahead',[]]],'a piece told before its calls are read waits at the end');
});

test('a live Turn that asked a question shows the sequence its stored reply does: the question is its card and no Step',()=>{
 const live=withoutQuestions([{tool:'clarify'},{tool:'web_search'}],[{text:'Which plan?',after:0,ms:1000},{text:'\n\nPlan A then.',after:1,ms:2000}]);
 const stored=conversation([person(0,'Go'),calls(1,['clarify'],{reasoning:'Which plan?'}),answer(3,'clarify',1,{responses:[{question:'Which?',status:'answered',user_response:'A'}]}),
  calls(5,['web_search'],{reasoning:'Plan A then.'}),answer(6,'web_search',5),words(8,'Done.')],[1000,2000]);
 const read=(steps,thoughts)=>turnStretches(steps,thoughts).map(stretch=>[stretch.thought?.text,stretch.thought?.ms,stretch.steps.map(step=>step.tool)]);
 assert.deepEqual(read(live.steps,live.thoughts),[['Which plan?\n\nPlan A then.',3000,['web_search']]]);
 assert.deepEqual(read(stored.steps.list,stored.thoughts),read(live.steps,live.thoughts));
});
