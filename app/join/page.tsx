import SignInScreen from '@/app/sign-in/screen';
import type { JoinInvalid } from './form';
// An Invite link (#950, ADR 0019) opens the sign-in screen with its join form. The page itself learns nothing from the
// link: its secret is after `#`, which no request carries, so serving this page (to a person or to a link preview)
// uses nothing up. A person already in the Company is told so, and a Person with an account signs in instead (#952).
const problems:Record<string,JoinInvalid>={passwordTooShort:'passwordTooShort',passwordTooLong:'passwordTooLong',passwordsDoNotMatch:'passwordsDoNotMatch',emailTaken:'inviteLinkEmailTaken','1':'setupInvalid',failed:'setupFailed',signIn:'couldNotSignIn'};
export default async function Join({searchParams}:{searchParams:Promise<{invalid?:string,mode?:string}>}) {
 const {invalid,mode}=await searchParams;
 return <SignInScreen mode="join" invalid={invalid&&Object.hasOwn(problems,invalid)?problems[invalid]:undefined} signIn={mode==='signin'} next="/" wordmark={<div className="brand">gtm<span>works</span></div>}/>;
}
