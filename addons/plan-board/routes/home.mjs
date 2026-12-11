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
 // The person's own name and username, for the header's account menu (#2451).
 ['GET',/^\/api\/me\/profile$/,async(store,by)=>[200,await store.myProfile(by)]],
];
