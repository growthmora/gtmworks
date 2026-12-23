import assert from 'node:assert/strict';
import test from 'node:test';
import { nextDue, repeatFrom, startAlongside } from '../addons/plan-board/dates.mjs';
import { changeOne } from '../addons/plan-board/store/cards.mjs';

// #1881: a Plan card's dates change naming the due date it was made from, as a completion does. A change made for an
// occurrence a repeating card has since moved on from changes nothing, and the answer is the card as it is now.

const company='00000000-0000-4000-8000-000000000001';
const person='00000000-0000-4000-8000-000000000002';
const board='00000000-0000-4000-8000-00000000000a';
const list='00000000-0000-4000-8000-0000000000a1';
const cardId='00000000-0000-4000-8000-0000000000cd';
const seen='2026-12-05T10:00:00.000Z';
const advanced='2026-12-12T10:00:00.000Z';
const moved='2026-12-20T10:00:00.000Z';
const dates={start:null,due:moved,repeat:null,reminder:null};

/**
 * A connection with one card on the board, whose due date a write changes: every statement is expected, and any other
 * fails the test. The dates update, the activity insert and the card read answer as the store reads them.
 * @param {string} due the card's due date when it is locked @param {Record<string,unknown>} [card] what else the card has
 */
function connection(due,card={}) {
 let stored=new Date(due);
 /** @type {unknown[][]} */
 const updates=[],activities=[];
 const db={
  locked: [],changes: [],turns: new Map(),mirrors: new Set(),notes: [],mailing: false,
  took:(/** @type {string} */ one)=>{ db.locked.push(one); },
  gaveBack:()=>{},
  query:async(/** @type {string} */ text,/** @type {unknown[]} */ values=[])=>{
   if(text.startsWith('select c.board_id as board from plan_board.cards')) return [{board}];
   if(text.includes('from plan_board.boards b where b.id=$1 and b.company_id=$2')) return [{id:board}];
   if(text.includes('b.template_category as "templateCategory"')) return [{id:board,name:'Board',visibility:'company',description:'',template:false,closedAt:null,
    madeAt:new Date(0),madeBy:person,commenting:'members',addingMembers:'admins',companyEditing:false,showComplete:true,covers:true,cardCounts:false,cardAging:'off'}];
   if(text.startsWith('select role from plan_board.members')) return [{role:'member'}];
   if(text.startsWith('select c.id,c.board_id as board')) return [{id:cardId,board,list,name:'Card',position:1,start_at:null,due_at:stored,complete:false,
    repeat:null,repeat_zone:null,reminder:null,description:'',cover_attachment:null,cover_colour:null,cover_size:null,number:1,template:false,mirror_of:null,archived_at:null,...card}];
   if(text.startsWith('update plan_board.cards set due_at=')) { updates.push(values); stored=/** @type {Date} */(values[1]); return []; }
   if(text.startsWith('update plan_board.cards set start_at=')) { updates.push(values); stored=/** @type {Date} */(values[2]); return []; }
   if(text.startsWith('delete from plan_board.reminders where card_id=$1 and due_at=$2 and reminder>$3')) return [];
   if(text.startsWith('with a as (insert into plan_board.activity')) {
    activities.push(values);
    return [{id:1,kind:values[5],at:new Date(),list:values[2],card:values[3],before:values[6],after:values[7],undo:null,reverses:null,
     person:{id:person,name:'Person'},agent:null,rule:null,board:values[1]}];
   }
   if(text.startsWith('select distinct board_id as board from plan_board.cards where mirror_of')) return [];
   if(text.startsWith('select person_id from plan_board.card_members where card_id=$1')) return [];
   if(text.startsWith('select c.id,c.list_id as "list"')) return [{id:cardId,list,name:'Card',position:1,start:null,due:stored,complete:false,
    repeat:null,reminder:null,description:'',number:1,template:false,mirrorOf:null,comments:0,voters:[],fields:{},members:[],labels:[],checklists:[],attachments:[],cover:null,stickers:[],location:null}];
   throw new Error(`a statement the test does not expect: ${text}`);
  },
 };
 return {db,updates,activities};
}
const by={person,company,role:'contributor'};

test('a dates change naming a due date the card no longer has changes nothing, and the answer is the card as it is now (#1881)',async()=>{
 const {db,updates,activities}=connection(advanced);
 const read=await changeOne(/** @type {any} */(db),by,cardId,{dates,due:seen});
 assert.equal(read.due,advanced);
 assert.deepEqual(updates,[],'the next occurrence is not replaced by a date worked out from the old one');
 assert.deepEqual(activities,[],'nothing is written to the activity');
 assert.deepEqual(db.changes,[]);
});

test('a dates change naming the due date the card has is saved (#1881)',async()=>{
 const {db,updates,activities}=connection(seen);
 const read=await changeOne(/** @type {any} */(db),by,cardId,{dates,due:seen});
 assert.equal(read.due,moved);
 assert.deepEqual(updates,[[cardId,null,new Date(moved),null,null,null,false,null]]);
 assert.equal(activities.length,1);
 assert.deepEqual(activities[0].slice(5,8),['card.due_changed',{due:seen},{due:moved}]);
});

test('a dates change naming a due date that is no instant is refused, writing nothing (#1881)',async()=>{
 const {db,updates,activities}=connection(seen);
 await assert.rejects(changeOne(/** @type {any} */(db),by,cardId,{dates,due:'soon'}),{status:400,reason:'dueInvalid'});
 assert.deepEqual([updates.length,activities.length,db.changes.length],[0,0,0]);
});

test('the due date a dates change names goes with dates alone, as a completion\'s does (#1881)',async()=>{
 const {db}=connection(seen);
 await assert.rejects(changeOne(/** @type {any} */(db),by,cardId,{name:'Renamed',due:seen}),{status:400,reason:'oneChange'});
});

test('a repeating card marked done starts as many days on as it is due, at its own time of day, across a change of the clocks (#4173)',async()=>{
 // Cairo's clocks go forward as Friday 30 April 2027 begins. A weekly card starts at midnight on Thursday the 22nd and is
 // due at noon the day after, in winter time; its next due date, noon on the 30th, is in summer time.
 const {db,updates}=connection('2027-04-23T10:00:00.000Z',{start_at:new Date('2027-04-21T22:00:00.000Z'),repeat:'weekly',repeat_zone:'Africa/Cairo'});
 await changeOne(/** @type {any} */(db),by,cardId,{complete:true,due:'2027-04-23T10:00:00.000Z'});
 assert.deepEqual(updates[0].slice(1,3).map(at=>/** @type {Date} */(at).toISOString()),['2027-04-30T09:00:00.000Z','2027-04-28T22:00:00.000Z'],
  'midnight on Thursday the 29th, not eleven at night on Wednesday');
});

test('a start keeps its day beside a due date that moved, and is never after it (#4173)',()=>{
 const cairo='Africa/Cairo', on=(/** @type {string} */ start,/** @type {string} */ from,/** @type {string} */ to,/** @type {string} */ zone=cairo)=>startAlongside(new Date(start),new Date(from),new Date(to),zone).toISOString();
 // Back across the autumn change (Friday 29 October 2027, midnight): the 1st stays the 1st.
 assert.equal(on('2027-09-30T21:00:00.000Z','2027-10-05T09:00:00.000Z','2027-11-05T10:00:00.000Z'),'2027-10-31T22:00:00.000Z');
 // The midnight the clocks skip is the first moment of that day.
 assert.equal(on('2027-04-22T22:00:00.000Z','2027-04-24T10:00:00.000Z','2027-05-01T09:00:00.000Z'),'2027-04-29T22:00:00.000Z');
 // A start the skipped hour would put after its due date is the due date's own moment.
 assert.equal(on('2027-04-28T22:30:00.000Z','2027-04-28T22:30:00.000Z','2027-04-29T22:15:00.000Z'),'2027-04-29T22:15:00.000Z');
 // With no change of the clocks between them, the same number of hours as ever; without a zone, UTC's days.
 assert.equal(on('2027-01-01T07:00:00.000Z','2027-01-03T07:00:00.000Z','2027-01-10T07:00:00.000Z'),'2027-01-08T07:00:00.000Z');
 assert.equal(startAlongside(new Date('2027-01-01T00:00:00Z'),new Date('2027-01-03T12:00:00Z'),new Date('2027-01-04T12:00:00Z')).toISOString(),'2027-01-02T00:00:00.000Z');
});

/** The due dates of a card marked done `times` times, from `due`, each as its zone's clock reads it. */
const series=(/** @type {string} */ due,/** @type {string} */ repeat,/** @type {string} */ zone,/** @type {number} */ times)=>{
 const read=(/** @type {Date} */ at)=>new Intl.DateTimeFormat('sv-SE',{timeZone:zone,dateStyle:'short',timeStyle:'short'}).format(at), from=new Date(due);
 const dues=[from];
 for(let done=0;done<times;done++) dues.push(nextDue(dues[done],repeat,zone,from));
 return dues.map(read);
};
test('a card that repeats on a day a month has not comes back to its own day the month after (#4178)',()=>{
 assert.deepEqual(series('2027-01-31T07:00:00Z','monthly','Africa/Cairo',4),['2027-01-31 09:00','2027-02-28 09:00','2027-03-31 09:00','2027-04-30 09:00','2027-05-31 09:00']);
 assert.deepEqual(series('2027-12-30T09:00:00Z','monthly','UTC',3),['2027-12-30 09:00','2028-01-30 09:00','2028-02-29 09:00','2028-03-30 09:00']);
 assert.deepEqual(series('2028-02-29T09:00:00Z','yearly','UTC',4),['2028-02-29 09:00','2029-02-28 09:00','2030-02-28 09:00','2031-02-28 09:00','2032-02-29 09:00']);
});
test('a card due at an hour the clocks skip one day is due at its own hour again the day after (#4178)',()=>{
 // Cairo's clocks go from midnight to one as Friday 30 April 2027 begins.
 assert.deepEqual(series('2027-04-28T22:00:00Z','daily','Africa/Cairo',3),['2027-04-29 00:00','2027-04-30 01:00','2027-05-01 00:00','2027-05-02 00:00']);
 assert.deepEqual(series('2027-04-22T22:15:00Z','weekly','Africa/Cairo',2),['2027-04-23 00:15','2027-04-30 01:15','2027-05-07 00:15']);
});
test('a due date changed by hand is what its repeat counts from, unless it is one of the series (#4178)',()=>{
 const from=new Date('2027-01-31T09:00:00Z'), counts=(/** @type {string} */ due,repeat='monthly')=>repeatFrom(new Date(due),repeat,'UTC',from).toISOString();
 assert.equal(counts('2027-02-28T09:00:00Z'),from.toISOString(),'put back on its February by an undo, it is still a card of the 31st');
 assert.equal(counts('2027-02-28T15:30:00Z'),'2027-01-31T15:30:00.000Z','at another time, still of the 31st');
 assert.equal(counts('2027-02-20T09:00:00Z'),'2027-02-20T09:00:00.000Z','on another day, of that day');
 assert.equal(counts('2027-02-03T09:00:00Z','weekly'),from.toISOString());
 assert.equal(counts('2027-02-03T10:00:00Z','weekly'),'2027-02-03T10:00:00.000Z');
 assert.equal(repeatFrom(new Date('2027-02-28T09:00:00Z'),'monthly','UTC').toISOString(),'2027-02-28T09:00:00.000Z','a repeat set now counts from the due date it is set on');
});
test('a completion keeps what the repeat counts from, and the dates saved beside an unchanged due date do too (#4178)',async()=>{
 const from=new Date('2027-01-31T09:00:00Z'), february='2027-02-28T09:00:00.000Z';
 const monthly={repeat:'monthly',repeat_zone:'UTC',repeat_from:from};
 const done=connection(february,monthly);
 await changeOne(/** @type {any} */(done.db),by,cardId,{complete:true,due:february});
 assert.deepEqual(done.updates[0].slice(1,3),[new Date('2027-03-31T09:00:00Z'),null]);
 const reminded=connection(february,monthly);
 await changeOne(/** @type {any} */(reminded.db),by,cardId,{dates:{start:null,due:february,repeat:'monthly',reminder:60,zone:'UTC'},due:february});
 assert.deepEqual(reminded.updates[0].at(-1),from);
 const off=connection(february,monthly);
 await changeOne(/** @type {any} */(off.db),by,cardId,{dates:{start:null,due:february,repeat:null,reminder:null},due:february});
 assert.equal(off.updates[0].at(-1),null);
});
