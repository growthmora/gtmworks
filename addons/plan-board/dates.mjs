// A Plan card's dates (#1372, spec #1365 story 41): a start date, a due date and time, a repeating rule and a reminder
// before the due date. This file imports nothing: the store checks what is asked against it and works out a repeating
// card's next due date with it.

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

/**
 * A repeating card's next due date: the same time of day, a day, a week, a month or a year on, on the wall clock of the
 * zone it was set in (UTC's when none). A month without the day ends on its last day.
 * @param {Date} due @param {string} repeat one of `repeats` @param {string} [zone]
 */
export function nextDue(due,repeat,zone='UTC') {
 const clock=wallClock(due,zone);
 if(repeat==='daily'||repeat==='weekly') {
  const moved=new Date(Date.UTC(clock.year,clock.month-1,clock.day+(repeat==='daily'?1:7)));
  return instantOf({...clock,year:moved.getUTCFullYear(),month:moved.getUTCMonth()+1,day:moved.getUTCDate()},zone);
 }
 if(repeat!=='monthly'&&repeat!=='yearly') throw new Error(`Not a repeat: ${repeat}`);
 const months=clock.year*12+clock.month-1+(repeat==='monthly'?1:12);
 const year=Math.floor(months/12), month=months%12+1;
 return instantOf({...clock,year,month,day:Math.min(clock.day,daysIn(year,month))},zone);
}

/**
 * When a calendar rule of a board's automation (#1392) runs next after an instant: at its time of day ('HH:MM') on the
 * wall clock of its zone, once on its date, every day, on its days of the week (0 Sunday to 6 Saturday), or every month
 * on its day (a month without that day on its last day). Null when it will not run again (a date gone by).
 * @param {{every:string,time:string,zone:string,days?:number[],day?:number,date?:string}} schedule @param {Date} after
 * @returns {Date|null}
 */
export function nextRun(schedule,after) {
 const [hour,minute]=schedule.time.split(':').map(Number);
 const zone=schedule.zone;
 if(schedule.every==='once') {
  const [year,month,day]=/** @type {string} */(schedule.date).split('-').map(Number);
  const at=instantOf({year,month,day,hour,minute,second:0,ms:0},zone);
  return at>after?at:null;
 }
 const today=wallClock(after,zone);
 // A year of days is enough for any of them; a month's day runs on its last day when the month has fewer.
 for(let ahead=0;ahead<=366;ahead++) {
  const date=new Date(Date.UTC(today.year,today.month-1,today.day+ahead));
  const year=date.getUTCFullYear(), month=date.getUTCMonth()+1, day=date.getUTCDate();
  const fits=schedule.every==='day'
   ||(schedule.every==='week'&&(schedule.days??[]).includes(date.getUTCDay()))
   ||(schedule.every==='month'&&day===Math.min(/** @type {number} */(schedule.day),daysIn(year,month)));
  if(!fits) continue;
  const at=instantOf({year,month,day,hour,minute,second:0,ms:0},zone);
  if(at>after) return at;
 }
 return null;
}
