import { expect, test } from 'vitest';
import { act, lazy, type ComponentType } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { Held } from '@/app/settings-lazy';
import { LanguageProvider, useI18n } from '@/lib/i18n-client';
import type { Language } from '@/lib/i18n.mjs';

// A settings part loaded on demand (app/settings-lazy.tsx) is drawn by the server, and its code can reach the browser after
// the page has hydrated around it. The interface language chosen in that moment (Your account, #26) used to reach the part
// before its own boundary hydrated, so it hydrated in Arabic over the server's English and React reported its own page as a
// mismatch (React #418, #3002: the account section's note, on a slow CI run).
function Part() { const {t,language}=useI18n(); return <p className="part" lang={language}>{t('interfaceLanguage')}</p>; }
const noProps={};
function Page({part,language}:{part:ComponentType<object>,language:Language}) {
 return <LanguageProvider language={language}><h1>{language}</h1><Held part={part} props={noProps}/></LanguageProvider>;
}

test('a part whose code arrives after the language changed hydrates in the language the server drew, then takes the new one', async () => {
 const host=document.body.appendChild(document.createElement('div'));
 host.innerHTML=renderToString(<Page part={Part} language="en"/>);
 const english=host.querySelector('.part')!.textContent;
 const code=Promise.withResolvers<void>();
 const Late=lazy(()=>code.promise.then(()=>({default:Part})));
 const mismatches:unknown[]=[];
 const root=await act(async()=>hydrateRoot(host,<Page part={Late} language="en"/>,{onRecoverableError:error=>mismatches.push(error)}));
 try {
  await act(async()=>root.render(<Page part={Late} language="ar"/>));
  expect(host.querySelector('h1')!.textContent).toBe('ar');
  // The server's copy stays as it was drawn until the part's own code is there.
  expect(host.querySelector('.part')!.textContent).toBe(english);
  await act(async()=>{ code.resolve(); await code.promise; });
  await expect.poll(()=>host.querySelector('.part')!.getAttribute('lang')).toBe('ar');
  expect(host.querySelector('.part')!.textContent).not.toBe(english);
  expect(host.querySelectorAll('.part')).toHaveLength(1);
  expect(mismatches).toEqual([]);
 } finally { act(()=>root.unmount()); host.remove(); }
});
