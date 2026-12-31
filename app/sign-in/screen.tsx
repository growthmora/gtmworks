'use client';
import type { ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { Auth } from '@/components/paperclip/Auth';
import Form, { BackToSignIn, ForgotNote } from './form';
import FirstRunForm from '@/app/first-run/form';
import JoinForm, { type JoinInvalid } from '@/app/join/form';
import PasswordLinkForm, { passwordLinkInvalid, type PasswordLinkInvalid } from '@/app/password/form';

type Mode='sign-in'|'first-run'|'first-owner'|'join'|'join-ended'|'forgot'|'password-link';
const titles={'sign-in':'signIn','first-run':'setUpGtmworks','first-owner':'setUpGtmworks',join:'joinTitle','join-ended':'joinTitle',forgot:'forgotPassword','password-link':'setNewPassword'} as const;
export default function SignInScreen({next,wordmark,mode='sign-in',invalid,signIn=false}:{next:string,wordmark:ReactNode,mode?:Mode,invalid?:'setupInvalid'|'setupFailed'|'passwordTooShort'|'passwordTooLong'|'passwordsDoNotMatch'|'firstOwnerEmailTaken'|JoinInvalid|PasswordLinkInvalid,signIn?:boolean}) {
 const {t}=useI18n();
 // Each form takes only the problems it can have; the password link's own two are no other form's.
 const shared=invalid==='passwordNeedsVerificationCode'||invalid==='passwordLinkCodeRefused'?undefined:invalid;
 const firstRun=shared==='inviteLinkEmailTaken'||shared==='couldNotSignIn'?undefined:shared;
 return <Auth wordmark={wordmark} title={t(titles[mode])}>{mode==='first-run'?<FirstRunForm invalid={firstRun}/>:mode==='first-owner'?<FirstRunForm owner invalid={firstRun}/>:mode==='join'?<JoinForm invalid={shared==='firstOwnerEmailTaken'?undefined:shared} signIn={signIn}/>:mode==='join-ended'?<div className="mt-6 space-y-4"><p role="alert">{t('inviteLinkNeedsNew')}</p><BackToSignIn/></div>:mode==='forgot'?<ForgotNote/>:mode==='password-link'?<PasswordLinkForm invalid={invalid&&passwordLinkInvalid.includes(invalid)?invalid as PasswordLinkInvalid:undefined}/>:<Form next={next}/>}</Auth>;
}
