import { guest } from '../contract.mjs';
import { Refused } from '../refused.mjs';
import { bodyOf, id } from './requests.mjs';

// The routes of the Company's boards (#1368, #1372, #1701): making one, reading one whole, a person's own settings.
/** @typedef {import('./requests.mjs').Route} Route */
/** A board's name as typed: its spaces folded, 1 to 200 characters, or null. @param {unknown} value */
export function boardName(value) {
 const name=typeof value==='string'?value.replace(/\s+/g,' ').trim():'';
 return name.length>=1&&name.length<=200?name:null;
}


/** @type {Route[]} */
export const boardsRoutes=[
 ['POST',/^\/api\/boards$/,async(store,by,_,request)=>{
  if(by.role===guest) { request.resume(); throw new Refused(403,'readOnly'); }
  const body=await bodyOf(request);
  const name=boardName(body.name);
  if(!name) throw new Refused(400,'nameMissing');
  return [201,await store.make(by,name,body.visibility)];
 }],
 ['GET',new RegExp(`^/api/boards/${id}$`,'i'),async(store,by,[board])=>[200,await store.contents(by,board)]],
 // A person's own choices (colour-blind mode, keyboard shortcuts, AI): theirs alone, so a Viewer reads and sets them too.
 // gtmworks's Settings › Your account reads them here through the gate (#3418) and writes them with the PUT. A write
 // names the person its page was drawn for (#3462): a tab left open while someone else signed in on the browser sends
 // the earlier person, and its change is refused rather than kept as the choice of whoever is signed in now.
 ['GET',/^\/api\/me\/settings$/,async(store,by)=>{ const {colourBlind,shortcuts,aiActs,aiAgent}=await store.settings(by); return [200,{colourBlind,shortcuts,aiActs,aiAgent}]; },true],
 ['PUT',/^\/api\/me\/settings$/,async(store,by,_,request)=>{
  const {person,...choices}=await bodyOf(request);
  if(person!==undefined&&person!==by.person) throw new Refused(409,'settingsOtherPerson');
  return [200,await store.changeSettings(by,choices)];
 },true],
];
