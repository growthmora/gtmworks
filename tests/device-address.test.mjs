import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { movedScreen, movedScreens } from '../lib/device-screens.mjs';

// Which address of a Company's screens opens in the Device app (#5783, #5792), and what is asked for it. proxy.ts and the app's own router read the same list; tests/device-work.spec.ts proves the two together in a browser.
registerHooks({resolve:(specifier,context,next)=>next(specifier==='@/lib/device-screens.mjs'?new URL('../lib/device-screens.mjs',import.meta.url).href:specifier,context)});
const {placeAt}=await import('../device/address.ts');
const place=(/** @type {string} */ address)=>placeAt(new URL(address,'http://app.test'));
/** What is asked for an address: the screen's read, and the values it is given. @param {string} address */
const asked=address=>{ const at=place(address); if(!at) return null; const {pathname,searchParams}=new URL(at.ask,'http://app.test'); return [pathname.replace('/api/screens/',''),...[...searchParams].filter(([name])=>name!=='slug').map(pair=>pair.join('='))]; };

test('each address of a moved screen asks for its own read, with the values that read takes',()=>{
 for(const [address,...read] of [
  ['home','home'],['home?period=30&other=1','home','period=30'],
  ['approvals?view=done&message=m1','inbox','view=done'],
  ['work','section','path=work'],['work?board=b1','section','path=work','board=b1'],
  ['work/kanban','kanban'],['work/kanban?board=b1&card=c1&x=1','kanban','board=b1','card=c1'],['work/new?card=c1','new-task','card=c1'],
  ['work/whiteboards','whiteboards'],['work/whiteboards/w1','whiteboard','board=w1'],
  ['plan','plan'],['plan/','plan'],['plan/b/b1?view=table&q=a+b','plan','path=b/b1','query=view=table&q=a+b'],['plan/runs/m1','plan-run','mention=m1'],
  ['numbers?period=30','numbers','period=30'],['log?who=s&from=2026-01-02','log','who=s','from=2026-01-02'],
  ['routines/a1/runs/s1?routine=r1','routine-run','agent=a1','session=s1','routine=r1'],
  ['agents','agents'],['agents/a1','agent','agent=a1'],['agents/a1/tools?view=all','agent','agent=a1','tab=tools','view=all'],['settings?section=apps&x=1','settings-section','section=apps'],
 ]) assert.deepEqual(asked(`/c/saltmarsh/${address}`),read,address);
});

test('an address that has not moved, one of the Add-on\'s own, and one whose letters are no words are the server\'s',()=>{
 for(const address of ['/','/c/saltmarsh','/c/saltmarsh/','/c/saltmarsh/chats','/c/saltmarsh/work/old','/c/saltmarsh/work/whiteboards/w1/more','/c/saltmarsh/plan/addon','/c/saltmarsh/plan/addon/b/b1','/c/saltmarsh/planned',
  '/c/%E0%A4%A/home','/c/saltmarsh/work/whiteboards/%E0%A4%A']) assert.equal(place(address),null,address);
});

test('a value of the address never names another Company, and the parts are read as words',()=>{
 const at=place('/c/saltmarsh/log?slug=elsewhere&who=s');
 assert.deepEqual(new URL(at?.ask??'','http://app.test').searchParams.getAll('slug'),['saltmarsh']);
 assert.deepEqual(place('/c/saltmarsh/plan/b/a%20b')?.params,{path:'b/a b'});
 assert.deepEqual(movedScreen('/c/a%20b/work/whiteboards/w1'),{screen:'whiteboard',slug:'a%20b',path:'work/whiteboards/w1',parts:{board:'w1'}});
});

test('a section of Settings is asked for with the frame around it, and no other screen has one',()=>{
 assert.equal(place('/c/saltmarsh/settings?section=apps')?.around,'/api/screens/settings?slug=saltmarsh'); assert.equal(place('/c/saltmarsh/home')?.around,null);
});

test('every screen of the list has its route',()=>{ for(const screen of Object.keys(movedScreens)) assert.ok(existsSync(new URL(`../app/api/screens/${screen}/route.ts`,import.meta.url)),screen); });
