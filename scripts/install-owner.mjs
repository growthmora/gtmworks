import { createClient } from '@supabase/supabase-js';
import { personByEmail } from '../lib/person-email.mjs';

// `gtmworks install-owner --email <address>` (#2685, vault gtmworks decision 0179) runs this inside the web container: the
// person who holds the server hands the install's ownership (Update now, Backup, each Company's Engine dashboard) to another
// Administrator, the way the former owner can then delete their account. It is a command on the server and never a screen,
// since the Engine dashboard carries a terminal. An email that names no Person, and a Person who is no active Administrator
// of any Company on this install, are refused and nothing changes. Whatever the outcome, it says who owns the install now.
const service=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL||'http://gateway:8080',process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const option=name=>{ const at=process.argv.indexOf(`--${name}`); return at>0?process.argv[at+1]||'':''; };
const sayError=message=>{ console.error(message); process.exitCode=1; };
const email=option('email').trim();

/** The sentence that says who owns the install now: their email, or that none is recorded. */
async function ownerSentence() {
 const {data:person,error}=await service.rpc('install_owner_person');
 if(error) throw new Error(error.message);
 if(!person) return 'This install has no owner recorded.';
 const {data,error:userError}=await service.auth.admin.getUserById(person);
 if(userError) throw new Error(userError.message);
 return `The install owner is ${data?.user?.email||person}.`;
}

try {
 if(!email) sayError('Usage: install-owner.mjs --email <email>');
 else {
  const person=await personByEmail(service,email);
  if(!person) sayError(`No Person on this install has the email ${email}. Nothing was changed. ${await ownerSentence()}`);
  else {
   const {error}=await service.rpc('set_install_owner',{person:person.id});
   if(error) sayError(error.message==='installOwnerNotAdministrator'
    ?`${person.email} is not an Administrator of a Company on this install. Nothing was changed. ${await ownerSentence()}`
    :`The install was not handed to ${person.email}: ${error.message}`);
   // The write names whom it made the owner: nothing is read back, so a failed read can never report a done handover as
   // not done (#2992).
   else process.stdout.write(`The install owner is ${person.email}. Update now, Backup and each Company's Engine dashboard are theirs.\n`);
  }
 }
} catch(error) {
 sayError(`The install was not handed on: ${error.message}`);
}
