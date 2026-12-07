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
