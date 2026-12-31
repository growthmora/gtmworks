'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { setupCodeFromHash } from '@/lib/setup-link.mjs';
import { Button } from '@/components/paperclip/ui/button';
import { Input } from '@/components/paperclip/ui/input';
import { named } from '@/lib/bidi';
import { BackToSignIn } from '@/app/sign-in/form';
import { LinkUnchecked, linkUnread } from '@/app/link-check';
import { keepTyped, typedFromHash } from '@/app/link-typed';
import { useFocusNext } from '@/app/while-saving';
import { SignOutHere } from '@/app/no-company/sign-out';
import { inviteRoleKeys } from '@/lib/member-roles.mjs';
import { reportClientError } from '@/lib/client-errors';
import { signInMessage, signInFailure } from '@/lib/sign-in-message.mjs';
const onHashChange=(changed:()=>void)=>{ window.addEventListener('hashchange',changed); return ()=>window.removeEventListener('hashchange',changed); };
// The Supabase browser client is large: it loads only when someone signs in.
const browserSupabase=async()=>(await import('@/lib/browser-supabase')).browserSupabase();
export type JoinInvalid='setupInvalid'|'setupFailed'|'passwordTooShort'|'passwordTooLong'|'passwordsDoNotMatch'|'inviteLinkEmailTaken'|'couldNotSignIn';
type Checked={code:string,state:'open'|'refused'|'unchecked'|'joined',company?:string,role?:string,member?:boolean,inviter?:string|null,agents?:string[],label?:string|null};
// An invite link's Role, or a Guest link's (#1371), which gives no Role.
const roles=new Set([...inviteRoleKeys,'guest']);
// Who invited the Person and what the link gives them (#3993): shown only after the server says the link is open, so a
// used, cancelled, ended or unknown link names nothing of its inviter, Role, Agents or Person.
function JoinIntro({checked,t}:{checked:Checked,t:ReturnType<typeof useI18n>['t']}) {
 return <div className="space-y-1">
  {checked.inviter&&<p className="text-sm">{named(t,'joinInvitedBy',checked.inviter)}</p>}
  <p className="text-sm">{checked.role==='guest'?named(t,'joinCompanyAsGuest',checked.company??''):named(t,'joinCompanyAs',checked.company??'',t(checked.role??''))}</p>
  {!!checked.agents?.length&&<p className="text-sm">{named(t,'joinAgents',checked.agents.join(', '))}</p>}
 </div>;
}

// An Invite link's page (#950, ADR 0019). Its secret sits after `#`, so the page reads it from the fragment and sends
// it only in a request body. It first asks the server whether the link is open, and which Company and Role it gives;
// that check changes nothing, so opening the link, or a chat app's preview of it, never uses it up. Sending the form does.
// A Person who already has an account signs in here instead of making a second one (#952): the password goes from this
// browser straight to the auth service, as the sign-in page's does, and the signed-in session sends the link's form.
export default function JoinForm({invalid,signIn=false}:{invalid?:JoinInvalid,signIn?:boolean}) {
 const {t}=useI18n();
 const [pending,setPending]=useState(false);
 const [signingIn,setSigningIn]=useState(signIn);
 // Each form's button to the other leaves with it: the keyboard goes to the first field of the one drawn.
 const focusNext=useFocusNext(); const field=()=>document.querySelector<HTMLElement>('form:not(.hidden) input:not([type="hidden"])');
 const [signInError,setSignInError]=useState<''|'wrongEmailOrPassword'|'tooManySignInAttempts'|'couldNotSignIn'>('');
 const signedInForm=useRef<HTMLFormElement>(null);
 const code=useSyncExternalStore(onHashChange,()=>setupCodeFromHash(window.location.hash),()=>null);
 const [checked,setChecked]=useState<Checked>();
 const [asked,setAsked]=useState(0);
 // Read once, in the browser: the server renders this component too, but draws the form only after the link's check.
 const [typed]=useState(()=>typedFromHash(typeof window==='undefined'?'':window.location.hash));
 useEffect(()=>{
  if(!code) return;
  let current=true;
  const body=new URLSearchParams();
  body.set('code',code);
  body.set('check','1');
  fetch('/join/submit',{method:'POST',body}).then(async response=>{
   if(!response.ok) return linkUnread(response)?undefined:null;
   const answer=await response.json().catch(()=>null) as {company?:unknown,role?:unknown,member?:unknown,inviter?:unknown,agents?:unknown,label?:unknown,joined?:unknown}|null;
   if(answer?.joined===true) return 'joined' as const;
   return answer&&typeof answer.company==='string'&&answer.company&&typeof answer.role==='string'&&roles.has(answer.role)
    ?{company:answer.company,role:answer.role,member:answer.member===true,
     inviter:typeof answer.inviter==='string'&&answer.inviter?answer.inviter:null,
     agents:Array.isArray(answer.agents)?answer.agents.filter((agent):agent is string=>typeof agent==='string'&&agent.length>0):[],
     label:typeof answer.label==='string'&&answer.label?answer.label:null}:null;
  },()=>undefined).then(open=>{
   if(current) setChecked(open==='joined'?{code,state:'joined'}:open===undefined?{code,state:'unchecked'}:open?{code,state:'open',...open}:{code,state:'refused'});
  });
  return ()=>{ current=false; };
 },[code,asked]);
 // Sent back here when the signed-in person was already a Member when the link was claimed (#775, #952): the page's own
 // check sees the still-unused link and the session, and says so without showing the form.
 if(code===null || code && checked?.code!==code) return null;
 if(checked?.state==='unchecked') return <LinkUnchecked again={()=>{ setChecked(undefined); setAsked(now=>now+1); }}/>;
 if(checked?.state==='joined') return <div className="mt-6 space-y-4"><p role="status">{t('inviteLinkJoinedWith')}</p><Button asChild className="w-full max-md:min-h-11"><Link href="/">{t('home')}</Link></Button><SignOutHere className="link text-sm"/></div>;
 if(!code || checked?.state!=='open') return <div className="mt-6 space-y-4"><p role="alert">{t('inviteLinkNeedsNew')}</p><BackToSignIn/></div>;
 // Their own Company opens from here; a link meant for another Person who uses this browser needs them signed out first.
 if(checked.member) return <div className="mt-6 space-y-4"><p role="status">{t('inviteLinkAlreadyMember')}</p><Button asChild className="w-full max-md:min-h-11"><Link href="/">{t('home')}</Link></Button><SignOutHere className="link text-sm"/></div>;
 // The signed-in form sends the link's own form, never the password: the password goes only to the auth service, and the
 // session the browser just made goes with the next request. The server reads the link's hash and spends it in
 // claim_invite_link's one transaction.
 async function joinWithAccount(event:React.FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const data=new FormData(event.currentTarget);
  setPending(true); setSignInError('');
  try {
   const {error}=await (await browserSupabase()).auth.signInWithPassword({email:String(data.get('email')||'').trim(),password:String(data.get('password')||'')});
   if(error) {
    if(error.code!=='invalid_credentials' && error.status!==429) reportClientError('join',signInFailure(error),{stage:'password'});
    setSignInError(signInMessage(error)); setPending(false); return;
   }
   signedInForm.current?.submit();
  } catch(error) {
   reportClientError('join',signInFailure(error),{stage:'password'});
   setSignInError('couldNotSignIn'); setPending(false);
  }
 }
 if(signingIn) return <>
  {/* Each form is keyed, so neither takes over the other's fields, with what was typed or filled in them. */}
  <form key="signin" onSubmit={joinWithAccount} className="mt-6 space-y-4">
   <JoinIntro checked={checked} t={t}/>
   <label className="block text-xs text-muted-foreground">{t('email')}<Input className="field max-md:min-h-11" dir="ltr" name="email" type="email" autoComplete="email" required maxLength={254}/></label>
   <label className="block text-xs text-muted-foreground">{t('password')}<Input className="field max-md:min-h-11" dir="ltr" name="password" type="password" autoComplete="current-password" required/></label>
   {signInError && <p role="alert">{t(signInError)}</p>}
   {invalid && signIn && <p role="alert">{t(invalid)}</p>}
   <Button className="w-full max-md:min-h-11" type="submit" disabled={pending}>{t('inviteLinkSignInJoin')}</Button>
   <p className="text-sm"><Button type="button" variant="link" className="px-0 text-sm" disabled={pending} onClick={()=>{focusNext(field);setSigningIn(false);setSignInError('');}}>{t('inviteLinkMakeAccount')}</Button></p>
  </form>
  <form ref={signedInForm} action="/join/submit" method="post" className="hidden" aria-hidden="true">
   <input type="hidden" name="code" value={code}/>
   <input type="hidden" name="mode" value="signin"/>
  </form>
 </>;
 return <form key="account" action="/join/submit" method="post" onSubmit={event=>{ keepTyped(event.currentTarget,code); setPending(true); }} className="mt-6 space-y-4">
  <JoinIntro checked={checked} t={t}/>
  <input type="hidden" name="code" value={code}/>
  <label className="block text-xs text-muted-foreground">{t('yourName')}<Input className="field max-md:min-h-11" dir="auto" name="name" autoComplete="name" required maxLength={120} defaultValue={typed.name||checked.label||''}/></label>
  <label className="block text-xs text-muted-foreground">{t('email')}<Input className="field max-md:min-h-11" dir="ltr" name="email" type="email" autoComplete="email" required maxLength={254} defaultValue={typed.email}/></label>
  {/* The length rule is checked on the server too, so its message is the page's own rather than the browser's. */}
  <label className="block text-xs text-muted-foreground">{t('password')}<Input className="field max-md:min-h-11" dir="ltr" name="password" type="password" autoComplete="new-password" required aria-describedby="join-password-rule"/></label>
  <p className="text-xs text-muted-foreground" id="join-password-rule">{t('passwordTooShort')}</p>
  <label className="block text-xs text-muted-foreground">{t('confirmPassword')}<Input className="field max-md:min-h-11" dir="ltr" name="confirm" type="password" autoComplete="new-password" required/></label>
  {invalid && !signIn && <p role="alert">{t(invalid)}</p>}
  <Button className="w-full max-md:min-h-11" type="submit" disabled={pending}>{t('joinAndSignIn')}</Button>
  <p className="text-sm"><Button type="button" variant="link" className="px-0 text-sm" disabled={pending} onClick={()=>{focusNext(field);setSigningIn(true);setSignInError('');}}>{t('inviteLinkHaveAccount')}</Button></p>
 </form>;
}
