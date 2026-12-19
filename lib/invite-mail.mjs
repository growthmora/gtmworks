import { composeMail, emailAddress, mailSettings, sendMail } from '../addons/plan-board/smtp.mjs';

// An Invite link sent by email with a note (#3704, Hermes's answer on the issue: invite by email "uses the existing invite
// and Role path"). The Administrator makes the Invite link as before (public.make_invite_link, ADR 0019); when they also
// write the Person's email, the link goes to it with the Administrator's own note, so nothing about who may join or as which
// Role changes: the link still works once, ends in 7 days, and never gives the Administrator Role. The mail goes through the
// install's sending service, the one the Plan board's email notifications use (addons/plan-board/smtp.mjs, set in the
// environment of the process that sends); with none set, or a service that refuses, the link stands and the Administrator is
// told to send it themselves. The note and the address are kept nowhere: not in the database, not in the log.

/** The longest note, in characters: a few sentences. */
export const longestNote=500;

/**
 * The note as it is sent: plain text, its lines kept, control characters dropped, trimmed; '' for none, null for one that is
 * too long or not text. @param {unknown} value
 */
export function noteOf(value) {
 if(value===undefined||value===null) return '';
 if(typeof value!=='string') return null;
 const said=value.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029]/g,'').replace(/\n{3,}/g,'\n\n').trim();
 return [...said].length<=longestNote?said:null;
}
/** The email as it is sent to: trimmed, one address; '' for none, null for something that is not an address. @param {unknown} value */
export function emailOf(value) {
 if(value===undefined||value===null) return '';
 if(typeof value!=='string') return null;
 const said=value.trim();
 return said===''?'':emailAddress(said);
}

/**
 * The words of the invitation: its subject and its plain text, in English (ADR 0070). The note is quoted as the sender wrote
 * it, after who they are, and the link last, on a line of its own.
 * @param {{inviter:string,company:string,role:string,link:string,note:string}} invitation
 */
export function inviteMail({inviter,company,role,link,note}) {
 const lines=[`${inviter} invited you to join ${company} on gtmworks as ${role}.`,''];
 if(note) lines.push(`${inviter} wrote:`,...note.split('\n').map(line=>`> ${line}`.trimEnd()),'');
 lines.push('Open this link to join. It works once and ends in 7 days:',link,'','If you were not expecting this, you can ignore this email: nothing happens until the link is opened.');
 return {subject:`${inviter} invited you to ${company} on gtmworks`,text:lines.join('\n')};
}

/**
 * Sends the invitation. 'sent' when the sending service took it, 'notSet' when the install has none, 'notSent' when it refused or
 * did not answer. @param {{to:string,inviter:string,company:string,role:string,link:string,note:string}} invitation
 * @param {{settings?:ReturnType<typeof mailSettings>,send?:typeof sendMail}} [how] a test's own service
 * @returns {Promise<'sent'|'notSet'|'notSent'>}
 */
export async function sendInvite({to,...invitation},{settings=mailSettings(),send=sendMail}={}) {
 if(!settings) return 'notSet';
 const {subject,text}=inviteMail(invitation);
 try {
  await send(settings,{to,message:composeMail({from:settings.from,to,subject,text})});
  return 'sent';
 } catch { return 'notSent'; }
}
