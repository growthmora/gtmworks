// A Plan card's dates (#1372, spec #1365 story 41): a start date, a due date and time, a repeating rule and a reminder
// before the due date. The store checks what is asked against it and works out a repeating card's next due date with it;
// an automation rule's dates and calendar (#1392) too, counting working days by its zone's week (public/workdays.mjs,
// which the page reads as well).
import { workdays } from './public/workdays.mjs';

/** How a card's due date repeats. */
export const repeats=Object.freeze(['daily','weekly','monthly','yearly']);
/** How long before its due date a card's reminder goes, in minutes: at the due time, 5, 10 or 15 minutes, 1 or 2 hours, 1 or 2 days. */
export const reminders=Object.freeze([0,5,10,15,60,120,1440,2880]);

/** Whether a name is an IANA time zone this Node knows. @param {unknown} zone */
export function isZone(zone) {
 if(typeof zone!=='string'||!zone||zone.length>64) return false;
 try { new Intl.DateTimeFormat('en',{timeZone:zone}); return true; } catch { return false; }
}

/** The wall clock in a zone at an instant: year, month (1-12), day, hour, minute, second, millisecond. @param {Date} at @param {string} zone */
function wallClock(at,zone) {
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric'})
  .formatToParts(at).filter(part=>part.type!=='literal').map(part=>[part.type,Number(part.value)]));
 return {year:parts.year,month:parts.month,day:parts.day,hour:parts.hour,minute:parts.minute,second:parts.second,ms:at.getUTCMilliseconds()};
}
/**
 * The instant a wall clock reads in a zone. A time the clock reads twice (when it goes back) is the first of the two; a
 * time it skips (when it goes forward) is the first time after the gap, as far on as the clock jumped.
 * @param {ReturnType<typeof wallClock>} clock @param {string} zone
 */
function instantOf(clock,zone) {
 const asUtc=Date.UTC(clock.year,clock.month-1,clock.day,clock.hour,clock.minute,clock.second,clock.ms);
 /** The zone's offset from UTC at an instant. @param {number} at */
 const offsetAt=at=>{ const read=wallClock(new Date(at),zone); return Date.UTC(read.year,read.month-1,read.day,read.hour,read.minute,read.second,read.ms)-at; };
 // Every offset the zone has around the time asked: no zone is more than 14 hours from UTC, so the instants the wall
 // clock could mean lie within a day either side, and the zone's offset is read every 3 hours across them.
 const offsets=new Set(Array.from({length:19},(_,step)=>offsetAt(asUtc+(step-9)*3*3600_000)));
 const candidates=[...offsets].map(offset=>asUtc-offset);
 const reads=candidates.filter(at=>at+offsetAt(at)===asUtc);
 return new Date(reads.length?Math.min(...reads):Math.max(...candidates));
}
const daysIn=(/** @type {number} */ year,/** @type {number} */ month)=>new Date(Date.UTC(year,month,0)).getUTCDate();

/** Whether a month's day is the one a series is on: its own day, or the month's last when the month has fewer. @param {{year:number,month:number,day:number}} clock @param {number} day */
const onDay=(clock,day)=>clock.day===Math.min(day,daysIn(clock.year,clock.month));
/**
 * What a repeating card's due date `due` shares with `from`, the due date its repeat was set on (#4178): the day of the
 * month, when `due` is on it or on the last day of a month without it, and the time of day, when `due` is at it or at the
 * first moment after it on a day whose clocks skip it.
 * @param {Date} due @param {Date} from @param {string} zone
 */
function sharedWith(due,from,zone) {
 const clock=wallClock(due,zone), set=wallClock(from,zone);
 const time={hour:set.hour,minute:set.minute,second:set.second,ms:set.ms};
 return {clock,set,time,day:onDay(clock,set.day),clocks:instantOf({...clock,...time},zone).getTime()===due.getTime()};
}
/**
 * A repeating card's next due date: the same time of day, a day, a week, a month or a year on, on the wall clock of the
 * zone it was set in (UTC's when none). A month without the day ends on its last day. `from` is the due date the repeat was
 * set on, whose day and time each later due date goes back to: a card of the 31st is due on 28 February and then on 31
 * March, and one due at midnight is due at midnight again the day after one whose clocks skip it.
 * @param {Date} due @param {string} repeat one of `repeats` @param {string} [zone] @param {Date|null} [from]
 */
export function nextDue(due,repeat,zone='UTC',from=null) {
 const shared=sharedWith(due,from??due,zone);
 const clock=shared.clocks?{...shared.clock,...shared.time}:shared.clock;
 if(repeat==='daily'||repeat==='weekly') {
  const moved=new Date(Date.UTC(clock.year,clock.month-1,clock.day+(repeat==='daily'?1:7)));
  return instantOf({...clock,year:moved.getUTCFullYear(),month:moved.getUTCMonth()+1,day:moved.getUTCDate()},zone);
 }
 if(repeat!=='monthly'&&repeat!=='yearly') throw new Error(`Not a repeat: ${repeat}`);
 const months=clock.year*12+clock.month-1+(repeat==='monthly'?1:12);
 const year=Math.floor(months/12), month=months%12+1;
 return instantOf({...clock,year,month,day:Math.min(shared.day?shared.set.day:clock.day,daysIn(year,month))},zone);
}
/**
 * The due date a repeat counts from once the card's due date is changed to `due` (#4178): the one it had, while `due` is
 * one of its series (undoing a mark of done, say); its day at the new time, when only the time is another; else `due`.
 * @param {Date} due @param {string} repeat @param {string} zone @param {Date|null} [from] the one the repeat had, if it had one
 */
export function repeatFrom(due,repeat,zone,from=null) {
 if(!from) return due;
 const {clock,set,day,clocks}=sharedWith(due,from,zone);
 if(repeat==='daily'||repeat==='weekly') return clocks?from:due;
 if(!day) return due;
 return clocks?from:instantOf({...clock,year:set.year,month:set.month,day:set.day},zone);
}

/**
 * Where a card's start goes when its due date moves from one day to another (#4173): as many days of the zone's calendar on,
 * at its own time of day, never after the due date. Moved by the hours between the two due dates it would start on the day
 * before, once a change of the clocks lies between them.
 * @param {Date} start @param {Date} from the due date it had @param {Date} to the due date it has now @param {string} [zone]
 */
export function startAlongside(start,from,to,zone='UTC') {
 const clock=wallClock(start,zone), was=wallClock(from,zone), is=wallClock(to,zone);
 const days=Math.round((Date.UTC(is.year,is.month-1,is.day)-Date.UTC(was.year,was.month-1,was.day))/86400_000);
 const day=dayAhead(clock,days);
 const moved=instantOf({...clock,year:day.year,month:day.month,day:day.day},zone);
 return moved>to?new Date(to.getTime()):moved;
}

/** A day of the calendar `ahead` days from a wall clock's, with its weekday. @param {{year:number,month:number,day:number}} from @param {number} ahead */
const dayAhead=(from,ahead)=>{
 const date=new Date(Date.UTC(from.year,from.month-1,from.day+ahead));
 return {year:date.getUTCFullYear(),month:date.getUTCMonth()+1,day:date.getUTCDate(),weekday:date.getUTCDay()};
};

/**
 * An instant `amount` units after another (#1392): minutes and hours as they pass; days, weeks and months on its zone's
 * wall clock, keeping the time of day (a month without the day ends on its last day); working days counting only its
 * zone's working week. @param {Date} at @param {number} amount @param {string} unit @param {string} zone
 */
export function later(at,amount,unit,zone) {
 // None at all is the moment itself: read back from a wall clock, an hour the clock goes through twice could be the other.
 if(amount===0) return new Date(at.getTime());
 if(unit==='minutes'||unit==='hours') return new Date(at.getTime()+amount*(unit==='minutes'?60_000:3600_000));
 const clock=wallClock(at,zone);
 if(unit==='months') {
  const month=clock.month-1+amount, year=clock.year+Math.floor(month/12), inYear=((month%12)+12)%12+1;
  return instantOf({...clock,year,month:inYear,day:Math.min(clock.day,daysIn(year,inYear))},zone);
 }
 let ahead=0;
 if(unit==='workdays') {
  const working=workdays(zone);
  for(let counted=0;counted<amount;) if(working.includes(dayAhead(clock,++ahead).weekday)) counted++;
 } else ahead=amount*(unit==='weeks'?7:1);
 return instantOf({...clock,...dayAhead(clock,ahead),weekday:undefined},zone);
}

/**
 * The date a rule sets (#1392), on its zone's wall clock at its time (the run's own time of day when it names none):
 * `today`, `tomorrow`, `yesterday`; the next `weekday` after today; `nextWeek` (a week on, or on its `weekday` of the week,
 * Sunday to Saturday, after this one); `nextMonth` (the same day a month on, or on its `day`, the month's last when it
 * has fewer); or its `date`. @param {{on:string,zone:string,time?:string,weekday?:number,day?:number,date?:string}} asked @param {Date} now
 */
export function dateOn(asked,now) {
 const clock=wallClock(now,asked.zone);
 const today={year:clock.year,month:clock.month,day:clock.day}, weekday=dayAhead(today,0).weekday;
 /** @type {{year:number,month:number,day:number}} */
 let date=today;
 switch(asked.on) {
  case 'tomorrow': date=dayAhead(today,1); break;
  case 'yesterday': date=dayAhead(today,-1); break;
  case 'weekday': date=dayAhead(today,((/** @type {number} */(asked.weekday)-weekday+6)%7)+1); break;
  case 'nextWeek': date=dayAhead(today,asked.weekday===undefined?7:7-weekday+asked.weekday); break;
  case 'nextMonth': {
   const month=clock.month%12+1, year=clock.year+(clock.month===12?1:0);
   date={year,month,day:Math.min(asked.day??clock.day,daysIn(year,month))};
   break;
  }
  case 'date': { const [year,month,day]=/** @type {string} */(asked.date).split('-').map(Number); date={year,month,day}; break; }
  default: break;
 }
 const [hour,minute]=asked.time?asked.time.split(':').map(Number):[clock.hour,clock.minute];
 const second=asked.time?0:clock.second, ms=asked.time?0:clock.ms;
 return instantOf({year:date.year,month:date.month,day:date.day,hour,minute,second,ms},asked.zone);
}

/**
 * When a calendar rule runs next after an instant (#1392), on its zone's wall clock: once on its date; every day; every
 * working day; every week on its days; every month on its day (its last day when the month has fewer), on its `last` day
 * or `lastWorking` day, or on its `nth` (1 to 4, or `last`) `weekday`; or every year on its month and day. Null for a
 * date gone by. @param {{every:string,time:string,zone:string,days?:number[],day?:number|string,nth?:number|string,weekday?:number,month?:number,date?:string}} schedule @param {Date} after
 */
export function nextRun(schedule,after) {
 const [hour,minute]=schedule.time.split(':').map(Number);
 const zone=schedule.zone;
 if(schedule.every==='once') {
  const [year,month,day]=/** @type {string} */(schedule.date).split('-').map(Number);
  const at=instantOf({year,month,day,hour,minute,second:0,ms:0},zone);
  return at>after?at:null;
 }
 const today=wallClock(after,zone), working=workdays(zone);
 /** The last working day of a month. @param {number} year @param {number} month */
 const lastWorking=(year,month)=>{ let day=daysIn(year,month); while(!working.includes(new Date(Date.UTC(year,month-1,day)).getUTCDay())) day--; return day; };
 // Two years of days are enough for any of them (a 29 February comes within four, and is read as the 28th).
 for(let ahead=0;ahead<=731;ahead++) {
  const {year,month,day,weekday}=dayAhead(today,ahead);
  const last=daysIn(year,month);
  const fits=schedule.every==='day'
   ||(schedule.every==='workday'&&working.includes(weekday))
   ||(schedule.every==='week'&&(schedule.days??[]).includes(weekday))
   ||(schedule.every==='month'&&(schedule.nth!==undefined
    ?weekday===schedule.weekday&&(schedule.nth==='last'?day+7>last:Math.ceil(day/7)===schedule.nth)
    :schedule.day==='last'?day===last:schedule.day==='lastWorking'?day===lastWorking(year,month):day===Math.min(/** @type {number} */(schedule.day),last)))
   ||(schedule.every==='year'&&month===schedule.month&&day===Math.min(/** @type {number} */(schedule.day),last));
  if(!fits) continue;
  const at=instantOf({year,month,day,hour,minute,second:0,ms:0},zone);
  if(at>after) return at;
 }
 return null;
}
