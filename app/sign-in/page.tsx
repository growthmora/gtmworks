import SignInScreen from './screen';
import { safeNext } from '@/lib/navigation';
export default async function SignIn({searchParams}:{searchParams:Promise<{next?:string}>}) {
 const {next}=await searchParams;
 return <SignInScreen wordmark={<div className="brand">gtm<span>works</span></div>} next={safeNext(next || null)}/>;
}
