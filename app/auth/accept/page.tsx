import SignInScreen from '@/app/sign-in/screen';
// The page an email invitation's link returns to (#185). Email invitations are ended since #953: whoever follows an old
// one is told to ask their Administrator for an Invite link, and an account holder can sign in.
export default function Accept() {
 return <SignInScreen mode="join-ended" next="/" wordmark={<div className="brand">gtm<span>works</span></div>}/>;
}
