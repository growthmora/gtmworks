import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextRun } from '../addons/plan-board/dates.mjs';
import { actionsOf, heard, heardKinds, listOfTrigger, otherBoards, reviewBoards, ruleName, triggerOf, triggerWithActions } from '../addons/plan-board/rules.mjs';
import { sendsToReview } from '../addons/plan-board/public/rule-sets.mjs';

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
 assert.deepEqual(triggerOf({kind:'due',amount:2,unit:'days',zone:'UTC'}),{kind:'due',amount:2,unit:'days',zone:'UTC'});
 assert.deepEqual(['minutes','hours','weeks','months'].map(unit=>triggerOf({kind:'due',amount:3,unit,zone:'UTC'}).unit),['minutes','hours','weeks','months']);
 assert.deepEqual(triggerOf({kind:'schedule',every:'week',days:[5,1,1],time:'09:30',zone:'Africa/Cairo',list}),{kind:'schedule',every:'week',time:'09:30',zone:'Africa/Cairo',list,days:[1,5]});
 assert.deepEqual(triggerOf({kind:'schedule',every:'month',day:31,time:'00:00',zone:'UTC',list}),{kind:'schedule',every:'month',time:'00:00',zone:'UTC',list,day:31});
 assert.deepEqual(triggerOf({kind:'schedule',every:'once',date:'2027-02-28',time:'23:59',zone:'UTC',list}),{kind:'schedule',every:'once',time:'23:59',zone:'UTC',list,date:'2027-02-28'});
 refused(()=>triggerOf(null),'triggerInvalid');
 refused(()=>triggerOf({kind:'card',event:'archived'}),'triggerInvalid');
 refused(()=>triggerOf({kind:'card',event:'added',list:'Review'}),'listInvalid');
 refused(()=>triggerOf({kind:'due',amount:0,unit:'days',zone:'UTC'}),'triggerInvalid');
 refused(()=>triggerOf({kind:'card',event:'added',by:'them'}),'triggerInvalid');
 refused(()=>triggerOf({kind:'due',amount:366,unit:'days',zone:'UTC'}),'triggerInvalid');
 refused(()=>triggerOf({kind:'due',amount:25,unit:'months',zone:'UTC'}),'triggerInvalid');
 refused(()=>triggerOf({kind:'due',amount:1,unit:'years',zone:'UTC'}),'triggerInvalid');
 refused(()=>triggerOf({kind:'schedule',every:'day',time:'9:00',zone:'UTC',list}),'timeInvalid');
 refused(()=>triggerOf({kind:'schedule',every:'day',time:'09:00',zone:'Mars/Olympus',list}),'zoneInvalid');
 refused(()=>triggerOf({kind:'schedule',every:'day',time:'09:00',zone:'UTC'}),'listInvalid');
 refused(()=>triggerOf({kind:'schedule',every:'week',days:[],time:'09:00',zone:'UTC',list}),'daysInvalid');
 refused(()=>triggerOf({kind:'schedule',every:'month',day:32,time:'09:00',zone:'UTC',list}),'dayInvalid');
 assert.deepEqual(triggerOf({kind:'schedule',every:'month',nth:'last',weekday:5,day:3,time:'09:00',zone:'UTC',list}),{kind:'schedule',every:'month',time:'09:00',zone:'UTC',list,nth:'last',weekday:5});
 assert.deepEqual(triggerOf({kind:'schedule',every:'month',day:'lastWorking',time:'09:00',zone:'UTC',list}),{kind:'schedule',every:'month',time:'09:00',zone:'UTC',list,day:'lastWorking'});
 assert.deepEqual(triggerOf({kind:'schedule',every:'year',month:3,day:1,time:'09:00',zone:'UTC',list}),{kind:'schedule',every:'year',time:'09:00',zone:'UTC',list,month:3,day:1});
 assert.deepEqual(triggerOf({kind:'schedule',every:'workday',time:'09:00',zone:'UTC',list}),{kind:'schedule',every:'workday',time:'09:00',zone:'UTC',list});
 refused(()=>triggerOf({kind:'schedule',every:'month',nth:5,weekday:1,time:'09:00',zone:'UTC',list}),'dayInvalid');
 refused(()=>triggerOf({kind:'schedule',every:'year',month:13,day:1,time:'09:00',zone:'UTC',list}),'dayInvalid');
 refused(()=>triggerOf({kind:'due',amount:1,unit:'days'}),'zoneInvalid');
 refused(()=>triggerOf({kind:'schedule',every:'once',date:'2027-02-30',time:'09:00',zone:'UTC',list}),'dateInvalid');
});

test('one to ten actions, each of its kind with only its own fields (#1392)',()=>{
 assert.deepEqual(actionsOf([{do:'move',list,at:'top',name:'x'},{do:'join',person:other},{do:'mention',agent:other,text:'  Review\r\nthis  '}]),
  [{do:'move',list,at:'top'},{do:'join'},{do:'mention',agent:other,text:'Review\nthis'}]);
 assert.deepEqual(actionsOf([{do:'dates',which:'due',amount:0,unit:'days',zone:'UTC'},{do:'remove',what:'members',label:list},{do:'sort',by:'name'},{do:'complete',on:false}]),
  [{do:'dates',which:'due',on:'later',amount:0,unit:'days',zone:'UTC'},{do:'remove',what:'members'},{do:'sort',by:'name',order:'asc'},{do:'complete',on:false}]);
 assert.deepEqual(actionsOf([{do:'copy',board:board.toUpperCase(),list,at:'bottom'},{do:'remove',what:'label',label:other},{do:'sort',by:'votes',order:'desc'},{do:'dueComplete',on:false},{do:'leave'},{do:'dates',which:'start',amount:2,unit:'weeks',zone:'UTC'}]),
  [{do:'copy',board,list,at:'bottom'},{do:'remove',what:'label',label:other},{do:'sort',by:'votes',order:'desc'},{do:'dueComplete',on:false},{do:'leave'},{do:'dates',which:'start',on:'later',amount:2,unit:'weeks',zone:'UTC'}]);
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
 refused(()=>actionsOf([{do:'dates',which:'due',amount:-1,unit:'days',zone:'UTC'}]),'amountInvalid');
 refused(()=>actionsOf([{do:'dates',which:'due',days:1,zone:'UTC'}]),'amountInvalid');
 refused(()=>actionsOf([{do:'sort',by:'newest'}]),'sortInvalid');
 refused(()=>actionsOf([{do:'sort',by:'name',order:'up'}]),'sortInvalid');
 assert.deepEqual(actionsOf([{do:'sort',by:'field',field:other.toUpperCase(),order:'desc',then:{by:'inList',field:other}}])[0],
  {do:'sort',by:'field',field:other,order:'desc',then:{by:'inList',order:'asc'}});
 assert.deepEqual(['label','titleDate','inList'].map(by=>actionsOf([{do:'sort',by}])[0].by),['label','titleDate','inList']);
 refused(()=>actionsOf([{do:'sort',by:'field'}]),'fieldInvalid');
 // A date a rule sets: each choice keeps only what it needs, on its zone's clock, at its time if it names one.
 assert.deepEqual(actionsOf([{do:'dates',which:'due',on:'tomorrow',time:'18:00',weekday:2,zone:'Africa/Cairo'},{do:'dates',which:'start',on:'weekday',weekday:1,zone:'UTC'},
  {do:'dates',which:'due',on:'nextMonth',day:31,zone:'UTC'},{do:'dates',which:'due',on:'date',date:'2027-03-01',time:'10:15',zone:'UTC'},{do:'dates',which:'due',amount:3,unit:'workdays',zone:'Africa/Cairo'}]),
  [{do:'dates',which:'due',on:'tomorrow',zone:'Africa/Cairo',time:'18:00'},{do:'dates',which:'start',on:'weekday',zone:'UTC',weekday:1},
   {do:'dates',which:'due',on:'nextMonth',zone:'UTC',day:31},{do:'dates',which:'due',on:'date',zone:'UTC',date:'2027-03-01',time:'10:15'},{do:'dates',which:'due',on:'later',amount:3,unit:'workdays',zone:'Africa/Cairo'}]);
 refused(()=>actionsOf([{do:'dates',which:'due',on:'weekday',zone:'UTC'}]),'dateInvalid');
 refused(()=>actionsOf([{do:'dates',which:'due',on:'date',date:'2027-02-30',zone:'UTC'}]),'dateInvalid');
 refused(()=>actionsOf([{do:'dates',which:'due',on:'today',time:'25:00',zone:'UTC'}]),'timeInvalid');
 refused(()=>actionsOf([{do:'dates',which:'due',on:'today'}]),'zoneInvalid');
 refused(()=>actionsOf([{do:'sort',by:'name',then:'due'}]),'sortInvalid');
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
 assert.equal(heard({kind:'due',amount:1,unit:'days',zone:'UTC'},made,maker),false);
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

test('working days are Sunday to Thursday where the weekend is Friday and Saturday, Monday to Friday elsewhere; a date is counted on in units or working days (#1392)',async()=>{
 const {later}=await import('../addons/plan-board/dates.mjs'); const {workdays}=await import('../addons/plan-board/public/workdays.mjs');
 assert.deepEqual(workdays('Africa/Cairo'),[0,1,2,3,4]);
 assert.deepEqual(workdays('Asia/Riyadh'),[0,1,2,3,4]);
 assert.deepEqual(workdays('Europe/London'),[1,2,3,4,5]);
 assert.deepEqual(workdays('Asia/Dubai'),[1,2,3,4,5]);
 // Thursday 10 December 2026, 15:30 in Cairo (13:30 UTC).
 const thursday=new Date('2026-12-10T13:30:00Z');
 assert.equal(later(thursday,1,'workdays','Africa/Cairo').toISOString(),'2026-12-13T13:30:00.000Z');
 assert.equal(later(thursday,1,'workdays','Europe/London').toISOString(),'2026-12-11T13:30:00.000Z');
 assert.equal(later(thursday,3,'workdays','Europe/London').toISOString(),'2026-12-15T13:30:00.000Z');
 assert.equal(later(thursday,90,'minutes','UTC').toISOString(),'2026-12-10T15:00:00.000Z');
 assert.equal(later(thursday,2,'weeks','Africa/Cairo').toISOString(),'2026-12-24T13:30:00.000Z');
 assert.equal(later(new Date('2027-01-31T09:00:00Z'),1,'months','UTC').toISOString(),'2027-02-28T09:00:00.000Z');
 assert.equal(later(thursday,0,'days','UTC').toISOString(),thursday.toISOString());
});

test('a date a rule sets: today, tomorrow, yesterday, the next weekday, next week (on a weekday), next month (on a day), or a date, at its time on its zone\'s clock (#1392)',async()=>{
 const {dateOn}=await import('../addons/plan-board/dates.mjs');
 // Thursday 10 December 2026, 15:30 in Cairo.
 const now=new Date('2026-12-10T13:30:00Z'), zone='Africa/Cairo';
 const at=(on,more={})=>dateOn({on,zone,...more},now).toISOString();
 assert.equal(at('today',{time:'09:00'}),'2026-12-10T07:00:00.000Z');
 assert.equal(at('today'),'2026-12-10T13:30:00.000Z');
 assert.equal(at('tomorrow',{time:'18:00'}),'2026-12-11T16:00:00.000Z');
 assert.equal(at('yesterday',{time:'09:00'}),'2026-12-09T07:00:00.000Z');
 // The next Monday, and the next Thursday (a week on, never today).
 assert.equal(at('weekday',{weekday:1,time:'09:00'}),'2026-12-14T07:00:00.000Z');
 assert.equal(at('weekday',{weekday:4,time:'09:00'}),'2026-12-17T07:00:00.000Z');
 assert.equal(at('nextWeek',{time:'09:00'}),'2026-12-17T07:00:00.000Z');
 // Next week on a Sunday: the Sunday of the week (Sunday to Saturday) after this one.
 assert.equal(at('nextWeek',{weekday:0,time:'09:00'}),'2026-12-13T07:00:00.000Z');
 assert.equal(at('nextWeek',{weekday:6,time:'09:00'}),'2026-12-19T07:00:00.000Z');
 assert.equal(at('nextMonth',{time:'09:00'}),'2027-01-10T07:00:00.000Z');
 assert.equal(at('nextMonth',{day:31,time:'09:00'}),'2027-01-31T07:00:00.000Z');
 assert.equal(dateOn({on:'nextMonth',day:31,time:'09:00',zone:'UTC'},new Date('2027-01-15T00:00:00Z')).toISOString(),'2027-02-28T09:00:00.000Z');
 assert.equal(at('date',{date:'2027-03-01',time:'10:15'}),'2027-03-01T08:15:00.000Z');
});

test('a calendar rule also runs on the nth or last weekday of the month, the last day or last working day of the month, every working day, and on a day of the year (#1392)',()=>{
 // Monday 7 December 2026, noon in Cairo.
 const now=new Date('2026-12-07T10:00:00Z');
 const run=more=>nextRun({time:'09:00',zone:'Africa/Cairo',...more},now)?.toISOString();
 // The second Tuesday of the month: 8 December.
 assert.equal(run({every:'month',nth:2,weekday:2}),'2026-12-08T07:00:00.000Z');
 // The first Monday has gone by today's 09:00: the first Monday of January.
 assert.equal(run({every:'month',nth:1,weekday:1}),'2027-01-04T07:00:00.000Z');
 assert.equal(run({every:'month',nth:'last',weekday:5}),'2026-12-25T07:00:00.000Z');
 assert.equal(run({every:'month',day:'last'}),'2026-12-31T07:00:00.000Z');
 // The last working day of December in Cairo is Thursday the 31st; in London, Thursday the 31st too; of January 2027 in
 // Cairo, Sunday the 31st, and in London, Friday the 29th.
 assert.equal(run({every:'month',day:'lastWorking'}),'2026-12-31T07:00:00.000Z');
 assert.equal(nextRun({every:'month',day:'lastWorking',time:'09:00',zone:'Africa/Cairo'},new Date('2027-01-01T00:00:00Z'))?.toISOString(),'2027-01-31T07:00:00.000Z');
 assert.equal(nextRun({every:'month',day:'lastWorking',time:'09:00',zone:'Europe/London'},new Date('2027-01-01T00:00:00Z'))?.toISOString(),'2027-01-29T09:00:00.000Z');
 // Every working day: from Thursday evening in Cairo, the next is Sunday.
 assert.equal(nextRun({every:'workday',time:'09:00',zone:'Africa/Cairo'},new Date('2026-12-10T13:30:00Z'))?.toISOString(),'2026-12-13T07:00:00.000Z');
 assert.equal(run({every:'year',month:3,day:1}),'2027-03-01T07:00:00.000Z');
 assert.equal(run({every:'year',month:2,day:29}),'2027-02-28T07:00:00.000Z');
});

test('a rule removes a checklist, a file attachment or a link by its title, and copies a card with its comments when asked (#1392)',()=>{
 assert.deepEqual(actionsOf([{do:'remove',what:'checklist',title:'  Launch   steps '},{do:'remove',what:'attachment',title:' Brief.pdf'},{do:'remove',what:'link',title:'The  brief',label:list}]),
  // A checklist's name keeps its inner spaces, as checklists are named; an attachment's are collapsed, as its are.
  [{do:'remove',what:'checklist',title:'Launch   steps'},{do:'remove',what:'attachment',title:'Brief.pdf'},{do:'remove',what:'link',title:'The brief'}]);
 refused(()=>actionsOf([{do:'remove',what:'link',title:' '}]),'titleInvalid');
 refused(()=>actionsOf([{do:'remove',what:'checklist'}]),'titleInvalid');
 refused(()=>actionsOf([{do:'remove',what:'attachment',title:'x'.repeat(257)}]),'titleInvalid');
 assert.deepEqual(actionsOf([{do:'copy',list,at:'top',comments:true},{do:'copy',list,at:'bottom',comments:'yes'},{do:'move',list,at:'top',comments:true}]),
  [{do:'copy',list,at:'top',comments:true},{do:'copy',list,at:'bottom'},{do:'move',list,at:'top'}]);
});

test('no time at all after a run is the run\'s own moment, even in the hour a clock goes through twice (#1392)',async()=>{
 const { later }=await import('../addons/plan-board/dates.mjs');
 const at=new Date('2026-11-01T06:30:00Z');
 for(const unit of ['minutes','days','workdays','weeks','months']) assert.equal(later(at,0,unit,'America/New_York').toISOString(),at.toISOString());
});

// The trigger and action kinds Trello's Automation draws and the Plan board lacked (#2594, spec #2350, ADR 0045 item 5).
const person=someone, label='dddddddd-0000-4000-8000-000000000001', field='eeeeeeee-0000-4000-8000-000000000001';

test('a card trigger names an event of a card, and of one label, person or Custom Field when the event has one (#2594)',()=>{
 assert.deepEqual(triggerOf({kind:'card',event:'completed',list}),{kind:'card',event:'completed',list,by:'anyone'});
 assert.deepEqual(triggerOf({kind:'card',event:'labelAdded',label:label.toUpperCase(),person}),{kind:'card',event:'labelAdded',list:null,by:'anyone',label});
 assert.deepEqual(triggerOf({kind:'card',event:'labelRemoved'}),{kind:'card',event:'labelRemoved',list:null,by:'anyone',label:null});
 assert.deepEqual(triggerOf({kind:'card',event:'memberLeft',person:maker,label}),{kind:'card',event:'memberLeft',list:null,by:'anyone',person:maker});
 assert.deepEqual(triggerOf({kind:'card',event:'fieldSet',field,by:'me'}),{kind:'card',event:'fieldSet',list:null,by:'me',field});
 assert.deepEqual(['incompleted','memberJoined','attachmentAdded','commentPosted','checklistAdded','itemAdded','itemChecked','itemUnchecked','fieldCleared']
  .map(event=>triggerOf({kind:'card',event}).event),['incompleted','memberJoined','attachmentAdded','commentPosted','checklistAdded','itemAdded','itemChecked','itemUnchecked','fieldCleared']);
 refused(()=>triggerOf({kind:'card',event:'labelAdded',label:'Green'}),'labelInvalid');
 refused(()=>triggerOf({kind:'card',event:'memberJoined',person:'Omar'}),'personInvalid');
 refused(()=>triggerOf({kind:'card',event:'fieldCleared',field:'Budget'}),'fieldInvalid');
 refused(()=>triggerOf({kind:'card',event:'cardExploded'}),'triggerInvalid');
 refused(()=>triggerOf({kind:'card',event:'completed',by:'them'}),'triggerInvalid');
});

test('a list trigger hears a list made, renamed or archived, and its rule only creates cards (#2594)',()=>{
 assert.deepEqual(triggerOf({kind:'list',event:'renamed',list,extra:1}),{kind:'list',event:'renamed',by:'anyone'});
 assert.deepEqual(['created','renamed','archived'].map(event=>triggerOf({kind:'list',event,by:'me'}).event),['created','renamed','archived']);
 refused(()=>triggerOf({kind:'list',event:'moved'}),'triggerInvalid');
 refused(()=>triggerOf({kind:'list',event:'created',by:'them'}),'triggerInvalid');
 const create=actionsOf([{do:'createCard',name:'Welcome'}]);
 assert.deepEqual(triggerWithActions(triggerOf({kind:'list',event:'created'}),create).actions,create);
 refused(()=>triggerWithActions(triggerOf({kind:'list',event:'created'}),actionsOf([{do:'complete',on:true}])),'listRuleActions');
 refused(()=>triggerWithActions(triggerOf({kind:'list',event:'created'}),actionsOf([{do:'report',what:'snapshot',list}])),'listRuleActions');
 // An archived list is no place to make a card: the rule names where.
 refused(()=>triggerWithActions(triggerOf({kind:'list',event:'archived'}),create),'listInvalid');
 assert.equal(triggerWithActions(triggerOf({kind:'list',event:'archived'}),actionsOf([{do:'createCard',name:'Wrap up',list}])).actions[0].list,list);
 assert.equal(listOfTrigger(triggerOf({kind:'list',event:'created'})),null);
});

test('a card button keeps "close the card after running" on a card button alone (#2594)',()=>{
 const button={kind:'button',on:'card',icon:'flag',zone:'UTC'};
 assert.deepEqual(triggerOf({...button,close:true}),{...button,close:true});
 assert.deepEqual(triggerOf({...button,close:false}),button);
 assert.deepEqual(triggerOf(button),button);
 refused(()=>triggerOf({...button,close:'yes'}),'closeInvalid');
 refused(()=>triggerOf({...button,on:'board',close:true,list}),'closeInvalid');
 assert.deepEqual(triggerOf({...button,on:'board',close:false,list}),{...button,on:'board',list});
});

test('the new actions keep only their own fields, each checked (#2594)',()=>{
 assert.deepEqual(actionsOf([{do:'createCard',name:'  Brief \n for  the reel ',list:list.toUpperCase(),at:'top',extra:1},{do:'createCard',name:'Next'}]),
  [{do:'createCard',name:'Brief for  the reel',list,at:'top'},{do:'createCard',name:'Next',at:'bottom'}]);
 assert.deepEqual(actionsOf([{do:'addChecklist',title:' Launch  steps '},{do:'setField',field:field.toUpperCase(),value:'Ready'},{do:'setField',field,value:3},{do:'setField',field,value:false},{do:'clearField',field,value:1}]),
  [{do:'addChecklist',title:'Launch  steps'},{do:'setField',field,value:'Ready'},{do:'setField',field,value:3},{do:'setField',field,value:false},{do:'clearField',field}]);
 assert.deepEqual(actionsOf([{do:'item',op:'check',item:' Draft '},{do:'item',op:'uncheck',item:'Draft',checklist:'Steps',person}, {do:'item',op:'remove',item:'Draft',checklist:''},
  {do:'item',op:'add',item:'Proof',checklist:'Steps'},{do:'item',op:'assign',item:'Proof',person},{do:'item',op:'due',item:'Proof',on:'tomorrow',zone:'UTC',time:'09:00'},
  {do:'item',op:'due',item:'Proof',amount:2,unit:'days',zone:'UTC'}]),
  [{do:'item',op:'check',item:'Draft'},{do:'item',op:'uncheck',item:'Draft',checklist:'Steps'},{do:'item',op:'remove',item:'Draft'},{do:'item',op:'add',item:'Proof',checklist:'Steps'},
   {do:'item',op:'assign',item:'Proof',person},{do:'item',op:'due',item:'Proof',on:'tomorrow',zone:'UTC',time:'09:00'},{do:'item',op:'due',item:'Proof',on:'later',amount:2,unit:'days',zone:'UTC'}]);
 refused(()=>actionsOf([{do:'createCard',name:' '}]),'nameMissing');
 refused(()=>actionsOf([{do:'createCard',name:'x'.repeat(513)}]),'nameMissing');
 refused(()=>actionsOf([{do:'createCard',name:'Card',list:'Review'}]),'listInvalid');
 refused(()=>actionsOf([{do:'createCard',name:'Card',at:'middle'}]),'actionInvalid');
 refused(()=>actionsOf([{do:'addChecklist'}]),'titleInvalid');
 refused(()=>actionsOf([{do:'addChecklist',title:'x'.repeat(513)}]),'titleInvalid');
 refused(()=>actionsOf([{do:'setField',field:'Budget',value:1}]),'fieldInvalid');
 refused(()=>actionsOf([{do:'setField',field}]),'valueInvalid');
 refused(()=>actionsOf([{do:'setField',field,value:null}]),'valueInvalid');
 refused(()=>actionsOf([{do:'setField',field,value:Number.POSITIVE_INFINITY}]),'valueInvalid');
 refused(()=>actionsOf([{do:'clearField'}]),'fieldInvalid');
 refused(()=>actionsOf([{do:'item',op:'tick',item:'Draft'}]),'actionInvalid');
 refused(()=>actionsOf([{do:'item',op:'check'}]),'titleInvalid');
 refused(()=>actionsOf([{do:'item',op:'add',item:'Proof'}]),'titleInvalid');
 refused(()=>actionsOf([{do:'item',op:'assign',item:'Proof'}]),'personInvalid');
 refused(()=>actionsOf([{do:'item',op:'due',item:'Proof',on:'weekday',zone:'UTC'}]),'dateInvalid');
 refused(()=>actionsOf([{do:'item',op:'due',item:'Proof',on:'today'}]),'zoneInvalid');
});

test('a card rule hears each new event once, of the one label, person or field it names, in its list, by anyone or its maker (#2594)',()=>{
 const at=(kind,rest={})=>({kind,list,card:'c',before:null,after:null,person:someone,...rest});
 const hears=(trigger,entry)=>heard({kind:'card',list:null,by:'anyone',...trigger},entry,maker);
 assert.equal(hears({event:'completed'},at('card.completed',{before:{complete:false},after:{complete:true}})),true);
 assert.equal(hears({event:'completed'},at('card.completed',{before:{complete:true},after:{complete:false}})),false);
 assert.equal(hears({event:'incompleted'},at('card.completed',{before:{complete:true},after:{complete:false}})),true);
 assert.equal(hears({event:'labelAdded'},at('card.label_added',{after:{label}})),true);
 assert.equal(hears({event:'labelAdded',label},at('card.label_added',{after:{label}})),true);
 assert.equal(hears({event:'labelAdded',label:other},at('card.label_added',{after:{label}})),false);
 assert.equal(hears({event:'labelAdded'},at('card.label_removed',{before:{label}})),false);
 assert.equal(hears({event:'labelRemoved',label},at('card.label_removed',{before:{label}})),true);
 assert.equal(hears({event:'memberJoined',person:maker},at('card.member_added',{after:{person:maker}})),true);
 assert.equal(hears({event:'memberJoined',person:maker},at('card.member_added',{after:{person:someone}})),false);
 assert.equal(hears({event:'memberLeft',person:someone},at('card.member_removed',{before:{person:someone}})),true);
 assert.deepEqual([['attachmentAdded','card.attachment_added'],['commentPosted','comment.added'],['checklistAdded','checklist.added'],['itemAdded','item.added'],['itemChecked','item.checked'],['itemUnchecked','item.unchecked']]
  .map(([event,kind])=>hears({event},at(kind))),[true,true,true,true,true,true]);
 assert.equal(hears({event:'itemChecked'},at('item.unchecked')),false);
 assert.deepEqual(['card.field_set','card.field_changed'].map(kind=>hears({event:'fieldSet',field},at(kind,{after:{field}}))),[true,true]);
 assert.equal(hears({event:'fieldSet',field},at('card.field_set',{after:{field:other}})),false);
 assert.equal(hears({event:'fieldCleared',field},at('card.field_cleared',{before:{field,value:1},after:{field}})),true);
 // In its list alone, by its maker alone, never a rule's own change, never an entry about no card.
 assert.equal(hears({event:'commentPosted',list},at('comment.added')),true);
 assert.equal(hears({event:'commentPosted',list:other},at('comment.added')),false);
 assert.deepEqual([someone,maker].map(person=>hears({event:'commentPosted',by:'me'},at('comment.added',{person}))),[false,true]);
 assert.equal(hears({event:'commentPosted'},at('comment.added',{rule:'r'})),false);
 assert.equal(hears({event:'commentPosted'},at('comment.added',{card:null})),false);
 assert.deepEqual(heardKinds({kind:'card',event:'fieldSet'}),['card.field_set','card.field_changed']);
 assert.deepEqual(heardKinds({kind:'card',event:'added'}),['card.created','card.moved']);
 assert.deepEqual(heardKinds({kind:'list',event:'renamed'}),['list.renamed']);
 assert.deepEqual(heardKinds({kind:'due'}),[]);
});

test('a card rule hears the reviewer\'s answer it names and neither of the others, in its list, once for the answer\'s own entry (#5657)',()=>{
 const answers={contentAccepted:'accepted',contentChanges:'changes',contentRejected:'rejected'};
 const at=(answer,rest={})=>({kind:'card.content_answered',list,card:'c',before:null,after:{submission:'s',version:1,answer},person:someone,...rest});
 for(const [event,own] of Object.entries(answers)) {
  const trigger=triggerOf({kind:'card',event,list});
  assert.deepEqual(trigger,{kind:'card',event,list,by:'anyone'});
  assert.deepEqual(heardKinds(trigger),['card.content_answered']);
  for(const given of Object.values(answers)) assert.equal(heard(trigger,at(given),maker),given===own,`${event} on ${given}`);
  assert.equal(heard(trigger,at(own,{list:other}),maker),false);
  assert.equal(heard({...trigger,list:null},at(own,{list:other}),maker),true);
  assert.equal(heard(trigger,{...at(own),kind:'card.content_submitted'},maker),false);
 }
 // No act of a rule records an answer.
 for(const act of ['contentAccepted','content','answer','accept']) refused(()=>actionsOf([{do:act,answer:'accepted'}]),'actionInvalid');
});

test('"Send to review" keeps who checked the piece, trimmed on one line, and nothing when it is left empty (#5841)',()=>{
 assert.deepEqual(actionsOf([{do:'submitContent',checkedBy:'  Sami\n Nour ',channels:[]},{do:'submitContent',checkedBy:' '},{do:'submitContent'},{do:'submitContent',checkedBy:null}]),
  [{do:'submitContent',checkedBy:'Sami Nour'},{do:'submitContent'},{do:'submitContent'},{do:'submitContent'}]);
 refused(()=>actionsOf([{do:'submitContent',checkedBy:7}]),'contentNotChecked');
 refused(()=>actionsOf([{do:'submitContent',checkedBy:'x'.repeat(201)}]),'contentNotChecked');
 refused(()=>triggerWithActions(triggerOf({kind:'list',event:'created'}),actionsOf([{do:'submitContent'}])),'listRuleActions');
 // Whose reviewer it asks: the board the card is on by then.
 const sends=(...actions)=>reviewBoards(actionsOf(actions),board);
 assert.deepEqual(sends({do:'submitContent'}),[board]);
 assert.deepEqual(sends({do:'move',list,at:'top'},{do:'submitContent'}),[board]);
 assert.deepEqual(sends({do:'move',board:other,list,at:'top'},{do:'submitContent'}),[other]);
 assert.deepEqual(sends({do:'submitContent'},{do:'move',board:other,list,at:'top'}),[board]);
 assert.deepEqual(sends({do:'copy',board:other,list,at:'top'}),[]);
 assert.deepEqual([[{do:'submitContent'}],[{do:'join'}]].map(sendsToReview),[true,false]);
});

test('a card rule hears content submitted by a person or an Agent, in its list, and never what a rule submitted (#5841)',()=>{
 const trigger=triggerOf({kind:'card',event:'contentSubmitted',list}), sent={kind:'card.content_submitted',list,card:'c',before:null,after:{submission:'s',version:1},person:someone};
 assert.deepEqual(heardKinds(trigger),['card.content_submitted']);
 assert.equal(heard(trigger,sent,maker),true);
 assert.equal(heard(trigger,{...sent,rule:'r'},maker),false);
 assert.equal(heard(trigger,{...sent,list:other},maker),false);
 assert.equal(heard(trigger,{...sent,kind:'card.content_answered',after:{answer:'accepted'}},maker),false);
});

test('a list rule hears a list made, renamed or archived, by anyone or its maker, never a rule\'s own change or a card\'s (#2594)',()=>{
 const at=(kind,rest={})=>({kind,list,card:null,before:null,after:null,person:someone,...rest});
 assert.deepEqual(['created','renamed','archived'].map(event=>heard({kind:'list',event,by:'anyone'},at(`list.${event}`),maker)),[true,true,true]);
 assert.equal(heard({kind:'list',event:'created',by:'anyone'},at('list.renamed'),maker),false);
 assert.deepEqual([someone,maker].map(person=>heard({kind:'list',event:'created',by:'me'},at('list.created',{person}),maker)),[false,true]);
 assert.equal(heard({kind:'list',event:'created',by:'anyone'},at('list.created',{rule:'r'}),maker),false);
 assert.equal(heard({kind:'list',event:'created',by:'anyone'},at('list.created',{card:'c'}),maker),false);
 assert.equal(heard({kind:'card',event:'added',list:null,by:'anyone'},at('list.created'),maker),false);
});
