// The colours a Plan board's label takes (#1372, spec #1365 story 40): ten hues, each subtle, plain and bold, thirty in
// all, in the order the colour picker shows them (a row per shade, a column per hue). Each is named by its hue and
// shade; its value and the ink written on it are DESIGN.md's Trello accents (#2351), written into label-colours.mjs by
// scripts/plan-board-tokens.mjs. In colour-blind mode each hue also carries its own pattern (public/styles/card.css,
// `.pattern-<hue>`), so no label is told apart by colour alone.
// This file reads only its own generated values, so the server checks a label's colour against it and the page draws it.
import { labelInks, labelValues } from './label-colours.mjs';

/** The hues, in the picker's order. */
const hues=Object.freeze(['green','yellow','orange','red','purple','blue','sky','lime','pink','black']);
/** The shades, from the lightest. */
const shades=Object.freeze(['subtle','','bold']);

/** One colour: its name (`green`, `green_subtle`, `green_bold`), hue, shade, value and the ink on it. @typedef {{name:string,hue:string,shade:string,value:string,ink:string}} Colour */
/** @type {readonly Colour[]} the thirty, a row per shade */
export const colours=Object.freeze(shades.flatMap(shade=>hues.map(hue=>Object.freeze({
 name:shade?`${hue}_${shade}`:hue, hue, shade, value:labelValues[hue][shade||'plain'],
 ink:shade==='bold'?labelInks.bold:labelInks[hue],
}))));
/** Whether a name is one of the thirty. @param {unknown} name */
export const isColour=name=>typeof name==='string'&&colours.some(colour=>colour.name===name);
/** The six labels a new board starts with, unnamed (spec #1365, as recorded). */
export const firstLabels=Object.freeze(['green','yellow','orange','red','purple','blue']);
