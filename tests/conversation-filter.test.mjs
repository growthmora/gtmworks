import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conversationView, conversationViewPage } from '../lib/conversation-filter.mjs';

// The Conversations list's filters and order (#1495, B82; design-reference-conversation/7-conversations-list.html): Status
// (running, waiting on you, idle) and Agent narrow the chosen Show (current, archived or both) and the title search; choices
// of one kind add up, kinds narrow each other. The order is the last activity, the start, or the tokens used, most first.
const chat=(id,{agent='mira',agentName='Mira',title=id,line='',at='2026-12-01T10:00:00.000Z',created='2026-11-01T10:00:00.000Z',tokens=null,status='idle',archived=false,ownerId='p-omar',ownerName='Omar'}={})=>
 ({id,agent,agentName,title,line,at,created,tokens,status,archived,ownerId,ownerName});
const list=[
 chat('a',{title:'Launch emails',at:'2026-12-05T09:00:00.000Z',created:'2026-11-02T09:00:00.000Z',tokens:48200,status:'running'}),
 chat('b',{agent:'juno',agentName:'Juno',title:'Stockist outreach',at:'2026-12-04T09:00:00.000Z',created:'2026-12-03T09:00:00.000Z',tokens:1200,status:'waiting'}),
 chat('c',{agent:'juno',agentName:'Juno',title:'Shelf photos',at:'2026-12-03T09:00:00.000Z',created:'2026-11-20T09:00:00.000Z',tokens:null}),
 chat('d',{title:'Old plan',at:'2026-11-01T09:00:00.000Z',created:'2026-10-01T09:00:00.000Z',tokens:90000,archived:true}),
];
const ids=view=>view.items.map(item=>item.id);

test('with nothing chosen, the current ones show by last activity, and the counts are of the chosen Show',()=>{
 const view=conversationView(list,{});
 assert.deepEqual(ids(view),['a','b','c']);
 assert.equal(view.total,3); assert.equal(view.shown,3);
 assert.deepEqual(view.choices.status,{running:1,waiting:1,idle:1});
 assert.deepEqual(view.choices.agents,[{id:'juno',name:'Juno',count:2},{id:'mira',name:'Mira',count:1}]);
 assert.deepEqual(ids(conversationView(list,{show:'archived'})),['d']);
 assert.deepEqual(ids(conversationView(list,{show:'both'})),['a','b','c','d']);
 assert.equal(conversationView(list,{show:'both'}).total,4);
});

test('choices of one kind add up, kinds narrow each other and the title search, and each says what removing it would show',()=>{
 assert.deepEqual(ids(conversationView(list,{statuses:['running','waiting']})),['a','b']);
 const narrowed=conversationView(list,{statuses:['waiting','idle'],agents:['juno']});
 assert.deepEqual(ids(narrowed),['b','c']);
 assert.deepEqual(ids(conversationView(list,{statuses:['waiting','idle'],agents:['juno'],q:'shelf'})),['c']);
 const empty=conversationView(list,{statuses:['running'],agents:['juno']});
 assert.deepEqual(ids(empty),[]); assert.equal(empty.shown,0); assert.equal(empty.total,3);
 assert.deepEqual(empty.without,{status:{running:2},agents:{juno:1},people:{},everyone:0});
 // The archived ones join the Status filter as idle: an archived Conversation holds no work.
 assert.deepEqual(ids(conversationView(list,{show:'both',statuses:['idle']})),['c','d']);
 // An Agent chosen that the Show no longer holds stays a choice, at none, so it can be taken off.
 assert.deepEqual(conversationView(list,{show:'archived',agents:['juno']}).choices.agents,[{id:'juno',name:'Juno',count:0},{id:'mira',name:'Mira',count:1}]);
 // A choice the list does not know narrows nothing away it should not: an unknown status is dropped.
 assert.deepEqual(ids(conversationView(list,{statuses:['bogus']})),['a','b','c']);
});

test('the order is the last activity, the start, or the tokens used most first, with the uncounted last',()=>{
 assert.deepEqual(ids(conversationView(list,{show:'both',sort:'created'})),['b','c','a','d']);
 // Both keeps the archived ones apart, after the current ones, each part in the order chosen.
 assert.deepEqual(ids(conversationView(list,{show:'both',sort:'tokens'})),['a','b','c','d']);
 assert.deepEqual(ids(conversationView([...list,chat('e',{archived:true,tokens:99000})],{show:'both',sort:'tokens'})),['a','b','c','e','d']);
 assert.deepEqual(ids(conversationView(list,{show:'both',sort:'nonsense'})),['a','b','c','d'],'an unknown order is the last activity');
});

test('a page is the next after the last one shown, in the order chosen',()=>{
 const first=conversationViewPage(list,{show:'both',sort:'tokens'},null,2);
 assert.deepEqual(ids(first),['a','b']);
 assert.deepEqual(first.next,{id:'b',at:'2026-12-04T09:00:00.000Z',created:'2026-12-03T09:00:00.000Z',tokens:1200,archived:false});
 const second=conversationViewPage(list,{show:'both',sort:'tokens'},first.next,2);
 assert.deepEqual(ids(second),['c','d']); assert.equal(second.next,null);
 // A row that left meanwhile does not lose the page's place: the next page starts after where it stood.
 const left=conversationViewPage(list.filter(item=>item.id!=='b'),{show:'both',sort:'tokens'},first.next,2);
 assert.deepEqual(ids(left),['c','d']);
});

test('by tokens used, a page taken before the counts were in continues to the last row once they are (#1601)',()=>{
 const uncounted=[chat('x',{at:'2026-12-05T09:00:00.000Z'}),chat('y',{at:'2026-12-04T09:00:00.000Z'}),chat('z',{at:'2026-12-03T09:00:00.000Z'})];
 const first=conversationViewPage(uncounted,{sort:'tokens'},null,1);
 assert.deepEqual(ids(first),['x']); assert.equal(first.next?.tokens,null);
 // Whatever the counts, every row not shown yet is in what follows (the list shows each row once).
 const following=(tokens)=>{ const counted=uncounted.map((item,index)=>({...item,tokens:tokens[index]}));
  return ids(conversationViewPage(counted,{sort:'tokens'},first.next,5)).filter(id=>id!=='x'); };
 assert.deepEqual(following([500,100,50]),['y','z']);
 assert.deepEqual(following([50,100,75]),['y','z']);
 // A cursor whose row has not moved goes on after it.
 assert.deepEqual(ids(conversationViewPage(uncounted,{sort:'tokens'},first.next,5)),['y','z']);
});

// #3902: People narrows the list to the Administrator's choice: Me (the default), Everyone, or chosen people; the chosen
// people's rows carry each owner's name for the row.
test('People shows Me by default, Everyone, or chosen people, and each choice says what taking it off would show',()=>{
 const people=[chat('a',{ownerId:'p-omar',ownerName:'Omar'}),chat('b',{ownerId:'p-mona',ownerName:'Mona',agent:'juno',agentName:'Juno'}),chat('c',{ownerId:'p-mona',ownerName:'Mona',agent:'juno',agentName:'Juno'})];
 assert.deepEqual(ids(conversationView(people,{me:'p-omar'})),['a']);
 assert.deepEqual(ids(conversationView(people,{me:'p-omar',everyone:true})),['c','b','a']);
 assert.deepEqual(ids(conversationView(people,{me:'p-omar',owners:['p-mona']})),['c','b']);
 const chosen=conversationView(people,{me:'p-omar',owners:['p-mona'],agents:['mira']});
 assert.deepEqual(ids(chosen),[]);
 assert.deepEqual(chosen.without.people,{'p-mona':1});
 assert.equal(chosen.without.everyone,0);
 const all=conversationView(people,{me:'p-omar',everyone:true,agents:['juno']});
 assert.deepEqual(ids(all),['c','b']);
 assert.equal(all.without.everyone,0);
 assert.deepEqual(all.choices.people,[{id:'p-mona',name:'Mona',count:2},{id:'p-omar',name:'Omar',count:1}]);
});
