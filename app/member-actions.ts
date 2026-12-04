'use server';
import { withActionLog, logActionFailure } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { forgetOwnerMarks } from '@/lib/owner-marks.mjs';
import { roleOrder } from '@/lib/member-roles.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import type { MemberChange } from './team-table';

type MemberChangeAnswer=''|'theLastOwnerCannotBeRemovedOrHave'|'couldNotSaveTheChangeCheckPermissionsAnd';

// A Member's Role changed, or the Member removed, from the Team table in Settings › Members and the Team dialog (#931,
// #1351). The action's permission (lib/route-permissions.mjs) is read with the Role now, and the database judges each
// change again: only an Administrator changes or removes an Administrator, a Manager never changes their own row
// (guard_member, #774), and the last Administrator stays (guard_member). A row the caller may not change is no row to
// them, so a change that reaches none is refused too. The members trigger writes every change in the Company log. The
// answer is a catalogue key, never the database's text; '' when it was saved.
export const changeMember=withActionLog('changeMember',async function changeMember(company:string,person:string,change:MemberChange):Promise<MemberChangeAnswer> {
 const db=await supabase();
 const op=change?.op;
 if(!isUuid(company)||!isUuid(person)||(op!=='update'&&op!=='remove')) return 'couldNotSaveTheChangeCheckPermissionsAnd';
 if(op==='update'&&!roleOrder.includes(change.role as typeof roleOrder[number])) return 'couldNotSaveTheChangeCheckPermissionsAnd';
 if(!await actionAllowed(db,'changeMember',company,op)) return 'couldNotSaveTheChangeCheckPermissionsAnd';
 // Whether the Member is an Administrator before the change, so one who stops being one has their marks taken off (#886).
 const {data:before}=await db.from('members').select('role').eq('company_id',company).eq('person_id',person).is('removed_at',null).maybeSingle();
 if(!before) return 'couldNotSaveTheChangeCheckPermissionsAnd';
 const {error}=op==='remove'
  ?await db.rpc('remove_member',{target_company:company,target_person:person})
  :await db.from('members').update({role:change.role}).eq('company_id',company).eq('person_id',person).is('removed_at',null).select('person_id').single();
 if(error) {
  logActionFailure('changeMember',{code:error.code,message:op==='remove'?'remove_member refused':'the Role was not changed'});
  return error.message?.includes('last owner')?'theLastOwnerCannotBeRemovedOrHave':'couldNotSaveTheChangeCheckPermissionsAnd';
 }
 // An Administrator who is one no more: every Agent's plugin forgets their sessions, so their next ask to make an Agent,
 // or to start an App's sign-in, is refused, in a Conversation already open too (lib/owner-marks.mjs). A mark not taken
 // off now ends after its short life.
 if(before.role==='owner'&&(op==='remove'||change.role!=='owner')) {
  const forgotten=await forgetOwnerMarks(db,{company,person});
  if(forgotten.state!=='forgotten') logActionFailure('changeMember',new Error(`Owner marks not taken off the Agents' plugins: ${forgotten.state}`));
 }
 return '';
});
