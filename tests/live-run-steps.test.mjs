import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detailLine, foldedLines, liveChange, liveView, viewFolder, withStep } from '../lib/live-steps.mjs';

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
 // #5559: and the question a call left for a person, so its card stands as the Agent goes on.
 assert.deepEqual(liveView('r',withStep([{call:'c2',tool:'gtmworks_question',preview:null,state:'started'}],{call:'c2',tool:'gtmworks_question',preview:null,state:'done',question:7})).steps,[{tool:'gtmworks_question',preview:null,state:'done',question:7}]);
});

// #5542: after a read's first view, a line tells the one call that started or ended, and the reader's fold makes the whole view of it.
test('each change folds into the view that names every call, one of several open at once ending in its own place',()=>{
 const steps=[
  {call:'a',tool:'terminal',preview:'ls',state:'started',label:'List'},{call:'b',tool:'read_file',preview:'x.md',state:'started'},
  {call:'b',tool:'read_file',preview:null,state:'done'},{call:'c',tool:'whiteboard_change',preview:null,state:'started'},
  {call:'a',tool:'terminal',preview:null,state:'failed',error:'no such file'},{call:'c',tool:'whiteboard_change',preview:null,state:'done',whiteboard:'b-1'}];
 let calls=[]; let held=liveView('r',calls,{named:true}); const lines=[held]; const fold=viewFolder(); fold(held);
 for(const step of steps) {
  const next=withStep(calls,/** @type {any} */(step)); const line={change:{run:'r',...liveChange(calls,next)}}; calls=next; lines.push(line);
  held=fold(line);
  assert.deepEqual(held,liveView('r',calls,{named:true}),`after ${step.call} ${step.state}`);
 }
 assert.deepEqual(held.steps.map(step=>step.call),['a','b','c']);
 assert.deepEqual(foldedLines(lines),[held],'a late reader is told one whole view');
 assert.equal(viewFolder()(lines[1]),null,'a change of a view never read draws nothing');
 const other=viewFolder(); other({...held,run:'other'}); assert.equal(other(lines[1]),null,'nor does one of another Turn');
 assert.equal(other(lines[0]),lines[0],'any other line is itself');
});
