import { NextRequest, NextResponse } from 'next/server';
import { setupAdmin, setupIsOpen } from '@/lib/first-run';
import { firstRunInput } from '@/lib/first-run-input.mjs';
import { setupCodeMatches } from '@/lib/setup-code.mjs';
import { i18n } from '@/lib/i18n.mjs';
import { passwordProblem } from '@/lib/password.mjs';
import { supabase } from '@/lib/supabase';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { appUrl } from '@/lib/app-origin.mjs';
import { holdFirstZone } from '@/lib/first-zone.mjs';
import { cappedForm } from '@/lib/request-body.mjs';
import { linkRefusal } from '@/app/join/link-refusal';
import { authTrouble, typedFragment } from '@/lib/first-run-answer.mjs';

// Setup that closed meanwhile, in another tab or by a first press whose answer was lost: the browser goes on to first
// run's own page, which says so and leads in.
const closed=()=>linkRefusal(i18n().t('setupDone'),'/first-run');

// The account that has this email, of the few there are while nobody is a Person here.
async function accountOf(admin:ReturnType<typeof setupAdmin>,email:string) {
 const {data,error}=await admin.auth.admin.listUsers({perPage:1000});
 if(error) logActionFailure('first_run_left_over_account',{name:error.name,code:error.code,status:error.status});
 return data?.users.find(user=>user.email?.toLowerCase()===email)?.id;
}

export async function POST(request:NextRequest) {
 if(!await setupIsOpen()) {
  logActionFailure('first_run_setup_closed',new Error('Setup closed at start'));
  return closed();
 }
 // The form is read only up to its limit (#778): a larger body is refused before it is read.
 const form=await cappedForm(request,16000);
 if(!form) return new NextResponse(null,{status:413});
 const code=form.get('code');
 // Only the link the installer printed opens setup (issue #50): nothing is created without its code.
 if(!setupCodeMatches(code)) {
  logActionFailure('first_run_wrong_code',new Error('Setup code missing or wrong'));
  return new NextResponse(i18n().t('setupNeedsLink'),{status:403,headers:{'content-type':'text/plain; charset=utf-8'}});
 }
 // The page asks whether its link's code is right before it shows the form; the answer creates nothing.
 if(form.get('check')==='1') return new NextResponse(null,{status:204});
 const input=firstRunInput(form);
 // Back to the form with the code in the fragment, as the setup link carries it, so the next request does not. The names
 // and email typed go back in it too (#3466); no request or log carries a fragment. A password problem gets its own
 // message; the password itself never leaves this request except to the auth service.
 const again=(problem:string)=>NextResponse.redirect(appUrl(`/first-run?invalid=${problem}#${typedFragment(String(code),form)}`),303);
 if(!input) {
  logActionFailure('first_run_invalid_input',new Error('Invalid setup input'));
  return again(passwordProblem(form.get('password'),form.get('confirm') ?? '') ?? '1');
 }
 const admin=setupAdmin();
 const {data:created,error}=await admin.auth.admin.createUser({email:input.email,password:input.password,email_confirm:true});
 let id=created?.user?.id, leftOver=false;
 if(error || !id) {
  logActionFailure('first_run_createUser',error?{name:error.name,code:error.code,status:error.status,message:error.message.replace(/\S+@\S+/g,'[redacted]')}:new Error('Auth returned no user'));
  if(!await setupIsOpen()) {
   logActionFailure('first_run_setup_closed_after_createUser',new Error('Setup closed after Auth failure'));
   return closed();
  }
  // Setup is open, so nobody is a Person here yet: an account that has the email is one an earlier press made before the
  // server stopped, and the setup code's holder carries on with it. Without this, that email could never finish setup.
  if(error?.code==='email_exists') id=await accountOf(admin,input.email);
  if(!id) return again(error&&authTrouble(error)?'failed':'1');
  leftOver=true;
 }
 const {data:slug,error:failure}=await admin.rpc('complete_setup',{person:id,person_name:input.name,company_name:input.company,language:'en'});
 if(failure || !slug) {
  logActionFailure(failure?'complete_setup':'first_run_empty_slug',failure ?? new Error('Setup returned no company slug'));
  // An account this request did not make is never deleted: another press may just have finished setup with it.
  const {error:cleanup}=leftOver?{error:null}:await admin.auth.admin.deleteUser(id);
  // An account that stayed is the one the next press carries on with.
  if(cleanup) logActionFailure('first_run_cleanup',new Error('Setup account cleanup failed'));
  return await setupIsOpen()?again('failed'):closed();
 }
 if(leftOver) {
  const {error:password}=await admin.auth.admin.updateUserById(id,{password:input.password,email_confirm:true});
  if(password) logActionFailure('first_run_left_over_password',{name:password.name,code:password.code,status:password.status});
 }
 await holdFirstZone(admin,{slug,zone:form.get('timezone')});
 // The Owner is signed in with the password just chosen, so no email step is needed. Should that fail, setup is still done
 // and the sign-in page opens on the new Company's home.
 const next=`/c/${slug}/chats`, db=await supabase();
 const {error:signIn}=await db.auth.signInWithPassword({email:input.email,password:input.password});
 if(signIn) {
  logActionFailure('first_run_signIn',{name:signIn.name,code:signIn.code,status:signIn.status,message:signIn.message.replace(/\S+@\S+/g,'[redacted]')});
  return NextResponse.redirect(appUrl(`/sign-in?next=${encodeURIComponent(next)}`),303);
 }
 return NextResponse.redirect(appUrl(next),303);
}
