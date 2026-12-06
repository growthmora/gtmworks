// Where the floating box of a private Conversation sits (#1507, A20, as Hermes Desktop lets its composer leave its dock):
// a place a person chose is kept for that person in their browser only (ADR 0033: it is a reading preference, never a
// row), and held inside the window it is drawn in. No place kept is the dock.

/** @typedef {{x:number,y:number}} BoxPlace */

const edge=8;

/** The browser's key for one person's place: another account signed in on the same browser keeps its own. @param {string} person */
export const boxPlaceKey=person=>`gw-box-place:${person}`;

/** A kept place, or null (the dock) for none or one that is not a place. @param {string|null} raw @returns {BoxPlace|null} */
export function keptPlace(raw) {
 if(!raw) return null;
 try {
  const read=JSON.parse(raw);
  return read&&typeof read==='object'&&!Array.isArray(read)&&Number.isFinite(read.x)&&Number.isFinite(read.y)?{x:read.x,y:read.y}:null;
 } catch { return null; }
}

/**
 * The place held inside the window, `edge` pixels clear of it: a box that does not fit sits at the start edge.
 * @param {BoxPlace} place @param {{width:number,height:number}} view @param {{width:number,height:number}} box @returns {BoxPlace}
 */
export function placeWithin(place,view,box) {
 const hold=(value,size,room)=>Math.round(Math.max(edge,Math.min(value,room-size-edge)));
 return {x:hold(place.x,box.width,view.width),y:hold(place.y,box.height,view.height)};
}

/** The place an arrow key moves it to (16 pixels, 64 with Shift), or null for any other key. @param {BoxPlace} place @param {string} key @param {boolean} far @returns {BoxPlace|null} */
export function nudged(place,key,far) {
 const step=far?64:16;
 const by={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[key];
 return by?{x:place.x+by[0],y:place.y+by[1]}:null;
}
