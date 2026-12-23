import { test, expect, freshSeed, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser } from '@playwright/test';
import { signIn } from './sign-in';

// #4187: a Plan card copied alone, with its list, with its board or in a board made from a template is the same card. One
// card holding every part a card has is copied each way through gtmworks's gate, and each copy is compared with it, part by
// part; and a board that shows a mirror is copied, the mirror with it.
const people={manager:'20000000-0000-0000-0000-000000000002'};
const company='10000000-0000-0000-0000-000000000001';
const nour='a3421000-0000-4000-8000-0000000000c1';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';

test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 // An Agent of the Company, shown to the Administrator, to be a member of the board and of its card (#3421).
 await query(`insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${nour}','${company}','Nour',false,'ag-${nour.replaceAll('-','')}') on conflict (id) do nothing;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${people.manager}','${nour}') on conflict do nothing;`);
});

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
type Card={id:string,name:string,start:string|null,due:string|null,complete:boolean,repeat:string|null,reminder:number|null,description:string,members:string[],labels:string[],
 checklists:{name:string,items:{name:string,checked:boolean,member:string|null,due:string|null}[]}[],attachments:{name:string,url:string|null}[],cover:Record<string,unknown>|null,stickers:{sticker:string|null,x:number,y:number}[],
 fields:Record<string,unknown>,location:Record<string,unknown>|null,mirrorOf:string|true|null,template:boolean};
type Board={lists:{id:string,name:string,cards:Card[]}[],labels:{id:string,name:string,colour:string}[],fields:{id:string,name:string}[]};
const contents=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}`)).body as Board;
/** A card as a person reads it: every part of it, its labels and its Custom Fields by their names on its own board. */
const whole=(board:Board,card:Card)=>({start:card.start,due:card.due,complete:card.complete,repeat:card.repeat,reminder:card.reminder,description:card.description,members:[...card.members].sort(),
 labels:card.labels.map(id=>board.labels.find(label=>label.id===id)?.name),checklists:card.checklists.map(({name,items})=>({name,items:items.map(({name:item,checked,member,due})=>({item,checked,member,due}))})),
 attachments:card.attachments.map(({name,url})=>({name,url})),cover:card.cover,stickers:card.stickers.map(({sticker,x,y})=>({sticker,x,y})),
 fields:Object.fromEntries(Object.entries(card.fields).map(([id,value])=>[board.fields.find(field=>field.id===id)?.name,value])),location:card.location,template:card.template});

test('a card copied alone, with its list, with its board or from a template keeps every part it had (#4187)',async({browser})=>{
 const {context,request}=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(request,'POST','boards',{name:'October'})).body.id as string;
  expect((await call(request,'POST',`boards/${board}/members`,{agent:nour,role:'member'})).status).toBe(201);
  for(const feature of ['customFields','map']) expect((await call(request,'PATCH',`boards/${board}/features`,{feature,on:true})).status,feature).toBe(200);
  const field=(await call(request,'POST',`boards/${board}/fields`,{name:'Channel',kind:'text'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Posts'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string;
  const [label]=(await contents(request,board)).labels;
  await call(request,'PATCH',`labels/${label.id}`,{name:'Instagram',colour:label.colour});
  const year=new Date().getUTCFullYear()+1, at=(day:number)=>new Date(Date.UTC(year,2,day,9)).toISOString();
  const checklist=(await call(request,'POST',`cards/${card}/checklists`,{name:'Before it goes out'})).body.made.id as string;
  const item=(await call(request,'POST',`checklists/${checklist}/items`,{name:'Caption'})).body.made.id as string;
  for(const [method,path,body] of [
   ['PATCH',`cards/${card}`,{dates:{start:at(1),due:at(3),repeat:'monthly',reminder:60,zone:'Africa/Cairo'},due:null}],
   ['PATCH',`cards/${card}`,{description:'The words **and** the picture'}],
   ['POST',`cards/${card}/members`,{person:people.manager}],['POST',`cards/${card}/members`,{person:nour}],['POST',`cards/${card}/labels`,{label:label.id}],
   ['PATCH',`items/${item}`,{checked:true}],['PATCH',`items/${item}`,{member:nour}],['PATCH',`items/${item}`,{due:at(2)}],
   ['POST',`cards/${card}/attachments`,{url:'https://example.com/brief',name:'Brief'}],['POST',`cards/${card}/stickers`,{sticker:'star',x:20,y:30,rotate:0}],
   ['PUT',`cards/${card}/fields/${field}`,{value:'Reels'}],['PUT',`cards/${card}/location`,{name:'Studio',address:'Cairo',lat:30.04,lng:31.23}],
  ] as const) { const answer=await call(request,method,path,body); expect(answer.status,`${method} ${path} ${JSON.stringify(answer.body)}`).toBeLessThan(300); }
  // A library photo as its cover, as the gate writes one the person picks (the lane has no photo library here).
  const photo={id:'sea1',image:'https://photos.example/sea1.jpg',thumb:'https://photos.example/sea1-small.jpg',link:'https://photos.example/sea1',by:'Mona Ali',byLink:'https://photos.example/mona'};
  await query(`update plan_board.cards set cover_photo='${JSON.stringify(photo)}'::jsonb where id='${card}'`);

  const made=await contents(request,board), first=whole(made,made.lists[0].cards[0]);
  expect(first).toMatchObject({repeat:'monthly',reminder:60,members:[people.manager,nour].sort(),labels:['Instagram'],cover:{photo:{by:'Mona Ali'}},fields:{Channel:'Reels'},location:{name:'Studio'},
   checklists:[{items:[{checked:true,member:nour,due:at(2)}]}],attachments:[{name:'Brief'}],stickers:[{x:20,y:30}]});

  // Alone.
  const everything=['checklists','labels','members','attachments','comments','stickers','fields'];
  expect((await call(request,'POST',`cards/${card}/copy`,{name:'Launch post',list,position:9e14,keep:everything})).status).toBe(201);
  // With its list.
  const copied=(await call(request,'POST',`lists/${list}/copy`,{name:'Posts again'})).body.id as string;
  const now=await contents(request,board);
  expect(whole(now,now.lists.find(one=>one.id===list)!.cards[1]),'copied alone').toEqual(first);
  expect(now.lists.find(one=>one.id===copied)!.cards.map(one=>whole(now,one)),'copied with its list').toEqual([first,first]);

  // With its board, whose only member is the person who copied it: the Agent is not on the copy, nor on its cards.
  const alone={...first,members:[people.manager],checklists:[{name:'Before it goes out',items:[{item:'Caption',checked:true,member:null,due:at(2)}]}]};
  const second=await contents(request,(await call(request,'POST',`boards/${board}/copy`,{name:'November'})).body.id);
  expect(second.lists.map(one=>[one.name,one.cards.map(each=>whole(second,each))]),'copied with its board').toEqual([['Posts',[alone,alone]],['Posts again',[alone,alone]]]);

  // From a template: what it says and how it looks, without its dates, its people or its files, as recorded (#1383).
  expect((await call(request,'PUT',`boards/${board}/template`,{template:true})).status).toBe(200);
  const third=await contents(request,(await call(request,'POST',`boards/${board}/from-template`,{name:'December'})).body.id);
  expect(whole(third,third.lists[0].cards[0]),'from a template').toEqual({...first,start:null,due:null,repeat:null,reminder:null,members:[],attachments:[],stickers:[],
   checklists:[{name:'Before it goes out',items:[{item:'Caption',checked:true,member:null,due:null}]}]});
 } finally { await context.close(); }
});

test('a board that shows a mirror of a card is copied, the mirror with it (#4187)',async({browser})=>{
 const {context,request}=await signedIn(browser,'manager@example.com');
 try {
  const [plan,shown]=[(await call(request,'POST','boards',{name:'Plan'})).body.id as string,(await call(request,'POST','boards',{name:'Overview'})).body.id as string];
  const list=(await call(request,'POST',`boards/${plan}/lists`,{name:'Posts'})).body.id as string, there=(await call(request,'POST',`boards/${shown}/lists`,{name:'This week'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string;
  await call(request,'POST',`lists/${there}/cards`,{name:'Its own card'});
  expect((await call(request,'POST',`cards/${card}/mirror`,{board:shown,list:there,position:9e14})).status).toBe(201);
  const copy=await call(request,'POST',`boards/${shown}/copy`,{name:'Overview copy'});
  expect(copy.status,JSON.stringify(copy.body)).toBe(201);
  expect((await contents(request,copy.body.id)).lists[0].cards.map(one=>[one.name,one.mirrorOf])).toEqual([['Its own card',null],[null,card]]);
 } finally { await context.close(); }
});
