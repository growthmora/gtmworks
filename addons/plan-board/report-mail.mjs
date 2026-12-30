import { wordsOf } from './pages.mjs';
import { isolated } from './public/page/note-words.js';
import { reportOf } from './reports.mjs';
import { Refusal, composeMail, sendMail } from './smtp.mjs';

// A board's reports sent by email (#3704, store/report-emails.mjs): each report due, told as ../reports.mjs tells it to a
// rule's card, on the clock of the zone its person chose it in, with a link to each card and to the board on the install,
// in English (ADR 0070). One email to each address it goes to. A report sent, or refused for good by the service, is due
// again a day, week or month on; one the service could not be reached for is tried again on the next pass, for the addresses it has not gone to.
/** @typedef {NonNullable<ReturnType<typeof import('./smtp.mjs').mailSettings>>} Settings */
/** @typedef {Awaited<ReturnType<ReturnType<typeof import('./store/report-emails.mjs').reportEmailsStore>['reportsDue']>>[number]} Due */

/**
 * One report's email: its subject (the board and the report's own name) and its text. @param {Due} due
 * @param {string} origin the install's address, or '' for none @param {Date} [at]
 */
export function reportMail(due,origin,at=new Date()) {
 const t=wordsOf();
 const path=(/** @type {string} */ to)=>origin?`${origin}/c/${due.slug}/plan/${to}`:'';
 const {name,description}=reportOf({report:{what:due.what,...due.what==='mine'?{person:due.person}:{}},lists:due.lists,cards:due.cards,at,zone:due.zone,
  words:t,link:card=>path(`c/${card}`),personName:due.personName||undefined});
 const board=path(`b/${due.board.id}`);
 return {subject:t('reportEmailSubject',isolated(due.board.name),isolated(name)),text:[description,'',t('reportEmailFooter',isolated(due.board.name)),...board?[board]:[]].join('\n')};
}

/**
 * The addresses each report still due went to on an earlier pass (#4193), by the report, its person and the choice as it was
 * read, with when the first went: a pass that tries the others again does not send it to them twice.
 * @type {Map<string,{since:number,to:Set<string>}>}
 */
const went=new Map();
/** How long the rest of a report's addresses are tried again once some have it: after that it is due again with the next. */
const triedFor=60*60_000;
/** @param {Due} due */
const keyOf=due=>[due.company,due.board.id,due.person,due.what,due.chosenAt].join(' ');
/**
 * One pass: every report email due, sent. An address the service could not take now is tried again on the next pass, and
 * those the report went to already are left out of it, for an hour at most (#4193). @param {{store:Pick<import('./routes/requests.mjs').BoardStore,'reportsDue'|'reportEmailed'>,
 * settings:Settings,origin:string,send?:typeof sendMail,now?:()=>number}} options @returns {Promise<number>} emails sent
 */
export async function reportMailOut({store,settings,origin,send=sendMail,now=Date.now}) {
 let sent=0;
 const reports=await store.reportsDue();
 for(const key of went.keys()) if(!reports.some(due=>keyOf(due)===key)) went.delete(key);
 for(const due of reports) {
  const key=keyOf(due), before=went.get(key);
  const {subject,text}=reportMail(due,origin);
  let lasting=true;
  for(const to of due.to.filter(address=>!before?.to.has(address))) {
   try {
    await send(settings,{to,message:composeMail({from:settings.from,to,subject,text})});
    sent++;
    if(!went.has(key)) went.set(key,{since:now(),to:new Set()});
    went.get(key)?.to.add(to);
   } catch(error) {
    console.error(`Sending a report email failed: ${/** @type {Error} */(error).message}`);
    // The service not reached: tried again on the next pass. One address refused for good does not hold back the rest.
    if(!(error instanceof Refusal&&error.lasting)) lasting=false;
   }
  }
  if(!lasting&&!(before&&now()-before.since>=triedFor)) continue;
  await store.reportEmailed(due.company,due.board.id,due.person,due.what,due.chosenAt);
  went.delete(key);
 }
 return sent;
}
