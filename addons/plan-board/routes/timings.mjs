import { mostActs, timingLine } from '../timings.mjs';
import { bodyOf } from './requests.mjs';

// The page's report of the acts it timed (#3419, timings.mjs): each written as one line of the Add-on's log. A Company
// Viewer's and a Guest's opens are timed as anyone's; the report changes nothing, so a Viewer may send it.
/** @typedef {import('./requests.mjs').Route} Route */
/** @type {Route[]} */
export const timingsRoutes=[
 ['POST',/^\/api\/timings$/,async(_store,by,_ids,request)=>{
  const body=/** @type {any} */(await bodyOf(request,16*1024));
  const asked=Array.isArray(body?.acts)?body.acts.slice(0,mostActs):[];
  for(const act of asked) { const line=timingLine(by,act); if(line) console.log(line); }
  return [204,null];
 },true],
];
