import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionsOf, buttonIcons, fitted, listOfTrigger, triggerOf } from '../addons/plan-board/rules.mjs';
import { reportOf } from '../addons/plan-board/reports.mjs';
import { iconPaths } from '../addons/plan-board/public/button-icons.mjs';

// A board's buttons and reports (#1393, spec #1365 stories 79 to 81), the Add-on's side without its database: a card or
// board button keeps its icon and the zone it was saved in; a report is an action of a scheduled rule or a board button
// alone; a scheduled rule or board button that only reports names no list; and a report's card says what the recorded
// reports say (snapshot, due soon, my cards, overdue). tests/plan-board-buttons.spec.ts walks the whole through the gate.
const list='aaaaaaaa-0000-4000-8000-000000000001', person='cccccccc-0000-4000-8000-000000000001';
const refused=(work,reason)=>assert.throws(work,error=>error.status===400&&error.reason===reason);

test('a card or board button keeps its icon and its zone, and a board button the list it acts on (#1393)',()=>{
 assert.deepEqual(triggerOf({kind:'button',on:'card',icon:'flag',zone:'Africa/Cairo',list}),{kind:'button',on:'card',icon:'flag',zone:'Africa/Cairo'});
 assert.deepEqual(triggerOf({kind:'button',on:'board',icon:'bolt',zone:'UTC',list:list.toUpperCase()}),{kind:'button',on:'board',icon:'bolt',zone:'UTC',list});
 assert.deepEqual(Object.keys(iconPaths),[...buttonIcons]);
 assert.equal(buttonIcons.length,12);
 refused(()=>triggerOf({kind:'button',on:'list',icon:'flag',zone:'UTC'}),'triggerInvalid');
 refused(()=>triggerOf({kind:'button',on:'card',icon:'unicorn',zone:'UTC'}),'iconInvalid');
 refused(()=>triggerOf({kind:'button',on:'card',icon:'flag'}),'zoneInvalid');
 refused(()=>triggerOf({kind:'button',on:'board',icon:'flag',zone:'UTC'}),'listInvalid');
 assert.equal(listOfTrigger(triggerOf({kind:'button',on:'card',icon:'flag',zone:'UTC'})),null);
});

test('a report is an action of a scheduled rule or a board button, and one that only reports names no list (#1393)',()=>{
 assert.deepEqual(actionsOf([{do:'report',what:'dueSoon',list,days:3,person}]),[{do:'report',what:'dueSoon',list,days:3}]);
 assert.deepEqual(actionsOf([{do:'report',what:'dueSoon',list}]),[{do:'report',what:'dueSoon',list,days:7}]);
 assert.deepEqual(actionsOf([{do:'report',what:'mine',list,person}]),[{do:'report',what:'mine',list,person}]);
 assert.deepEqual(actionsOf([{do:'report',what:'mine',list}]),[{do:'report',what:'mine',list}]);
 assert.deepEqual(['snapshot','overdue'].map(what=>actionsOf([{do:'report',what,list,days:3}])[0]),[{do:'report',what:'snapshot',list},{do:'report',what:'overdue',list}]);
 refused(()=>actionsOf([{do:'report',what:'everything',list}]),'actionInvalid');
 refused(()=>actionsOf([{do:'report',what:'dueSoon',list,days:31}]),'daysInvalid');
 refused(()=>actionsOf([{do:'report',what:'snapshot'}]),'listInvalid');

 const reports=actionsOf([{do:'report',what:'snapshot',list}]);
 const daily={kind:'schedule',every:'day',time:'08:00',zone:'UTC'};
 // Only reports: no list to act on; anything else needs one.
 assert.deepEqual(fitted(triggerOf(daily,{listless:true}),reports),{trigger:{...daily,list:null},actions:reports});
 assert.deepEqual(fitted(triggerOf({kind:'button',on:'board',icon:'chart',zone:'UTC'},{listless:true}),reports).trigger,{kind:'button',on:'board',icon:'chart',zone:'UTC',list:null});
 refused(()=>fitted(triggerOf(daily,{listless:true}),actionsOf([{do:'sort',by:'due'}])),'listInvalid');
 // A report is made on a schedule or a press of the board's button, never once for each card.
 for(const trigger of [{kind:'card',event:'added',list},{kind:'due',amount:1,unit:'days',zone:'UTC'},{kind:'button',on:'card',icon:'flag',zone:'UTC'}])
  refused(()=>fitted(triggerOf(trigger),reports),'reportNotHere');
});

const at=new Date('2026-12-07T10:00:00Z');
const words=(name,...values)=>`${name}(${values.join('|')})`;
const lists=[{id:'l1',name:'Ideas'},{id:'l2',name:'Review'}];
const cards=[
 {id:'c1',number:1,name:'Reel',list:'l1',due:'2026-12-08T09:00:00Z',complete:false,members:[person]},
 {id:'c2',number:2,name:'Post',list:'l2',due:'2026-12-01T09:00:00Z',complete:false,members:[]},
 {id:'c3',number:3,name:'Story',list:'l2',due:'2026-12-20T09:00:00Z',complete:false,members:[person]},
 {id:'c4',number:4,name:'Done one',list:'l2',due:'2026-12-02T09:00:00Z',complete:true,members:[person]},
];
const base={lists,cards,at,zone:'UTC',language:'en',words,link:id=>`https://gtm.example/c/rs/plan/c/${id}`};

test('a report\'s card: the snapshot counts each list\'s cards, and due soon, my cards and overdue list theirs with their lists and due dates (#1393)',()=>{
 const snapshot=reportOf({...base,report:{what:'snapshot'}});
 assert.equal(snapshot.name,'reportNameSnapshot(Dec 7, 2026)');
 assert.equal(snapshot.description,'reportSnapshotSaid(4|2)\n\n- reportListCount(Ideas|1)\n- reportListCount(Review|3)');
 const soon=reportOf({...base,report:{what:'dueSoon',days:2}});
 assert.equal(soon.name,'reportNameDueSoon(Dec 7, 2026)');
 assert.equal(soon.description,'reportDueSoonSaid(2)\n\n- reportCardLine([Reel](https://gtm.example/c/rs/plan/c/c1)|Ideas|Dec 8, 2026, 9:00 AM)');
 const mine=reportOf({...base,report:{what:'mine',person},personName:'Omar'});
 assert.equal(mine.description,'reportMineSaid(Omar)\n\n- reportCardLine([Reel](https://gtm.example/c/rs/plan/c/c1)|Ideas|Dec 8, 2026, 9:00 AM)\n- reportCardLine([Story](https://gtm.example/c/rs/plan/c/c3)|Review|Dec 20, 2026, 9:00 AM)');
 const overdue=reportOf({...base,report:{what:'overdue'},link:()=>''});
 assert.equal(overdue.description,'reportOverdueSaid()\n\n- reportCardLine(#2 Post|Review|Dec 1, 2026, 9:00 AM)');
 assert.equal(reportOf({...base,cards:[],report:{what:'overdue'}}).description,'reportOverdueSaid()\n\nreportNothing()');
 // A name with Markdown in it is said as written, not read as a link.
 assert.match(reportOf({...base,cards:[{...cards[1],name:'[x](javascript:y)'}],report:{what:'overdue'}}).description,/\[\\\[x\\\]\\\(javascript:y\\\)\]\(https/);
});
