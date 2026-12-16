import assert from 'node:assert/strict';
import test from 'node:test';
import { changeOne } from '../addons/plan-board/store/cards.mjs';

// #1769: a Plan card's move naming a board, when someone else moves the card to another board between the first read of
// its board and the lock. The store is asked through a scripted connection: the card is on board A at the first read,
// and on board B at every read after it, as a move committed meanwhile leaves it.

const company='00000000-0000-4000-8000-000000000001';
const person='00000000-0000-4000-8000-000000000002';
const A='00000000-0000-4000-8000-00000000000a';
const B='00000000-0000-4000-8000-00000000000b';
const C='00000000-0000-4000-8000-00000000000c';
const cardId='00000000-0000-4000-8000-0000000000cd';
const listOnB='00000000-0000-4000-8000-0000000000b1';

/**
 * A connection whose card is on A at its first read and on B after; the person is a Member of every board. Any other
 * statement, a write among them, fails the test.
 */
function racedConnection() {
 /** @type {string[]} */
 const locked=[];
 let cardReads=0;
 const db={
  locked,changes:[],turns:new Map(),mirrors:new Set(),notes:[],mailing:false,
  took:(/** @type {string} */ board)=>{ locked.push(board); },
  gaveBack:()=>{},
  query:async(/** @type {string} */ text,/** @type {unknown[]} */ values=[])=>{
   if(text.startsWith('select c.board_id as board from plan_board.cards')) return [{board:cardReads++===0?A:B}];
   if(text.includes('from plan_board.boards b where b.id=$1 and b.company_id=$2')) return [{id:values[0]}];
   if(text.includes('b.template_category as "templateCategory"')) return [{id:values[0],name:'Board',visibility:'company',description:'',template:false,closedAt:null,
    madeAt:new Date(0),madeBy:person,commenting:'members',addingMembers:'admins',companyEditing:false,showComplete:true,covers:true,cardCounts:false,cardAging:'off'}];
   if(text.startsWith('select role from plan_board.members')) return [{role:'member'}];
   if(text.startsWith('select c.id,c.board_id as board')) return [{id:cardId,board:B,list:listOnB,name:'Card',position:1,start_at:null,due_at:null,complete:false,
    repeat:null,repeat_zone:null,reminder:null,description:'',cover_attachment:null,cover_colour:null,cover_size:null,number:1,template:false,mirror_of:null,archived_at:null}];
   throw new Error(`a statement the test does not expect: ${text}`);
  },
 };
 return db;
}
const by={person,company,role:'contributor'};

for(const [branch,to] of [['the board first read',A],['another board',C]]) {
 test(`a move naming ${branch}, whose card was moved to another board between the first read and the lock, is refused 409 changed and changes nothing (#1769)`,async()=>{
  const db=racedConnection();
  await assert.rejects(changeOne(/** @type {any} */(db),by,cardId,{board:to,list:'00000000-0000-4000-8000-0000000000a1',position:1}),{status:409,reason:'changed'});
  assert.ok(!db.locked.includes(B),'the board the card was moved to is not taken for a change the person never asked on it');
 });
}

test('a move to another board made from a board the card has since left is refused 409 cardMoved, and no board is taken (#3074)',async()=>{
 // The card is on A at the first read: the page moved it from C, where it showed it before another tab moved it to A.
 const db=racedConnection();
 await assert.rejects(changeOne(/** @type {any} */(db),by,cardId,{board:B,list:listOnB,position:1,onBoard:C}),{status:409,reason:'cardMoved'});
 assert.deepEqual(db.locked,[],'no board is taken for a move from a board the card is not on');
});
