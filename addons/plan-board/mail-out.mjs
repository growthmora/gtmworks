import { wordsOf } from './pages.mjs';
import { noteQuote, noteSaid } from './public/page/note-words.js';
import { composeMail, sendMail } from './smtp.mjs';

// Each person's notifications sent by email (#1396, spec #1365 story 90), through the install's sending service
// (smtp.mjs): as the store says they are due (store/email.mjs mailDue), one email for each person with every
// notification due, grouped by board, each with a comment's own words and a link to its card or board on the install, in the person's language.
// A notification sent, or refused for good by the service (a 5xx answer, such as a mailbox that does not exist), is
// not sent again; one the service could not be reached for is tried again on the next pass, until it is a day old.
/** @typedef {import('./store/frame.mjs').Note} Note */
/** @typedef {NonNullable<ReturnType<typeof import('./smtp.mjs').mailSettings>>} Settings */

/**
 * One person's email of their notifications: its subject (the notification's own sentence when it is one, else how many)
 * and its text, a block for each board with a line and a link for each notification, and how to change them.
 * @param {{slug:string,language:'en'|'ar',notes:Note[]}} due @param {string} origin the install's address, or '' for none
 */
export function notesMail({slug,language,notes},origin) {
 const t=wordsOf(language);
 const at=(/** @type {string} */ path)=>origin?`${origin}/c/${slug}/plan/${path}`:'';
 /** @type {Map<string,string[]>} */
 const boards=new Map();
 for(const note of notes) {
  const {text,path}=noteSaid(note,t);
  const lines=boards.get(note.board.id)??[t('noteBoardGroup',note.board.name)];
  // A comment's own words, as the bell quotes them.
  const quoted=typeof note.about?.text==='string'&&note.about.text.trim()?noteQuote(note.about.text).trim().split('\n').map(line=>`  > ${line}`):[];
  lines.push(`- ${text}`,...quoted,...at(path)?[`  ${at(path)}`]:[]);
  boards.set(note.board.id,lines);
 }
 const text=[...[...boards.values()].flatMap(lines=>[...lines,'']),t('emailFooter'),...origin?[at('')]:[]].join('\n');
 const subject=notes.length===1?noteSaid(notes[0],t).text:t('emailSubjectMany',String(notes.length));
 return {subject,text};
}

/**
 * Sends one email through the install's service: what routes/email.mjs sends a person (their board's address).
 * @param {Settings} settings @returns {import('./routes/email.mjs').Mail}
 */
export const mailer=settings=>(to,{subject,text,language})=>sendMail(settings,{to,message:composeMail({from:settings.from,to,subject,text,language})});

/**
 * One pass: every email due, sent. @param {{store:Pick<import('./routes/requests.mjs').BoardStore,'mailDue'|'mailed'>,
 * settings:Settings,origin:string,period:number,send?:typeof sendMail}} options @returns {Promise<number>} emails sent
 */
export async function mailOut({store,settings,origin,period,send=sendMail}) {
 let sent=0;
 for(const due of await store.mailDue({period})) {
  const {subject,text}=notesMail(due,origin);
  const ids=due.notes.map(note=>note.id);
  try {
   await send(settings,{to:due.email,message:composeMail({from:settings.from,to:due.email,subject,text,language:due.language})});
   await store.mailed(due.company,ids);
   sent++;
  } catch(error) {
   const said=/** @type {Error} */(error).message;
   console.error(`Sending a notification email failed: ${said}`);
   // Refused for good by the service: not tried again.
   if(/refused: 5\d\d/.test(said)) await store.mailed(due.company,ids);
  }
 }
 return sent;
}
