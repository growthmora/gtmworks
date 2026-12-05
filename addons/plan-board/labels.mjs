// The colours a Plan board's label takes (#1372, spec #1365 story 40): ten hues, each subtle, plain and bold, thirty in
// all, in the order the colour picker shows them (a row per shade, a column per hue). Each is named by its hue and
// shade; its value and the ink written on it are the Add-on's own, taken from no other product. In colour-blind mode
// each hue also carries its own pattern (public/app.css, `.pattern-<hue>`), so no label is told apart by colour alone.
// This file imports nothing: the server checks a label's colour against it and the page is given it to draw with.

/** The hues, in the picker's order. */
export const hues=Object.freeze(['green','yellow','orange','red','purple','blue','sky','lime','pink','black']);
/** The shades, from the lightest. */
export const shades=Object.freeze(['subtle','','bold']);

/** @type {Record<string,[string,string,string]>} each hue's subtle, plain and bold value */
const values={
 green:['#bbf7d0','#22c55e','#15803d'],
 yellow:['#fef08a','#eab308','#a16207'],
 orange:['#fed7aa','#f97316','#c2410c'],
 red:['#fecaca','#ef4444','#b91c1c'],
 purple:['#e9d5ff','#a855f7','#7e22ce'],
 blue:['#bfdbfe','#3b82f6','#1d4ed8'],
 sky:['#bae6fd','#0ea5e9','#0369a1'],
 lime:['#d9f99d','#84cc16','#4d7c0f'],
 pink:['#fbcfe8','#ec4899','#be185d'],
 black:['#e5e7eb','#6b7280','#374151'],
};
// A plain shade light enough for dark ink.
const lightPlain=new Set(['yellow','lime','sky','green','orange']);

/** One colour: its name (`green`, `green_subtle`, `green_bold`), hue, shade, value and the ink on it. @typedef {{name:string,hue:string,shade:string,value:string,ink:string}} Colour */
/** @type {readonly Colour[]} the thirty, a row per shade */
export const colours=Object.freeze(shades.flatMap((shade,index)=>hues.map(hue=>Object.freeze({
 name:shade?`${hue}_${shade}`:hue, hue, shade, value:values[hue][index],
 ink:shade==='subtle'||(shade===''&&lightPlain.has(hue))?'#1f2937':'#ffffff',
}))));
/** Whether a name is one of the thirty. @param {unknown} name */
export const isColour=name=>typeof name==='string'&&colours.some(colour=>colour.name===name);
/** The six labels a new board starts with, unnamed (spec #1365, as recorded). */
export const firstLabels=Object.freeze(['green','yellow','orange','red','purple','blue']);
