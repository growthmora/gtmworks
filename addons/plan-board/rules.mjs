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
// - `{kind:'button', on, icon, zone, list?, lists?}` (#1393): a button pressed on an open card (`on` `card`, acting on that card, shown only on the cards of its `lists` when it names any, #5657)
//   or in the board's head (`board`, acting on each card of its list, or sorting it, as a calendar rule does), drawn with
//   one of `buttonIcons`, its dates on the clock of the zone it was saved in.
// - `{kind:'list', event, by}` (#2594): a list of the board `created`, `renamed` or `archived`, by anyone or by the rule's
//   maker; its actions only create cards (`triggerWithActions`).
// A card trigger also hears what happens to a card (#2594): marked `completed` or `incompleted`, a label added or removed
// (`labelAdded`, `labelRemoved`, of the one label it names or any), a member `memberJoined` or `memberLeft` (a named
// person or any), an attachment added, a comment posted, a checklist added, a checklist item added, checked or unchecked,
// a Custom Field set or cleared (`fieldSet`, `fieldCleared`, of the one it names or any), its content submitted to the
// board's reviewer (#5841, `contentSubmitted`), or the answer the reviewer gave it (#5657): `contentAccepted`, `contentChanges` asked for, `contentRejected`. A card button may close its
// card when its actions are done (`close`).
// A scheduled rule or a board button whose actions only make reports names no list (`triggerWithActions`).
// An action is one of: move or copy the card to a list of its board or another (`at` top or bottom; a copy with its
// comments when `comments`), mark it complete or not, mark its due date complete or not, remove its labels, a label, its
// members, checklists or the checklist, file attachment or link of a `title`, stickers, cover, start or due date or both, join it or leave it (its maker), set its start or due date (`on`: `amount` `unit` later, 0 the run's
// moment; today, tomorrow or yesterday; the next weekday; next week or next month, or a day of them; a date; at a time), sort its list by a field up or down and then by another, add a label, add a member, post a comment, or mention an Agent with
// a message; or, on a schedule or a board button's press alone, make a report (#1393): a Plan card at the top of a list,
// the board's snapshot, its cards due within the next 7 days, the cards its maker was added to, or its overdue cards, as
// the reading records them, with no other option (../reports.mjs); or (#2594) create a card (`name`, in a list it names or
// the card's own, at the `top` or `bottom`), add a checklist (`title`), set a Custom Field (`field`, its `value`) or clear
// it, or act on a checklist item named `item` (and the `checklist` named, if it names one): check it, uncheck it, remove
// it, add it (to a checklist it names), assign it to a `person`, or set its due date; or (#5841) `submitContent`, the card's
// present content sent to its board's reviewer, `checkedBy` whom it names or, naming nobody, whoever set the rule going.

/** The activity entry a card trigger's event is, by the kinds it is written as and what else the entry says (#2594). */
const isCreated=entry=>entry.kind==='card.created';
const isMoved=entry=>entry.kind==='card.moved'&&entry.after?.list===entry.list&&entry.before?.list!==entry.after?.list;
/**
 * What a card trigger listens for: each event, the kinds of activity entry it is, whether the entry is that event, and
 * (`only`) the one thing the trigger may name to hear one label, person or Custom Field alone, read from the entry.
 * @type {Readonly<Record<string,{kinds:string[],says:(entry:Entry)=>boolean,only?:'label'|'person'|'field',of?:(entry:Entry)=>unknown}>>}
 */
const cardListens=Object.freeze({
 added:{kinds:['card.created','card.moved'],says:entry=>isCreated(entry)||isMoved(entry)},
 created:{kinds:['card.created'],says:isCreated},
 moved:{kinds:['card.moved'],says:isMoved},
 completed:{kinds:['card.completed'],says:entry=>entry.after?.complete===true},
 incompleted:{kinds:['card.completed'],says:entry=>entry.after?.complete===false},
 labelAdded:{kinds:['card.label_added'],says:()=>true,only:'label',of:entry=>entry.after?.label},
 labelRemoved:{kinds:['card.label_removed'],says:()=>true,only:'label',of:entry=>entry.before?.label},
 memberJoined:{kinds:['card.member_added'],says:()=>true,only:'person',of:entry=>entry.after?.person},
 memberLeft:{kinds:['card.member_removed'],says:()=>true,only:'person',of:entry=>entry.before?.person},
 attachmentAdded:{kinds:['card.attachment_added'],says:()=>true},
 commentPosted:{kinds:['comment.added'],says:()=>true},
 checklistAdded:{kinds:['checklist.added'],says:()=>true},
 itemAdded:{kinds:['item.added'],says:()=>true},
 itemChecked:{kinds:['item.checked'],says:()=>true},
 itemUnchecked:{kinds:['item.unchecked'],says:()=>true},
 fieldSet:{kinds:['card.field_set','card.field_changed'],says:()=>true,only:'field',of:entry=>entry.after?.field},
 fieldCleared:{kinds:['card.field_cleared'],says:()=>true,only:'field',of:entry=>entry.after?.field??entry.before?.field},
 contentSubmitted:{kinds:['card.content_submitted'],says:()=>true},
 contentAccepted:{kinds:['card.content_answered'],says:entry=>entry.after?.answer==='accepted'},
 contentChanges:{kinds:['card.content_answered'],says:entry=>entry.after?.answer==='changes'},
 contentRejected:{kinds:['card.content_answered'],says:entry=>entry.after?.answer==='rejected'},
});
/** What a card trigger listens for, in the order the editor offers them. */
const cardEvents=Object.freeze(Object.keys(cardListens));
/** The events of a card trigger about a Custom Field: offered, and kept, only while the board has Custom Fields on. */
export const fieldEvents=Object.freeze(['fieldSet','fieldCleared']);
/** What a list trigger listens for: a list of the board made, renamed or archived (#2594). */
const listEvents=Object.freeze(['created','renamed','archived']);
/** How often a calendar rule runs. */
const everies=Object.freeze(['once','day','workday','week','month','year']);
/** The units a due date's nearness, and a date a rule sets, are counted in; and the most of each. */
const units=Object.freeze({minutes:1440,hours:720,days:365,workdays:260,weeks:104,months:24});
/** What a date a rule sets may be (dates.mjs `dateOn`), or `later`: an amount of a unit after the run. */
const dateChoices=Object.freeze(['later','today','tomorrow','yesterday','weekday','nextWeek','nextMonth','date']);
/** What a rule may do, in the order the editor offers them. */
const actionKinds=Object.freeze(['move','copy','complete','dueComplete','remove','join','leave','dates','sort','label','member','comment','mention','report',
 'createCard','addChecklist','setField','clearField','item','submitContent']);
/** What a rule does to a checklist item, by its name (#2594). */
const itemOps=Object.freeze(['check','uncheck','add','remove','assign','due']);
/** The actions that set or clear a Custom Field: offered, and kept, only while the board has Custom Fields on. */
export const fieldActions=Object.freeze(['setField','clearField']);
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
/** The longest "checked by" a rule's submission names, as a person's own (store/content.mjs). */
const longestChecked=200;
/** The longest name of a card, of a checklist, and of a checklist item a rule makes or looks for. */
const longestCard=512, longestChecklist=512, longestItem=512;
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

/** @typedef {{kind:string,list:string|null,card:string|null,person?:string|null,before:any,after:any,rule?:unknown}} Entry */
/** @typedef {{kind:'card',event:string,list:string|null,by:string,label?:string|null,person?:string|null,field?:string|null}|{kind:'list',event:string,by:string,list?:undefined}|{kind:'schedule',every:string,time:string,zone:string,days?:number[],day?:number|string,nth?:number|string,weekday?:number,month?:number,date?:string,list:string|null}|{kind:'due',amount:number,unit:string,zone:string}|{kind:'button',on:string,icon:string,zone:string,list?:string|null,lists?:string[],close?:true}} Trigger */
/** @typedef {{do:string,what?:string,board?:string,list?:string,at?:string,what?:string,title?:string,comments?:boolean,which?:string,on?:boolean|string,amount?:number,unit?:string,weekday?:number,day?:number,date?:string,time?:string,zone?:string,by?:string,order?:string,field?:string,then?:{by:string,order:string,field?:string},label?:string,person?:string,text?:string,agent?:string,name?:string,field?:string,value?:string|number|boolean,op?:string,item?:string,checklist?:string,checkedBy?:string}} Action */

/** The lists a card button shows in (#5657), each once and in one order whatever order they were chosen in; none names every list, and is kept as no field at all. @param {unknown} value @returns {{lists?:string[]}} */
const listsOf=value=>{
 if(value===undefined||value===null) return {};
 if(!Array.isArray(value)) throw new Refused(400,'listInvalid');
 const lists=[...new Set(value.map(id=>idIn(id,'listInvalid')))].sort();
 return lists.length?{lists}:{};
};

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
  // A card button may close the card once its actions are done (#2594); a board button has no card to close.
  if(asked.close!==undefined&&(typeof asked.close!=='boolean'||(asked.close&&on==='board'))) throw new Refused(400,'closeInvalid');
  return {kind:'button',on,icon:asked.icon,zone:/** @type {string} */(asked.zone),...on==='board'?{list:listAsked()}:listsOf(asked.lists),...on==='card'&&asked.close===true?{close:true}:{}};
 }
 if(asked.kind==='list') return {kind:'list',event:oneOf(asked.event,listEvents,'triggerInvalid'),by:byOf(asked.by)};
 if(asked.kind==='card') {
  const event=oneOf(asked.event,cardEvents,'triggerInvalid'), only=cardListens[event].only;
  const named=only&&asked[only]!==undefined&&asked[only]!==null?idIn(asked[only],{label:'labelInvalid',person:'personInvalid',field:'fieldInvalid'}[only]):null;
  return {kind:'card',event,list:asked.list===null||asked.list===undefined?null:idIn(asked.list,'listInvalid'),by:byOf(asked.by),
   ...only?{[only]:named}:{}};
 }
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

/** A name a rule gives or looks for, kept as a card, a checklist or an item keeps its own (store/rows.mjs nameOf): its lines joined, 1 to `longest` characters, or a Refused of `reason`. @param {unknown} value @param {number} longest @param {string} reason */
const titleOf=(value,longest,reason)=>{
 const title=typeof value==='string'?value.replace(/\s*[\r\n]+\s*/g,' ').trim():'';
 if(!title||[...title].length>longest) throw new Refused(400,reason);
 return title;
};
/** The value a rule sets a Custom Field to: a text, a number, or a tick, as the field's kind then takes it (the store checks it). @param {unknown} value */
const valueOfAsked=value=>{
 if(typeof value==='string'||typeof value==='boolean'||(typeof value==='number'&&Number.isFinite(value))) return value;
 throw new Refused(400,'valueInvalid');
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
   case 'report': return {do:kind,what:oneOf(asked.what,reportKinds,'actionInvalid'),list:idIn(asked.list,'listInvalid')};
   // A card made in a list it names, or the card's own (the rule's list on a calendar, the list of a list's own rule).
   case 'createCard': return {do:kind,name:titleOf(asked.name,longestCard,'nameMissing'),...asked.list===undefined||asked.list===null?{}:{list:idIn(asked.list,'listInvalid')},
    at:oneOf(asked.at??'bottom',['top','bottom'],'actionInvalid')};
   case 'addChecklist': return {do:kind,title:titleOf(asked.title,longestChecklist,'titleInvalid')};
   case 'setField': return {do:kind,field:idIn(asked.field,'fieldInvalid'),value:valueOfAsked(asked.value)};
   case 'clearField': return {do:kind,field:idIn(asked.field,'fieldInvalid')};
   case 'item': {
    const op=oneOf(asked.op,itemOps,'actionInvalid');
    const checklist=asked.checklist===undefined||asked.checklist===null||asked.checklist===''?undefined:titleOf(asked.checklist,longestChecklist,'titleInvalid');
    if(op==='add'&&!checklist) throw new Refused(400,'titleInvalid');
    return {do:kind,op,item:titleOf(asked.item,longestItem,'titleInvalid'),...checklist?{checklist}:{},...op==='assign'?{person:idIn(asked.person,'personInvalid')}:{},...op==='due'?dateOf(asked):{}};
   }
   // Who checked the piece, as a person's submission says it; left empty, whoever set the rule going (store/rule-runs.mjs).
   case 'submitContent': {
    if(asked.checkedBy!==undefined&&asked.checkedBy!==null&&typeof asked.checkedBy!=='string') throw new Refused(400,'contentNotChecked');
    const said=(asked.checkedBy??'').replace(/\s+/g,' ').trim();
    if([...said].length>longestChecked||said.includes('\0')) throw new Refused(400,'contentNotChecked');
    return {do:kind,...said?{checkedBy:said}:{}};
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
export function triggerWithActions(trigger,actions) {
 // A list's own rule has no card to act on: it creates cards, in a list it names (an archived list is none).
 if(trigger.kind==='list') {
  if(actions.some(action=>action.do!=='createCard')) throw new Refused(400,'listRuleActions');
  if(trigger.event==='archived'&&actions.some(action=>!action.list)) throw new Refused(400,'listInvalid');
 }
 const listed=trigger.kind==='schedule'||(trigger.kind==='button'&&trigger.on==='board');
 if(!listed&&actions.some(action=>action.do==='report')) throw new Refused(400,'reportNotHere');
 if(listed&&!listOfTrigger(trigger)&&actions.some(action=>action.do!=='report')) throw new Refused(400,'listInvalid');
 return {trigger,actions};
}
/** Whether a rule's actions only make reports: its trigger then names no list. @param {Action[]} actions */
export const onlyReports=actions=>actions.every(action=>action.do==='report');

/** Whether a rule's actions send a card's content to its board's reviewer (#5841). @param {Action[]} actions */
export const sendsToReview=actions=>actions.some(action=>action.do==='submitContent');
/** The boards whose reviewer a rule's "Send to review" asks: where the card is by then, moved by the actions before it or not (#5841). @param {Action[]} actions @param {string} own */
export function reviewBoards(actions,own) {
 const boards=new Set();
 let at=own;
 for(const action of actions) if(action.do==='move') at=action.board??own; else if(action.do==='submitContent') boards.add(at);
 return [...boards];
}

/** The boards a rule's actions name besides its own: the maker must change cards on each. @param {Action[]} actions @param {string} own */
export const otherBoards=(actions,own)=>[...new Set(actions.flatMap(action=>action.board&&action.board!==own?[action.board]:[]))];

/** The kinds of activity entry a card or list trigger listens for, to read from a board's activity (#2594). @param {Trigger} trigger @returns {string[]} */
export const heardKinds=trigger=>trigger.kind==='card'?cardListens[trigger.event].kinds:trigger.kind==='list'?[`list.${trigger.event}`]:[];

/**
 * Who a card or list trigger listens to (#1392, #3421): `anyone`; one member of the board, a person or an Agent, by their
 * id (`<member>`); anyone but one (`except:<member>`); or `me`, the rule's maker, as a rule made before #3421 says it (one
 * made or changed now stores the maker's id instead, so another Admin's edit keeps it). @param {unknown} asked
 */
function byOf(asked) {
 if(asked===undefined||asked===null||asked==='anyone'||asked==='me') return /** @type {string} */(asked??'anyone');
 const found=typeof asked==='string'?/^(except:)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(asked):null;
 if(!found) throw new Refused(400,'triggerInvalid');
 return `${found[1]??''}${found[2].toLowerCase()}`;
}
/** The member a trigger's `by` names, if it names one. @param {unknown} by */
export const byMember=by=>typeof by==='string'&&/^(except:)?[0-9a-f-]{36}$/.test(by)?by.replace(/^except:/,''):null;
/** Whether one who acted is one a trigger's `by` listens to. @param {unknown} by @param {string|null} person @param {string} maker */
function byHeard(by,person,maker) {
 if(by===undefined||by==='anyone') return true;
 if(by==='me') return person===maker;
 if(typeof by!=='string') return false;
 return by.startsWith('except:')?person!==by.slice(7):person===by;
}
/**
 * Whether an activity entry of the rule's board is one its trigger listens for (#1392, #2594): a card made in the list
 * (`created`, a copy among them), moved into it from another list or board (`moved`), or either (`added`); a card marked
 * complete or not, given or taken off a label or a member, given an attachment, a comment, a checklist or an item, an item
 * ticked or not, a Custom Field set or cleared, its content submitted, or answered as the trigger names, by anyone or by the rule's maker alone, in its list or any, of the one
 * label, person or field it names or any; or a list made, renamed or archived. A move within a list, and the entry a move
 * writes on the board a card left, are not; a rule's own change sets no rule going.
 * @param {Trigger} trigger @param {Entry} entry @param {string} maker
 */
export function heard(trigger,entry,maker) {
 if(entry.rule) return false;
 if(trigger.kind==='list') return !entry.card&&Boolean(entry.list)&&entry.kind===`list.${trigger.event}`&&byHeard(trigger.by,entry.person,maker);
 if(trigger.kind!=='card'||!entry.card) return false;
 if(!byHeard(trigger.by,entry.person,maker)) return false;
 if(trigger.list&&entry.list!==trigger.list) return false;
 const listens=cardListens[trigger.event];
 if(!listens.kinds.includes(entry.kind)||!listens.says(entry)) return false;
 const named=listens.only?/** @type {Record<string,unknown>} */(trigger)[listens.only]:null;
 return !named||listens.of?.(entry)===named;
}
