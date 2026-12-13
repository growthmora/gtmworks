import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failedSurface, isCutRow, isFailedRow, isStopRow, limitOf, stoppedTurn } from '../lib/stopped-turn.ts';

// #1330: a turn its person stopped stays in the Conversation, read back from the Engine's session as the pinned release
// keeps it (docs/engine-probes/stopped-turn.md): the row that closes it, the words the Agent had written by then, and a
// question nobody answered.
const person={role:'user',content:'Write the plan',display_kind:'internal_notification',timestamp:1};
const call=(id,name,args={})=>({role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id,type:'function',function:{name,arguments:JSON.stringify(args)}}],timestamp:2});
const result=(id,name,content)=>({role:'tool',tool_call_id:id,tool_name:name,content:typeof content==='string'?content:JSON.stringify(content),timestamp:3});

test('the row the Engine closes a stopped turn with is told from a reply and from a failed turn', () => {
 // Stopped while a step ran, while the model wrote, while it waited on the model, and before any step.
 assert.equal(isStopRow({role:'assistant',content:'',display_kind:'hidden',display_metadata:{interrupted:true}}),true);
 assert.equal(isStopRow({role:'assistant',content:'Here is the',display_metadata:{interrupted:true}}),true);
 assert.equal(isStopRow({role:'assistant',content:'Operation interrupted: waiting for model response (3.0s elapsed).',display_metadata:'{"interrupted": true}'}),true);
 assert.equal(isStopRow({role:'assistant',content:'Your request was not processed. Send it again if you still want me to carry it out.',display_kind:'failed_turn',display_metadata:null}),true);
 // A turn that failed names its error; a reply and a person's message are no stop.
 assert.equal(isStopRow({role:'assistant',content:'Your request was not processed.',display_kind:'failed_turn',display_metadata:{error:'402 credit'}}),false);
 assert.equal(isStopRow({role:'assistant',content:'Done.',finish_reason:'stop'}),false);
 assert.equal(isStopRow({role:'user',content:'Stop',display_metadata:{interrupted:true}}),false);
});

test('the Agent\'s words are its partial reply, else what it wrote beside a step, never the Engine\'s own line', () => {
 const partial={role:'assistant',content:'Here is the plan so',display_metadata:{interrupted:true}};
 assert.equal(stoppedTurn([person,call('c1','web_search'),result('c1','web_search',{ok:1}),partial]).words,partial);
 const narration={...call('c2','terminal'),content:'Let me check the numbers.'};
 const hidden={role:'assistant',content:'',display_kind:'hidden',display_metadata:{interrupted:true}};
 assert.equal(stoppedTurn([person,narration,result('c2','terminal','{"output": "[Command interrupted]"}'),hidden]).words,narration);
 const waited={role:'assistant',content:'Operation interrupted: waiting for model response (3.0s elapsed).',display_metadata:{interrupted:true}};
 assert.equal(stoppedTurn([person,call('c3','skills_list'),result('c3','skills_list',{}),waited]).words,null);
 const before={role:'assistant',content:'Your request was not processed. Send it again if you still want me to carry it out.',display_kind:'failed_turn'};
 assert.equal(stoppedTurn([person,before]).words,null);
});

test('a question the turn asked that nobody answered is given back to be drawn closed, an answered one is not', () => {
 const asked=call('q1','clarify',{questions:[{question:'Which plan?',choices:['Starter','Team']},{question:'Which city?',choices:['Cairo','Giza'],multi_select:true}]});
 const hidden={role:'assistant',content:'',display_kind:'hidden',display_metadata:{interrupted:true}};
 // Stopped while it waited: no answer came at all.
 assert.deepEqual(stoppedTurn([person,asked,hidden]).questions,[
  {key:'q1:0',question:'Which plan?',choices:['Starter','Team'],multiple:false},
  {key:'q1:1',question:'Which city?',choices:['Cairo','Giza'],multiple:true},
 ]);
 // The first was answered, the second was not, before the stop.
 const answered=result('q1','clarify',{responses:[{question:'Which plan?',status:'answered',user_response:'Team'},{question:'Which city?',status:'unanswered',user_response:null}],outcome:'interrupted'});
 assert.deepEqual(stoppedTurn([person,asked,answered,hidden]).questions.map(each=>each.question),['Which city?']);
 // A question with no choices is asked in words.
 assert.deepEqual(stoppedTurn([person,call('q2','clarify',{questions:[{question:'What is it called?'}]}),hidden]).questions,[{key:'q2:0',question:'What is it called?',choices:[],multiple:false}]);
});

// #1407 (docs/engine-probes/lost-turn.md): a turn lost in an Engine restart and discarded, or one that failed after its
// calls, closes with the Engine's other boundary, which nobody's stop wrote; a stopped turn's rows are not it.
test('the row that closes a turn cut short after its calls is told from a stop', () => {
 const discarded={role:'assistant',content:'This turn did not complete. Some actions may already have run; verify their effects before resending.',display_kind:'failed_turn',display_metadata:null};
 assert.equal(isStopRow(discarded),true);
 assert.equal(isCutRow(discarded),true);
 assert.equal(isCutRow({...discarded,display_metadata:{error:'boom'}}),false,'a failed turn names its error');
 assert.equal(isCutRow({role:'assistant',content:'',display_kind:'hidden',display_metadata:{interrupted:true}}),false);
});

test('the row the Engine closes a failed turn with is told, a rate limit\'s included, and is no stop (#1493, #1511)', () => {
 // As the probe's line 15.3 reads it: the failed-turn boundary, its error surfaced with the limit's code and reset.
 const limited={role:'assistant',content:'Your request was not processed. Send it again if you still want me to carry it out.',display_kind:'failed_turn',
  display_metadata:{error_surface:{layer:'provider',code:'rate_limit',retryable:true,resets_at:1765000000}}};
 assert.equal(isFailedRow(limited),true);
 assert.equal(isFailedRow({...limited,display_metadata:JSON.stringify(limited.display_metadata)}),true);
 assert.equal(isStopRow(limited),false);
 // Any other error the turn failed with is told too: the boundary is the Engine's line, never the Agent's reply.
 assert.equal(isFailedRow({...limited,display_metadata:{error_surface:{layer:'provider',code:'auth'}}}),true);
 assert.equal(isFailedRow({...limited,display_metadata:{error:'The model answered with an error.'}}),true);
 // A stop's boundary, which names no error, and a reply are not.
 assert.equal(isFailedRow({...limited,display_metadata:null}),false);
 assert.equal(isFailedRow({role:'assistant',content:'Done.',finish_reason:'stop'}),false);
});

// #3194: the pinned Engine closes a turn stopped before any step and one it could not finish (a restart under a Turn
// waiting in a rate limit's backoff) with the same bare boundary. Only the boundary gtmworks's plugin marked after a Stop
// gtmworks sent is a stop; a bare one is a turn that did not finish, whoever's turn it was.
test('a bare failed-turn boundary is a turn that did not finish, and one marked by its stop is a stop (#3194)', () => {
 const bare={role:'assistant',content:'Your request was not processed. Send it again if you still want me to carry it out.',display_kind:'failed_turn',display_metadata:null};
 assert.equal(isCutRow(bare),true,'a bare boundary is no stop');
 for(const meta of [{interrupted:true},'{"interrupted": true}']) {
  const marked={...bare,display_metadata:meta};
  assert.equal(isStopRow(marked),true);
  assert.equal(isCutRow(marked),false,'a marked boundary is a stop');
  assert.equal(isFailedRow(marked),false);
 }
 // A stop mid-reply carries the Engine's own mark and was never a boundary.
 assert.equal(isCutRow({role:'assistant',content:'Operation interrupted: waiting for model response (3.0s elapsed).',display_metadata:{interrupted:true}}),false);
});

test('a rate limit is read from a failed turn\'s boundary by either of its codes, its reset only when a date holds it, and never from a stop (#3028)', () => {
 const failed=surface=>({role:'assistant',content:'Your request was not processed. Send it again if you still want me to carry it out.',display_kind:'failed_turn',display_metadata:{error_surface:surface}});
 const at=1765000000;
 assert.deepEqual(limitOf(failed({layer:'provider',code:'rate_limit',resets_at:at})),{resets:new Date(at*1000).toISOString()});
 assert.deepEqual(limitOf(failed({layer:'provider',code:'upstream_rate_limit',resets_at:String(at)})),{resets:new Date(at*1000).toISOString()});
 // A reset missing, not above 0 or past what a date holds is no reset; the limit is still told.
 for(const resets_at of [undefined,0,-5,'soon',1e20]) assert.deepEqual(limitOf(failed({code:'rate_limit',resets_at})),{},String(resets_at));
 // Another error, a stop's boundary that names none, and a reply are no limit.
 assert.equal(limitOf(failed({code:'auth'})),null);
 assert.equal(limitOf({...failed({code:'rate_limit'}),display_metadata:null}),null);
 assert.equal(limitOf({role:'assistant',content:'Done.',finish_reason:'stop'}),null);
 // The surface it reads is the one the ready-made marks read (#3197), whole, and empty for a row with none.
 assert.deepEqual(failedSurface(failed({code:'rate_limit',resets_at:at})),{code:'rate_limit',resets_at:at});
 assert.deepEqual(failedSurface({role:'assistant',content:'Done.'}),{});
});
