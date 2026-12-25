'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { lastCompanyCookie } from '@/lib/landing-company';

// Keeps the Company of the page in view as the one opened last on this browser (#4796), written again at each page opened, so of
// two tabs on two Companies the one that opened a page last is kept (a page's own query, a Settings section, is no new page).
export function LastCompany({slug}:{slug:string}) {
 const path=usePathname();
 useEffect(()=>{ document.cookie=`${lastCompanyCookie}=${encodeURIComponent(slug)}; path=/; max-age=31536000; samesite=lax`; },[slug,path]);
 return null;
}
