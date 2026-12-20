import { wordsOf } from './pages.mjs';
import { reportOf } from './reports.mjs';
import { Refusal, composeMail, sendMail } from './smtp.mjs';

// A board's reports sent by email (#3704, store/report-emails.mjs): each report due, told as ../reports.mjs tells it to a
// rule's card, on the clock of the zone its person chose it in, with a link to each card and to the board on the install,
// in English (ADR 0070). One email to each address it goes to. A report sent, or refused for good by the service, is due
// again a day, week or month on; one the service could not be reached for is tried again on the next pass.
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
 return {subject:t('reportEmailSubject',due.board.name,name),text:[description,'',t('reportEmailFooter',due.board.name),...board?[board]:[]].join('\n')};
}

/**
 * One pass: every report email due, sent. @param {{store:Pick<import('./routes/requests.mjs').BoardStore,'reportsDue'|'reportEmailed'>,
 * settings:Settings,origin:string,send?:typeof sendMail}} options @returns {Promise<number>} emails sent
 */
export async function reportMailOut({store,settings,origin,send=sendMail}) {
 let sent=0;
 for(const due of await store.reportsDue()) {
  const {subject,text}=reportMail(due,origin);
  let lasting=true;
  for(const to of due.to) {
   try {
    await send(settings,{to,message:composeMail({from:settings.from,to,subject,text})});
    sent++;
   } catch(error) {
    console.error(`Sending a report email failed: ${/** @type {Error} */(error).message}`);
    // The service not reached: tried again on the next pass. One address refused for good does not hold back the rest.
    if(!(error instanceof Refusal&&error.lasting)) lasting=false;
   }
  }
  if(lasting) await store.reportEmailed(due.company,due.board.id,due.person,due.what,due.chosenAt);
 }
 return sent;
}
