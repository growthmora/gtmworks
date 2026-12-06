import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextRun } from '../addons/plan-board/dates.mjs';
import { actionsOf, heard, otherBoards, ruleName, triggerOf } from '../addons/plan-board/rules.mjs';

// A board's automation rules (#1392, spec #1365 stories 29, 66 and 78), the Add-on's side without its database: what a
// trigger and its actions may be, which activity entry sets a card rule going (never a rule's own), and when a calendar
// rule runs next on its zone's clock. tests/plan-board-automation.spec.ts walks the whole through the gate, with the store
// and the Add-on's clock.
const list='aaaaaaaa-0000-4000-8000-000000000001', other='aaaaaaaa-0000-4000-8000-000000000002', board='bbbbbbbb-0000-4000-8000-000000000001';
const maker='cccccccc-0000-4000-8000-000000000001', someone='cccccccc-0000-4000-8000-000000000002';
const refused=(work,reason)=>assert.throws(work,error=>error.status===400&&error.reason===reason);

test('a trigger keeps only its own fields, each checked (#1392)',()=>{
 assert.deepEqual(triggerOf({kind:'card',event:'added',list:list.toUpperCase(),extra:1}),{kind:'card',event:'added',list,by:'anyone'});
 assert.deepEqual(triggerOf({kind:'card',event:'moved',by:'me'}),{kind:'card',event:'moved',list:null,by:'me'});
 assert.deepEqual(triggerOf({kind:'due',amount:2,unit:'days'}),{kind:'due',amount:2,unit:'days'});
 assert.deepEqual(['minutes','hours','weeks','months'].map(unit=>triggerOf({kind:'due',amount:3,unit}).unit),['minutes','hours','weeks','months']);
 assert.deepEqual(triggerOf({kind:'schedule',every:'week',days:[5,1,1],time:'09:30',zone:'Africa/Cairo',list}),{kind:'schedule',every:'week',time:'09:30',zone:'Africa/Cairo',list,days:[1,5]});
 assert.deepEqual(triggerOf({kind:'schedule',every:'month',day:31,time:'00:00',zone:'UTC',list}),{kind:'schedule',every:'month',time:'00:00',zone:'UTC',list,day:31});
 assert.deepEqual(triggerOf({kind:'schedule',every:'once',date:'2027-02-28',time:'23:59',zone:'UTC',list}),{kind:'schedule',every:'once',time:'23:59',zone:'UTC',list,date:'2027-02-28'});
 refused(()=>triggerOf(null),'triggerInvalid');
 refused(()=>triggerOf({kind:'card',event:'archived'}),'triggerInvalid');
 refused(()=>triggerOf({kind:'card',event:'added',list:'Review'}),'listInvalid');
 refused(()=>triggerOf({kind:'due',amount:0,unit:'days'}),'triggerInvalid');
 refused(()=>triggerOf({kind:'card',event:'added',by:'them'}),'triggerInvalid');
 refused(()=>triggerOf({kind:'due',amount:366,unit:'days'}),'triggerInvalid');
 refused(()=>triggerOf({kind:'due',amount:25,unit:'months'}),'triggerInvalid');
 refused(()=>triggerOf({kind:'due',amount:1,unit:'years'}),'triggerInvalid');
 refused(()=>triggerOf({kind:'schedule',every:'day',time:'9:00',zone:'UTC',list}),'timeInvalid');
 refused(()=>triggerOf({kind:'schedule',every:'day',time:'09:00',zone:'Mars/Olympus',list}),'zoneInvalid');
 refused(()=>triggerOf({kind:'schedule',every:'day',time:'09:00',zone:'UTC'}),'listInvalid');
 refused(()=>triggerOf({kind:'schedule',every:'week',days:[],time:'09:00',zone:'UTC',list}),'daysInvalid');
 refused(()=>triggerOf({kind:'schedule',every:'month',day:32,time:'09:00',zone:'UTC',list}),'dayInvalid');
 refused(()=>triggerOf({kind:'schedule',every:'once',date:'2027-02-30',time:'09:00',zone:'UTC',list}),'dateInvalid');
});

test('one to ten actions, each of its kind with only its own fields (#1392)',()=>{
 assert.deepEqual(actionsOf([{do:'move',list,at:'top',name:'x'},{do:'join',person:other},{do:'mention',agent:other,text:'  Review\r\nthis  '}]),
  [{do:'move',list,at:'top'},{do:'join'},{do:'mention',agent:other,text:'Review\nthis'}]);
 assert.deepEqual(actionsOf([{do:'dates',which:'due',amount:0,unit:'days'},{do:'remove',what:'members',label:list},{do:'sort',by:'name'},{do:'complete',on:false}]),
  [{do:'dates',which:'due',amount:0,unit:'days'},{do:'remove',what:'members'},{do:'sort',by:'name',order:'asc'},{do:'complete',on:false}]);
 assert.deepEqual(actionsOf([{do:'copy',board:board.toUpperCase(),list,at:'bottom'},{do:'remove',what:'label',label:other},{do:'sort',by:'votes',order:'desc'},{do:'dueComplete',on:false},{do:'leave'},{do:'dates',which:'start',amount:2,unit:'weeks'}]),
  [{do:'copy',board,list,at:'bottom'},{do:'remove',what:'label',label:other},{do:'sort',by:'votes',order:'desc'},{do:'dueComplete',on:false},{do:'leave'},{do:'dates',which:'start',amount:2,unit:'weeks'}]);
 assert.deepEqual(['checklists','stickers','cover','start','due','dates','labels'].map(what=>actionsOf([{do:'remove',what}])[0].what),['checklists','stickers','cover','start','due','dates','labels']);
 assert.deepEqual(otherBoards(actionsOf([{do:'move',board,list,at:'top'},{do:'copy',board,list,at:'top'},{do:'move',board:other,list,at:'top'},{do:'move',list,at:'top'}]),other),[board]);
 refused(()=>actionsOf([]),'actionsInvalid');
 refused(()=>actionsOf(Array.from({length:11},()=>({do:'join'}))),'actionsInvalid');
 refused(()=>actionsOf([{do:'archive'}]),'actionInvalid');
 refused(()=>actionsOf([{do:'complete'}]),'actionInvalid');
 refused(()=>actionsOf([{do:'dueComplete'}]),'actionInvalid');
 refused(()=>actionsOf([{do:'remove',what:'attachments'}]),'actionInvalid');
 refused(()=>actionsOf([{do:'remove',what:'label'}]),'labelInvalid');
 refused(()=>actionsOf([{do:'move',board:'Other',list,at:'top'}]),'boardInvalid');
 refused(()=>actionsOf([{do:'dates',which:'due',amount:-1,unit:'days'}]),'amountInvalid');
 refused(()=>actionsOf([{do:'dates',which:'due',days:1}]),'amountInvalid');
 refused(()=>actionsOf([{do:'sort',by:'newest'}]),'sortInvalid');
 refused(()=>actionsOf([{do:'sort',by:'name',order:'up'}]),'sortInvalid');
 refused(()=>actionsOf([{do:'comment',text:' '}]),'messageMissing');
 refused(()=>actionsOf([{do:'comment',text:'x'.repeat(4001)}]),'messageTooLong');
 refused(()=>actionsOf([{do:'mention',text:'Hi'}]),'agentInvalid');
 assert.equal(ruleName('  When   a card\nlands '),'When a card lands');
 refused(()=>ruleName(' '),'nameMissing');
 refused(()=>ruleName('x'.repeat(101)),'nameTooLong');
});

test('a card rule hears a card made in or moved into its list, by anyone or by its maker, never a move within it, the board it left, or a rule\'s own change (#1392)',()=>{
 const made={kind:'card.created',list,card:'c',before:null,after:{list}};
 const movedIn={kind:'card.moved',list,card:'c',before:{list:other},after:{list}};
 const within={kind:'card.moved',list,card:'c',before:{list},after:{list}};
 // The entry a move to another board writes on the board the card left names the list it left.
 const left={kind:'card.moved',list:other,card:'c',before:{list:other},after:{list}};
 const added={kind:'card',event:'added',list,by:'anyone'};
 assert.deepEqual([made,movedIn,within,left].map(entry=>heard(added,entry,maker)),[true,true,false,false]);
 assert.deepEqual([made,movedIn].map(entry=>heard({kind:'card',event:'created',list},entry,maker)),[true,false]);
 assert.deepEqual([made,movedIn].map(entry=>heard({kind:'card',event:'moved',list},entry,maker)),[false,true]);
 assert.equal(heard({kind:'card',event:'added',list:null},{...movedIn,list:other,after:{list:other},before:{list}},maker),true);
 assert.equal(heard({kind:'card',event:'added',list:other},made,maker),false);
 assert.equal(heard(added,{...made,rule:'r'},maker),false);
 assert.equal(heard(added,{...made,kind:'card.renamed'},maker),false);
 assert.equal(heard({kind:'due',amount:1,unit:'days'},made,maker),false);
 // By the maker alone: what someone else did sets it not going.
 const mine={kind:'card',event:'added',list,by:'me'};
 assert.deepEqual([{...made,person:maker},{...made,person:someone},{...movedIn,person:maker}].map(entry=>heard(mine,entry,maker)),[true,false,true]);
});

test('a calendar rule runs next at its time on its zone\'s clock: once, every day, on its days, or on its day of the month (#1392)',()=>{
 // Monday 7 December 2026, noon in Cairo (UTC+2).
 const now=new Date('2026-12-07T10:00:00Z');
 assert.equal(nextRun({every:'day',time:'09:00',zone:'Africa/Cairo'},now)?.toISOString(),'2026-12-08T07:00:00.000Z');
 assert.equal(nextRun({every:'day',time:'13:00',zone:'Africa/Cairo'},now)?.toISOString(),'2026-12-07T11:00:00.000Z');
 assert.equal(nextRun({every:'week',days:[1],time:'09:00',zone:'Africa/Cairo'},now)?.toISOString(),'2026-12-14T07:00:00.000Z');
 assert.equal(nextRun({every:'week',days:[3,5],time:'09:00',zone:'Africa/Cairo'},now)?.toISOString(),'2026-12-09T07:00:00.000Z');
 // A month without its day runs on its last day.
 assert.equal(nextRun({every:'month',day:31,time:'09:00',zone:'UTC'},new Date('2027-02-01T00:00:00Z'))?.toISOString(),'2027-02-28T09:00:00.000Z');
 assert.equal(nextRun({every:'month',day:7,time:'09:00',zone:'UTC'},now)?.toISOString(),'2027-01-07T09:00:00.000Z');
 assert.equal(nextRun({every:'once',date:'2026-12-31',time:'20:00',zone:'Asia/Dubai'},now)?.toISOString(),'2026-12-31T16:00:00.000Z');
 assert.equal(nextRun({every:'once',date:'2026-12-01',time:'09:00',zone:'UTC'},now),null);
});
