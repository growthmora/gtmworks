'use client';
import { useLayoutEffect, type ReactNode } from 'react';
import { LanguageProvider } from '@/lib/i18n-client';
import type { Language } from '@/lib/i18n.mjs';

// Settings in the language and look the server last drew them in (#3121). A language or look chosen in Your account is
// drawn by reading Settings again (app/settings-redraw.ts); at Settings' own address, after a move inside them, Next 16
// cannot read the root layout again without loading the whole page, so the layout's language and look stay as they were
// until Settings are left and it is read. Settings cover the whole window: their own parts speak the language their server
// parts were drawn in, and the document takes their language, direction and look at once. Over a page, and once the
// layout is read, they are the layout's own, and nothing changes here.
export function SettingsDrawnIn({language,theme,children}:{language:Language,theme:string,children:ReactNode}) {
 useLayoutEffect(()=>{
  const root=document.documentElement, dir=language==='ar'?'rtl':'ltr';
  if(root.lang!==language) root.lang=language;
  if(root.dir!==dir) root.dir=dir;
  if(root.dataset.theme!==theme) root.dataset.theme=theme;
 },[language,theme]);
 return <LanguageProvider language={language}>{children}</LanguageProvider>;
}
