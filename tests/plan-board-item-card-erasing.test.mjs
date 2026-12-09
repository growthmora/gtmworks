import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Refused } from '../addons/plan-board/refused.mjs';
import { checklistsStore } from '../addons/plan-board/store/checklists.mjs';

// #1811: a checklist item turned into a Plan card is a card made on its card's own board, so a Drawer about to be erased
// takes none either, as it refuses a card added to its list (#1801). The store is asked through a scripted connection:
// the board is the person's Drawer, and an Administrator's erasure of the Company's Plan board data is pending.

const company='00000000-0000-4000-8000-000000000001';
const person='00000000-0000-4000-8000-000000000002';
const drawer='00000000-0000-4000-8000-0000000000d0';
const card='00000000-0000-4000-8000-0000000000c1';
const checklist='00000000-0000-4000-8000-0000000000c2';
const item='00000000-0000-4000-8000-0000000000c3';

/**
 * A connection of the person's Drawer, its erasure pending: the board is locked and the request read, and the change is
 * refused there. Any statement after the refusal, a write among them, fails the test.
 */
function drawerConnection() {
 /** @type {string[]} */
 const locked=[];
 const db={
  locked,
  query:async(/** @type {string} */ text,/** @type {unknown[]} */ values=[])=>{
   if(text.startsWith('select i.id,i.name,i.position,i.checked')) return [{id:item,name:'Turn me into a card',position:1,checked:false,member:null,due:null,checklist,card}];
   if(text.startsWith('select c.board_id as board from plan_board.cards')) return [{board:drawer}];
   if(text.startsWith('select b.id from plan_board.boards b where b.id=$1 and b.company_id=$2')) return [{id:values[0]}];
   if(text.startsWith('select b.id,b.name,b.visibility')) return [{id:drawer,name:'Drawer',visibility:'private',description:'',template:false,drawerOf:person,closedAt:null,
    madeAt:'2026-12-09T00:00:00.000Z',madeBy:person,commenting:'members',addingMembers:'admins',companyEditing:false,showComplete:true,covers:true,cardCounts:false,cardAging:'off'}];
   if(text.startsWith('select role from plan_board.members')) return [];
   if(text.includes('join public.addon_erasures')) return [{1:1}];
   throw new Error(`a statement the test does not expect: ${text}`);
  },
  took:(/** @type {string} */ board)=>{ locked.push(board); },
 };
 const store=checklistsStore(/** @type {any} */({inCompany:(/** @type {unknown} */ _by,/** @type {(db:unknown)=>unknown} */ work)=>work(db)}));
 return {db,convert:()=>store.convertItem(/** @type {any} */({person,company,role:'owner'}),item)};
}

test('an item of a Drawer card turned into a card while the Drawer is about to be erased is refused 409 erasing and writes nothing (#1811)',async()=>{
 const {db,convert}=drawerConnection();
 await assert.rejects(convert(),error=>error instanceof Refused&&error.status===409&&error.reason==='erasing');
 assert.deepEqual(db.locked,[drawer],'the board is locked for the change it refuses');
});
