import { expect, test } from 'vitest';
import { act } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { readStore, useHydrated } from '@/lib/hydrated';

// One hook says whether the page has hydrated (#2992, was #2935): false on the server and while React hydrates the
// server's HTML, so both draw the same; true once hydrated, and at once for a part first drawn in the browser.
const seen:boolean[]=[];
function Probe() { const hydrated=useHydrated(); seen.push(hydrated); return <p>{hydrated?'browser':'server'}</p>; }

test('the server draws it not hydrated, and the browser hydrates that copy before it says hydrated', async () => {
 const host=document.body.appendChild(document.createElement('div'));
 host.innerHTML=renderToString(<Probe/>);
 expect(host.textContent).toBe('server');
 seen.length=0;
 const mismatches:unknown[]=[];
 const root=await act(async()=>hydrateRoot(host,<Probe/>,{onRecoverableError:error=>mismatches.push(error)}));
 try {
  expect(seen[0]).toBe(false);
  expect(host.textContent).toBe('browser');
  expect(mismatches).toEqual([]);
 } finally { act(()=>root.unmount()); host.remove(); }
});

test('a part first drawn in the browser is hydrated from its first draw', async () => {
 const host=document.body.appendChild(document.createElement('div'));
 const root=createRoot(host);
 seen.length=0;
 try {
  await act(async()=>root.render(<Probe/>));
  expect(seen).toEqual([true]);
  expect(host.textContent).toBe('browser');
 } finally { act(()=>root.unmount()); host.remove(); }
});

test('readStore notifies each subscriber once and none after it leaves', () => {
 const store=readStore(1);
 const first:number[]=[]; const second:number[]=[];
 const stopFirst=store.subscribe(()=>first.push(store.get()));
 const stopSecond=store.subscribe(()=>second.push(store.get()));
 store.set(2);
 expect(first).toEqual([2]);
 expect(second).toEqual([2]);
 stopFirst();
 store.set(3);
 expect(first).toEqual([2]);
 expect(second).toEqual([2,3]);
 stopSecond();
 store.set(4);
 expect(second).toEqual([2,3]);
});
