// When a Member was last active in a Company (#3704, Settings › Members "Last active"). The cheapest correct place to note
// it is where a Company page resolves who the reader is and their Role (lib/company-reader.ts companyReader): it already
// runs once per page load, and once per screen a device asks for (lib/screen-answer.ts, #5781), for exactly the people who use the app, and a Member who only has an API route called (the Plan
// board's frame, a Conversation) opened a page first. The note is throttled twice: this server remembers a person's last
// note for five minutes and asks the database only once in that time, and the database (public.touch_member_activity)
// writes a row only when the one it holds is older than five minutes, so a busy person costs one write in five minutes
// and a reload costs none. A note that fails is never the page's failure: the time is shown a little stale, nothing more.
// A render the install asks for itself (#3766: its pair proof's private checks and warm-up of a candidate page process)
// is no person's activity: it carries the install's own key (lib/open-turns-read.mjs), and notesActivity says so.
import { ownerKeyHeader, ownerKeyMatches } from './open-turns-read.mjs';

/** How long a note stands, in milliseconds: the database's own five minutes. */
export const noteLife=5*60*1000;
/** @type {Map<string,number>} */
const noted=new Map();
/** The longest the server's memory of notes grows before it forgets the ones that have run out. */
const largest=5000;

/**
 * Notes that `person` is using `company` now, at most once in five minutes. Resolves true when the database was asked.
 * @param {{rpc:(name:string,args:object)=>PromiseLike<{error:unknown}>}} db the person's own client
 * @param {string} company @param {string} person @param {number} [now] a test's own clock
 */
export async function touchMemberActivity(db,company,person,now=Date.now()) {
 const key=`${company}:${person}`, last=noted.get(key);
 if(last!==undefined&&now-last<noteLife) return false;
 if(noted.size>=largest) for(const [kept,at] of noted) if(now-at>=noteLife) noted.delete(kept);
 noted.set(key,now);
 try {
  const {error}=await db.rpc('touch_member_activity',{c:company});
  // Asked again at the next page: a refused or failed note is not remembered as made.
  if(error) noted.delete(key);
 } catch { noted.delete(key); }
 return true;
}
/**
 * Whether the request a page draws for is a person's own visit, to be noted: false when it carries this install's own key
 * (`x-gtmworks-owner-key`, ownerKeyMatches), which a Member's browser never holds.
 * @param {{get(name:string):string|null}|null|undefined} headers @param {Record<string,string|undefined>} [env]
 */
export async function notesActivity(headers,env=process.env) {
 const given=headers?.get(ownerKeyHeader)??null;
 return given===null||!await ownerKeyMatches(given,env);
}
/** The server's memory of notes forgotten: a test's fresh start. */
export const forgetActivityNotes=()=>noted.clear();

/**
 * "Last active" as the Members list says it: a few words from the time, in the reader's own clock. Never noted: "Not yet".
 * @param {string|null|undefined} at ISO time @param {number} now
 * @returns {{key:'membersActiveNow'|'membersActiveMinutes'|'membersActiveHours'|'membersActiveDays'|'membersActiveNever',count:number}}
 */
export function activeSince(at,now=Date.now()) {
 const time=at?Date.parse(at):NaN;
 if(!Number.isFinite(time)) return {key:'membersActiveNever',count:0};
 const minutes=Math.max(0,Math.floor((now-time)/60000));
 if(minutes<5) return {key:'membersActiveNow',count:0};
 if(minutes<60) return {key:'membersActiveMinutes',count:minutes};
 if(minutes<60*48) return {key:'membersActiveHours',count:Math.floor(minutes/60)};
 return {key:'membersActiveDays',count:Math.floor(minutes/(60*24))};
}
