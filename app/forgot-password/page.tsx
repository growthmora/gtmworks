import SignInScreen from '@/app/sign-in/screen';
// "Forgot password?" (#954, ADR 0019): the page says whom to ask for a password link; it sends no email.
export default function ForgotPassword() {
 return <SignInScreen mode="forgot" next="/" wordmark={<div className="brand">gtm<span>works</span></div>}/>;
}
