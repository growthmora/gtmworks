import { expect, test } from 'vitest';
import { act, lazy, type ComponentType } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { Held } from '@/app/settings-lazy';
import { LooksProvider, useAgentLook } from '@/lib/agent-looks-client';
import type { CompanyLooks } from '@/lib/agent-looks';
import type { AgentLook } from '@/lib/agent-look';
import { DrawnParts, useDrawnParts, type Drawn } from '@/app/settings-part-read';

// A settings part loaded on demand (app/settings-lazy.tsx) is drawn by the server, and its code can reach the browser after
// the page has hydrated around it (React #418, #3002). A held part hydrates with the contexts the server drew it with, then
// takes the new ones (#3035): the page drawn again from the server while the part's
// code is on the way (a look changed, a part read kept again) gives it new looks and new kept reads, which it would otherwise
// hydrate with over the server's copy drawn with the old ones.
const noProps={};
function Faced() { const look=useAgentLook('a'); const drawn=useDrawnParts(); return <p className="part" data-colour={look.colour} data-read={drawn?.reads.part?.readAt??''}>{look.colour} {String(drawn?.reads.part?.readAt??'')}</p>; }
const looksOf=(colour:AgentLook['colour']):CompanyLooks=>({agents:{a:{shape:'circle',colour,temperament:'calm'}},removed:{}});
const drawnAt=(readAt:number):Drawn=>({company:'c',reads:{part:{data:{},readAt}}});
function DrawnPage({part,colour,readAt}:{part:ComponentType<object>,colour:AgentLook['colour'],readAt:number}) {
 return <><LooksProvider looks={looksOf(colour)} outlines={false}><DrawnParts kept={drawnAt(readAt)}><h1>{colour}</h1><Held part={part} props={noProps}/></DrawnParts></LooksProvider></>;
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
