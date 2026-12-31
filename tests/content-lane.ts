import { readFileSync } from 'node:fs';
import type { APIRequestContext, Browser, BrowserContextOptions, FrameLocator, Page } from '@playwright/test';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { expect } from './fresh-seed';
import { settled } from './settled';
import { signIn } from './sign-in';

// What the specs of a Plan board's reviewed content share (#5837, #5838, #5839): a person signed in on a screen of their own,
// one call of the Add-on's API as their page makes it, a board with its reviewer, and a card submitted on it.
export const people={manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003',viewer:'20000000-0000-0000-0000-000000000004',multi:'20000000-0000-0000-0000-000000000005'};
export const company='10000000-0000-0000-0000-000000000001', frame='/c/pq-learning/plan', addon='/c/pq-learning/plan/addon';
export const {en}=cataloguesOf('addons/plan-board/messages');
/** A message with its values, a name in it isolated as the page isolates it. */
export const fill=(said:string,...values:Array<string|number>)=>said.replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
export const isolated=(name:string)=>`\u2068${name}\u2069`;
export const clip=readFileSync('tests/fixtures/plan-board-content.mp4');
export const wide={width:1440,height:900}, phone={width:390,height:844};
export type Attachment={id:string,name:string,file:string,type:string};
export type Comment={number:number,channel:string,note:string,quote?:string,start?:number,attachment?:string,name?:string,x?:number,y?:number,second?:number,still?:boolean};
export type Submission={id:string,version:number,state:string,channels:{name:string,platform?:string,text:string,attachments:string[]}[],answer:{answer:string,reasons:string[],note:string|null,comments:Comment[],said?:string}|null};
export type Waiting={id:string,version:number,card:string,due:string|null,before:{version:number,comments:Comment[]}|null,channels:{name:string,platform?:string,text:string,attachments:Attachment[]}[]};

export async function signedIn(browser:Browser,email:string,options:BrowserContextOptions={}) {
 const context=await browser.newContext({viewport:wide,deviceScaleFactor:2,...options});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page,request:page.request,inner:page.frameLocator('iframe[name="gw-plan"]')};
}
const read=(text:string)=>{ try { return text?JSON.parse(text):null; } catch { return text; } };
export async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body),maxRedirects:0});
 return {status:answer.status(),body:read(await answer.text())};
}
export async function attach(request:APIRequestContext,card:string,name:string,type:string,data:Buffer) {
 const answer=await request.fetch(`${addon}/api/cards/${card}/attachments`,{method:'POST',headers:{'content-type':type,'x-plan-board-upload':encodeURIComponent(name)},data});
 expect(answer.status(),name).toBe(201);
 return ((await call(request,'GET',`cards/${card}`)).body.attachments as Attachment[]).find(one=>one.name===name)!;
}
/** A picture of the size asked, in quarters of four colours, so a point on it is told from its neighbours. */
export async function pictureOf(page:Page,width:number,height:number) {
 const paper=await page.context().newPage();
 await paper.setViewportSize({width,height});
 await paper.setContent('<body style="margin:0;height:100vh;background:conic-gradient(#1558bc 25%,#803fa5 0 50%,#216e4e 0 75%,#9e4c00 0)"></body>');
 const made=await paper.screenshot({scale:'css'});
 await paper.close();
 return made;
}
/** A private board of the Manager's with a list, the Contributor `reviewer` its Member and its content reviewer. */
export async function boardWith(admin:APIRequestContext,name:string) {
 const board=(await call(admin,'POST','boards',{name,visibility:'private'})).body.id as string;
 expect((await call(admin,'POST',`boards/${board}/members`,{person:people.reviewer,role:'member'})).status).toBe(201);
 const list=(await call(admin,'POST',`boards/${board}/lists`,{name:'Ready'})).body.id as string;
 expect((await call(admin,'PUT',`boards/${board}/content-reviewer`,{person:people.reviewer})).body.reviewer.id).toBe(people.reviewer);
 return {board,list};
}
export const cardIn=async(request:APIRequestContext,list:string,name:string)=>(await call(request,'POST',`lists/${list}/cards`,{name})).body.id as string;
/** A card's content submitted, and its newest submission's id. */
export async function submitted(request:APIRequestContext,card:string,channels:unknown[]=[{name:'Main page',text:'Ready'}]) {
 const made=await call(request,'POST',`cards/${card}/content`,{channels,checkedBy:'Sami'});
 expect(made.status,JSON.stringify(made.body)).toBe(201);
 return (made.body.submissions as Submission[])[0].id;
}
export const contentOf=async(request:APIRequestContext,card:string)=>(await call(request,'GET',`cards/${card}/content`)).body as {submissions:Submission[]};
export const waitingOn=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/content`)).body.waiting as Waiting[];
export const answer=(request:APIRequestContext,submission:string,given:string,more:Record<string,unknown>={})=>call(request,'POST',`content/${submission}/answer`,{answer:given,...more});
/** The reviewer's feed on the page, once it has read. */
export async function feedOpen(page:Page,inner:FrameLocator,board:string) {
 await page.goto(`${frame}/b/${board}/content`);
 await settled(inner.locator('#content-feed'),'Review content');
}
