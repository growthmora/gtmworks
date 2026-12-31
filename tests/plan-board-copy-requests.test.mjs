import assert from 'node:assert/strict';
import test from 'node:test';
import { cardActionsStore } from '../addons/plan-board/store/card-actions.mjs';
import { bulkStore } from '../addons/plan-board/store/bulk.mjs';

// #1814: a copy keeps the request key its page made, so a copy whose answer was lost and is sent again, or two sends of
// one key at once, make one copy. The store is asked through a scripted connection that holds the Add-on's rows in
// memory, its copy_requests keyed by Company, person and key as the table's primary key keys them, and counts each copy
// and activity entry made.

const company='00000000-0000-4000-8000-000000000001';
const person='00000000-0000-4000-8000-000000000002';
const other='00000000-0000-4000-8000-000000000003';
const board='00000000-0000-4000-8000-00000000000b';
const list='00000000-0000-4000-8000-00000000000c';
const source='00000000-0000-4000-8000-0000000000c1';
const second='00000000-0000-4000-8000-0000000000c2';
const key='00000000-0000-4000-8000-0000000000ce';

/** The Add-on's rows as the copy's own queries read and write them, with each copy and activity entry counted. */
function fake() {
 /** @type {Map<string,any>} */
 const cards=new Map([[source,{id:source,board,list,name:'One',position:16384,start:null,due:null,complete:false,repeat:null,reminder:null,
  description:'',number:1,template:false,mirror_of:null,archived_at:null}]]);
 cards.set(second,{...cards.get(source),id:second,name:'Two',position:32768,number:2});
 /** @type {Map<string,string[]>} */
 const requests=new Map();
 let copies=0, activities=0, copyCards=0, activityRows=0, lost=false;
 /** @type {unknown[][]} Each copy of a card's Custom Field values (#2940), with the card copied from and the copy. */
 const valueCopies=[];
 const at=id=>cards.get(id);
 const db={changes:[],turns:new Map(),mirrors:new Set(),notes:[],mailing:false,took:()=>{},gaveBack:()=>{},
  query:async(/** @type {string} */ text,/** @type {unknown[]} */ values=[])=>{
   const sql=text.replace(/\s+/g,' ').trim();
   if(sql.startsWith('insert into plan_board.copy_requests')) {
    const held=`${values[0]}:${values[1]}:${values[2]}`;
    if(requests.has(held)) return [{cards:requests.get(held)}];
    requests.set(held,[]);
    return [{cards:[]}];
   }
   if(sql.startsWith('update plan_board.copy_requests set cards=')) {
    requests.set(`${values[0]}:${values[1]}:${values[2]}`,/** @type {string[]} */(values[3]));
    return [];
   }
   if(sql.startsWith('select c.id,c.board_id as board,c.mirror_of,c.archived_at,c.cover_attachment,c.cover_colour,c.cover_size from plan_board.cards c join')) {
    const card=at(/** @type {string} */(values[0]));
    return card?[{id:card.id,board:card.board,mirror_of:card.mirror_of,archived_at:card.archived_at,cover_attachment:null,cover_colour:null,cover_size:null}]:[];
   }
   if(sql.startsWith('select b.id from plan_board.boards b where b.id=$1')) return [{id:values[0]}];
   if(sql.startsWith('select b.id,b.name,b.visibility')) return [{id:board,name:'Board',visibility:'company',description:'',template:false,
    closedAt:null,madeAt:new Date(0),madeBy:person,commenting:'members',addingMembers:'admins',companyEditing:false,
    showComplete:true,covers:true,cardCounts:false,cardAging:'off'}];
   if(sql.startsWith('select role from plan_board.members')) return [{role:'member'}];
   if(sql.startsWith('select board_id as board,mirror_of,archived_at,cover_attachment,cover_colour,cover_size from plan_board.cards where id=$1 for share')) {
    const card=at(/** @type {string} */(values[0]));
    return card?[{board:card.board,mirror_of:card.mirror_of,archived_at:card.archived_at,cover_attachment:null,cover_colour:null,cover_size:null}]:[];
   }
   if(sql.startsWith('select id from plan_board.lists where id=$1')) return values[0]===list?[{id:list}]:[];
   if(sql.startsWith('select name from plan_board.lists where id=$1')) return [{name:'Doing'}];
   if(sql.startsWith('insert into plan_board.cards(')) {
    copyCards++;
    const made=`00000000-0000-4000-8000-${String(++copies).padStart(12,'0')}`;
    cards.set(made,{id:made,board:values[1],list:values[2],name:values[3],position:values[4],start:null,due:null,complete:false,
     repeat:null,reminder:null,description:'',number:cards.size+1,template:false,mirror_of:null,archived_at:null});
    return [{id:made}];
   }
   if(sql.startsWith('select description from plan_board.cards where id=$1')) return [{description:at(/** @type {string} */(values[0]))?.description??''}];
   if(sql.startsWith('select id from plan_board.files where card_id=$1')) return [];
   if(sql.startsWith('select id,name,file,type,size,url,created_at from plan_board.attachments where card_id=$1')) return [];
   if(sql.startsWith('with held as (select id from plan_board.sticker_uploads')) return [];
   if(sql.startsWith('insert into plan_board.comments(')) return [];
   if(sql.startsWith('insert into plan_board.card_members(')) return [];
   if(sql.startsWith('insert into plan_board.card_labels(')) return [];
   if(sql.startsWith('select id from plan_board.checklists where card_id=$1')) return [];
   if(sql.startsWith('select id,name,platform,text,attachments from plan_board.content_channels')) return [];
   if(sql.startsWith('insert into plan_board.card_field_values')) { valueCopies.push(values); return []; }
   if(sql.startsWith('with a as (insert into plan_board.activity')) {
    activityRows++;
    return [{id:++activities,kind:values[5],at:new Date(0),list:values[2],card:values[3],before:values[6],after:values[7],undo:null,
     reverses:null,person:{id:values[4],name:'Member'},agent:null,rule:null,board:values[1]}];
   }
   if(sql.startsWith('select distinct board_id as board from plan_board.cards where mirror_of=$1')) return [];
   if(sql.startsWith('select person_id from plan_board.card_members where card_id=$1')) return [];
   if(sql.startsWith('select person_id from plan_board.list_watchers')) return [];
   if(sql.startsWith('select position from plan_board.cards where list_id=$1')) {
    return [...cards.values()].filter(card=>card.list===values[0]&&card.archived_at===null).sort((one,two)=>one.position-two.position).map(card=>({position:card.position}));
   }
   if(sql.startsWith('select c.id,c.mirror_of,c.due_at,c.name from plan_board.cards c where c.id=any($1::uuid[])')) {
    return /** @type {string[]} */(values[0]).map(at).filter(card=>card&&card.board===values[1])
     .map(card=>({id:card.id,mirror_of:card.mirror_of,due_at:card.due_at,name:card.name}));
   }
   if(sql.startsWith('update plan_board.cards t set position=')) {
    const ordered=[...cards.values()].filter(card=>card.list===values[0]&&card.archived_at===null).sort((one,two)=>one.position-two.position);
    return ordered.map((card,index)=>{ card.position=/** @type {number} */(values[1])+index*/** @type {number} */(values[2]); return {id:card.id,position:card.position}; });
   }
   if(sql.includes('from plan_board.cards c where c.id=$1')) {
    if(sql.includes('exists(select 1 from plan_board.people p')&&lost) return [];
    const card=at(/** @type {string} */(values[0]));
    return card?[{id:card.id,list:card.list,name:card.name,position:card.position,start:null,due:null,complete:false,location:null,
     repeat:null,reminder:null,description:'',number:card.number,template:false,mirrorOf:card.mirror_of,comments:0,voters:[],fields:{},
     members:[],labels:[],checklists:[],attachments:[],cover:null,stickers:[]}]:[];
   }
   throw new Error(`a statement the test does not expect: ${sql}`);
  }};
 const frame={inCompany:async(/** @type {unknown} */ _by,/** @type {(db:any)=>Promise<any>} */ work)=>work(db)};
 const actions=cardActionsStore(/** @type {any} */(frame));
 const bulk=bulkStore(/** @type {any} */(frame));
 return {actions,bulk,requests,valueCopies,
  counts:()=>({copyCards,activityRows,entries:activities}),
  lose:()=>{ lost=true; },
  copy:(/** @type {any} */ by,/** @type {string} */ card,/** @type {any} */ body)=>actions.copyCard(by,card,body)};
}

const by={person,company,role:'contributor'};
const elsewhere={person:other,company,role:'contributor'};
const body={name:'Copied',list,position:1,keep:[]};

test('a single copy sent twice with the same key makes one card and one activity entry, and the second answer names the same card (#1814)',async()=>{
 const store=fake();
 const first=await store.copy(by,source,{...body,request:key});
 const seen=store.counts();
 assert.deepEqual(seen,{copyCards:1,activityRows:1,entries:1});
 const again=await store.copy(by,source,{...body,request:key});
 assert.equal(again.id,first.id);
 assert.deepEqual(store.counts(),seen,'nothing is copied or recorded again');
});

test('a bulk copy of several cards sent twice with the same key makes each copy once, and the second answer names the same copies (#1814)',async()=>{
 const store=fake();
 const selection={cards:[source,second],act:'copy',list,positions:[1,2],request:key};
 const first=await store.bulk.bulkCards(by,board,selection);
 assert.equal(first.cards.length,2);
 assert.deepEqual(store.counts(),{copyCards:2,activityRows:2,entries:2});
 const again=await store.bulk.bulkCards(by,board,selection);
 assert.deepEqual(again.cards.map(card=>card.id),first.cards.map(card=>card.id));
 assert.deepEqual(store.counts(),{copyCards:2,activityRows:2,entries:2},'nothing is copied or recorded again');
});

test('another person\'s request with the same key does not get the first person\'s result (#1814)',async()=>{
 const store=fake();
 const first=await store.copy(by,source,{...body,request:key});
 const theirs=await store.copy(elsewhere,source,{...body,request:key});
 assert.notEqual(theirs.id,first.id);
 assert.deepEqual(store.counts(),{copyCards:2,activityRows:2,entries:2});
 assert.equal(store.requests.size,2,'one key each, under its own person');
});

test('a saved copy whose card is on a board the person no longer reads is named alone, not read (#1814)',async()=>{
 const store=fake();
 const first=await store.copy(by,source,{...body,request:key});
 store.lose();
 const again=await store.copy(by,source,{...body,request:key});
 assert.deepEqual(again,{id:first.id,entries:0},'its contents are not returned to a person who no longer reads its board');
 assert.deepEqual(store.counts(),{copyCards:1,activityRows:1,entries:1});
});

test('a copy sent with no key is made as before, and a key that is not one is refused (#1814)',async()=>{
 const store=fake();
 const plain=await store.copy(by,source,body);
 assert.ok(plain.id);
 await assert.rejects(store.copy(by,source,{...body,request:'not-a-uuid'}),{status:400,reason:'requestInvalid'});
 assert.deepEqual(store.counts(),{copyCards:1,activityRows:1,entries:1});
});

test('a copy keeps its Custom Fields\' values only when they are kept, as Trello\'s Copy offers them; paste, bulk copy and rules name them (#2940)',async()=>{
 const store=fake();
 const without=await store.copy(by,source,{...body,keep:['checklists','labels','members','attachments','comments','stickers']});
 assert.deepEqual(store.valueCopies,[],'no value is copied when Custom Fields is unchecked');
 const kept=await store.copy(by,source,{...body,keep:['fields']});
 assert.deepEqual(store.valueCopies,[[source,kept.id]]);
 assert.notEqual(without.id,kept.id);
 // A bulk copy keeps every part, Custom Fields included, as it did before the part could be chosen.
 await store.bulk.bulkCards(by,board,{cards:[second],act:'copy',list,positions:[3]});
 assert.equal(store.valueCopies.length,2);
 assert.equal(store.valueCopies[1][0],second);
 // A part no copy has is refused.
 await assert.rejects(store.copy(by,source,{...body,keep:['customFields']}),{status:400,reason:'keepInvalid'});
});
