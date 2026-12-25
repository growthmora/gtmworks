import { test } from 'node:test';
import assert from 'node:assert/strict';
import { besideKind, dropPair, leastPair, mostPairs, pageAt, pairIn, readBeside, roomFor, savePair, shareWithin, sideFor } from '../lib/beside.mjs';

// #5172: the rules of two pages beside each other (lib/beside.mjs).
const id=n=>`c5172000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const chat=n=>`conversations/${id(n)}`, plan=n=>`plan/b/${id(n)}`, map=n=>`work/whiteboards/${id(n)}`;
const same=(one,other)=>one.split('?')[0]===other.split('?')[0];
const side=(host,guest,used,page)=>sideFor({host,guest,used,page,same});

test('a chat and a board may stand in a side, a list of either with them, and Inbox, Agents, Numbers and Settings may not',()=>{
 for(const page of ['chat','chat/x?project=1',chat(1),'conversations',`team/${id(1)}`]) assert.equal(besideKind(page),'chat',page);
 for(const page of ['plan',plan(1),`plan/c/${id(1)}?comment=2`,'work/kanban?board=launch','work/new',map(1),'work/whiteboards']) assert.equal(besideKind(page),'board',page);
 for(const page of ['approvals','agents','numbers','settings?section=members','home','log','',null,undefined,'chats']) assert.equal(besideKind(page),null,String(page));
});

test('only an address of this Company is a page of it',()=>{
 const at=address=>pageAt('rs',address,'https://app.test');
 assert.equal(at(`/c/rs/${chat(1)}`),chat(1));
 assert.equal(at('https://app.test/c/rs/work/kanban?board=launch#x'),'work/kanban?board=launch#x');
 assert.equal(at('/c/rs/plan/'),'plan');
 for(const address of ['/c/rs-two/chat','/sign-in','https://other.test/c/rs/chat','/c/rs','http://[']) assert.equal(at(address),null,address);
});

test('a page goes where it is already, then to the side of its kind, then to the side used last',()=>{
 for(const used of ['window','guest']) {
  assert.equal(side(chat(1),plan(1),used,plan(2)),'guest','a board takes the board\'s place');
  assert.equal(side(chat(1),plan(1),used,map(1)),'guest','of whichever kind');
  assert.equal(side(chat(1),plan(1),used,chat(2)),'window','a chat the chat\'s');
  assert.equal(side(plan(1),`team/${id(1)}`,used,'chat'),'guest');
  assert.equal(side(chat(1),chat(2),used,chat(2)),'guest','on screen already');
  assert.equal(side(chat(1),chat(2),used,chat(1)),'window');
  assert.equal(side(chat(1),chat(2),used,chat(3)),used,'two of a kind: the side used last');
  assert.equal(side(chat(1),chat(2),used,plan(1)),used,'neither is a board');
  assert.equal(side(plan(1),map(1),used,plan(2)),used);
 }
});

test('two pages need 1100px: the Agents\' strip steps aside first, then the side panel gives way to its least, and then there is no room',()=>{
 const room=(window,panel=300)=>roomFor({window,rail:64,strip:48,panel,panelLeast:248});
 assert.deepEqual(room(1920),{fits:true,strip:true,panel:300});
 assert.deepEqual(room(64+300+48+leastPair),{fits:true,strip:true,panel:300});
 assert.deepEqual(room(64+300+47+leastPair),{fits:true,strip:false,panel:300});
 assert.deepEqual(room(1440),{fits:true,strip:false,panel:276});
 assert.deepEqual(room(64+248+leastPair),{fits:true,strip:false,panel:248});
 assert.equal(room(64+247+leastPair).fits,false);
 assert.deepEqual(room(64+leastPair,0),{fits:true,strip:false,panel:0},'a folded panel takes none');
 assert.equal(room(63+leastPair,0).fits,false);
});

test('each side keeps 360px whatever the share, and no share is the middle',()=>{
 assert.equal(shareWithin(null,1200),0.5);
 assert.equal(shareWithin(0.6,1200),0.6);
 assert.equal(shareWithin(0.1,1200),0.3);
 assert.equal(shareWithin(0.9,1200),0.7);
 assert.equal(shareWithin(0.9,600),0.5,'no room for two leasts: halves');
 assert.equal(shareWithin(0.9,0),0.9);
});

test('a pair is kept once whichever way round, the newest first, and ten at the most',()=>{
 const one={left:chat(1),right:plan(1),share:0.5}, turned={left:plan(1),right:chat(1),share:0.4};
 assert.deepEqual(savePair([one],turned),[turned]);
 const full=Array.from({length:mostPairs},(_,n)=>({left:chat(n),right:plan(n),share:0.5}));
 assert.equal(savePair(full,{left:chat(50),right:plan(50),share:0.5}),null);
 assert.equal(savePair(full,{...full[4],share:0.7}).length,mostPairs,'one of the ten is only changed');
 assert.equal(savePair(full,{...full[4],share:0.7})[0].share,0.7);
 assert.deepEqual(dropPair([one],turned),[]);
});

test('whatever the browser held is read without an error, and only pairs of two tabs are taken from it',()=>{
 for(const stored of [null,undefined,4,'x',[],{},{share:'a',pairs:{}},{share:2,pairs:[null,1,{}]}]) assert.deepEqual(readBeside(stored),{share:null,pairs:[]});
 const good={left:chat(1),right:'work/kanban?board=launch',share:0.4};
 assert.deepEqual(readBeside({share:0.3,pairs:[good,{left:'settings',right:chat(1)},{left:chat(1),right:chat(1)},{...good,left:chat(2),share:9}]}),{share:0.3,pairs:[good,{...good,left:chat(2),share:0.5}]});
 assert.equal(readBeside({pairs:Array.from({length:30},(_,n)=>({left:chat(n),right:plan(n)}))}).pairs.length,mostPairs);
});

test('an entry of the history names the page beside, and one that names no such page names none',()=>{
 assert.deepEqual(pairIn({gwBeside:{page:plan(1),side:'left'}}),{page:plan(1),side:'left'});
 for(const state of [null,{},{gwBeside:1},{gwBeside:{page:'settings',side:'left'}},{gwBeside:{page:plan(1),side:'up'}},{gwBeside:{page:'//evil.test',side:'left'}}]) assert.equal(pairIn(state),null);
});
