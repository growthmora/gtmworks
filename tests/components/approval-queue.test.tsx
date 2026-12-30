import { expect, test } from 'vitest';
import { approvalQueue, doneQueue } from '@/lib/approval-queue';

// The old board is switched off (#846): waiting_list no longer names its approvals and the mentions in its Cards' notes
// (#1093), and neither is a row of Waiting on you; every other kind is, and none of the old board's tables is read for them.
function fakeDb(listed:unknown[],read:string[]) {
 const table=(name:string)=>{ read.push(name);
  const query:Record<string,unknown>={then:(resolve:(value:unknown)=>unknown)=>resolve({data:[],error:null})};
  for(const method of ['select','eq','is','order','in']) query[method]=()=>query;
  return query; };
 return {from:table,rpc:async()=>({data:listed,error:null})} as unknown as Parameters<typeof approvalQueue>[0];
}

test('the old board\'s approvals and note mentions and a stored card are no rows of Waiting on you, and the other kinds are',async()=>{
 const listed=[
  {kind:'approval',id:7,title:'Launch post',body:'Owner review',asked_by:'',card_id:7,conversation_id:null,created_at:'2026-06-01T00:00:00Z'},
  {kind:'mention',id:7,title:'Launch post',body:'Note as first written',asked_by:'مدير',card_id:7,conversation_id:null,created_at:'2026-06-01T00:00:00Z'},
  {kind:'test_kind',id:8,title:'Another kind',body:'',asked_by:'',card_id:null,conversation_id:null,created_at:'2026-06-01T00:00:00Z'},
  // A stored question, handed step and request to act wait on nobody: their tables are off (#1059).
  {kind:'question',id:9,title:'Which tone?',body:'',asked_by:'',card_id:null,conversation_id:'c',created_at:'2026-06-01T00:00:00Z'},
  {kind:'hand',id:10,title:'Publish it',body:'',asked_by:'',card_id:null,conversation_id:'c',created_at:'2026-06-01T00:00:00Z'},
  {kind:'permission',id:11,title:'Run rm',body:'',asked_by:'',card_id:null,conversation_id:'c',created_at:'2026-06-01T00:00:00Z'},
 ];
 const read:string[]=[];
 const {items,waiting,available}=await approvalQueue(fakeDb(listed,read),'company','person','manager');
 expect(items.map(item=>({kind:item.kind,id:item.id}))).toEqual([{kind:'test_kind',id:8}]);
 expect(waiting).toBe(1);
 expect(available).toBe(true);
 expect(read).toEqual([]);
});

// #923 (spec #921): Channels are switched off, and an item a Channel left on an install that used them is not a row of
// the list or its count; waiting_list no longer returns one either (#1093), and no Channel table is read for it.
test('an item a Channel left, of each kind, is no row of Waiting on you and reads no Channel table',async()=>{
 const listed=['channel_mention','channel_question','channel_hand','channel_permission'].map((kind,index)=>
  ({kind,id:20+index,title:'Launch week',body:'@Sara',asked_by:'Omar',card_id:null,conversation_id:null,created_at:'2026-06-01T00:00:00Z'}));
 listed.push({kind:'test_kind',id:30,title:'Another kind',body:'',asked_by:'',card_id:null,conversation_id:null,created_at:'2026-06-01T00:00:00Z'});
 const read:string[]=[];
 const {items,waiting,available}=await approvalQueue(fakeDb(listed,read),'company','person','owner');
 expect(items.map(item=>item.kind)).toEqual(['test_kind']);
 expect(waiting).toBe(1);
 expect(available).toBe(true);
 expect(read).toEqual([]);
});

// #1059: a stored card (a question, a handed step, a permission request) was a row of a table that is off now. One written
// straight into the database, of an old Conversation or of none, is no row of Waiting on you and is not counted.
test('a stored question, handed step or permission request written into the database is no row of Waiting on you',async()=>{
 const listed=['question','hand','permission'].flatMap((kind,index)=>[
  {kind,id:70+index,title:'Which tone?',body:'',asked_by:'',card_id:null,conversation_id:null,created_at:'2026-06-01T00:00:00Z'},
  {kind,id:80+index,title:'Which tone?',body:'',asked_by:'',card_id:null,conversation_id:'c',created_at:'2026-06-01T00:00:00Z'},
 ]);
 listed.push({kind:'test_kind',id:90,title:'Another kind',body:'',asked_by:'',card_id:null,conversation_id:null,created_at:'2026-06-01T00:00:00Z'});
 const read:string[]=[];
 const {items,waiting,available}=await approvalQueue(fakeDb(listed,read),'company','person','owner');
 expect(items.map(item=>item.kind)).toEqual(['test_kind']);
 expect(waiting).toBe(1);
 expect(available).toBe(true);
 expect(read).toEqual([]);
});

// #3997: Inbox's Done is the person's own resolved waiting_items rows, newest decision first, with the same removed-feature
// kinds left out, read from existing records alone.
test('Done reads the person\'s resolved waiting items, leaving out removed kinds and records of other sources', async () => {
 const rows=[
  {kind:'test_kind',id:2,title:'Done second',body:'b',asked_by:'Lead',card_id:null,conversation_id:null,created_at:'2026-06-01T00:00:00Z',resolved_at:'2026-06-02T00:00:00Z',agent_rule_id:null,channel_message_id:null,note_id:null},
  {kind:'question',id:3,title:'Old stored card',body:'',asked_by:'',card_id:null,conversation_id:'c',created_at:'2026-06-01T00:00:00Z',resolved_at:'2026-06-03T00:00:00Z',agent_rule_id:null,channel_message_id:null,note_id:null},
  {kind:'channel_mention',id:4,title:'Channel mention',body:'',asked_by:'',card_id:null,conversation_id:null,created_at:'2026-06-01T00:00:00Z',resolved_at:'2026-06-04T00:00:00Z',agent_rule_id:null,channel_message_id:5,note_id:null},
  {kind:'test_kind',id:6,title:'Rule suggestion',body:'',asked_by:'',card_id:null,conversation_id:null,created_at:'2026-06-01T00:00:00Z',resolved_at:'2026-06-05T00:00:00Z',agent_rule_id:'00000000-0000-0000-0000-000000000001',channel_message_id:null,note_id:null},
  {kind:'test_kind',id:7,title:'Note mention',body:'',asked_by:'',card_id:null,conversation_id:null,created_at:'2026-06-01T00:00:00Z',resolved_at:'2026-06-06T00:00:00Z',agent_rule_id:null,channel_message_id:null,note_id:9},
 ];
 const read:string[]=[];
 const query:Record<string,unknown>={then:(resolve:(value:unknown)=>unknown)=>resolve({data:rows,error:null})};
 for(const method of ['select','eq','not','order']) query[method]=()=>query;
 // #5559: the questions Agents left that ended are among them, by when each did.
 const ended=[{id:11,question:'Pause the ads?',agent:{id:'a',name:'Ads'},asked_at:'2026-05-30T00:00:00Z',ended_at:'2026-06-07T00:00:00Z',state:'withdrawn',why:'Not needed.'},{id:12,question:'Print the menus?',agent:{id:'a',name:'Ads'},asked_at:'2026-05-30T00:00:00Z',ended_at:'2026-06-01T00:00:00Z',state:'closed'}];
 const db={from:(name:string)=>{ read.push(name); return query; },rpc:async(name:string)=>{ read.push(name); return {data:ended,error:null}; }} as unknown as Parameters<typeof doneQueue>[0];
 const {items,available}=await doneQueue(db,'company','person');
 expect(read.sort()).toEqual(['agent_questions_done','waiting_items']);
 expect(available).toBe(true);
 expect(items.map(item=>item.id)).toEqual([11,2,12]); expect(items[0].question?.why).toBe('Not needed.');
});

// #929 (spec #926): the approval of a lesson is gone, and a learning suggestion left from before is no row of the list
// or its count; waiting_list no longer returns one either (#1093), and no table is read for it.
test('a learning suggestion left from before is no row of Waiting on you and reads no table',async()=>{
 const listed=[
  {kind:'rule_suggestion',id:40,title:'Every Saudi ad in a light dialect',body:'Ads',asked_by:'مراجع',card_id:null,conversation_id:null,created_at:'2026-06-01T00:00:00Z'},
  {kind:'test_kind',id:41,title:'Another kind',body:'',asked_by:'',card_id:null,conversation_id:null,created_at:'2026-06-01T00:00:00Z'},
 ];
 const read:string[]=[];
 const {items,waiting,available}=await approvalQueue(fakeDb(listed,read),'company','person','owner');
 expect(items.map(item=>item.kind)).toEqual(['test_kind']);
 expect(waiting).toBe(1);
 expect(available).toBe(true);
 expect(read).toEqual([]);
});

// #930 (spec #926): the three request queues are gone, and a request for an Agent, a request to open an Agent and a
// change proposal left from before are no rows of the list or its count; waiting_list no longer returns them either
// (#1093), and none of their tables is read for it.
test('a request for an Agent, a request to open one and a change proposal left from before are no rows of Waiting on you and read no table',async()=>{
 const listed=['agent_request','agent_access','agent_change'].map((kind,index)=>
  ({kind,id:50+index,title:'Blog Writer',body:'Writes the blog',asked_by:'مراجع',card_id:null,conversation_id:null,created_at:'2026-06-01T00:00:00Z'}));
 listed.push({kind:'test_kind',id:60,title:'Another kind',body:'',asked_by:'',card_id:null,conversation_id:null,created_at:'2026-06-01T00:00:00Z'});
 const read:string[]=[];
 const {items,waiting,available}=await approvalQueue(fakeDb(listed,read),'company','person','owner');
 expect(items.map(item=>item.kind)).toEqual(['test_kind']);
 expect(waiting).toBe(1);
 expect(available).toBe(true);
 expect(read).toEqual([]);
});
