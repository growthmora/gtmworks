import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getI18n } from '@/lib/i18n-server';

// Every page of the Plan board offers it to a phone as a web app of its own (#1397): its manifest, in the person's
// language, in place of gtmworks's; installed, it opens on the Company's boards, full screen as an iPhone's too. The
// metadata sits on the route's layout, not on its page: a page's own metadata is resolved after the shell and the head is
// drawn again in the browser, where the page's stylesheets come before it and hydrate against a different order (#2392).
export async function generateMetadata({params}:{params:Promise<{slug:string}>}):Promise<Metadata> {
 const {slug}=await params;
 const {language,t}=await getI18n();
 return {manifest:`/api/plan-board/manifest?company=${encodeURIComponent(slug)}&lang=${language}`,appleWebApp:{capable:true,title:t('planBoard'),statusBarStyle:'default'}};
}

export default function PlanLayout({children}:{children:ReactNode}) { return children; }
