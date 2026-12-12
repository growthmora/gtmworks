import { afterEach, expect, test, vi } from 'vitest';
import { startTransition, useState } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToReadableStream } from 'react-dom/server';
import { LanguageProvider } from '@/lib/i18n-client';
import type { Language } from '@/lib/i18n.mjs';

vi.mock('@/app/member-note-actions', () => ({ saveMemberNote: vi.fn(async () => '') }));
afterEach(() => { vi.resetModules(); Reflect.deleteProperty(document, 'readyState'); });

const frame = () => new Promise<void>(done => requestAnimationFrame(() => done()));

// #2869: Settings › Your account's language was switched while the server's copy of the member note, a lazy part
// (app/settings-lazy.tsx) sent in a segment of its own, had been moved into place but not yet hydrated. The part kept the
// props it was drawn with until then (#2818), but not the language: React hydrated the server's English heading with the
// Arabic one, reported React #418 (text) and drew the whole page again in the browser. The page is streamed here as the
// server sends it: the shell with the note pending, then the note's segment and the script that moves it into place,
// which asks React to hydrate it a frame later; the language changes in between, as the saved language's answer does.
test('a lazy part moved into place before the language changed hydrates in the language it was drawn in, then follows', async () => {
 // A fresh copy of the lazy parts, so the note's code is still loading when the server draws the page.
 const { MemberNote } = await import('@/app/settings-lazy');
 let choose: (language: Language) => void = () => {};
 function Page({ start }: { start: Language }) {
  const [language, setLanguage] = useState(start);
  choose = setLanguage;
  return <LanguageProvider language={language}><div className="gw"><div className="sov">
   <MemberNote company="10000000-0000-0000-0000-000000000001" note="Answer briefly."/>
  </div></div></LanguageProvider>;
 }
 const reader = (await renderToReadableStream(<Page start="en"/>)).getReader();
 const decoder = new TextDecoder();
 const chunks: string[] = [];
 for (let read = await reader.read(); !read.done; read = await reader.read()) chunks.push(decoder.decode(read.value, { stream: true }));
 const [shell, ...rest] = chunks;
 expect(shell, 'the shell holds the note as pending').toContain('<!--$?-->');
 expect(rest.join(''), 'the note follows in a segment of its own').toContain('Your note for the agents');

 // The page is still arriving, as it is while a streamed page hydrates: a pending part is waited for, not given up on.
 Object.defineProperty(document, 'readyState', { configurable: true, get: () => 'loading' });
 const host = document.body.appendChild(document.createElement('div'));
 host.innerHTML = shell;
 const mismatches: unknown[] = [];
 const root = hydrateRoot(host, <Page start="en"/>, { onRecoverableError: error => { mismatches.push(error); } });
 try {
  await frame();
  const boundary = [...host.querySelector('.sov')!.childNodes].find((node): node is Comment => node.nodeType === Node.COMMENT_NODE)!;
  expect(boundary.data).toBe('$?');
  // The segment arrives: its hidden copy, and the script that moves it into the boundary on a frame.
  const later = document.createElement('div');
  later.innerHTML = rest.join('');
  for (const node of [...later.childNodes]) {
   if (node instanceof HTMLScriptElement) { const script = document.createElement('script'); script.textContent = node.textContent; host.appendChild(script); }
   else host.appendChild(node);
  }
  // In the frame that moves it, after the move: the part is in place, its hydration asked for the next frame.
  const moved = await new Promise<string>(done => requestAnimationFrame(() => { const at = boundary.data; startTransition(() => choose('ar')); done(at); }));
  expect(moved, 'the part was in place, not yet hydrated, when the language changed').toBe('$');
  // Hydrated without a mismatch, then drawn in the language now chosen.
  await expect.poll(() => host.querySelector('#ac-h-note')?.textContent).toBe('ملاحظتك للوكلا');
  expect(mismatches).toEqual([]);
 } finally { root.unmount(); host.remove(); }
});
