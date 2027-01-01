'use server';
import { withActionLog, logActionFailure } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionPermission } from '@/lib/route-permissions.mjs';
import { forgetOwnerMarks } from '@/lib/owner-marks.mjs';
import { roleAtLeast, roleOrder } from '@/lib/member-roles.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { memberRefusal } from '@/lib/member-refusal.mjs';
import type { MemberChange, MemberChangeAnswer } from './team-table';

const refused='memberChangeFailed';

// A Member's Role changed, or the Member removed, from the Team table in Settings › Members and the Team dialog (#931,
// #1351). The action's permission (lib/route-permissions.mjs) is read with the Role now, and the database judges each
// change again: only an Administrator changes or removes an Administrator, a Manager never changes their own row
// (guard_member, #774), and the last Administrator stays (guard_member). A row the caller may not change is no row to
// them, so a change that reaches none is refused too. The members trigger writes every change in the Company log. The
// answer is a catalogue key, never the database's text; '' when it was saved. A refusal says what happened (#3465,
// lib/member-refusal.mjs): the reader's Role no longer allows it, the Member is no longer in the team, or the row is not
// as it was drawn. A Role change names the Role the row was drawn with (`from`), so a Save from a tab drawn before
// another changed that Role never replaces it unseen: it reaches no row, and the table is drawn again.
export const changeMember=withActionLog('changeMember',async function changeMember(company:string,person:string,change:MemberChange):Promise<MemberChangeAnswer> {
 const db=await supabase();
 const op=change?.op;
 if(!isUuid(company)||!isUuid(person)||(op!=='update'&&op!=='remove')) return refused;
 if(op==='update'&&(!roleOrder.includes(change.role)||(change.from!==undefined&&!roleOrder.includes(change.from)))) return refused;
 // A Role that could not be read is a failure, not a refusal: only a Role read and found short is told so.
 const may=await actionPermission(db,'changeMember',company,op);
 if(may!=='allowed') return may==='refused'?'memberNotAllowedNow':refused;
 // Whether the Member is an Administrator before the change, so one who stops being one has their marks taken off (#886).
 const {data:before,error:unread}=await db.from('members').select('role').eq('company_id',company).eq('person_id',person).is('removed_at',null).maybeSingle();
 if(unread) { logActionFailure('changeMember',{code:unread.code,message:'the Member was not read'}); return refused; }
 if(!before) return 'memberGone';
 if(op==='update'&&change.from&&before.role!==change.from) return 'memberRowChanged';
 const {error}=op==='remove'
  ?await db.rpc('remove_member',{target_company:company,target_person:person})
  :await db.from('members').update({role:change.role}).eq('company_id',company).eq('person_id',person).eq('role',before.role).is('removed_at',null).select('person_id').single();
 if(error) {
  logActionFailure('changeMember',{code:error.code,message:op==='remove'?'remove_member refused':'the Role was not changed'});
  return error.message?.includes('last owner')?'theLastOwnerCannotBeRemovedOrHave':memberRefusal(error)??refused;
 }
 // An Administrator who is one no more: every Agent's plugin forgets their sessions, so their next ask to make an Agent,
 // or to start an App's sign-in, is refused, in a Conversation already open too (lib/owner-marks.mjs). A mark not taken
 // off now ends after its short life.
 // A Manager's marks let the main Agent's Pause tool alone (#5938), and go the same way.
 if(roleAtLeast(before.role,'manager')&&(op==='remove'||!roleAtLeast(change.role,before.role))) {
  // The change is saved by now: a cleanup that throws is logged, as one that fails is, and the change still stands.
  try {
   const forgotten=await forgetOwnerMarks(db,{company,person});
   if(forgotten.state!=='forgotten') logActionFailure('changeMember',new Error(`Owner marks not taken off the Agents' plugins: ${forgotten.state}`));
  } catch(cleanupError) { logActionFailure('changeMember',cleanupError); }
 }
 return '';
});

// A Member leaves the Company (#3704, Settings › Members): their own row ends (public.leave_company), as an Administrator's
// removal of them would. The last Administrator is refused by the database and told so; an Administrator who leaves has
// their marks taken off the Agents' plugins, as when one is removed (#886). '' when they left, else a catalogue key.
export const leaveCompany=withActionLog('leaveCompany',async function leaveCompany(company:string):Promise<''|'leaveCompanyLast'|'leaveCompanyFailed'> {
 const db=await supabase();
 if(!isUuid(company)) return 'leaveCompanyFailed';
 if(await actionPermission(db,'leaveCompany',company)!=='allowed') return 'leaveCompanyFailed';
 const {data:{user}}=await db.auth.getUser();
 if(!user) return 'leaveCompanyFailed';
 const {data:before}=await db.from('members').select('role').eq('company_id',company).eq('person_id',user.id).is('removed_at',null).maybeSingle();
 const {error}=await db.rpc('leave_company',{c:company});
 if(error) {
  logActionFailure('leaveCompany',{code:error.code,message:'leave_company refused'});
  return error.message?.includes('last owner')?'leaveCompanyLast':'leaveCompanyFailed';
 }
 if(roleAtLeast(before?.role,'manager')) { try { await forgetOwnerMarks(db,{company,person:user.id}); } catch(cleanup) { logActionFailure('leaveCompany',cleanup); } }
 return '';
});
