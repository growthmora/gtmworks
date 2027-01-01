'use client';
import { startTransition, useEffect, useEffectEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { reportClientError } from '@/lib/client-errors';
import { onReach } from '@/lib/install-reach';
import { PAGE, useTabName } from '@/app/tab-name';
export default function ErrorPage({error,reset}:{error:Error&{digest?:string},reset:()=>void}) {
 const {t}=useI18n(); const router=useRouter(); useTabName(t('couldNotLoadPage'),PAGE);
 // A page whose read failed (lib/read-failed.ts, #777) is read again from the server: Try again asks for it afresh.
 const again=()=>startTransition(()=>{ router.refresh(); reset(); });
 // A page the install could not be asked for is asked for again as soon as it answers (#5796).
 const back=useEffectEvent(again); useEffect(()=>onReach(()=>back()),[]);
 useEffect(()=>{ reportClientError('error-page',error,{digest:error.digest}); },[error]);
 return <main className="panel login"><h1>{t('couldNotLoadPage')}</h1><button onClick={again}>{t('tryAgain')}</button></main>;
}
