import { Refused } from '../refused.mjs';

// The split screen (#1394, spec #1365 story 85): the Drawer, the Planner and a board (or the Company's boards) side by
// side, each panel opened and closed, the Drawer and the Planner each as wide as the person dragged it. The layout a person
// last left is theirs alone, kept with their other choices (plan_board.person_settings.layout) and drawn as the page
// opens, on any device they sign in from.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */

/** The split screen's panels, in the order they stand: the Drawer, the Planner, and the board or the boards. */
const panels=Object.freeze(/** @type {const} */(['drawer','planner','board']));
/** How wide the Drawer and the Planner may be dragged, in CSS pixels. */
const widths=Object.freeze({narrowest:240,widest:960});
/** @typedef {{open:Array<typeof panels[number]>,widths:{drawer:number,planner:number}}} Layout */

/**
 * A layout as a page sends it: the panels open, at least one, each once, and the Drawer's and the Planner's widths, each a
 * whole number of pixels within `widths`. @param {unknown} value @returns {Layout}
 */
export function layoutOf(value) {
 const asked=/** @type {any} */(value);
 if(!asked||typeof asked!=='object'||Array.isArray(asked)||Object.keys(asked).some(key=>key!=='open'&&key!=='widths')) throw new Refused(400,'layoutInvalid');
 const {open,widths:wide}=asked;
 if(!Array.isArray(open)||!open.length||open.some(one=>!panels.includes(one))||new Set(open).size!==open.length) throw new Refused(400,'layoutInvalid');
 if(!wide||typeof wide!=='object'||Array.isArray(wide)||Object.keys(wide).length!==2) throw new Refused(400,'layoutInvalid');
 for(const panel of ['drawer','planner']) {
  const width=wide[panel];
  if(!Number.isInteger(width)||width<widths.narrowest||width>widths.widest) throw new Refused(400,'layoutInvalid');
 }
 return {open:panels.filter(one=>open.includes(one)),widths:{drawer:wide.drawer,planner:wide.planner}};
}

/** @param {StoreFrame} frame */
export const splitStore=({inCompany})=>({
  /** The layout of the split screen the person left, for them alone. @param {Asker} by @param {Record<string,unknown>} body */
  changeLayout:(by,body)=>inCompany(by,async db=>{
   if(!by.person) throw new Refused(404,'notFound');
   const layout=layoutOf(body);
   await db.query(`insert into plan_board.person_settings(company_id,person_id,layout,layout_at) values ($1,$2,$3::jsonb,now())
    on conflict (company_id,person_id) do update set layout=excluded.layout,layout_at=now(),set_at=now()`,[by.company,by.person,JSON.stringify(layout)]);
   return layout;
  }),
});
