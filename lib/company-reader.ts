import { cache } from 'react';
import { headers } from 'next/headers';
import { personRow, signedInUser, supabase } from './supabase';
import { once } from './shared-reads.mjs';
import { mustRead } from './read-failed';
import { photoHref } from './person-profile.mjs';
import { roleAtLeast } from './member-roles.mjs';
import { companyMembers, companyPageReads, startCompanyPageReads } from './company-page-reads';
import { tokenClaims } from './session-token.mjs';
import { notesActivity, touchMemberActivity } from './member-activity.mjs';
import { byName, readToldApart } from './same-name.mjs';
import { compareNames } from './arabic-search.mjs';

type ReaderCompany={id:string,slug:string,name:string,work_mode:string|null,logo?:string|null};

/** Where the page tells a removed Member so, with the way to sign out (#3405). */
export const removedHref=(company:string)=>`/no-company?removed=${encodeURIComponent(company)}`;

// The signed-in person, the Companies they belong to and the one the address names, read together once per request;
// signed out it is null, and a Company they do not belong to has no `company`, but `removed` names it when they were
// removed from it (#3405). The Company's page reads go out with them (lib/company-page-reads, #3672): the frame's read and
// the page take theirs from it once the sign-in check names the person.
export const companyOf=cache(async(slug:string)=>{ const db=await supabase(); return once(db,`companyOf:${slug}`,()=>companyOfWith(db,slug)); });
// Asked once too for a request answered as one (lib/one-request.mjs), where React's cache keeps nothing: the frame's read by its route (#5783).
async function companyOfWith(db:Awaited<ReturnType<typeof supabase>>,slug:string) {
 startCompanyPageReads(db,slug);
 // The person's own row (lib/supabase personRow) goes out with the sign-in check, by the id their session's token names
 // (#3672): companyReader keeps it only once the check confirms that id, which then reads the same, kept read.
 const {data:{session}}=await db.auth.getSession();
 const named=tokenClaims(session?.access_token)?.sub;
 if(named) void personRow(named);
 const [{data:{user}},companiesRead]=await Promise.all([signedInUser(),db.from('companies').select('id,slug,name,work_mode,logo').order('name')]);
 if(!user) return null;
 const companies=((mustRead(companiesRead,'companies')||[]) as ReaderCompany[]).sort((one,other)=>compareNames(one.name,other.name));
 const company=companies.find(c=>c.slug===slug);
 const removed=company?null:await db.rpc('removed_company',{target_slug:slug}).then(({data,error})=>!error&&typeof data==='string'&&data?data:null,()=>null);
 return {user,companies,company,removed};
}

// Who reads a Company's page (#789): companyOf with their name, their Role there and what it lets them do (manage the
// Company, write in its chats). Both are their Role's, as the database's can_manage_company (Administrator or Manager)
// and conversation_can_write (any Role but Viewer) read it from the same Member row (#3672): a screen offers what the
// Role reaches (lib/member-roles roleAtLeast), and the database stays the gate of every write. Worked out once per request, so the
// Company's layout (its Shell) and the page under it share one read of each. A page that has more to read first starts
// it beside its own reads and awaits it with them. `installOwner` is whether they made the install (#915), whatever
// their Role here (#917): Update ready, Update now and Backup are theirs alone.
export const companyReader=cache(async(slug:string)=>{
 const of=await companyOf(slug);
 if(!of) return null;
 const {user,company}=of;
 if(!company) return {...of,removed:of.removed,person:null,role:'',manage:false,canWrite:false,installOwner:false,faces:[],people:[]};
 const db=await supabase();
 // The Members and whether the reader made the install come with the Company's page reads (#3672); each is read on its
 // own only when those failed.
 const reads=await companyPageReads(db,company.id);
 const [{data:person},membersRead,installOwnerRead]=await Promise.all([
  // The person's own row (lib/supabase personRow).
  personRow(user.id),
  // The Company's Members (#3418, #3672), each with their Role and their photo: the reader's own row is their Role here,
  // and every Member's face is drawn wherever their initial was (app/person-face.tsx). Every Member is read, a photo or
  // not, so a face found by a name alone is found only when no other Member of this Company has it. One read for both:
  // a Member may read every Member of their Company (public.members' member_read), and a read that fails is the
  // reader's membership not read, which the page cannot be drawn without.
  // Read once for the request, which the sidebar's recent chats share (lib/company-page-reads companyMembers, #3945).
  companyMembers(db,company.id),
  reads?reads.install_owner===true:db.rpc('is_install_owner').then(({data,error})=>!error&&data===true),
 ]);
 const members=(mustRead(membersRead,'membership')||[]) as unknown as {person_id:string,role:string,people:{id:string,name:string,photo:string|null}|null}[];
 const role=String(members.find(member=>member.person_id===user.id)?.role||'');
// #3704: a Member opening a page of their Company is noted as active (lib/member-activity.mjs), once in five minutes, never awaited;
 // a render the install asks for itself, carrying its own key, notes nobody (#3766).
 if(role&&await notesActivity(await headers())) void touchMemberActivity(db,company.id,user.id);
 const manage=roleAtLeast(role,'manager'), canWrite=roleAtLeast(role,'contributor');
 const own=person as {name:string,photo:string|null,reduce_motion?:boolean,show_suggestions?:boolean}|null;
 const faces=members.flatMap(({people:row})=>row?[{id:row.id,name:row.name,photo:photoHref(row.id,row.photo)}]:[]);
 // The people an Administrator chooses among (the sidebar's People and All conversations'), by name, two of one told apart.
 const people=roleAtLeast(role,'owner')?byName(await readToldApart(db,faces)):faces;
 return {...of,person:own?{name:own.name,photo:photoHref(user.id,own.photo),reduceMotion:own.reduce_motion===true,showSuggestions:own.show_suggestions!==false}:null,role,manage,canWrite,installOwner:installOwnerRead,faces,people};
});
