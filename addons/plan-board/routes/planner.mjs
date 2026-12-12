import { bodyOf, id } from './requests.mjs';

// The routes of a person's Planner (#1394): reading it over a stretch of time, a focus block laid and taken off, and Plan
// my day. Focus time is the person's own, as their settings are, so a Company Viewer and a Guest lay theirs too.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const plannerRoutes=[
 ['GET',/^\/api\/me\/planner$/,async(store,by,_,request)=>{
  const asked=new URL(request.url??'/','http://plan-board').searchParams;
  return [200,await store.planner(by,{from:asked.get('from')??'',to:asked.get('to')??''})];
 }],
 ['POST',/^\/api\/me\/focus$/,async(store,by,_,request)=>[201,await store.addFocus(by,await bodyOf(request))],true],
 ['DELETE',new RegExp(`^/api/me/focus/${id}$`,'i'),async(store,by,[block])=>[200,await store.removeFocus(by,block)],true],
 // The Planner's own settings (#2598): its weekends and its calendar banner, the person's alone.
 ['GET',/^\/api\/me\/planner\/settings$/,async(store,by)=>[200,await store.plannerSettings(by)]],
 ['PUT',/^\/api\/me\/planner\/settings$/,async(store,by,_,request)=>[200,await store.changePlannerSettings(by,await bodyOf(request))],true],
 ['POST',/^\/api\/me\/plan-day$/,async(store,by,_,request)=>[200,await store.planDay(by,await bodyOf(request))],true],
];
