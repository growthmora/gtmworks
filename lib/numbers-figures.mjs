import { throughEngine } from './numbers-spend.mjs';

// The Company's Saved figures and Targets for Numbers (#5940), asked of its own Engine as its ad spend is (numbers-spend.mjs), with what
// gtmworks alone knows beside them: the Agents' names as this person sees them, and who pressed what, when. Who may ask is the route's
// (app/api/numbers/figures), from lib/route-permissions.mjs.

/** An Agent by the Engine's name for it. @typedef {{profile:string,name:string,main:boolean}} FigureAgent */
/** @typedef {{person:string|null,at:string}} PressedBy */
/** @typedef {{state:'unread'|'older'}|(Extract<import('./engine/figures.mjs').FiguresRead,{state:'read'}>&{agents:FigureAgent[],presses:Record<string,PressedBy>})} CompanyFigures */

/** @param {any} db @param {{company:string,fresh?:string,zone?:string}} asked @returns {Promise<CompanyFigures>} */
export async function readCompanyFigures(db,{company,fresh,zone}) {
 const [read,agents]=await Promise.all([
  /** @type {Promise<import('./engine/figures.mjs').FiguresRead>} */(throughEngine(db,company,(main,profiles)=>main.figures.read({profiles,fresh,zone}))),
  db.rpc('company_key_profiles',{c:company})]);
 if(read.state!=='read') return read;
 if(agents.error) return {state:'unread'};
 const pressed=[...new Set([...read.figures.flatMap(one=>[one.in_use?.press,...one.targets.map(target=>target.target?.press)]),
  ...read.own.flatMap(one=>one.targets.map(target=>target.target?.press))].filter(press=>typeof press==='string'))];
 const people=pressed.length?await db.rpc('figure_pressed',{c:company,presses:pressed}):{data:[]};
 return {...read,agents:agents.data.filter((/** @type {any} */ row)=>row.kind!=='space'&&row.name).map((/** @type {any} */ row)=>({profile:row.profile,name:row.name,main:row.kind==='company'})),
  // Who pressed is beside the figures: unread, each is shown with nobody named.
  presses:Object.fromEntries((people.data??[]).map((/** @type {any} */ row)=>[row.press,{person:row.person,at:row.pressed_at}]))};
}
/** An Administrator's press: who and when is written first, so nothing the Engine then does is nobody's.
 * @param {any} db @param {{company:string,act:import('./engine/figures.mjs').Press,zone?:string}} asked @returns {Promise<import('./engine/figures.mjs').Pressed>} */
export async function pressCompanyFigure(db,{company,act,zone}) {
 const {data:press,error}=await db.rpc('press_figure',{c:company,act:act.do});
 return error||typeof press!=='string'?{state:'unread'}:throughEngine(db,company,(main,profiles)=>main.figures.press({profiles,press,act,zone}));
}
