import { askApp } from './app-read.mjs';

// A Company's Saved figures and its Targets (#5940, ADR 0102, ADR 0112): kept, read and judged by gtmworks's plugin in the Company's own
// Engine (gtmworks-plugin/figures.py), asked as app-read.mjs says. Nothing of them is kept here. Agents are the Engine's names for them.
// Each number is its own plain digits and never one of JavaScript's, which would round it.

/** A figure's number for a window, or why there is none, since when, and the App's own words.
 * @typedef {{state:'read',values:{value:string,unit:string|null}[],at:string,left_out?:string|null}|{state:'unread',why:string,said?:string|null,began?:string|null}} FigureValue */
/** @typedef {{by:string,since:string,until:string,value:string,words:string,at:string,holds:boolean}} Doubt */
/** @typedef {{by:string,since:string,until:string,ours:string,theirs:string,words:string,at:string}} Check */
/** One question of a figure. `wants` is what one that waits still wants before it may be put in use.
 * @typedef {{version:number,sentence:string,app:string,tool:string,question:Record<string,unknown>,path:string[]|null,leaves_out:{words:string}|null,reader:string,by:string,at:string,why:string|null,
 *  placed_on:string|null,press:string|null,checks:Check[],doubts:Doubt[]}} FigureVersion */
/** One window of a chart or a table. `unread` is why it has no value, when it was asked for.
 * @typedef {{since:string,until:string,value:string|null,unread?:{why:string,said:string|null}}} FigureWindow */
/** @typedef {FigureVersion&{wants:'unchecked'|'doubted'|'second'|'working'|null,windows:(FigureWindow&{was?:string|null})[]}} WaitingVersion */
/** @typedef {{since:string,until:string,number:string,unit:string|null,way:'least'|'most',value:string,missed:string,version:number|null,reached:boolean,read_at:string}} Verdict */
/** @typedef {{window:'week'|'month',since:string,until:string,days_left:number,way:'least'|'most',target:{number:string,unit:string|null,only:boolean,press:string}|null,value:FigureValue|null,verdicts:Verdict[]}} Targeted */
/** @typedef {{key:string,name:string,better:'more'|'less',looks_after:string,targets:Targeted[]}} OwnFigure */
/** @typedef {OwnFigure&{unit:string,sentence:string,source:string,window:{kind:'week'|'month',since:string,until:string,days_left:number},value:FigureValue|null,doubts:Doubt[],in_use:FigureVersion|null,
 *  waiting:WaitingVersion|null,series:(FigureWindow&{version:number,open?:boolean})[]}} SavedFigure */
/** @typedef {{state:'unread'|'older'}|{state:'read',today:string,figures:SavedFigure[],own:OwnFigure[]}} FiguresRead */
/** What an Administrator presses. @typedef {{do:'switch_on'|'put_in_place'|'take_off',key:string,version:number}|{do:'target',key:string,window:'week'|'month',number:string|null,unit?:string,only?:boolean}|{do:'looks_after',key:string,profile:string}} Press */
/** @typedef {{state:'saved'|'changed'|'unread'|'older'}|{state:'refused',why:string}} Pressed */

const number=(/** @type {unknown} */ value)=>typeof value==='string'&&/^-?\d+(\.\d+)?$/.test(value);
const some=(/** @type {unknown} */ value)=>value===null||number(value);
const list=(/** @type {any} */ value,/** @type {(one:any)=>boolean} */ fits)=>Array.isArray(value)&&value.every(one=>one&&typeof one==='object'&&fits(one));
const valued=(/** @type {any} */ one)=>one===null||one?.state==='unread'||one?.state==='read'&&list(one.values,sum=>number(sum.value));
const targeted=(/** @type {any} */ one)=>(one.target===null||number(one.target?.number))&&valued(one.value)&&list(one.verdicts,given=>number(given.number)&&number(given.value)&&number(given.missed));
const own=(/** @type {any} */ one)=>typeof one.key==='string'&&list(one.targets,targeted);
const version=(/** @type {any} */ one)=>one===null||Number.isSafeInteger(one?.version)&&list(one.checks,row=>number(row.ours)&&number(row.theirs))&&list(one.doubts,row=>number(row.value));
const saved=(/** @type {any} */ one)=>own(one)&&typeof one.name==='string'&&typeof one.unit==='string'&&valued(one.value)&&version(one.in_use)&&version(one.waiting)&&!!(one.in_use||one.waiting)
 &&(one.waiting===null||list(one.waiting.windows,row=>some(row.value)))&&list(one.doubts,row=>number(row.value))&&list(one.series,row=>some(row.value));

/** What the page shows. `fresh` is the Saved figure to ask its App again now. @param {any} connection @param {{profiles:string[],fresh?:string,zone?:string}} asked @returns {Promise<FiguresRead>} */
export async function readFigures(connection,asked) {
 const said=await askApp(connection,'/gtmworks/figures',asked);
 if(said?.state==='older') return {state:'older'};
 return said?.state==='read'&&list(said.figures,saved)&&list(said.own,own)?{state:'read',today:String(said.today),figures:said.figures,own:said.own}:{state:'unread'};
}
/** What an Agent's tool asks or does, as the plugin answers it: both ends are the plugin's own. `unread` is no answer, after which a
 * change may still have been kept. @param {any} connection @param {{profiles:string[],by:string,ask:Record<string,unknown>}} asked @returns {Promise<Record<string,any>>} */
export const askAsAgent=async(connection,{profiles,by,ask})=>await askApp(connection,'/gtmworks/figures/agent',{...ask,profiles,by})??{state:'unread'};
/** @param {any} connection @param {{profiles:string[],press:string,act:Press,zone?:string}} asked @returns {Promise<Pressed>} */
export async function pressFigure(connection,{profiles,press,act,zone}) {
 const said=await askApp(connection,'/gtmworks/figures/press',{...act,profiles,press,zone});
 if(said?.state==='refused'&&typeof said.why==='string') return {state:'refused',why:said.why};
 return ['saved','changed','older'].includes(said?.state)?{state:said.state}:{state:'unread'};
}
