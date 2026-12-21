'use server';
import { withActionLog } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';

// What the open Members page polls while its Administrator or Manager looks at it (#3993): the Company's active Members,
// the Administrator's pending Invite links, and the links they made that a Person has joined with. A read that fails is
// left out of the answer, so the page keeps what it shows and asks again on the next poll.
type LiveMember={person_id:string,role:string,people:{name:string|null}|null};
type LiveLink={id:string,label:string,role:string,made_by_name:string|null,ends_at:string,agents:string[]};
type LiveJoin={link:string,label:string,role:string,person_name:string,used_at:string};
type MembersLive={members?:LiveMember[],links?:LiveLink[],joins?:LiveJoin[]};
export const readMembersLive=withActionLog('readMembersLive',async function readMembersLive(company:string):Promise<MembersLive> {
 const db=await supabase();
 const {data:{user}}=await db.auth.getUser();
 if(!await actionAllowed(db,'readMembersLive',company,undefined,user?.id)) return {};
 const {data:member}=user?await db.from('members').select('role').eq('company_id',company).eq('person_id',user.id).is('removed_at',null).maybeSingle():{data:null};
 const owner=roleAtLeast(member?.role,'owner');
 const [members,links,joins]=await Promise.all([
  db.from('members').select('person_id,role,people(name)').eq('company_id',company).is('removed_at',null).then(({data,error})=>error?undefined:(data||[]) as unknown as LiveMember[]),
  // Only an Administrator reads the pending and joined links; a Manager's poll leaves them out.
  owner?db.rpc('pending_invite_links',{c:company}).then(({data,error})=>error?undefined:(data||[]) as unknown as LiveLink[]):Promise.resolve(undefined),
  owner?db.rpc('invite_link_joins',{c:company}).then(({data,error})=>error?undefined:(data||[]) as unknown as LiveJoin[]):Promise.resolve(undefined),
 ]);
 return {...(members?{members}:{}),...(links?{links}:{}),...(joins?{joins}:{})};
});
