import { isZone } from './dates.mjs';
import { Refused } from './refused.mjs';

// A board's automation rules (#1392, spec #1365 stories 29, 66, 78 and 81): what a rule's trigger and actions may be, as
// the store keeps them and the page offers them. This file reads only what is asked: the store checks that the lists,
// labels, people and Agents a rule names are its board's (store/automation.mjs).
//
// A trigger is one of:
// - `{kind:'card', event, list, by}`: a Plan card `added` to a list (made there or moved in), `created` in it, or `moved`
//   into it; `list` null for any list of the board; `by` `anyone`, or `me` for what the rule's maker did alone;
// - `{kind:'schedule', every, time, zone, days?, day?, date?, list}`: `once` on a date, every `day`, every `week` on its
//   days (0 Sunday to 6 Saturday), or every `month` on its day, at a time of day on its zone's clock, acting on each
//   card of its list (a sort, on the list itself);
// - `{kind:'due', amount, unit}`: a card's due date `amount` minutes, hours, days, weeks or months away, once for each
//   card and due date (a due date changed is a new one).
// An action is one of: move or copy the card to a list of its board or another (`at` top or bottom), mark it complete or
// not, mark its due date complete or not, remove its labels, a label, its members, checklists, stickers, cover, start or
// due date or both, join it or leave it (its maker), set its start or due date to `amount` `unit` from the run (0 is the
// run's moment), sort its list by a field up or down, add a label, add a member, post a comment, or mention an Agent with
// a message.

/** What a card trigger listens for. */
const cardEvents=Object.freeze(['added','created','moved']);
/** How often a calendar rule runs. */
const everies=Object.freeze(['once','day','week','month']);
/** The units a due date's nearness, and a date a rule sets, are counted in; and the most of each. */
const units=Object.freeze({minutes:1440,hours:720,days:365,weeks:104,months:24});
/** What a rule may do, in the order the editor offers them. */
const actionKinds=Object.freeze(['move','copy','complete','dueComplete','remove','join','leave','dates','sort','label','member','comment','mention']);
/** What a rule may take off a card: `label` one label it names. */
const removables=Object.freeze(['labels','label','members','checklists','stickers','cover','start','due','dates']);
/** The fields a rule sorts a list by (store/lists.mjs `ruleOrder`), each up or down. */
const ruleSorts=Object.freeze(['due','start','name','created','votes']);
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

/** @typedef {{kind:'card',event:string,list:string|null,by:string}|{kind:'schedule',every:string,time:string,zone:string,days?:number[],day?:number,date?:string,list:string}|{kind:'due',amount:number,unit:string}} Trigger */
/** @typedef {{do:string,board?:string,list?:string,at?:string,on?:boolean,what?:string,which?:string,amount?:number,unit?:string,by?:string,order?:string,label?:string,person?:string,text?:string,agent?:string}} Action */

/** An amount of one of `units`, from `least`. @param {unknown} amount @param {unknown} unit @param {number} least @param {string} reason */
const amountOf=(amount,unit,least,reason)=>{
 const kept=oneOf(unit,/** @type {(keyof typeof units)[]} */(Object.keys(units)),reason);
 return {amount:wholeIn(amount,least,units[kept],reason),unit:kept};
};

/**
 * A rule's trigger as it is kept, from what was asked: only its own fields, each checked; a Refused (400 triggerInvalid)
 * otherwise. @param {unknown} value @returns {Trigger}
 */
export function triggerOf(value) {
 if(!isObject(value)) throw new Refused(400,'triggerInvalid');
 const asked=/** @type {Record<string,unknown>} */(value);
 if(asked.kind==='card') return {kind:'card',event:oneOf(asked.event,cardEvents,'triggerInvalid'),list:asked.list===null||asked.list===undefined?null:idIn(asked.list,'listInvalid'),
  by:oneOf(asked.by??'anyone',['anyone','me'],'triggerInvalid')};
 if(asked.kind==='due') return {kind:'due',...amountOf(asked.amount,asked.unit,1,'triggerInvalid')};
 if(asked.kind!=='schedule') throw new Refused(400,'triggerInvalid');
 const every=oneOf(asked.every,everies,'triggerInvalid');
 if(typeof asked.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(asked.time)) throw new Refused(400,'timeInvalid');
 if(!isZone(asked.zone)) throw new Refused(400,'zoneInvalid');
 /** @type {Trigger} */
 const schedule={kind:'schedule',every,time:asked.time,zone:/** @type {string} */(asked.zone),list:idIn(asked.list,'listInvalid')};
 if(every==='week') {
  if(!Array.isArray(asked.days)||!asked.days.length) throw new Refused(400,'daysInvalid');
  schedule.days=[...new Set(asked.days.map(day=>wholeIn(day,0,6,'daysInvalid')))].sort();
 }
 if(every==='month') schedule.day=wholeIn(asked.day,1,31,'dayInvalid');
 if(every==='once') { if(!isDate(asked.date)) throw new Refused(400,'dateInvalid'); schedule.date=/** @type {string} */(asked.date); }
 return schedule;
}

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
    list:idIn(asked.list,'listInvalid'),at:oneOf(asked.at,['top','bottom'],'actionInvalid')};
   case 'complete': case 'dueComplete': if(typeof asked.on!=='boolean') throw new Refused(400,'actionInvalid'); return {do:kind,on:asked.on};
   case 'remove': {
    const what=oneOf(asked.what,removables,'actionInvalid');
    return what==='label'?{do:kind,what,label:idIn(asked.label,'labelInvalid')}:{do:kind,what};
   }
   case 'dates': return {do:kind,which:oneOf(asked.which,['start','due'],'actionInvalid'),...amountOf(asked.amount,asked.unit,0,'amountInvalid')};
   case 'sort': return {do:kind,by:oneOf(asked.by,ruleSorts,'sortInvalid'),order:oneOf(asked.order??'asc',['asc','desc'],'sortInvalid')};
   case 'label': return {do:kind,label:idIn(asked.label,'labelInvalid')};
   case 'member': return {do:kind,person:idIn(asked.person,'personInvalid')};
   case 'comment': return {do:kind,text:messageOf(asked.text)};
   case 'mention': return {do:kind,agent:idIn(asked.agent,'agentInvalid'),text:messageOf(asked.text)};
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
export const listOfTrigger=trigger=>trigger.kind==='due'?null:trigger.list;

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
