import { NextRequest, NextResponse } from 'next/server';
import { setupAdmin } from '@/lib/first-run';
import { inviteLinkInput } from '@/lib/first-run-input.mjs';
import { linkSecretHash, linkSecretShape } from '@/lib/company-link.mjs';
import { i18n } from '@/lib/i18n.mjs';
import { passwordProblem } from '@/lib/password.mjs';
import { supabase } from '@/lib/supabase';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { appUrl } from '@/lib/app-origin.mjs';
import { cappedForm } from '@/lib/request-body.mjs';
import { linkRefusal } from '@/app/join/link-refusal';
import { authTrouble, typedFragment } from '@/lib/first-run-answer.mjs';

// Sending an Invite link's form (#950, ADR 0019) makes the new Person's account, makes them a Member of the link's
// Company with its Role and Agents, and signs them in. A Person who already has an account signs in first, on the same
// page, and the session that reaches this route is the one that joins (#952): no second account is made. The account an
// ended email invitation left unused is taken over by the create step instead of refused (#966). A Person who is
// already an active Member is told so and nothing changes; the link stays unused (#775). The link is spent by this
// request, in claim_invite_link's one transaction, never by opening the page: the page's check (check=1) only asks
// whether it is open, so a link preview fetching the page uses nothing. Only the link's hash is held here, so no log or
// address receives its secret.
// A Guest link (#1371) is claimed the same way and makes a Guest of the Company, whom it sends to the Plan board, the one
// part of gtmworks a Guest reaches.
const refused=()=>linkRefusal(i18n().t('inviteLinkNeedsNew'),'/join');
const redacted=(error:{name:string,code?:string,status?:number,message:string})=>({name:error.name,code:error.code,status:error.status,message:error.message.replace(/\S+@\S+/g,'[redacted]')});

// Whether the signed-in person is the one this used link brought in: nobody else learns that it was ever a link.
async function joinedWith(admin:ReturnType<typeof setupAdmin>,hash:string) {
 const {data:{user}}=await (await supabase()).auth.getUser();
 if(!user) return false;
 const {data,error}=await admin.from('company_links').select('used_by').eq('secret_hash',hash).in('kind',['invite','guest']).maybeSingle();
 if(error) logActionFailure('invite_link_joined',error);
 return data?.used_by===user.id;
}

export async function POST(request:NextRequest) {
 // The form is read only up to its limit (#778): a larger body is refused before it is read.
 const form=await cappedForm(request,16000);
 if(!form) return new NextResponse(null,{status:413});
 const secret=String(form.get('code')||'');
 if(!linkSecretShape.test(secret)) {
  logActionFailure('invite_link_missing',new Error('The Invite link carried no secret'));
  return refused();
 }
 const admin=setupAdmin(), hash=linkSecretHash(secret);
 const {data:open,error}=await admin.rpc('invite_link_open',{link_hash:hash});
 // Back to the form with the secret in the fragment, as the link carries it, so the next request does not. The name and
 // email the person typed go back in the fragment too, so the form shows them again after a refusal (#3466); no request
 // or log carries a fragment. The password never goes back.
 const again=(problem:string)=>appUrl(`/join?invalid=${problem}${form.get('mode')==='signin'?'&mode=signin':''}#${typedFragment(secret,form)}`);
 if(error) {
  logActionFailure('invite_link_read',error);
  if(form.get('check')!=='1') return NextResponse.redirect(again('failed'),303);
  throw new Error('The Invite link could not be read');
 }
 const link=(open as {company:string,role:string,inviter:string|null,agents:string[]|null,label:string|null}[]|null)?.[0];
 if(!link) {
  // The person who joined with it, opening it again from the message it came in, is told so and led in.
  if(await joinedWith(admin,hash)) return form.get('check')==='1'?NextResponse.json({joined:true}):NextResponse.redirect(appUrl('/'),303);
  logActionFailure('invite_link_refused',new Error('The Invite link is unknown, used, cancelled or ended'));
  return refused();
 }
 // The page asks which Company, Role, inviter, Agents and name wait behind its link before it shows the form, and
 // whether the signed-in person is already a Member (an answer that spends nothing). Opening the link never uses it up.
 // A Guest link's label is the email it was made for, not a name, so it is not answered as one (#4008).
 if(form.get('check')==='1') {
  const db=await supabase();
  const {data:{user}}=await db.auth.getUser();
  let member=false;
  if(user) {
   const {data,error:membership}=await admin.rpc('invite_link_member',{link_hash:hash,person:user.id});
   if(membership) logActionFailure('invite_link_member',membership);
   else member=data===true;
  }
  return NextResponse.json({company:link.company,role:link.role,inviter:link.inviter??null,agents:Array.isArray(link.agents)?link.agents:[],label:link.role==='guest'?null:link.label??null,member});
 }
 const landing=(slug:string)=>link.role==='guest'?`/c/${slug}/plan`:`/c/${slug}/chats`;
 // A Person with an account signed in on the page, so the browser sent the form with their session and no password.
 if(form.get('mode')==='signin') {
  const db=await supabase();
  const {data:{user},error:who}=await db.auth.getUser();
  if(who || !user) {
   logActionFailure('invite_link_signin',who?redacted(who):new Error('The signed-in session was not read'));
   return NextResponse.redirect(again('signIn'),303);
  }
  const {data:slug,error:failure}=await admin.rpc('claim_invite_link',{link_hash:hash,person:user.id,person_name:null,language:'en'});
  if(failure || !slug) {
   logActionFailure(failure?'claim_invite_link':'invite_link_empty_slug',failure ?? new Error('The claim returned no company slug'));
   // An active Member is told so by the page's own check of this still-unused link; their Role and Agents are unchanged
   // (#775, #952).
   if(failure?.code==='23505' || /alreadyMember/.test(failure?.message ?? '')) return NextResponse.redirect(appUrl(`/join#code=${secret}`),303);
   if(failure?.code==='55000') return refused();
   return NextResponse.redirect(again('failed'),303);
  }
  return NextResponse.redirect(appUrl(landing(slug)),303);
 }
 const input=inviteLinkInput(form);
 if(!input) {
  logActionFailure('invite_link_invalid_input',new Error('Invalid Invite link input'));
  return NextResponse.redirect(again(passwordProblem(form.get('password'),form.get('confirm') ?? '') ?? '1'),303);
 }
 // Sign-ups stay off: the server's own key makes the account, confirmed, as first run does.
 const {data:created,error:createError}=await admin.auth.admin.createUser({email:input.email,password:input.password,email_confirm:true});
 let person=created?.user?.id, takenOver=false;
 if(createError || !person) {
  logActionFailure('invite_link_createUser',createError?redacted(createError):new Error('Auth returned no user'));
  const exists=createError && (createError.code==='email_exists' || /already (been )?registered|already exists/i.test(createError.message));
  if(!exists) return NextResponse.redirect(again(!createError||authTrouble(createError)?'failed':'1'),303);
  // An ended email invitation leaves its Auth account behind, never used (#966). The server alone asks whether the
  // email's account is such an unused shell; when it is, the account is taken over with the typed password and its
  // email confirmed, as the create above would have made it. Any other account keeps its refusal and its sign-in path.
  const {data:unused,error:asked}=await admin.rpc('invite_link_unused_account',{account_email:input.email});
  if(asked) { logActionFailure('invite_link_unused_account',asked); return NextResponse.redirect(again('emailTaken'),303); }
  if(typeof unused==='string') {
   const {error:takeover}=await admin.auth.admin.updateUserById(unused,{password:input.password,email_confirm:true});
   if(takeover) {
    logActionFailure('invite_link_takeover',redacted(takeover));
    return NextResponse.redirect(again('failed'),303);
   }
   person=unused;
   takenOver=true;
  } else {
   // A former Member the link was made for recovers their own account and keeps one identity (#3994): the database
   // answers whether this email may recover through this link, never a Person active in another Company or another
   // Person than the link names. The link is claimed before the password is set, so a refused claim changes nothing.
   const {data:recover,error:recoverAsked}=await admin.rpc('invite_link_recoverable_account',{link_hash:hash,account_email:input.email});
   if(recoverAsked) logActionFailure('invite_link_recoverable_account',recoverAsked);
   if(recoverAsked || typeof recover!=='string') return NextResponse.redirect(again('emailTaken'),303);
   const {data:recoverSlug,error:claimFailure}=await admin.rpc('claim_invite_link',{link_hash:hash,person:recover,person_name:null,language:'en'});
   if(claimFailure || !recoverSlug) {
    logActionFailure(claimFailure?'claim_invite_link':'invite_link_empty_slug',claimFailure ?? new Error('The claim returned no company slug'));
    if(claimFailure?.code==='55000') return refused();
    return NextResponse.redirect(again('failed'),303);
   }
   const {error:resetError}=await admin.auth.admin.updateUserById(recover,{password:input.password,email_confirm:true});
   if(resetError) {
    logActionFailure('invite_link_recover_password',redacted(resetError));
    return new NextResponse(i18n().t('inviteLinkFailed'),{status:500,headers:{'content-type':'text/plain; charset=utf-8'}});
   }
   const recoveredNext=landing(recoverSlug), recoveredDb=await supabase();
   const {error:recoverSignIn}=await recoveredDb.auth.signInWithPassword({email:input.email,password:input.password});
   if(recoverSignIn) {
    logActionFailure('invite_link_recoverSignIn',redacted(recoverSignIn));
    return NextResponse.redirect(appUrl(`/sign-in?next=${encodeURIComponent(recoveredNext)}`),303);
   }
   return NextResponse.redirect(appUrl(recoveredNext),303);
  }
 }
 const {data:slug,error:failure}=await admin.rpc('claim_invite_link',{link_hash:hash,person,person_name:input.name,language:'en'});
 if(failure || !slug) {
  logActionFailure(failure?'claim_invite_link':'invite_link_empty_slug',failure ?? new Error('The claim returned no company slug'));
  // Nothing half made: the account this request made goes with the claim that failed, and an unused account it took over
  // goes back to unused, without the typed password (#966). Nothing it did not make is deleted.
  const cleanup=takenOver
   ? await admin.rpc('invite_link_release_account',{person}).then(({data,error})=>error || data!==true?'The taken-over account was not put back':null)
   : await admin.auth.admin.deleteUser(person).then(({error})=>error?'The new account cleanup failed':null);
  if(cleanup) {
   logActionFailure('invite_link_cleanup',new Error(cleanup));
   throw new Error(cleanup);
  }
  // A link spent by another send at the same moment is refused in plain words; anything else goes back to the form.
  if(failure?.code==='55000') return refused();
  return NextResponse.redirect(again('failed'),303);
 }
 // The new Member is signed in with the password just chosen. Should that fail, they are a Member and the sign-in page
 // opens on the Company's home.
 const next=landing(slug), db=await supabase();
 const {error:signIn}=await db.auth.signInWithPassword({email:input.email,password:input.password});
 if(signIn) {
  logActionFailure('invite_link_signIn',redacted(signIn));
  return NextResponse.redirect(appUrl(`/sign-in?next=${encodeURIComponent(next)}`),303);
 }
 return NextResponse.redirect(appUrl(next),303);
}
