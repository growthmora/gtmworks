// The Timeline view's reckoning (#1388, spec #1365 story 71): the stretch of days a scale shows, each Plan card's bar
// from its start to its due date, the cards grouped by list, member or label with how many of each group are not
// scheduled, and a card's dates moved by whole days. Days are counted as whole numbers, the day of a date on the
// person's own calendar (`dayOf`), so a bar starts and ends on the days the person sees. This module reads nothing of
// a page: the page (page/timeline.js) draws what it reckons, and tests/plan-board-views.test.mjs proves it.

/** The scales a Timeline is read at, and how many of its units a window shows. */
export const scales=Object.freeze({day:14,week:6,month:6,quarter:4,year:3});
/** @typedef {keyof typeof scales} Scale */
/** @typedef {{from:number,to:number}} Span a stretch of days, `to` the first day after it */

const dateOfDay=(/** @type {number} */ day)=>new Date(day*86400000);
const dayOfUtc=(/** @type {number} */ year,/** @type {number} */ month,/** @type {number} */ date)=>Math.round(Date.UTC(year,month,date)/86400000);
/** The day of an instant on the calendar of the person's browser. @param {string|number|Date} at */
export const dayOf=at=>{ const date=new Date(at); return dayOfUtc(date.getFullYear(),date.getMonth(),date.getDate()); };

/** The first day of the unit of a scale that holds a day. @param {Scale} scale @param {number} day @param {number} weekStart 0 Sunday … 6 Saturday */
function unitStart(scale,day,weekStart) {
 const date=dateOfDay(day), year=date.getUTCFullYear(), month=date.getUTCMonth();
 if(scale==='day') return day;
 if(scale==='week') return day-((date.getUTCDay()-weekStart+7)%7);
 if(scale==='month') return dayOfUtc(year,month,1);
 if(scale==='quarter') return dayOfUtc(year,month-month%3,1);
 return dayOfUtc(year,0,1);
}
/** The first day of the unit `by` units after the one starting on `day`. @param {Scale} scale @param {number} day @param {number} by */
function unitAfter(scale,day,by) {
 if(scale==='day') return day+by;
 if(scale==='week') return day+7*by;
 const date=dateOfDay(day);
 const months=scale==='month'?by:scale==='quarter'?3*by:12*by;
 return dayOfUtc(date.getUTCFullYear(),date.getUTCMonth()+months,1);
}

/**
 * What a scale shows around a day: from the unit before the one holding it, `scales[scale]` units, each a column.
 * @param {Scale} scale @param {number} anchor a day @param {number} weekStart the first day of a week, 0 Sunday … 6 Saturday
 * @returns {Span&{columns:Span[]}}
 */
export function windowOf(scale,anchor,weekStart) {
 const from=unitAfter(scale,unitStart(scale,anchor,weekStart),-1);
 const columns=Array.from({length:scales[scale]},(_,index)=>({from:unitAfter(scale,from,index),to:unitAfter(scale,from,index+1)}));
 return {from,to:columns[columns.length-1].to,columns};
}

/** How a Timeline groups a board's cards. */
export const groupings=Object.freeze(/** @type {const} */(['list','member','label','none']));
/** @typedef {typeof groupings[number]} Grouping */
/** @typedef {{id:string,name:string,start:string|null,due:string|null,members:string[],labels:string[],mirrorOf?:string|null}} Card */
/** @typedef {{card:Card,list:{id:string,name:string},from:number,to:number,before:boolean,after:boolean}} Bar a card's bar: its days, and whether it goes on before or after the window */
/** @typedef {{key:string|null,name:string|null,list:string|null,lanes:Bar[][],unscheduled:Card[]}} Group */

/** A card the views show: a card of the board's own, not a separator (three hyphens, card-role.mjs) nor a mirror of another. @param {Card} card */
export const shown=card=>!card.mirrorOf&&!/^-{3,}$/.test(card.name.trim());
/** A card's days: from its start's to its due's, or the one day of the date it has; null when it has none. @param {Card} card @returns {Span|null} */
function spanOf(card) {
 if(!card.start&&!card.due) return null;
 const from=dayOf(/** @type {string} */(card.start??card.due)), to=dayOf(/** @type {string} */(card.due??card.start));
 return {from:Math.min(from,to),to:Math.max(from,to)+1};
}

/**
 * A board's cards in their groups, as a Timeline shows them over a window: each group's bars in lanes, a bar after
 * another in a lane only once that one has ended, and the group's cards with no date (not scheduled). Grouped by list,
 * each open list in its order; by member, each of the board's members, then anyone else on a card, then No member; by
 * label, each of the board's labels, then No label; or all in one. A card on two members or labels is in both groups.
 * @param {{lists:Array<{id:string,name:string,cards:Card[]}>,members?:string[],labels?:Array<{id:string,name:string}>}} board
 * A bar shorter than `room` days keeps that much room in its lane, for its name written after it.
 * @param {Grouping} grouping @param {Span} window @param {number} [room]
 * @returns {Group[]}
 */
export function groupsOf(board,grouping,window,room=0) {
 const cards=board.lists.flatMap(list=>list.cards.filter(shown).map(card=>({card,list})));
 /** @type {Array<{key:string|null,name:string|null,list:string|null,cards:typeof cards}>} */
 let groups;
 if(grouping==='list') groups=board.lists.map(list=>({key:list.id,name:list.name,list:list.id,cards:cards.filter(one=>one.list===list)}));
 else if(grouping==='member') {
  const people=[...new Set([...(board.members??[]),...cards.flatMap(one=>one.card.members)])];
  groups=[...people.map(person=>({key:person,name:null,list:null,cards:cards.filter(one=>one.card.members.includes(person))})),
   {key:null,name:null,list:null,cards:cards.filter(one=>!one.card.members.length)}];
 } else if(grouping==='label') {
  groups=[...(board.labels??[]).map(label=>({key:label.id,name:label.name,list:null,cards:cards.filter(one=>one.card.labels.includes(label.id))})),
   {key:null,name:null,list:null,cards:cards.filter(one=>!one.card.labels.some(label=>(board.labels??[]).some(known=>known.id===label)))}];
 } else groups=[{key:null,name:null,list:null,cards}];
 return groups.map(group=>{
  /** @type {Bar[]} */
  const bars=[];
  for(const {card,list} of group.cards) {
   const span=spanOf(card);
   if(span&&span.to>window.from&&span.from<window.to) bars.push({card,list:{id:list.id,name:list.name},...span,before:span.from<window.from,after:span.to>window.to});
  }
  bars.sort((one,other)=>one.from-other.from||one.to-other.to);
  /** @type {Bar[][]} */
  const lanes=[];
  const ends=(/** @type {Bar} */ bar)=>Math.max(bar.to,bar.from+room);
  for(const bar of bars) { const lane=lanes.find(one=>ends(one[one.length-1])<=bar.from); if(lane) lane.push(bar); else lanes.push([bar]); }
  return {key:group.key,name:group.name,list:group.list,lanes,unscheduled:group.cards.filter(one=>!spanOf(one.card)).map(one=>one.card)};
 });
}

/** An instant moved by whole days on the person's calendar, at the same time of day. @param {string} at @param {number} days */
const movedBy=(at,days)=>{ const date=new Date(at); date.setDate(date.getDate()+days); return date.toISOString(); };
/** The start of a day, or its noon, `days` after an instant's. @param {string} at @param {number} days @param {number} hour */
const dayAt=(at,days,hour)=>{ const date=new Date(at); date.setHours(hour,0,0,0); date.setDate(date.getDate()+days); return date.toISOString(); };

/**
 * A card's dates once its bar is dragged by whole days: the bar itself moves both (or the one it has); its start or its
 * end moves that date alone, never past the other, at its time of day. Dragging the end a card has no date for gives it
 * that date: a start at the start of its day, a due date at noon. Moved by none, the dates are as they were.
 * @param {{start:string|null,due:string|null}} dates @param {'bar'|'start'|'due'} part @param {number} days
 * @returns {{start:string|null,due:string|null}}
 */
export function movedDates({start,due},part,days) {
 if(!days) return {start,due};
 if(part==='bar') {
  const moved={start:start&&movedBy(start,days),due:due&&movedBy(due,days)};
  // A day with a change of clocks can push a start past its due date (a time that day lacks is the hour after): the
  // start is then the due's moment, never after it.
  return moved.start&&moved.due&&Date.parse(moved.start)>Date.parse(moved.due)?{start:moved.due,due:moved.due}:moved;
 }
 if(part==='start') {
  if(!start) return due?{start:dayAt(due,Math.min(days,0),0),due}:{start,due};
  const moved=movedBy(start,days);
  return {start:due&&Date.parse(moved)>Date.parse(due)?onDayOf(due,start,'before'):moved,due};
 }
 if(!due) {
  if(!start) return {start,due};
  const given=dayAt(start,Math.max(days,0),12);
  return {start,due:Date.parse(given)<Date.parse(start)?new Date(start).toISOString():given};
 }
 const moved=movedBy(due,days);
 return {start,due:start&&Date.parse(moved)<Date.parse(start)?onDayOf(start,due,'after'):moved};
}
/**
 * One end dragged past the other: on the other's day at its own time of day, as long as that keeps it on its side of the
 * other (`before` or `after` it); else at the other's very time. @param {string} other @param {string} end @param {'before'|'after'} side
 */
function onDayOf(other,end,side) {
 const on=new Date(other), time=new Date(end);
 on.setHours(time.getHours(),time.getMinutes(),time.getSeconds(),time.getMilliseconds());
 const past=side==='before'?on.getTime()>Date.parse(other):on.getTime()<Date.parse(other);
 return past?new Date(other).toISOString():on.toISOString();
}

/** How many units Previous and Next move a scale's window by. */
/** The day a window is anchored on once Previous (-1) or Next (1) is pressed: a unit of its scale, as the buttons say. @param {Scale} scale @param {number} anchor @param {-1|1} by */
export function stepped(scale,anchor,by) {
 if(scale==='day'||scale==='week') return unitAfter('day',anchor,by*(scale==='week'?7:1));
 const date=dateOfDay(anchor);
 const months=by*(scale==='month'?1:scale==='quarter'?3:12);
 const moved=dayOfUtc(date.getUTCFullYear(),date.getUTCMonth()+months,1);
 const last=dateOfDay(dayOfUtc(date.getUTCFullYear(),date.getUTCMonth()+months+1,0)).getUTCDate();
 return moved+Math.min(date.getUTCDate(),last)-1;
}
