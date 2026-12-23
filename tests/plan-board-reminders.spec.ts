import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { portOf } from './lane.mjs';
import { signIn } from './sign-in';

// #4192: a Plan card's reminder comes before its due date, whatever was set before it and however its person is told. A
// reminder set nearer to the due date than one that came already comes too, once; and a person sent their notifications by
// email about once an hour is sent a reminder before the due date it is of, never after it.
const people={manager:'20000000-0000-0000-0000-000000000002'};
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const minutes=60_000, hour=60*minutes;

test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string) {
 const context=await browser.newContext();
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,request:page.request};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text?JSON.parse(text):null};
}
/** A board with the Manager on it, and a card of theirs. */
async function cardOf(request:APIRequestContext,name:string) {
 const board=(await call(request,'POST','boards',{name})).body.id as string;
 expect((await call(request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
 const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Posts'})).body.id as string;
 const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string;
 expect((await call(request,'POST',`cards/${card}/members`,{person:people.manager})).status).toBe(200);
 return card;
}
const dated=(request:APIRequestContext,card:string,due:string,reminder:number|null,seen:string|null)=>call(request,'PATCH',`cards/${card}`,{dates:{start:null,due,repeat:null,reminder},due:seen});
/** The reminders that came for a card, each by how long before its due date it was set. */
const came=async(request:APIRequestContext,card:string)=>((await call(request,'GET',`cards/${card}/reminders`)).body as {reminder:number}[]).map(one=>one.reminder);
const told=async(request:APIRequestContext,card:string)=>((await call(request,'GET','notifications')).body.notifications as {kind:string,card:{id:string}|null}[]).filter(note=>note.kind==='dueSoon'&&note.card?.id===card).length;

test('a reminder set nearer to the due date than one that came already comes too, and one set further away does not come again (#4192)',async({browser})=>{
 const [admin,member]=await Promise.all([signedIn(browser,'reviewer@example.com'),signedIn(browser,'manager@example.com')]);
 try {
  const card=await cardOf(admin.request,'Reminders');
  const due=new Date(Date.now()+4*minutes).toISOString();
  // A day before: its time has come, so it comes at once.
  expect((await dated(admin.request,card,due,1440,null)).status).toBe(200);
  await expect.poll(()=>came(admin.request,card),{timeout:15000}).toEqual([1440]);
  await expect.poll(()=>told(member.request,card)).toBe(1);
  // Five minutes before, for the same due date: that one comes too.
  await dated(admin.request,card,due,5,due);
  await expect.poll(()=>told(member.request,card),{timeout:15000,message:'told again, nearer to the due date'}).toBe(2);
  expect(await came(admin.request,card)).toEqual([5]);
  // An hour before, whose time had passed when the nearer one came: nothing more, however often the loop looks.
  await dated(admin.request,card,due,60,due);
  const other=await cardOf(admin.request,'Reminders after');
  await dated(admin.request,other,due,5,null);
  await expect.poll(()=>came(admin.request,other),{timeout:15000,message:'the loop has looked since'}).toEqual([5]);
  expect(await told(member.request,card)).toBe(2);
 } finally { await Promise.all([admin.context.close(),member.context.close()]); }
});

test('a person emailed about once an hour is sent a reminder before its due date, with what else is waiting (#4192)',async({browser})=>{
 const [{context,request},member]=await Promise.all([signedIn(browser,'reviewer@example.com'),signedIn(browser,'manager@example.com')]);
 const {boardStore}=await import(pathToFileURL(resolve('addons/plan-board/db.mjs')).href) as typeof import('../addons/plan-board/db.mjs');
 const store=boardStore(`postgresql://plan_board:plan-board-local@127.0.0.1:${portOf('db')}/postgres`,{mail:async()=>{}});
 try {
  // What an earlier case told the Manager is read, so no email waits with it.
  await call(member.request,'POST','notifications/read',{});
  /** The kinds of the Manager's notifications about a card that an email would carry now. */
  const dueNow=async(card:string)=>((await store.mailDue({period:hour})) as {person:string,notes:{kind:string,card:{id:string}|null}[]}[]).filter(one=>one.person===people.manager).flatMap(one=>one.notes).filter(note=>note.card?.id===card).map(note=>note.kind);
  // Put on a card, and reminded a day before its due date: both wait for the hour's email.
  const later=await cardOf(request,'Tomorrow');
  await dated(request,later,new Date(Date.now()+20*hour).toISOString(),1440,null);
  await expect.poll(()=>came(request,later),{timeout:15000}).toEqual([1440]);
  expect(await dueNow(later)).toEqual([]);
  // Reminded five minutes before one: an hour's wait would tell them once it is late.
  const soon=await cardOf(request,'In four minutes');
  await dated(request,soon,new Date(Date.now()+4*minutes).toISOString(),5,null);
  await expect.poll(()=>came(request,soon),{timeout:15000}).toEqual([5]);
  expect(await dueNow(soon)).toEqual(['addedToCard','dueChanged','dueSoon']);
 } finally { await store.end(); await Promise.all([context.close(),member.context.close()]); }
});

test('a closed board and a card template remind no one (#4252)',async({browser})=>{
 const [admin,member]=await Promise.all([signedIn(browser,'reviewer@example.com'),signedIn(browser,'manager@example.com')]);
 try {
  const [open,closed,template]=await Promise.all(['Goes on','Closed','Pattern'].map(name=>cardOf(admin.request,name)));
  // Each card's reminder time comes a few seconds from now, once the board is closed and the card made a template.
  const due=new Date(Date.now()+5*minutes+8000).toISOString();
  for(const card of [open,closed,template]) expect((await dated(admin.request,card,due,5,null)).status).toBe(200);
  const {board}=(await call(admin.request,'GET',`cards/${closed}`)).body as {board:string|{id:string}};
  expect((await call(admin.request,'PATCH',`boards/${typeof board==='string'?board:board.id}`,{closed:true})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`cards/${template}`,{template:true})).status).toBe(200);
  expect(await came(admin.request,open),'not yet').toEqual([]);
  await expect.poll(()=>told(member.request,open),{timeout:30000}).toBe(1);
  expect([await told(member.request,closed),await told(member.request,template)]).toEqual([0,0]);
 } finally { await Promise.all([admin.context.close(),member.context.close()]); }
});

test('an email says a card is due soon only while it is (#4252)',async({browser})=>{
 const [{context,request},member]=await Promise.all([signedIn(browser,'reviewer@example.com'),signedIn(browser,'manager@example.com')]);
 const {boardStore}=await import(pathToFileURL(resolve('addons/plan-board/db.mjs')).href) as typeof import('../addons/plan-board/db.mjs');
 const store=boardStore(`postgresql://plan_board:plan-board-local@127.0.0.1:${portOf('db')}/postgres`,{mail:async()=>{}});
 try {
  await call(member.request,'POST','notifications/read',{});
  const reminded=async(card:string)=>((await store.mailDue({period:0})) as {person:string,notes:{kind:string,card:{id:string}|null}[]}[]).filter(one=>one.person===people.manager).flatMap(one=>one.notes)
   .filter(note=>note.card?.id===card&&note.kind==='dueSoon').length;
  const due=new Date(Date.now()+20*hour).toISOString();
  const changes:Record<string,object>={stays:{name:'Renamed post'},done:{complete:true,due},moved:{dates:{start:null,due:new Date(Date.now()+9*24*hour).toISOString(),repeat:null,reminder:1440},due},archived:{archived:true}};
  for(const [how,change] of Object.entries(changes)) {
   const card=await cardOf(request,how);
   await dated(request,card,due,1440,null);
   await expect.poll(()=>came(request,card),{timeout:15000}).toEqual([1440]);
   expect(await reminded(card),`${how}: before`).toBe(1);
   expect((await call(request,'PATCH',`cards/${card}`,change)).status).toBe(200);
   expect(await reminded(card),how).toBe(how==='stays'?1:0);
  }
 } finally { await store.end(); await Promise.all([context.close(),member.context.close()]); }
});
