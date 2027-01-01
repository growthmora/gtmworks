'use client';
import { useI18n } from '@/lib/i18n-client';
import { useEffect, useState } from 'react';
import { useHydrated } from '@/lib/hydrated';
import { forgetReads } from '@/lib/kept-reads';
import { Button } from '@/components/paperclip/ui/button';
import { Input } from '@/components/paperclip/ui/input';
import { reportClientError } from '@/lib/client-errors';
import { signInMessage, signInFailure } from '@/lib/sign-in-message.mjs';
import { sessionReachesServer } from '@/lib/session-reaches-server.mjs';
// The Supabase browser client is large: it loads only when someone signs in.
const browserSupabase=async()=>(await import('@/lib/browser-supabase')).browserSupabase();
// The password goes from this browser straight to the auth service, through the install's gateway, never through gtmworks'
// server: the gateway then counts the auth service's rate limit per visitor's connection, not for the app as a whole.
// The next page opens once the server has seen the new session (lib/session-reaches-server.mjs, #2438).
// The form is drawn on the server and gets its submit handler only as the page hydrates: a press before that was the
// browser's own submission, a GET that put the email and the password in the address, the history and the request log,
// and emptied both fields (#2814). Sign in is drawn disabled, and becomes pressable once the form is hydrated: a press
// before that, a click or Enter in a field (a form whose default button is disabled is not submitted), sends nothing,
// and what was typed stays. A script that submits the form itself (form.submit() passes over a disabled button) posts it
// instead, so the password is in no address even then.
export default function Form({next}:{next:string}) {
 const {t}=useI18n();
 const [message,setMessage]=useState<''|'wrongEmailOrPassword'|'tooManySignInAttempts'|'couldNotSignIn'>('');
 const [pending,setPending]=useState(false);
 const hydrated=useHydrated();
 // Nobody is signed in on this browser: what the Device app read for who was is forgotten, however their session ended (#5796).
 useEffect(()=>{ void forgetReads(); },[]);
 async function signIn(event:React.FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const data=new FormData(event.currentTarget);
  setPending(true);
  try {
   const {error}=await (await browserSupabase()).auth.signInWithPassword({email:String(data.get('email')||'').trim(),password:String(data.get('password')||'')});
   if(!error) {await sessionReachesServer();window.location.assign(next);return;}
   if(error.code!=='invalid_credentials' && error.status!==429) reportClientError('sign-in',signInFailure(error),{stage:'password'});
   setMessage(signInMessage(error));
  } catch(error) { reportClientError('sign-in',signInFailure(error),{stage:'password'}); setMessage('couldNotSignIn'); }
  setPending(false);
 }
 return <form method="post" onSubmit={signIn} className="mt-6 space-y-4"><label className="block text-xs text-muted-foreground">{t('email')}<Input dir="ltr" className="field" type="email" name="email" autoComplete="email" required /></label><label className="block text-xs text-muted-foreground">{t('password')}<Input dir="ltr" className="field" type="password" name="password" autoComplete="current-password" required /></label><Button className="w-full" disabled={pending||!hydrated}>{t('signIn')}</Button>{message && <p role="alert">{t(message)}</p>}<p className="text-sm"><a className="link" href="/forgot-password">{t('forgotPassword')}</a></p></form>;
}
// "Forgot password?" sends no email (#954, ADR 0019): the install sends none. It tells the Person whom to ask: an
// Administrator or a Manager of their Company makes a password link for them from the Team page.
// A Company's only Administrator has nobody to ask there: the install's own command makes the link (#955).
const serverPasswordLink='gtmworks company password-link "<Company>" --email <email>';
export function ForgotNote() { const {t}=useI18n(); return <div className="mt-6 space-y-4"><p role="status">{t('forgotPasswordAsk')}</p>
  <p className="text-sm text-muted-foreground">{t('forgotPasswordServer')} <code dir="ltr" className="break-words">{serverPasswordLink}</code></p><BackToSignIn/></div>; }
/** The way on from a page that has no form to fill: a used link's, as from Forgot password. */
export function BackToSignIn() { const {t}=useI18n(); return <p className="text-sm"><a className="link" href="/sign-in">{t('backToSignIn')}</a></p>; }
