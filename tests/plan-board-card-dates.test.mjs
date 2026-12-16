import assert from 'node:assert/strict';
import test from 'node:test';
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
 * @param {string} due the card's due date when it is locked
 */
function connection(due) {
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
    repeat:null,repeat_zone:null,reminder:null,description:'',cover_attachment:null,cover_colour:null,cover_size:null,number:1,template:false,mirror_of:null,archived_at:null}];
   if(text.startsWith('update plan_board.cards set start_at=')) { updates.push(values); stored=/** @type {Date} */(values[2]); return []; }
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
 assert.deepEqual(updates,[[cardId,null,new Date(moved),null,null,null,false]]);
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
