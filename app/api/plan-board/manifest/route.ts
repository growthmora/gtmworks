import { NextResponse, type NextRequest } from 'next/server';
import { i18n } from '@/lib/i18n.mjs';

// The Plan board installed on a phone's home screen (#1397, spec #1365): its own web app, which opens on the Company's
// boards (the Add-on's Home, /c/<slug>/plan) in a window of its own, named in the person's language with gtmworks's mark.
// The board's page links it (app/c/[slug]/plan/[[...path]]/page.tsx) with the Company's address and the language it is
// drawn in, since a browser fetches a manifest with no cookies; so it reads nothing of the Company or the person and
// holds nothing but the address it was asked for, the same for anyone. It is outside /c/<slug>, whose every route is a
// Member's (lib/route-permissions.mjs). Its notifications are the Add-on's own, by the browser's push (#1377, sw.js).
export const dynamic='force-dynamic';
export async function GET(request:NextRequest) {
 const slug=request.nextUrl.searchParams.get('company')??'';
 if(!/^[a-z0-9-]{1,64}$/.test(slug)) return new NextResponse(null,{status:404});
 const language=request.nextUrl.searchParams.get('lang')==='ar'?'ar':'en';
 const {t}=i18n(language);
 const frame=`/c/${slug}/plan`;
 return NextResponse.json({
  id:frame,
  name:t('planBoard'),
  short_name:t('planBoard'),
  description:t('planBoardInstalled'),
  lang:language,
  dir:language==='ar'?'rtl':'ltr',
  start_url:frame,
  scope:frame,
  display:'standalone',
  theme_color:'#1C1C1C',
  background_color:'#FCFCFC',
  icons:[
   {src:'/icons/icon-192.png',sizes:'192x192',type:'image/png'},
   {src:'/icons/icon-512.png',sizes:'512x512',type:'image/png'},
   {src:'/icons/icon-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'},
  ],
 },{headers:{'content-type':'application/manifest+json','cache-control':'public, max-age=3600'}});
}
