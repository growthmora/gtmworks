import { expect, test } from 'vitest';
import { act, lazy, type ComponentType } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { Held } from '@/app/settings-lazy';
import { LanguageProvider, useI18n } from '@/lib/i18n-client';
import type { Language } from '@/lib/i18n.mjs';
import { LooksProvider, useAgentLook } from '@/lib/agent-looks-client';
import type { CompanyLooks } from '@/lib/agent-looks';
import type { AgentLook } from '@/lib/agent-look';
import { DrawnParts, useDrawnParts, type Drawn } from '@/app/settings-part-read';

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

// The same holds for every other context a held part reads (#3035): the page drawn again from the server while the part's
// code is on the way (a look changed, a part read kept again) gives it new looks and new kept reads, which it would otherwise
// hydrate with over the server's copy drawn with the old ones.
function Faced() { const look=useAgentLook('a'); const drawn=useDrawnParts(); return <p className="part" data-colour={look.colour} data-read={drawn?.reads.part?.readAt??''}>{look.colour} {String(drawn?.reads.part?.readAt??'')}</p>; }
const looksOf=(colour:AgentLook['colour']):CompanyLooks=>({agents:{a:{shape:'circle',colour,temperament:'calm'}},removed:{}});
const drawnAt=(readAt:number):Drawn=>({company:'c',reads:{part:{data:{},readAt}}});
function DrawnPage({part,colour,readAt}:{part:ComponentType<object>,colour:AgentLook['colour'],readAt:number}) {
 return <LanguageProvider language="en"><LooksProvider looks={looksOf(colour)} outlines={false}><DrawnParts kept={drawnAt(readAt)}><h1>{colour}</h1><Held part={part} props={noProps}/></DrawnParts></LooksProvider></LanguageProvider>;
}

test('a part whose code arrives after the page was drawn again hydrates with the looks and kept reads the server drew, then takes the new ones', async () => {
 const host=document.body.appendChild(document.createElement('div'));
 host.innerHTML=renderToString(<DrawnPage part={Faced} colour="indigo" readAt={1}/>);
 const code=Promise.withResolvers<void>();
 const Late=lazy(()=>code.promise.then(()=>({default:Faced})));
 const mismatches:unknown[]=[];
 const root=await act(async()=>hydrateRoot(host,<DrawnPage part={Late} colour="indigo" readAt={1}/>,{onRecoverableError:error=>mismatches.push(error)}));
 try {
  await act(async()=>root.render(<DrawnPage part={Late} colour="rose" readAt={2}/>));
  expect(host.querySelector('h1')!.textContent).toBe('rose');
  expect(host.querySelector('.part')!.getAttribute('data-colour')).toBe('indigo');
  await act(async()=>{ code.resolve(); await code.promise; });
  await expect.poll(()=>host.querySelector('.part')!.getAttribute('data-colour')).toBe('rose');
  expect(host.querySelector('.part')!.getAttribute('data-read')).toBe('2');
  expect(host.querySelectorAll('.part')).toHaveLength(1);
  expect(mismatches).toEqual([]);
 } finally { act(()=>root.unmount()); host.remove(); }
});
