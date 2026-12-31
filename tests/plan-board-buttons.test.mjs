import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionsOf, buttonIcons, triggerWithActions, listOfTrigger, triggerOf } from '../addons/plan-board/rules.mjs';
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

test('a card button keeps the lists it shows in, once each and in one order, and none is every list, as a button saved before (#5657)',()=>{
 const button={kind:'button',on:'card',icon:'flag',zone:'UTC'}, other='aaaaaaaa-0000-4000-8000-000000000002';
 assert.deepEqual(triggerOf({...button,lists:[other,list.toUpperCase(),other]}),{...button,lists:[list,other]});
 for(const none of [undefined,null,[]]) assert.deepEqual(triggerOf({...button,lists:none}),button);
 for(const wrong of [list,'all',{},[1],['x'],[null]]) refused(()=>triggerOf({...button,lists:wrong}),'listInvalid');
 // A board button names its one list, as it did.
 assert.deepEqual(triggerOf({...button,on:'board',list,lists:[other]}),{...button,on:'board',list});
});

test('a report is an action of a scheduled rule or a board button, and one that only reports names no list (#1393)',()=>{
 // As the reading records them: no day count (due soon is the next 7 days) and no one else's cards (my cards are the maker's).
 assert.deepEqual(['snapshot','dueSoon','mine','overdue'].map(what=>actionsOf([{do:'report',what,list,days:3,person}])[0]),
  ['snapshot','dueSoon','mine','overdue'].map(what=>({do:'report',what,list})));
 refused(()=>actionsOf([{do:'report',what:'everything',list}]),'actionInvalid');
 refused(()=>actionsOf([{do:'report',what:'snapshot'}]),'listInvalid');

 const reports=actionsOf([{do:'report',what:'snapshot',list}]);
 const daily={kind:'schedule',every:'day',time:'08:00',zone:'UTC'};
 // Only reports: no list to act on; anything else needs one.
 assert.deepEqual(triggerWithActions(triggerOf(daily,{listless:true}),reports),{trigger:{...daily,list:null},actions:reports});
 assert.deepEqual(triggerWithActions(triggerOf({kind:'button',on:'board',icon:'chart',zone:'UTC'},{listless:true}),reports).trigger,{kind:'button',on:'board',icon:'chart',zone:'UTC',list:null});
 refused(()=>triggerWithActions(triggerOf(daily,{listless:true}),actionsOf([{do:'sort',by:'due'}])),'listInvalid');
 // A report is made on a schedule or a press of the board's button, never once for each card.
 for(const trigger of [{kind:'card',event:'added',list},{kind:'due',amount:1,unit:'days',zone:'UTC'},{kind:'button',on:'card',icon:'flag',zone:'UTC'}])
  refused(()=>triggerWithActions(triggerOf(trigger),reports),'reportNotHere');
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
const base={lists,cards,at,zone:'UTC',language:'en',words,link:id=>`https://gtm.example/c/pq/plan/c/${id}`};

test('a report\'s card: the snapshot counts each list\'s cards, and due soon (the next 7 days), my cards (the maker\'s) and overdue list theirs with their lists and due dates (#1393)',()=>{
 const snapshot=reportOf({...base,report:{what:'snapshot'}});
 assert.equal(snapshot.name,'reportNameSnapshot(Dec 7, 2026)');
 assert.equal(snapshot.description,'reportSnapshotSaid(countOpenCards(4)|countLists(2))\n\n- reportListCount(Ideas|1)\n- reportListCount(Review|3)');
 const soon=reportOf({...base,cards:[...cards,{id:'c5',number:5,name:'Later',list:'l1',due:'2026-12-14T10:00:01Z',complete:false,members:[]}],report:{what:'dueSoon'}});
 assert.equal(soon.name,'reportNameDueSoon(Dec 7, 2026)');
 // The next 7 days: Reel (tomorrow) is in, Later (a second past 7 days) and Post (past) are not.
 assert.equal(soon.description,'reportDueSoonSaid(7)\n\n- reportCardLine([Reel](https://gtm.example/c/pq/plan/c/c1)|Ideas|Dec 8, 2026, 9:00 AM)');
 const mine=reportOf({...base,report:{what:'mine',person},personName:'Omar'});
 assert.equal(mine.description,'reportMineSaid(Omar)\n\n- reportCardLine([Reel](https://gtm.example/c/pq/plan/c/c1)|Ideas|Dec 8, 2026, 9:00 AM)\n- reportCardLine([Story](https://gtm.example/c/pq/plan/c/c3)|Review|Dec 20, 2026, 9:00 AM)');
 const overdue=reportOf({...base,report:{what:'overdue'},link:()=>''});
 assert.equal(overdue.description,'reportOverdueSaid()\n\n- reportCardLine(#2 Post|Review|Dec 1, 2026, 9:00 AM)');
 assert.equal(reportOf({...base,cards:[],report:{what:'overdue'}}).description,'reportOverdueSaid()\n\nreportNothing()');
 // A name with Markdown in it is said as written, not read as a link.
 assert.match(reportOf({...base,cards:[{...cards[1],name:'[x](javascript:y)'}],report:{what:'overdue'}}).description,/\[\\\[x\\\]\\\(javascript:y\\\)\]\(https/);
});

test('a report with more cards than a description holds says the first that fit and how many more there are, and is still made (#1393)',()=>{
 const many=Array.from({length:2000},(_,index)=>({id:`m${index}`,number:index+1,name:`Card ${'x'.repeat(40)} ${index}`,list:'l1',due:'2026-12-01T09:00:00Z',complete:false,members:[]}));
 const {description}=reportOf({...base,cards:many,report:{what:'overdue'}});
 const lines=description.split('\n');
 assert.ok([...description].length<=16384);
 const shown=lines.filter(line=>line.startsWith('- ')).length;
 assert.ok(shown>0&&shown<many.length);
 assert.equal(lines.at(-1),`reportMore(${new Intl.NumberFormat('en').format(many.length-shown)})`);
 // One more line would not have fitted.
 assert.ok([...description].length+[...lines[2]].length+1>16384-[...lines.at(-1)].length);
 // A report that fits says no more.
 assert.doesNotMatch(reportOf({...base,report:{what:'overdue'}}).description,/reportMore/);
});

test('a report\u2019s card says one card and one list in the singular',()=>{
 const one=reportOf({...base,lists:[lists[0]],cards:[cards[0]],report:{what:'snapshot'}});
 assert.equal(one.description,'reportSnapshotSaid(countOpenCardsOne(1)|countListsOne(1))\n\n- reportListCount(Ideas|1)');
});

