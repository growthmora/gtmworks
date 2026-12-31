import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterClosing, becomeTab, boardComes, closeTabs, joinTabs, loseTabs, listOf, mostClosed, mostTabs, moveTab, newChatOf, noTabs, openTab, readTabs, reopenTab, tabAgent, tabBoard, tabConversation, tabKey } from '../lib/chat-tabs.mjs';

// #5035: the chats a person has open as tabs, as a list and what was closed from it (lib/chat-tabs.mjs).
const lead='a5035000-0000-4000-8000-000000000001', ads='a5035000-0000-4000-8000-000000000002';
const conversation=n=>`c5035000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const chat=n=>`conversations/${conversation(n)}`;
const plan='b5171000-0000-4000-8000-000000000001', map='b5171000-0000-4000-8000-000000000002';
const opened=(...keys)=>keys.reduce((state,key)=>openTab(state,{key}),noTabs);
const keysOf=state=>state.tabs.map(tab=>tab.key);

test('a tab is its page\'s own address: one for each chat, the main Agent\'s new chat by either address, and none for any other page',()=>{
 const key=(path,search='')=>tabKey(`/c/pq/${path}`,new URLSearchParams(search),lead);
 assert.equal(key(chat(1)),chat(1));
 assert.equal(key(`${chat(1)}/`),chat(1));
 assert.equal(key(chat(1).toUpperCase().replace('CONVERSATIONS','conversations')),chat(1));
 assert.equal(key(`team/${ads}`),`team/${ads}`);
 assert.equal(key(`team/${lead}`),`team/${lead}`,'the main Agent\'s Team chat is no new chat');
 assert.equal(key('chat'),'chat');
 assert.equal(key(`chat/${lead}`),'chat');
 assert.equal(key(`chat/${ads}`),`chat/${ads}`);
 assert.equal(key(`chat/${ads}`,'project=p_1'),`chat/${ads}?project=p_1`);
 assert.equal(key(`chat/${lead}`,'project=p_1'),`chat/${lead}?project=p_1`);
 assert.equal(key('chat','new=agent'),'chat?new=agent');
 assert.equal(key('chat','new=ready'),'chat?new=agent','the gallery is New agent\'s');
 assert.equal(key('chat','new=ready&back=chat'),'chat','the gallery opened over a chat is that chat\'s');
 for(const path of ['conversations','work','agents','settings','team','','conversations/not-an-id',`${chat(1)}/more`]) assert.equal(key(path),null,path);
 assert.equal(tabKey('/',new URLSearchParams()),null);
 assert.deepEqual([tabConversation(chat(1)),tabConversation('chat'),tabAgent(`team/${ads}`),tabAgent(`chat/${ads}?project=p_1`),tabAgent('chat'),tabAgent(chat(1))],[conversation(1),null,ads,ads,null,null]);
});

test('a board is a tab by its own address, what is open on it is none of its own, and the places and the lists of boards have none (#5171)',()=>{
 const key=(path,search='')=>tabKey(`/c/pq/${path}`,new URLSearchParams(search),lead);
 assert.equal(key(`plan/b/${plan}`),`plan/b/${plan}`);
 assert.equal(key(`plan/b/${plan.toUpperCase()}`,'filter=mine'),`plan/b/${plan}`,'a filter is the board\'s');
 assert.equal(key(`work/whiteboards/${map}`),`work/whiteboards/${map}`);
 assert.equal(key('work/kanban','board=launch'),'work/kanban?board=launch');
 assert.equal(key('work/kanban','card=t_1a2b3c4d&board=launch'),'work/kanban?board=launch','a Task open on a board is that board\'s');
 assert.equal(key('work/new','board=launch'),'work/kanban?board=launch','so is a new Task');
 // An address that does not name its board waits for the page to say it, but for the list of boards, which has none.
 const comes=(path,search='')=>[key(path,search),boardComes(`/c/pq/${path}`,new URLSearchParams(search))];
 for(const [path,search] of [['work/kanban'],['work/kanban','card=t_1a2b3c4d'],['work/kanban','board=Not%20one'],['work/new'],[`plan/c/${plan}`],[`plan/c/${plan}/a-name`]]) assert.deepEqual(comes(path,search),[null,true],path);
 for(const [path,search] of [['work/kanban','list=1'],['plan'],['work'],['work/whiteboards'],['agents']]) assert.deepEqual(comes(path,search),[null,false],path);
 for(const path of ['plan','plan/cards',`plan/c/${plan}`,'plan/b/none','work','work/whiteboards','work/whiteboards/none','agents','approvals','numbers','settings']) assert.equal(key(path),null,path);
 assert.deepEqual([`plan/b/${plan}`,'work/kanban?board=launch',`work/whiteboards/${map}`,chat(1),'chat'].map(tabBoard),[{kind:'plan',id:plan},{kind:'kanban',id:'launch'},{kind:'whiteboard',id:map},null,null]);
 assert.deepEqual([tabConversation(`plan/b/${plan}`),tabAgent(`plan/b/${plan}`),newChatOf(opened(`plan/b/${plan}`))],[null,null,'chat']);
 const state=opened(chat(1),`plan/b/${plan}`,'work/kanban?board=launch',`work/whiteboards/${map}`);
 assert.deepEqual(readTabs(JSON.parse(JSON.stringify(state))),state);
 assert.deepEqual(readTabs({tabs:['plan','work/kanban','work/kanban?board=No','work/kanban?board=a&card=t_1','work/whiteboards','plan/b/x'].map(one=>({key:one}))}),noTabs);
});

test('closing the last tab on a board goes to its kind\'s list, and a tab that is not drawn now is not the one reopened (#5171)',()=>{
 for(const [key,list] of [[`plan/b/${plan}`,'plan'],['work/kanban?board=launch','work/kanban?list=1'],[`work/whiteboards/${map}`,'work/whiteboards']]) { assert.equal(listOf(key),list); assert.equal(afterClosing(opened(key),[key],key),list); assert.equal(afterClosing(opened(chat(1),key),[key],key),chat(1)); }
 const state=closeTabs(closeTabs(opened(chat(1),`plan/b/${plan}`,chat(2)),[chat(1)]),[`plan/b/${plan}`]);
 const back=reopenTab(state,tab=>!tabBoard(tab.key)); assert.equal(back.key,chat(1)); assert.deepEqual(back.state.closed.map(tab=>tab.key),[`plan/b/${plan}`]);
 assert.equal(reopenTab(back.state,tab=>!tabBoard(tab.key)),null); assert.equal(reopenTab(back.state).key,`plan/b/${plan}`);
});

test('opening a chat that has a tab makes no second one, and "+" goes to the empty new chat already open',()=>{
 const state=opened(chat(1),'chat',chat(2));
 assert.equal(openTab(state,{key:chat(1)}),state);
 assert.equal(newChatOf(state),'chat');
 assert.equal(newChatOf(opened(chat(1),`chat/${ads}`)),`chat/${ads}`);
 assert.equal(newChatOf(opened(chat(1),'chat?new=agent',`chat/${ads}?project=p_1`)),'chat','New agent and a project\'s chat are not the empty new chat');
});

test('closing the tab on screen goes to the tab it was opened from, else its neighbour, and closing the last one to a new chat',()=>{
 const state={...noTabs,tabs:[{key:chat(1)},{key:chat(2)},{key:chat(3)},{key:chat(4),from:chat(2)}]};
 assert.equal(afterClosing(state,[chat(4)],chat(4)),chat(2));
 assert.equal(afterClosing(state,[chat(4),chat(2)],chat(4)),chat(3),'the opener is closed too');
 assert.equal(afterClosing(state,[chat(2)],chat(2)),chat(3),'the next one');
 assert.equal(afterClosing(opened(chat(1),chat(2)),[chat(2)],chat(2)),chat(1),'the one before, at the end');
 assert.equal(afterClosing(state,[chat(1)],chat(3)),chat(3),'another tab closed leaves the one on screen');
 assert.equal(afterClosing(state,keysOf(state),chat(1)),'chat');
 assert.equal(afterClosing(state,[chat(1)],null),null);
});

test('reopening brings back the last closed tab where it was, and then the one before',()=>{
 const state=closeTabs(closeTabs(opened(chat(1),chat(2),chat(3),chat(4)),[chat(2)]),[chat(4)]);
 assert.deepEqual(keysOf(state),[chat(1),chat(3)]);
 const once=reopenTab(state); assert.equal(once.key,chat(4)); assert.deepEqual(keysOf(once.state),[chat(1),chat(3),chat(4)]);
 const twice=reopenTab(once.state); assert.equal(twice.key,chat(2)); assert.deepEqual(keysOf(twice.state),[chat(1),chat(2),chat(3),chat(4)]);
 assert.equal(reopenTab(twice.state),null);
 // Close others, then reopened one by one: each where it was.
 let all=closeTabs(opened(chat(1),chat(2),chat(3)),[chat(1),chat(3)]);
 for(let back=reopenTab(all);back;back=reopenTab(all)) all=back.state;
 assert.deepEqual(keysOf(all),[chat(1),chat(2),chat(3)]);
 // A closed chat opened from the list has its tab again: there is nothing of it to reopen.
 assert.deepEqual(openTab(closeTabs(opened(chat(1),chat(2)),[chat(1)]),{key:chat(1)}).closed,[]);
});

test('a tab moves to a place and stays inside the strip',()=>{
 const state=opened(chat(1),chat(2),chat(3));
 assert.deepEqual(keysOf(moveTab(state,chat(1),2)),[chat(2),chat(3),chat(1)]);
 assert.deepEqual(keysOf(moveTab(state,chat(3),0)),[chat(3),chat(1),chat(2)]);
 assert.deepEqual(keysOf(moveTab(state,chat(1),99)),[chat(2),chat(3),chat(1)]);
 assert.equal(moveTab(state,chat(1),-1),state);
 assert.equal(moveTab(state,chat(9),0),state);
});

test('a new chat\'s first message makes its tab the Conversation\'s, in its place, and beside a new chat opened since',()=>{
 const state={...noTabs,tabs:[{key:chat(1)},{key:'chat',from:chat(1)},{key:chat(2),from:'chat'}]};
 const became=becomeTab(state,'chat',{key:chat(3),agent:lead});
 assert.deepEqual(became.tabs,[{key:chat(1)},{key:chat(3),agent:lead,from:chat(1)},{key:chat(2),from:chat(3)}]);
 assert.deepEqual(became.closed,[],'nothing was closed');
 assert.deepEqual(keysOf(becomeTab(state,'chat',{key:chat(3)},true)),[chat(1),chat(3),'chat',chat(2)]);
 assert.deepEqual(keysOf(becomeTab(opened(chat(1)),'chat',{key:chat(3)})),[chat(1),chat(3)],'its tab was closed while it was sent');
});

test('a chat no longer theirs leaves the tabs and what may be reopened',()=>{
 const state=closeTabs(opened(chat(1),chat(2),chat(3)),[chat(3)]);
 const left=loseTabs(state,[chat(1),chat(3)]);
 assert.deepEqual(keysOf(left),[chat(2)]); assert.equal(reopenTab(left),null);
 assert.equal(loseTabs(state,[chat(9)]),state);
});

test('no more tabs are kept than a poll asks for: the oldest goes with the closed ones, and the oldest closed is let go',()=>{
 const full=opened(...Array.from({length:mostTabs+1},(_,n)=>chat(n)));
 assert.equal(full.tabs.length,mostTabs); assert.equal(full.closed[0].key,chat(0)); assert.equal(full.tabs.at(-1).key,chat(mostTabs));
 const closed=closeTabs(full,keysOf(full));
 // Reopened, or a Conversation's tab put beside a new chat's, the list stays as long, and what it closes may be reopened too.
 const back=reopenTab(full); assert.equal(back.state.tabs.length,mostTabs); assert.equal(back.state.tabs[0].key,chat(0)); assert.equal(back.state.closed.at(-1).key,chat(1));
 const beside=becomeTab({...full,tabs:[...full.tabs.slice(0,-1),{key:'chat'}]},'chat',{key:chat(99)},true); assert.equal(beside.tabs.length,mostTabs); assert.equal(beside.closed.at(-1).key,chat(1));
 assert.equal(closed.closed.length,mostClosed); assert.equal(reopenTab(closed).key,chat(1),'the first of them is reopened first');
});

test('what the browser kept is read as tabs, whatever it holds',()=>{
 for(const stored of [null,undefined,'x',4,[],{},{tabs:'x',closed:4}]) assert.deepEqual(readTabs(stored),noTabs);
 assert.deepEqual(readTabs({tabs:[{key:chat(1),agent:lead,from:'chat',title:'kept by nobody'},{key:chat(1)},{key:'../settings'},{key:'work'},null,{key:4}],closed:[{key:'chat',at:-3},{key:chat(2),at:1}]}),
  {tabs:[{key:chat(1),agent:lead,from:'chat'}],closed:[{key:'chat',at:0},{key:chat(2),at:1}]});
 const state=closeTabs(opened(chat(1),chat(2)),[chat(1)]);
 assert.deepEqual(readTabs(JSON.parse(JSON.stringify(state))),state);
});

// #5795: the lists of two devices joined.
const joins=(base,mine,theirs)=>keysOf(joinTabs(base,opened(...mine),theirs));
test('a device cut off, with tabs opened on both sides, ends with all of them, on both devices (#5795)',()=>{
 const base=[chat(1),chat(2)];
 // The laptop opened two and the computer one, each with no word of the other.
 const all=joins(base,[...base,chat(3),chat(4)],[...base,chat(5)]);
 assert.deepEqual([...all].sort(),[1,2,3,4,5].map(chat).sort());
 // The laptop's join is the install's next list, and the computer, with one more opened since, takes it with its own.
 const there=joins([...base,chat(5)],[...base,chat(5),chat(6)],all);
 assert.deepEqual([...there].sort(),[1,2,3,4,5,6].map(chat).sort());
 assert.deepEqual(joins(all,all,there),there,'and the laptop then has the same list');
 assert.deepEqual(joins([],[chat(1),chat(2)],[chat(2),chat(3)]).sort(),[1,2,3].map(chat),'the first time, with nothing agreed yet, neither side loses one');
});

test('joining closes what either side closed, and keeps the order of the side that moved a tab, the install\'s when both did (#5795)',()=>{
 const base=[1,2,3,4].map(chat);
 assert.deepEqual(joins(base,[1,3,4].map(chat),[1,2,3].map(chat)),[1,3].map(chat),'one closed on each side goes');
 assert.deepEqual(joins(base,base,[4,1,2].map(chat)),[4,1,2].map(chat),'nothing changed here: the install\'s list');
 assert.deepEqual(joins(base,[2,1,3,4].map(chat),base),[2,1,3,4].map(chat),'nothing changed there: this device\'s');
 assert.deepEqual(joins(base,[4,1,2,3].map(chat),[1,2,3,4,5].map(chat)),[4,5,1,2,3].map(chat),'moved here, opened there: after the one it was opened beside');
 assert.deepEqual(joins(base,[1,2,3,4,5].map(chat),[4,1,2,3].map(chat)),[4,5,1,2,3].map(chat),'and the other way round');
 assert.deepEqual(joins(base,[2,1,3,4].map(chat),[4,1,2,3].map(chat)),[4,1,2,3].map(chat),'moved on both');
 // A new chat that became a Conversation on the other device is that Conversation here.
 assert.deepEqual(joins([chat(1),'chat',chat(2)],[chat(1),'chat',chat(2),chat(4)],[chat(1),chat(3),chat(2)]),[chat(1),chat(3),chat(2),chat(4)]);
});

test('a joined list keeps what this device knows of its tabs, lets go of a closed one that is open again, and holds no more than the most (#5795)',()=>{
 const mine=closeTabs({tabs:[{key:chat(1),agent:ads},{key:chat(2)}],closed:[]},[chat(2)]);
 const joined=joinTabs([chat(1)],mine,[chat(1),chat(2)]);
 assert.deepEqual(joined,{tabs:[{key:chat(1),agent:ads},{key:chat(2)}],closed:[]});
 const many=(from,count)=>Array.from({length:count},(_,n)=>chat(from+n));
 const full=joinTabs([],opened(...many(100,30)),many(0,30));
 assert.equal(full.tabs.length,mostTabs); assert.deepEqual(full.closed.map(tab=>tab.key).sort(),many(0,10),'the oldest may be opened again');
});
