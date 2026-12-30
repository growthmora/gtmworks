import { companyNameOf, gateHeaders } from '../contract.mjs';

// The routes of a person's own pages (#1395): My cards, filtered, and My activity, in pages. Both are the person's own, as
// their settings are, so a Company Viewer and a Guest read theirs too.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const homeRoutes=[
 ['GET',/^\/api\/me\/cards$/,async(store,by,_,request)=>{
  const asked=new URL(request.url??'/','http://plan-board').searchParams;
  return [200,await store.myCards(by,Object.fromEntries(['q','board','due','complete','active','sort'].map(name=>[name,asked.get(name)])))];
 }],
 ['GET',/^\/api\/me\/activity$/,async(store,by,_,request)=>{
  const before=Number(new URL(request.url??'/','http://plan-board').searchParams.get('before'));
  return [200,await store.myActivity(by,{before:Number.isSafeInteger(before)&&before>0?before:undefined})];
 }],
 // Switch boards' Recent boards and Your Workspaces (#2598): the boards the person viewed lately that they still read, as
 // Home reads them (store/home.mjs recent), and their Company's name as the gate names it, for its Workspace's heading.
 // gtmworks's rail asks it for as many as its list beside Work shows (#5147, app/work-list.tsx): `limit`, 1 to 9; and it draws them only for the `person` they are of.
 ['GET',/^\/api\/me\/recent-boards$/,async(store,by,_,request)=>{
  const limit=/^[1-9]$/.exec(new URL(request.url??'/','http://plan-board').searchParams.get('limit')??'')?.[0];
  return [200,{person:by.person,company:companyNameOf(String(request.headers[gateHeaders.companyName]??'')),boards:await store.recent(by,limit?{limit:Number(limit)}:{})}];
 }],
 // The board Work opens (#4547): the one they viewed last that is still theirs to open, or null (store/home.mjs lastBoard).
 ['GET',/^\/api\/me\/last-board$/,async(store,by)=>[200,{board:await store.lastBoard(by)}]],
 // The names of the boards a person has open as gtmworks's tabs (#5171, lib/tab-boards.mjs): `boards`, their ids with commas between; those open and theirs to read.
 ['GET',/^\/api\/me\/board-names$/,async(store,by,_,request)=>[200,{boards:await store.boardNames(by,(new URL(request.url??'/','http://plan-board').searchParams.get('boards')??'').split(','))}]],
 // The person's own name, username and whether they have a photo, for the header's account menu (#2451, #3420).
 ['GET',/^\/api\/me\/profile$/,async(store,by)=>[200,await store.myProfile(by)]],
];
