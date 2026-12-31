// A Routine's schedule as Settings writes and reads it (#31; design-reference/app.js: schedUI, clockLabel, whenLabel,
// routineRowHTML). The Engine takes a five-field cron expression (cron/jobs.py parse_schedule) and reads it in the zone
// the job names, so Settings writes one of three shapes, every day, every week on one day, or every hour, with the
// person's own zone, and reads those three back into words, with a fourth, the first of every month, which a Routine
// written as one sentence in an Agent's details may be (#205). Any other schedule, one an Agent made in chat, keeps the
// Engine's own short description. Every word comes from the message catalogues.

// A one-time run (#3707) is a day and a time on the person's own clock, sent as that moment in UTC, which the Engine runs once.
/** @typedef {{kind:'daily',h:number,m:number}|{kind:'weekly',dow:number,h:number,m:number}|{kind:'monthly',h:number,m:number}|{kind:'hourly'}|{kind:'once',date:string,h:number,m:number}} ScheduleForm */

const inRange=(value,low,high)=>Number.isInteger(value)&&value>=low&&value<=high;

// The cron expression for one form, or null for a form that is not one of the three.
/** @param {any} form @returns {string|null} */
export function cronOf(form) {
 if(form?.kind==='hourly') return '0 * * * *';
 if(!inRange(form?.h,0,23)||!inRange(form?.m,0,59)) return null;
 if(form.kind==='once') {
  const day=typeof form.date==='string'?/^(\d{4})-(\d{2})-(\d{2})$/.exec(form.date):null;
  if(!day) return null;
  const [year,month,date]=[Number(day[1]),Number(day[2]),Number(day[3])];
  const at=new Date(year,month-1,date,form.h,form.m);
  // A day the calendar does not have (the 30th of February) rolls into another month, and is no day.
  if(at.getFullYear()!==year||at.getMonth()!==month-1||at.getDate()!==date) return null;
  return at.toISOString().replace(/\.\d{3}Z$/,'Z');
 }
 if(form.kind==='daily') return `${form.m} ${form.h} * * *`;
 if(form.kind==='monthly') return `${form.m} ${form.h} 1 * *`;
 if(form.kind==='weekly'&&inRange(form.dow,0,6)) return `${form.m} ${form.h} * * ${form.dow}`;
 return null;
}

// The form one cron expression is, or null when it is none of the three.
/** @param {unknown} expr @returns {ScheduleForm|null} */
export function formOf(expr) {
 if(typeof expr!=='string') return null;
 if(expr.trim()==='0 * * * *') return {kind:'hourly'};
 const monthly=/^(\d{1,2}) (\d{1,2}) 1 \* \*$/.exec(expr.trim());
 if(monthly) { const m=Number(monthly[1]), h=Number(monthly[2]); return inRange(h,0,23)&&inRange(m,0,59)?{kind:'monthly',h,m}:null; }
 const match=/^(\d{1,2}) (\d{1,2}) \* \* (\*|[0-7])$/.exec(expr.trim());
 if(!match) return null;
 const m=Number(match[1]), h=Number(match[2]);
 if(!inRange(h,0,23)||!inRange(m,0,59)) return null;
 return match[3]==='*'?{kind:'daily',h,m}:{kind:'weekly',dow:Number(match[3])%7,h,m};
}

// The day and time on the person's clock of a one-time run's moment, or null for one that is no moment.
/** @param {unknown} iso @returns {ScheduleForm|null} */
export function onceFormOf(iso) {
 if(typeof iso!=='string'||Number.isNaN(Date.parse(iso))) return null;
 const at=new Date(iso);
 const pad=value=>String(value).padStart(2,'0');
 return {kind:'once',date:`${at.getFullYear()}-${pad(at.getMonth()+1)}-${pad(at.getDate())}`,h:at.getHours(),m:at.getMinutes()};
}

// The reference's clock: 9:00 AM (clockLabel), from the catalogue's five parts of the day.
/** @param {(key:string,...values:unknown[])=>string} t @param {number} h @param {number} m */
function clockOf(t,h,m) {
 const part=h<5?0:h<12?1:h<15?2:h<18?3:4;
 return t('routineClock',String(h%12||12),String(m).padStart(2,'0'),t(`routineDayPart${part}`));
}

// The clock of a Routine that runs at one time a day, whichever days: the latest time of one that starts after others (#5426).
/** @param {(key:string,...values:unknown[])=>string} t @param {{expr:string|null}} schedule @returns {string|null} */
export function dailyClock(t,schedule) {
 const match=/^(\d{1,2}) (\d{1,2}) \S+ \S+ \S+$/.exec(schedule.expr?.trim()??'');
 return match&&inRange(Number(match[2]),0,23)&&inRange(Number(match[1]),0,59)?clockOf(t,Number(match[2]),Number(match[1])):null;
}

// The schedule in words (schedUI): the three shapes Settings writes, else the Engine's own description, else none.
/** @param {(key:string,...values:unknown[])=>string} t @param {{kind?:string,expr:string|null,display:string|null}} schedule */
export function scheduleLabel(t,schedule) {
 // A one-time run says so; when it runs is its next run, beside it.
 if(schedule.kind==='once') return t('routineOnce');
 if(schedule.kind==='event') return t('routineOnEvent');
 const form=formOf(schedule.expr);
 if(form?.kind==='hourly') return t('routineEveryHour');
 if(form?.kind==='daily') return t('routineEveryDay',clockOf(t,form.h,form.m));
 if(form?.kind==='monthly') return t('routineEveryMonth',clockOf(t,form.h,form.m));
 if(form?.kind==='weekly') return t('routineEveryWeek',t(`routineEvery${form.dow}`),clockOf(t,form.h,form.m));
 return schedule.display||schedule.expr||'';
}

// A zone this server can read times in: the Routine's own or its Agent's (lib/engine/routines.mjs), else UTC, the Engine's own clock. A zone saved
// before it was checked (#779) and unknown here falls back too, so working out a Routine's time never throws.
const readable=zone=>{ if(!zone) return 'UTC'; try { new Intl.DateTimeFormat('en-US',{timeZone:zone}); return zone; } catch { return 'UTC'; } };

// The wall clock of one moment in one zone (UTC when none is named, the Engine's own clock).
/** @param {Date} date @param {string|null} zone */
function wall(date,zone) {
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:readable(zone),hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',weekday:'short'})
  .formatToParts(date).map(part=>[part.type,part.value]));
 return {y:Number(parts.year),mo:Number(parts.month),d:Number(parts.day),h:Number(parts.hour)%24,m:Number(parts.minute),dow:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(parts.weekday)};
}

// A zone by its name: "Cairo time", "UTC", or the offset of one that names no place ("GMT+3").
/** @param {(key:string,...values:unknown[])=>string} t @param {Date} at @param {string|null} zone */
function zoneLabel(t,at,zone) {
 const known=readable(zone);
 if(known==='UTC'||known==='Etc/UTC') return 'UTC';
 if(known.includes('/')&&!known.startsWith('Etc/')) return t('routineZoneCity',known.slice(known.lastIndexOf('/')+1).replaceAll('_',' '));
 return new Intl.DateTimeFormat('en-US',{timeZone:known,timeZoneName:'shortOffset'}).formatToParts(at).find(part=>part.type==='timeZoneName')?.value??known;
}

// A Routine's times are read in its own zone, so a reader whose clock reads that moment (`at`) otherwise is told the zone, and
// never takes "9:00" for their own. The words stay as they are when the two clocks agree, and while the reader's zone is not
// known: on the server and as the browser hydrates what it drew (`useReaderZone`, app/routine-runs.tsx).
/** @param {(key:string,...values:unknown[])=>string} t @param {string} words @param {string|null} zone @param {string|null} [reader] @param {string|Date|null} [at] */
export function inZone(t,words,zone,reader,at) {
 const moment=at?new Date(at):new Date();
 if(!words||!reader||Number.isNaN(moment.getTime())) return words;
 const there=wall(moment,zone), here=wall(moment,reader);
 return there.d===here.d&&there.h===here.h&&there.m===here.m?words:t('routineInZone',words,zoneLabel(t,moment,zone));
}

// When a Routine runs next or ran last (whenLabel): today, tomorrow, a weekday within the week, else a short date, its year said when it is not this one, with
// the clock, all read in the Routine's own zone so "9:00" is the time the person set, the zone named to a reader in another (inZone).
/** @param {(key:string,...values:unknown[])=>string} t @param {string} locale @param {string} iso @param {string|null} zone @param {Date} [now] @param {string|null} [reader] */
export function whenOf(t,locale,iso,zone,now=new Date(),reader=null) {
 const at=new Date(iso);
 if(Number.isNaN(at.getTime())) return '';
 const there=wall(at,zone), today=wall(now,zone);
 const clock=clockOf(t,there.h,there.m);
 const days=Math.round((Date.UTC(there.y,there.mo-1,there.d)-Date.UTC(today.y,today.mo-1,today.d))/864e5);
 const date=()=>new Intl.DateTimeFormat(locale,{timeZone:readable(zone),weekday:'short',month:'short',day:'numeric',...(there.y===today.y?{}:{year:'numeric'})}).format(at);
 const words=days===0?t('routineToday',clock):days===1?t('routineTomorrow',clock):days===-1?t('routineYesterday',clock)
  :t('routineOnDay',days>1&&days<7?t(`routineWeekday${there.dow}`):date(),clock);
 return inZone(t,words,zone,reader,at);
}
/** A time in full, with its day and its year, for words read again on another day; '' for none that can be read.
 * @param {string} locale @param {string|null|undefined} iso @param {string|null} zone */
export function fullTimeOf(locale,iso,zone) {
 const at=new Date(iso??NaN);
 return Number.isNaN(at.getTime())?'':new Intl.DateTimeFormat(locale,{timeZone:readable(zone),dateStyle:'medium',timeStyle:'short'}).format(at);
}
