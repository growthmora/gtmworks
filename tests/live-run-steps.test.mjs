import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detailLine, liveView, mostLiveSteps, withStep } from '../lib/live-steps.mjs';

// #646 as a Conversation's live page folds what its Turn's socket sends (lib/conversation-live.mjs): each call starting
// and ending, folded into what its reader sees, and nothing kept.

test('a replayed start is drawn once; an end with no id closes the oldest open call of its tool; an end of no call changes nothing',()=>{
 const one=withStep([],{call:'a',tool:'web_search',preview:'x',state:'started'});
 assert.equal(withStep(one,{call:'a',tool:'web_search',preview:'x',state:'started'}),one);
 const two=withStep(withStep(one,{call:'#4',tool:'terminal',preview:'ls',state:'started'}),{call:'#5',tool:'terminal',preview:'pwd',state:'started'});
 assert.deepEqual(liveView('r',two).now,{tool:'terminal',preview:'pwd'},'the call started last is the one made now');
 const ended=withStep(two,{call:null,tool:'terminal',preview:null,state:'failed'});
 assert.deepEqual(liveView('r',ended),{run:'r',steps:[{tool:'terminal',preview:'ls',state:'failed'}],now:{tool:'terminal',preview:'pwd'}});
 assert.equal(withStep(ended,{call:'zzz',tool:'web_search',preview:null,state:'done'}),ended);
 const mixed=withStep(withStep([],{call:'call_a',tool:'terminal',preview:'ls',state:'started'}),{call:'#7',tool:'terminal',preview:'pwd',state:'started'});
 assert.deepEqual(liveView('r',withStep(mixed,{call:null,tool:'terminal',preview:null,state:'done'})),{run:'r',steps:[{tool:'terminal',preview:'pwd',state:'done'}],now:{tool:'terminal',preview:'ls'}},'an end with no id never closes a call the Engine gave an id');
 const full=Array.from({length:mostLiveSteps},(_,index)=>({call:`c${index}`,tool:'t',preview:null,state:/** @type {const} */('done')}));
 assert.equal(withStep(full,{call:'more',tool:'t',preview:null,state:'started'}),full,'a Turn past its limit shows its first calls');
});

// #1329: Hermes's label of a call is kept from its start, on the call made now and on the call once it ended, beside its
// raw preview; a call with none has no label.
test('a live call keeps Hermes\'s label from its start to its end, and a call with none has none',()=>{
 const started=withStep(withStep([],{call:'a',tool:'connectors__gmail__send_email',preview:'Hello Mona',state:'started',label:'Gmail · send email'}),{call:'b',tool:'terminal',preview:'whoami',state:'started'});
 assert.deepEqual(liveView('r',started.slice(0,1)).now,{tool:'connectors__gmail__send_email',preview:'Hello Mona',label:'Gmail · send email'});
 const ended=withStep(withStep(started,{call:'a',tool:'connectors__gmail__send_email',preview:null,state:'done'}),{call:'b',tool:'terminal',preview:null,state:'failed'});
 assert.deepEqual(liveView('r',ended).steps,[{tool:'connectors__gmail__send_email',preview:'Hello Mona',state:'done',label:'Gmail · send email'},{tool:'terminal',preview:'whoami',state:'failed'}]);
});

// #1475: a Turn on the socket names each call in its view, and what a call opens to is a line of its own beside it, sent
// each time it changes, so the view stays as small as before; a call the view does not name has none.
test('what a call opens to is a line of its own, named by the call the view names',()=>{
 const detail={fields:[{name:/** @type {const} */('command'),text:'ls'}],links:[],args:'{}',answer:null,error:null,seconds:null};
 const calls=withStep([],{call:'call_1',tool:'terminal',preview:'ls',state:'started',detail});
 assert.deepEqual(liveView('turn-1',calls,{named:true}),{run:'turn-1',steps:[],now:{call:'call_1',tool:'terminal',preview:'ls'}});
 assert.deepEqual(liveView('turn-1',calls),{run:'turn-1',steps:[],now:{tool:'terminal',preview:'ls'}},'a view without `named` names none');
 assert.deepEqual(detailLine(calls,{call:'call_1',tool:'terminal',preview:'ls',state:'started',detail}),{detail:{call:'call_1',...detail}});
 assert.equal(detailLine(calls,{call:'call_1',tool:'terminal',preview:'ls',state:'started'}),null);
 assert.equal(detailLine(calls,{call:'call_9',tool:'terminal',preview:'ls',state:'done',detail}),null);
});

test('a live step that wrote on a whiteboard keeps which one and what it wrote there (#5242)',()=>{
 const started=withStep([],{call:'c1',tool:'whiteboard_change',preview:null,state:'started'});
 const ended=withStep(started,{call:'c1',tool:'whiteboard_change',preview:null,state:'done',whiteboard:'b-1',whiteboardThings:['1a2b3c4d']});
 assert.deepEqual(liveView('r',ended).steps,[{tool:'whiteboard_change',preview:null,state:'done',whiteboard:'b-1',whiteboardThings:['1a2b3c4d']}]);
});
