'use client';
import type { ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { Auth } from '@/components/paperclip/Auth';
import Form, { ForgotNote } from './form';
import FirstRunForm from '@/app/first-run/form';
import JoinForm, { type JoinInvalid } from '@/app/join/form';
import PasswordLinkForm, { passwordLinkInvalid, type PasswordLinkInvalid } from '@/app/password/form';

type Mode='sign-in'|'first-run'|'first-owner'|'join'|'forgot'|'password-link';
const copy={'sign-in':['signIn','welcomeBackToYourWorkspace'],'first-run':['setUpGtmworks','firstRunDescription'],'first-owner':['setUpGtmworks','firstOwnerDescription'],join:['joinTitle','joinDescription'],forgot:['forgotPassword','forgotPasswordDescription'],'password-link':['setNewPassword','passwordLinkDescription']} as const;
export default function SignInScreen({next,wordmark,mode='sign-in',invalid,signIn=false}:{next:string,wordmark:ReactNode,mode?:Mode,invalid?:'setupInvalid'|'passwordTooShort'|'passwordTooLong'|'passwordsDoNotMatch'|'firstOwnerEmailTaken'|JoinInvalid|PasswordLinkInvalid,signIn?:boolean}) {
 const {t}=useI18n();
 const [title,description]=copy[mode];
 // Each form takes only the problems it can have; the password link's own two are no other form's.
 const shared=invalid==='passwordNeedsVerificationCode'||invalid==='passwordLinkCodeRefused'?undefined:invalid;
 const firstRun=shared==='inviteLinkEmailTaken'||shared==='couldNotSignIn'?undefined:shared;
 return <Auth wordmark={wordmark} title={t(title)} description={t(description)}>{mode==='first-run'?<FirstRunForm invalid={firstRun}/>:mode==='first-owner'?<FirstRunForm owner invalid={firstRun}/>:mode==='join'?<JoinForm invalid={shared==='firstOwnerEmailTaken'?undefined:shared} signIn={signIn}/>:mode==='forgot'?<ForgotNote/>:mode==='password-link'?<PasswordLinkForm invalid={invalid&&passwordLinkInvalid.includes(invalid)?invalid as PasswordLinkInvalid:undefined}/>:<Form next={next}/>}</Auth>;
}
