import { cache } from 'react';
import { signedInUser, supabase } from './supabase';
import { mustRead } from './read-failed';
import { photoHref } from './person-profile.mjs';

type ReaderCompany={id:string,slug:string,name:string,work_mode:string|null};

// The signed-in person, the Companies they belong to and the one the address names, read together once per request;
// signed out it is null, and a Company they do not belong to has no `company`.
export const companyOf=cache(async(slug:string)=>{
 const db=await supabase();
 const [{data:{user}},companiesRead]=await Promise.all([signedInUser(),db.from('companies').select('id,slug,name,work_mode').order('name')]);
 if(!user) return null;
 const companies=(mustRead(companiesRead,'companies')||[]) as ReaderCompany[];
 return {user,companies,company:companies.find(c=>c.slug===slug)};
});

// Who reads a Company's page (#789): companyOf with their name, their Role there and what it lets them do (manage the
// Company, write in its chats; the database decides both). Worked out once per request, so the
// Company's layout (its Shell) and the page under it share one read of each. A page that has more to read first starts
// it beside its own reads and awaits it with them. `installOwner` is whether they made the install (#915), whatever
// their Role here (#917): Update ready, Update now and Backup are theirs alone.
export const companyReader=cache(async(slug:string)=>{
 const of=await companyOf(slug);
 if(!of) return null;
 const {user,company}=of;
 if(!company) return {...of,person:null,role:'',manage:false,canWrite:false,installOwner:false,faces:[]};
 const db=await supabase();
 const [{data:person},membershipRead,manage,canWrite,installOwnerRead,photosRead]=await Promise.all([
  db.from('people').select('name,photo').eq('id',user.id).single(),
  db.from('members').select('role').eq('company_id',company.id).eq('person_id',user.id).is('removed_at',null).maybeSingle(),
  db.rpc('can_manage_company',{target:company.id}).then(({data})=>!!data),
  db.rpc('conversation_can_write',{c:company.id}).then(({data})=>data===true),
  db.rpc('is_install_owner').then(({data,error})=>!error&&data===true),
  // The Company's Members with their photos (#3418), drawn wherever their initial was (app/person-face.tsx). Every Member
  // is read, a photo or not, so a face found by a name alone is found only when no other Member of this Company has it.
  // A read that fails draws every initial, as before photos.
  db.from('members').select('people(id,name,photo)').eq('company_id',company.id).is('removed_at',null).then(({data})=>data||[]),
 ]);
 const role=String(mustRead(membershipRead,'membership')?.role||'');
 const own=person as {name:string,photo:string|null}|null;
 const faces=(photosRead as unknown as {people:{id:string,name:string,photo:string|null}|null}[]).flatMap(({people:row})=>row?[{id:row.id,name:row.name,photo:photoHref(row.id,row.photo)}]:[]);
 return {...of,person:own?{name:own.name,photo:photoHref(user.id,own.photo)}:null,role,manage,canWrite,installOwner:installOwnerRead,faces};
});
