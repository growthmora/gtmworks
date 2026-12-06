// Where the floating box of a private Conversation sits (#1507, A20; Omar's approved design, #1472:
// design-reference-conversation/9-projects-floating-box.html). A place is the box's inline-start and top offsets inside
// the Conversation (the chat), so it reads the same in Arabic and English. A place a person chose is kept for that
// person in their browser only (ADR 0033: a reading preference, never a row), and held inside the Conversation. No
// place kept is the dock.

/** @typedef {{x:number,y:number}} BoxPlace */
/** @typedef {{width:number,height:number}} Size */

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

/** The floating box's width in a Conversation of this size: 480 pixels, or the Conversation less 16. @param {Size} chat */
export const floatWidth=chat=>Math.min(480,chat.width-16);

/**
 * The place held inside the Conversation, `edge` pixels clear of it: a box that does not fit sits at the start edge.
 * @param {BoxPlace} place @param {Size} chat @param {Size} box @returns {BoxPlace}
 */
export function placeWithin(place,chat,box) {
 const hold=(value,size,room)=>Math.round(Math.max(edge,Math.min(value,room-size-edge)));
 return {x:hold(place.x,box.width,chat.width),y:hold(place.y,box.height,chat.height)};
}

/** Where "Float the box" pressed puts it: at the Conversation's end side, above its foot. @param {Size} chat @returns {BoxPlace} */
export const liftedPlace=chat=>({x:chat.width-floatWidth(chat)-32,y:chat.height-200});

/**
 * The place an arrow key moves it to (16 pixels, 64 with Shift), or null for any other key. In a right-to-left page the
 * place counts from the right, so Left moves it further from its start.
 * @param {BoxPlace} place @param {string} key @param {boolean} far @param {boolean} [rtl] @returns {BoxPlace|null}
 */
export function nudged(place,key,far,rtl=false) {
 const step=far?64:16, flip=rtl?-1:1;
 const by={ArrowLeft:[-step*flip,0],ArrowRight:[step*flip,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[key];
 return by?{x:place.x+by[0],y:place.y+by[1]}:null;
}

/** Whether a pointer dragging the box is near enough the dashed dock to drop it there. @param {{x:number,y:number}} pointer @param {{left:number,top:number,right:number,bottom:number}} dock */
export const nearDock=(pointer,dock)=>pointer.y>dock.top-48&&pointer.y<dock.bottom+24&&pointer.x>dock.left-48&&pointer.x<dock.right+48;

/**
 * The room in the Conversation above and below the floating box at this place, less a margin, and the larger of the two:
 * its menus open to that side and are no taller than it.
 * @param {BoxPlace} place @param {Size} chat @param {number} height @returns {{above:number,below:number,room:number}}
 */
export function menuRoom(place,chat,height) {
 const above=Math.max(0,place.y-edge-6), below=Math.max(0,chat.height-place.y-height-edge-6);
 return {above,below,room:Math.max(above,below)};
}
