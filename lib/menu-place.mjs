// Where a menu opened from a button sits on the screen (#1777), as the approved reference places every Card popover
// (design-reference-card/app.js: openCwPop): under its button when it fits in the viewport, above it when it does not
// and there is room above, else on the side with more room, no taller than that room so it scrolls inside. It keeps
// `edge` pixels clear of the viewport's edges and starts at its button's start side (its end side in Arabic, or when
// `end` asks for it), held inside the viewport across.

/** @typedef {{top:number,bottom:number,left:number,right:number}} Box */
/** @typedef {{width:number,height:number}} Size */

const edge=8;
const gap=4;

/**
 * The menu's top and left in the viewport, and the height it may take.
 * @param {Box} button the button's box in the viewport
 * @param {Size} menu the menu's own size, at its tallest
 * @param {Size} view the viewport
 * @param {{atEnd?:boolean,rtl?:boolean}} [side] start at the button's end side (its right in English, its left in Arabic); read in Arabic
 * @returns {{top:number,left:number,height:number}}
 */
export function menuPlace(button,menu,view,{atEnd=false,rtl=false}={}) {
 const below=view.height-edge-(button.bottom+gap);
 const above=button.top-gap-edge;
 let top,height=menu.height;
 if(menu.height<=below) top=button.bottom+gap;
 else if(menu.height<=above) top=button.top-gap-menu.height;
 else if(below>=above) { height=Math.max(0,below); top=button.bottom+gap; }
 else { height=Math.max(0,above); top=button.top-gap-height; }
 const fromRight=atEnd!==rtl;
 let left=fromRight?button.right-menu.width:button.left;
 left=Math.max(edge,Math.min(left,view.width-menu.width-edge));
 return {top:Math.round(top),left:Math.round(left),height:Math.round(height)};
}
