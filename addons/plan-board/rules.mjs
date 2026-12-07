import { isZone } from './dates.mjs';
import { Refused } from './refused.mjs';

// A board's automation rules (#1392, spec #1365 stories 29, 66, 78 and 81): what a rule's trigger and actions may be, as
// the store keeps them and the page offers them. This file reads only what is asked: the store checks that the lists,
// labels, people and Agents a rule names are its board's (store/automation.mjs).
//
// A trigger is one of:
// - `{kind:'card', event, list, by}`: a Plan card `added` to a list (made there or moved in), `created` in it, or `moved`
//   into it; `list` null for any list of the board; `by` `anyone`, or `me` for what the rule's maker did alone;
// - `{kind:'schedule', every, time, zone, days?, day?, nth?, weekday?, month?, date?, list}`: `once` on a date, every
//   `day`, every working `workday`, every `week` on its days (0 Sunday to 6 Saturday), every `month` on its day (or its
//   `last` or `lastWorking` day, or its `nth` weekday, 1 to 4 or `last`), or every `year` on its month and day, at a time
//   of day on its zone's clock, acting on each card of its list (a sort, on the list itself);
// - `{kind:'due', amount, unit, zone}`: a card's due date `amount` minutes, hours, days, working days, weeks or months
//   away (working days by its zone's week, dates.mjs `workdays`), once for each card and due date (a due date changed is
//   a new one).
// - `{kind:'button', on, icon, zone, list?}` (#1393): a button pressed on an open card (`on` `card`, acting on that card)
//   or in the board's head (`board`, acting on each card of its list, or sorting it, as a calendar rule does), drawn with
//   one of `buttonIcons`, its dates on the clock of the zone it was saved in.
// A scheduled rule or a board button whose actions only make reports names no list (`fitted`).
// An action is one of: move or copy the card to a list of its board or another (`at` top or bottom; a copy with its
// comments when `comments`), mark it complete or not, mark its due date complete or not, remove its labels, a label, its
// members, checklists or the checklist, file attachment or link of a `title`, stickers, cover, start or due date or both, join it or leave it (its maker), set its start or due date (`on`: `amount` `unit` later, 0 the run's
// moment; today, tomorrow or yesterday; the next weekday; next week or next month, or a day of them; a date; at a time), sort its list by a field up or down and then by another, add a label, add a member, post a comment, or mention an Agent with
// a message; or, on a schedule or a board button's press alone, make a report (#1393): a Plan card at the top of a list,
// the board's snapshot, its cards due soon (within `days`), a member's cards (`person`, or the maker's) or its overdue
// cards (../reports.mjs).

/** What a card trigger listens for. */
const cardEvents=Object.freeze(['added','created','moved']);
/** How often a calendar rule runs. */
const everies=Object.freeze(['once','day','workday','week','month','year']);
/** The units a due date's nearness, and a date a rule sets, are counted in; and the most of each. */
const units=Object.freeze({minutes:1440,hours:720,days:365,workdays:260,weeks:104,months:24});
/** What a date a rule sets may be (dates.mjs `dateOn`), or `later`: an amount of a unit after the run. */
const dateChoices=Object.freeze(['later','today','tomorrow','yesterday','weekday','nextWeek','nextMonth','date']);
/** What a rule may do, in the order the editor offers them. */
const actionKinds=Object.freeze(['move','copy','complete','dueComplete','remove','join','leave','dates','sort','label','member','comment','mention','report']);
/** Where a button is pressed: on an open card, or in the board's head. */
const buttonPlaces=Object.freeze(['card','board']);
/** The icons a button is drawn with (public/button-icons.mjs draws each). */
export const buttonIcons=Object.freeze(['bolt','check','flag','star','clock','calendar','person','tag','arrow','bell','chat','chart']);
/** The reports a rule makes (#1393): the board's snapshot, cards due soon, a member's cards, overdue cards. */
const reportKinds=Object.freeze(['snapshot','dueSoon','mine','overdue']);
/** What a rule may take off a card: `label` one label it names. */
const removables=Object.freeze(['labels','label','members','checklists','checklist','attachment','link','stickers','cover','start','due','dates']);
/** What a rule removes by its title: a checklist, a file attachment or a link. */
const titled=Object.freeze(['checklist','attachment','link']);
/** The fields a rule sorts a list by (store/lists.mjs `ruleOrder`), each up or down: `inList` the time a card has been in
 * its list, `label` its first label in the board's order, `field` one of the board's Custom Fields, `titleDate` a date
 * written in its name. */
const ruleSorts=Object.freeze(['due','start','name','created','votes','inList','label','field','titleDate']);
/** The most actions one rule takes, and the longest message it posts. */
const mostActions=10, longestMessage=4000;
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @param {unknown} value */
const isObject=value=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
/** An id a rule names, lower case, or a Refused. @param {unknown} value @param {string} reason */
const idIn=(value,reason)=>{ if(typeof value!=='string'||!uuidPattern.test(value)) throw new Refused(400,reason); return value.toLowerCase(); };
/** A whole number from `least` to `most`, or a Refused. @param {unknown} value @param {number} least @param {number} most @param {string} reason */
const wholeIn=(value,least,most,reason)=>{ if(!Number.isInteger(value)||/** @type {number} */(value)<least||/** @type {number} */(value)>most) throw new Refused(400,reason); return /** @type {number} */(value); };
/** One of `allowed`, or a Refused. @template {string} T @param {unknown} value @param {readonly T[]} allowed @param {string} reason @returns {T} */
const oneOf=(value,allowed,reason)=>{ if(typeof value!=='string'||!allowed.includes(/** @type {T} */(value))) throw new Refused(400,reason); return /** @type {T} */(value); };
/** A real date of the calendar, 'YYYY-MM-DD'. @param {unknown} value */
const isDate=value=>{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
 const [year,month,day]=value.split('-').map(Number);
 const read=new Date(Date.UTC(year,month-1,day));
 return read.getUTCFullYear()===year&&read.getUTCMonth()===month-1&&read.getUTCDate()===day;
};

/** @typedef {{kind:'card',event:string,list:string|null,by:string}|{kind:'schedule',every:string,time:string,zone:string,days?:number[],day?:number|string,nth?:number|string,weekday?:number,month?:number,date?:string,list:string|null}|{kind:'due',amount:number,unit:string,zone:string}|{kind:'button',on:string,icon:string,zone:string,list?:string|null}} Trigger */
/** @typedef {{do:string,what?:string,days?:number,board?:string,list?:string,at?:string,what?:string,title?:string,comments?:boolean,which?:string,on?:boolean|string,amount?:number,unit?:string,weekday?:number,day?:number,date?:string,time?:string,zone?:string,by?:string,order?:string,field?:string,then?:{by:string,order:string,field?:string},label?:string,person?:string,text?:string,agent?:string}} Action */

/** An amount of one of `units`, from `least`. @param {unknown} amount @param {unknown} unit @param {number} least @param {string} reason */
const amountOf=(amount,unit,least,reason)=>{
 const kept=oneOf(unit,/** @type {(keyof typeof units)[]} */(Object.keys(units)),reason);
 return {amount:wholeIn(amount,least,units[kept],reason),unit:kept};
};

/**
 * A rule's trigger as it is kept, from what was asked: only its own fields, each checked; a Refused (400 triggerInvalid)
 * otherwise. `listless`, when the rule's actions only make reports: a scheduled rule or a board button then names no list.
 * @param {unknown} value @param {{listless?:boolean}} [how] @returns {Trigger}
 */
export function triggerOf(value,{listless=false}={}) {
 if(!isObject(value)) throw new Refused(400,'triggerInvalid');
 const asked=/** @type {Record<string,unknown>} */(value);
 /** The list a scheduled rule or a board button acts on: none when it only reports. */
 const listAsked=()=>listless&&(asked.list===undefined||asked.list===null)?null:idIn(asked.list,'listInvalid');
 if(asked.kind==='button') {
  const on=oneOf(asked.on,buttonPlaces,'triggerInvalid');
  if(typeof asked.icon!=='string'||!buttonIcons.includes(asked.icon)) throw new Refused(400,'iconInvalid');
  if(!isZone(asked.zone)) throw new Refused(400,'zoneInvalid');
  return {kind:'button',on,icon:asked.icon,zone:/** @type {string} */(asked.zone),...on==='board'?{list:listAsked()}:{}};
 }
 if(asked.kind==='card') return {kind:'card',event:oneOf(asked.event,cardEvents,'triggerInvalid'),list:asked.list===null||asked.list===undefined?null:idIn(asked.list,'listInvalid'),
  by:oneOf(asked.by??'anyone',['anyone','me'],'triggerInvalid')};
 if(asked.kind==='due') {
  if(!isZone(asked.zone)) throw new Refused(400,'zoneInvalid');
  return {kind:'due',...amountOf(asked.amount,asked.unit,1,'triggerInvalid'),zone:/** @type {string} */(asked.zone)};
 }
 if(asked.kind!=='schedule') throw new Refused(400,'triggerInvalid');
 const every=oneOf(asked.every,everies,'triggerInvalid');
 if(typeof asked.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(asked.time)) throw new Refused(400,'timeInvalid');
 if(!isZone(asked.zone)) throw new Refused(400,'zoneInvalid');
 /** @type {Trigger} */
 const schedule={kind:'schedule',every,time:asked.time,zone:/** @type {string} */(asked.zone),list:listAsked()};
 if(every==='week') {
  if(!Array.isArray(asked.days)||!asked.days.length) throw new Refused(400,'daysInvalid');
  schedule.days=[...new Set(asked.days.map(day=>wholeIn(day,0,6,'daysInvalid')))].sort();
 }
 if(every==='month') {
  if(asked.nth!==undefined) { schedule.nth=asked.nth==='last'?'last':wholeIn(asked.nth,1,4,'dayInvalid'); schedule.weekday=wholeIn(asked.weekday,0,6,'dayInvalid'); }
  else schedule.day=asked.day==='last'||asked.day==='lastWorking'?asked.day:wholeIn(asked.day,1,31,'dayInvalid');
 }
 if(every==='year') { schedule.month=wholeIn(asked.month,1,12,'dayInvalid'); schedule.day=wholeIn(asked.day,1,31,'dayInvalid'); }
 if(every==='once') { if(!isDate(asked.date)) throw new Refused(400,'dateInvalid'); schedule.date=/** @type {string} */(asked.date); }
 return schedule;
}

/**
 * The date a rule's "set a date" sets, as kept: `later` by an amount of a unit, or one of `dateChoices` with only what it
 * needs (its weekday, its day of the month, its date) and its time if it names one; on its zone's clock either way.
 * @param {Record<string,unknown>} asked
 */
const dateOf=asked=>{
 if(!isZone(asked.zone)) throw new Refused(400,'zoneInvalid');
 const zone=/** @type {string} */(asked.zone), on=oneOf(asked.on??'later',dateChoices,'dateInvalid');
 if(on==='later') return {on,...amountOf(asked.amount,asked.unit,0,'amountInvalid'),zone};
 /** @type {Record<string,unknown>} */
 const kept={on,zone};
 if(on==='weekday'||(on==='nextWeek'&&asked.weekday!==undefined&&asked.weekday!==null)) kept.weekday=wholeIn(asked.weekday,0,6,'dateInvalid');
 if(on==='nextMonth'&&asked.day!==undefined&&asked.day!==null) kept.day=wholeIn(asked.day,1,31,'dateInvalid');
 if(on==='date') { if(!isDate(asked.date)) throw new Refused(400,'dateInvalid'); kept.date=asked.date; }
 if(asked.time!==undefined&&asked.time!==null) { if(typeof asked.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(asked.time)) throw new Refused(400,'timeInvalid'); kept.time=asked.time; }
 return kept;
};

/** One key of a rule's sort: its field, its direction, and the Custom Field it names. @param {Record<string,unknown>} asked */
const sortOf=asked=>{
 const by=oneOf(asked.by,ruleSorts,'sortInvalid');
 return {by,order:oneOf(asked.order??'asc',['asc','desc'],'sortInvalid'),...by==='field'?{field:idIn(asked.field,'fieldInvalid')}:{}};
};

/** A message a rule posts: trimmed, 1 to 4000 characters. @param {unknown} value */
const messageOf=value=>{
 if(typeof value!=='string'||!value.trim()) throw new Refused(400,'messageMissing');
 const text=value.replace(/\r\n?/g,'\n').trim();
 if([...text].length>longestMessage) throw new Refused(400,'messageTooLong');
 return text;
};

/**
 * A rule's actions as they are kept, from what was asked: 1 to 10, each only its own fields, checked; a Refused (400
 * actionInvalid, or what is wrong with one) otherwise. @param {unknown} value @returns {Action[]}
 */
export function actionsOf(value) {
 if(!Array.isArray(value)||!value.length||value.length>mostActions) throw new Refused(400,'actionsInvalid');
 return value.map(one=>{
  if(!isObject(one)) throw new Refused(400,'actionInvalid');
  const asked=/** @type {Record<string,unknown>} */(one);
  const kind=oneOf(asked.do,actionKinds,'actionInvalid');
  switch(kind) {
   case 'move': case 'copy': return {do:kind,...asked.board===undefined||asked.board===null?{}:{board:idIn(asked.board,'boardInvalid')},
    list:idIn(asked.list,'listInvalid'),at:oneOf(asked.at,['top','bottom'],'actionInvalid'),...kind==='copy'&&asked.comments===true?{comments:true}:{}};
   case 'complete': case 'dueComplete': if(typeof asked.on!=='boolean') throw new Refused(400,'actionInvalid'); return {do:kind,on:asked.on};
   case 'remove': {
    const what=oneOf(asked.what,removables,'actionInvalid');
    if(titled.includes(what)) {
     // Kept as each is named: a checklist's name keeps its inner spaces (store/rows.mjs nameOf), an attachment's has them
     // collapsed (store/attachments.mjs), so an exact match finds what the person sees.
     const title=typeof asked.title!=='string'?'':what==='checklist'?asked.title.replace(/\s*[\r\n]+\s*/g,' ').trim():asked.title.replace(/\s+/g,' ').trim();
     if(!title||[...title].length>(what==='checklist'?512:256)) throw new Refused(400,'titleInvalid');
     return {do:kind,what,title};
    }
    return what==='label'?{do:kind,what,label:idIn(asked.label,'labelInvalid')}:{do:kind,what};
   }
   case 'dates': return {do:kind,which:oneOf(asked.which,['start','due'],'actionInvalid'),...dateOf(asked)};
   case 'sort': {
    const first=sortOf(asked);
    if(asked.then===undefined||asked.then===null) return {do:kind,...first};
    if(!isObject(asked.then)) throw new Refused(400,'sortInvalid');
    return {do:kind,...first,then:sortOf(/** @type {Record<string,unknown>} */(asked.then))};
   }
   case 'label': return {do:kind,label:idIn(asked.label,'labelInvalid')};
   case 'member': return {do:kind,person:idIn(asked.person,'personInvalid')};
   case 'comment': return {do:kind,text:messageOf(asked.text)};
   case 'mention': return {do:kind,agent:idIn(asked.agent,'agentInvalid'),text:messageOf(asked.text)};
   case 'report': {
    const what=oneOf(asked.what,reportKinds,'actionInvalid'), list=idIn(asked.list,'listInvalid');
    if(what==='dueSoon') return {do:kind,what,list,days:asked.days===undefined||asked.days===null?7:wholeIn(asked.days,1,30,'daysInvalid')};
    if(what==='mine') return {do:kind,what,list,...asked.person===undefined||asked.person===null?{}:{person:idIn(asked.person,'personInvalid')}};
    return {do:kind,what,list};
   }
   default: return {do:kind};
  }
 });
}

/** A rule's name: trimmed, its lines joined, 1 to 100 characters. @param {unknown} value */
export function ruleName(value) {
 if(typeof value!=='string') throw new Refused(400,'nameMissing');
 const name=value.replace(/\s+/g,' ').trim();
 if(!name) throw new Refused(400,'nameMissing');
 if([...name].length>100) throw new Refused(400,'nameTooLong');
 return name;
}

/** The list a rule's trigger names, if any: a list's menu finds its own rules by it. @param {Trigger} trigger */
export const listOfTrigger=trigger=>trigger.kind==='due'?null:trigger.list??null;

/**
 * A trigger and its actions as one rule (#1393): a report is made on a schedule or a board button's press, never once for
 * each card (400 reportNotHere); a scheduled rule or board button that names no list only reports (400 listInvalid).
 * @param {Trigger} trigger @param {Action[]} actions @returns {{trigger:Trigger,actions:Action[]}}
 */
export function fitted(trigger,actions) {
 const listed=trigger.kind==='schedule'||(trigger.kind==='button'&&trigger.on==='board');
 if(!listed&&actions.some(action=>action.do==='report')) throw new Refused(400,'reportNotHere');
 if(listed&&!listOfTrigger(trigger)&&actions.some(action=>action.do!=='report')) throw new Refused(400,'listInvalid');
 return {trigger,actions};
}
/** Whether a rule's actions only make reports: its trigger then names no list. @param {Action[]} actions */
export const onlyReports=actions=>actions.every(action=>action.do==='report');

/** The boards a rule's actions name besides its own: the maker must change cards on each. @param {Action[]} actions @param {string} own */
export const otherBoards=(actions,own)=>[...new Set(actions.flatMap(action=>action.board&&action.board!==own?[action.board]:[]))];

/**
 * Whether an activity entry of the rule's board is one its card trigger listens for (#1392): a card made in the list
 * (`created`, a copy among them), moved into it from another list or board (`moved`), or either (`added`); by anyone,
 * or by the rule's maker alone. A move within a list, and the entry a move writes on the board a card left, are not; a
 * rule's own change sets no rule going.
 * @param {Trigger} trigger @param {{kind:string,list:string|null,card:string|null,person?:string|null,before:any,after:any,rule?:unknown}} entry @param {string} maker
 */
export function heard(trigger,entry,maker) {
 if(trigger.kind!=='card'||!entry.card||entry.rule) return false;
 if(trigger.by==='me'&&entry.person!==maker) return false;
 if(trigger.list&&entry.list!==trigger.list) return false;
 const created=entry.kind==='card.created';
 const moved=entry.kind==='card.moved'&&entry.after?.list===entry.list&&entry.before?.list!==entry.after?.list;
 return trigger.event==='created'?created:trigger.event==='moved'?moved:created||moved;
}
