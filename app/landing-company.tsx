'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { lastCompanyCookie } from '@/lib/landing-company';

// Keeps the Company of the page in view as the one opened last on this browser (#4796), at each page opened, so of two tabs on
// two Companies the one used last is kept.
export function LastCompany({slug}:{slug:string}) {
 const path=usePathname();
 useEffect(()=>{ document.cookie=`${lastCompanyCookie}=${encodeURIComponent(slug)}; path=/; max-age=31536000; samesite=lax`; },[slug,path]);
 return null;
}
