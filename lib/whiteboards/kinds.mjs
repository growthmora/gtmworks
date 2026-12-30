import { arrow } from './kinds/arrow.mjs';
import { frame } from './kinds/frame.mjs';
import { image } from './kinds/image.mjs';
import { note } from './kinds/note.mjs';
import { shape } from './kinds/shape.mjs';
import { text } from './kinds/text.mjs';
import { topic } from './kinds/topic.mjs';

// Every kind of thing a whiteboard holds (#5050, ADR 0091), each a file of its own in `kinds/`. A new kind is that file, its
// line here in the group it belongs to, and its drawing in `app/c/[slug]/work/whiteboards/canvas/kinds.ts`: the database takes any
// kind, and a page that does not know one leaves it out and keeps it.
/** What one kind says: its name, whether it is a node of the mind map (it hangs under another and the map arranges it), and
 * its data with every field a person may write made safe; a field it answers with null is not kept. `box` is how large a
 * thing placed anywhere is when it is put down, and `first` what it holds then.
 * @typedef {{kind:string,tree:boolean,box?:{w:number,h:number},first?:Record<string,string>,clean:(data:Record<string,any>)=>Record<string,string|number|boolean|null>}} Kind */
/** @type {Kind[]} */
export const kinds = [
 // Nodes of the mind map.
 topic,

 // Things placed anywhere.
 note,
 shape,
 text,
 frame,
 image,

 // What joins two things.
 arrow,

];
const byName = new Map(kinds.map(kind => [kind.kind, kind]));
/** @param {string} name */
export const kindOf = name => byName.get(name) ?? null;
/** What a thing holds as it is put down: its first colour, and a shape. @param {string} name @returns {Record<string,string>} */
export const firstLook = name => byName.get(name)?.first ?? {};
/** Whether the map arranges a thing. @param {{kind:string}} thing */
export const inTree = thing => byName.get(thing.kind)?.tree === true;
/** Whether a thing is placed anywhere, by hand. @param {{kind:string}} thing */
export const isLoose = thing => Boolean(byName.get(thing.kind)?.box);
