import { bodyOf, id } from './requests.mjs';

// The routes of Report abuse (#2450, store/abuse-reports.mjs): sent from a board's menu by anyone who reads it, read and
// marked handled by the Company's Administrators alone.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const abuseReportsRoutes=[
 // A Viewer reports too: a report changes nothing on the board.
 ['POST',new RegExp(`^/api/boards/${id}/abuse-reports$`,'i'),async(store,by,[board],request)=>[201,await store.reportAbuse(by,board,await bodyOf(request))],true],
 ['GET',/^\/api\/abuse-reports$/,async(store,by,_,request)=>{
  const before=new URL(request.url??'/','http://plan-board').searchParams.get('before');
  return [200,await store.abuseReports(by,{before})];
 }],
 ['POST',new RegExp(`^/api/abuse-reports/${id}/handled$`,'i'),async(store,by,[report],request)=>{ request.resume(); return [200,await store.handleAbuseReport(by,report)]; }],
];
