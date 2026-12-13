import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { ArchivedList } from '@/app/board-archive';
import { LanguageProvider } from '@/lib/i18n-client';
import { LooksProvider } from '@/lib/agent-looks-client';
import '@/app/globals.css';
import '@/app/tokens.css';

// The archived list's reads (#2984; the store ADR's point 5, lib/read-order.ts): the list is read again from its start when
// the board says so (`version`: a restore, an archive, Refresh), and "Show more" reads its next fifty. Each read takes its
// number when it is asked for, so a "Show more" asked before a read again, answering after it, never puts the list from
// before back over the newer one.
type Asked={url:string,answer:(body:unknown)=>void};
let asked:Asked[]=[];
const company='10000000-0000-0000-0000-000000002985';
const archived=(id:string,title:string)=>({id,title,agent:null,line:null,createdAt:1765500000});
beforeEach(()=>{
 asked=[];
 vi.stubGlobal('fetch',(url:string)=>new Promise<Response>(done=>{ asked.push({url,answer:body=>done(new Response(JSON.stringify(body),{status:200,headers:{'Content-Type':'application/json'}}))}); }));
});
afterEach(()=>{ vi.unstubAllGlobals(); });
const list=(version:number)=><LanguageProvider language="en"><LooksProvider looks={{agents:{},removed:{}}}>
 <ArchivedList company={company} writer={false} query="" version={version} cardHref={id=>`#${id}`} openCard={()=>{}} restore={()=>{}} total={()=>{}}/></LooksProvider></LanguageProvider>;
const nth=async(n:number)=>{ await expect.poll(()=>asked.length).toBeGreaterThanOrEqual(n); return asked[n-1]; };
const titles=()=>[...document.querySelectorAll('.arch-t')].map(node=>node.textContent);

test('a "Show more" asked before the list is read again, answering after it, does not put the older list back', async () => {
 const screen=await render(list(0));
 const first=Array.from({length:50},(_,n)=>archived(`t_${String(n).padStart(8,'0')}`,`Old task ${n}`));
 (await nth(1)).answer({cards:first,total:51,next:50});
 await expect.element(page.getByRole('button',{name:'Show more'})).toBeVisible();
 await page.getByRole('button',{name:'Show more'}).click();
 const more=await nth(2);
 expect(more.url).toContain('from=50');
 // A restore elsewhere on the board reads the list again from its start; that read lands first.
 await screen.rerender(list(1));
 const again=await nth(3);
 expect(again.url).toContain('from=0');
 again.answer({cards:[archived('t_0000aaaa','Restored since')],total:1,next:null});
 await expect.poll(titles).toEqual(['Restored since']);
 more.answer({cards:[archived('t_00000050','Old task 50')],total:51,next:null});
 await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
 expect(titles()).toEqual(['Restored since']);
});

// The other order: a "Show more" answering while the read again is still out is dropped, so the button stays waiting and
// cannot ask again from the list before; the read again then draws (code-review of #2984).
test('a "Show more" answering while the list is read again is dropped, and no second one is asked from the older list', async () => {
 const screen=await render(list(0));
 const first=Array.from({length:50},(_,n)=>archived(`t_${String(n).padStart(8,'0')}`,`Old task ${n}`));
 (await nth(1)).answer({cards:first,total:120,next:50});
 await page.getByRole('button',{name:'Show more'}).click();
 const more=await nth(2);
 await screen.rerender(list(1));
 const again=await nth(3);
 more.answer({cards:[archived('t_00000050','Old task 50')],total:120,next:100});
 await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
 expect(titles()).not.toContain('Old task 50');
 await expect.element(page.getByRole('button',{name:'Show more'})).toBeDisabled();
 again.answer({cards:[archived('t_0000aaaa','Restored since')],total:1,next:null});
 await expect.poll(titles).toEqual(['Restored since']);
 expect(asked.length).toBe(3);
});
