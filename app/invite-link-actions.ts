'use server';
import { withActionLog, logActionFailure } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { appUrl } from '@/lib/app-origin.mjs';
import { generateLinkSecret, inviteLink, linkSecretHash } from '@/lib/company-link.mjs';
import { inviteRoleKeys, roleNames } from '@/lib/member-roles.mjs';
import { emailOf, noteOf, sendInvite } from '@/lib/invite-mail.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { i18n } from '@/lib/i18n.mjs';
import { cancelAnswer, type CancelAnswer } from '@/lib/invite-link-cancel';

const roles=new Set(inviteRoleKeys);
const refusals:Record<string,string>={inviteLinkLabel:'inviteLinkNameEmpty'};

// An Administrator makes an Invite link from the Team page (#950, ADR 0019). The secret is made here and its hash alone
// goes to the database, with the Administrator's own session so make_invite_link checks who asks; the link itself
// comes back once, to be copied, and is kept nowhere. The answer's error is a catalogue key, never the database's text.
//
// With the Person's email the link is also sent to them, with the Administrator's own note (#3704, lib/invite-mail.mjs): the
// invitation is the same link, Role and Agents, only carried by email too. The link is made first and stands whatever the
// email does; `mail` says what became of it: 'sent', 'notSet' (the install has no sending service) or 'notSent'. Neither
// the address nor the note is kept.
type InviteExtra={email?:string,note?:string};
type MadeLink={link?:string,error?:string,mail?:'sent'|'notSet'|'notSent'};
export const makeInviteLink=withActionLog('makeInviteLink',async function makeInviteLink(company:string,label:string,role:string,agents:string[],extra?:InviteExtra):Promise<MadeLink> {
 const db=await supabase();
 if(!await actionAllowed(db,'makeInviteLink',company)) return {error:'inviteLinkFailed'};
 if(!String(label??'').trim()) return {error:'inviteLinkNameEmpty'};
 if(!roles.has(role) || !Array.isArray(agents) || agents.some(agent=>!isUuid(agent))) return {error:'inviteLinkFailed'};
 const email=emailOf(extra?.email), note=noteOf(extra?.note);
 if(email===null) return {error:'inviteLinkEmailInvalid'};
 if(note===null) return {error:'inviteLinkNoteInvalid'};
 // A note with nowhere to go is a mistake the Administrator is told of, not a note thrown away.
 if(note&&!email) return {error:'inviteLinkNoteNeedsEmail'};
 const secret=generateLinkSecret();
 const {error}=await db.rpc('make_invite_link',{c:company,label,link_role:role,agents,link_hash:linkSecretHash(secret)});
 if(error) {
  if(Object.hasOwn(refusals,error.message)) return {error:refusals[error.message]};
  logActionFailure('makeInviteLink',{code:error.code,message:'make_invite_link refused'});
  return {error:'inviteLinkFailed'};
 }
 const link=inviteLink(appUrl('/').origin,secret);
 if(!email) return {link};
 const [{data:named},{data:{user}}]=await Promise.all([db.from('companies').select('name').eq('id',company).maybeSingle(),db.auth.getUser()]);
 const {data:person}=user?await db.from('people').select('name').eq('id',user.id).maybeSingle():{data:null};
 const {t}=i18n();
 const mail=await sendInvite({to:email,inviter:String(person?.name||t('inviteMailSomeone')),company:String(named?.name||t('inviteMailTheCompany')),role:roleNames[role]??role,link,note});
 return {link,mail};
});

// An Administrator cancels a pending Invite link from the Team table (#951): cancel_invite_link checks the Administrator
// again, marks only a link still unused, not cancelled and not ended, and writes the Company log. The answer says what
// happened (#3401): `cancelled`, `used` with the name of the Member who joined with it, or `ended` (already cancelled or
// past its end), so a press on a link spent in the meantime never reads as a cancel; or an error's catalogue key.
export const cancelInviteLink=withActionLog('cancelInviteLink',async function cancelInviteLink(company:string,link:string):Promise<CancelAnswer> {
 const db=await supabase();
 if(!await actionAllowed(db,'cancelInviteLink',company)) return {error:'inviteLinkCancelFailed'};
 if(!isUuid(link)) return {error:'inviteLinkCancelFailed'};
 const {data,error}=await db.rpc('cancel_invite_link',{c:company,link});
 if(error) {
  logActionFailure('cancelInviteLink',{code:error.code,message:'cancel_invite_link refused'});
  return {error:'inviteLinkCancelFailed'};
 }
 return cancelAnswer(data);
});
