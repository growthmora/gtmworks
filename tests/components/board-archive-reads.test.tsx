import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { ArchivedList } from '@/app/board-archive';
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
const list=(version:number)=><><LooksProvider looks={{agents:{},removed:{}}}>
 <ArchivedList company={company} writer={false} query="" version={version} cardHref={id=>`#${id}`} openCard={()=>{}} restore={()=>{}} total={()=>{}}/></LooksProvider></>;
const nth=async(n:number)=>{ await expect.poll(()=>asked.length).toBeGreaterThanOrEqual(n); return asked[n-1]; };
const titles=()=>[...document.querySelectorAll('.arch-t')].map(node=>node.textContent);

test('a "Show more" asked before the list is read again, answering after it, does not put the older list back', async () => {
 const screen=await render(list(0));
 const first=Array.from({length:50},(_,n)=>archived(`t_${String(n).padStart(8,'0')}`,`Old task ${n}`));
 (await nth(1)).answer({cards:first,total:51,next:100});
 await expect.element(page.getByRole('button',{name:'Show more'})).toBeVisible();
 await page.getByRole('button',{name:'Show more'}).click();
 const more=await nth(2);
 expect(more.url).toContain('count=100');
 // A restore elsewhere on the board reads the list again from its start; that read lands first.
 await screen.rerender(list(1));
 const again=await nth(3);
 expect(again.url).toContain('count=50');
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
 (await nth(1)).answer({cards:first,total:120,next:100});
 await page.getByRole('button',{name:'Show more'}).click();
 const more=await nth(2);
 await screen.rerender(list(1));
 const again=await nth(3);
 more.answer({cards:[archived('t_00000050','Old task 50')],total:120,next:150});
 await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
 expect(titles()).not.toContain('Old task 50');
 await expect.element(page.getByRole('button',{name:'Show more'})).toBeDisabled();
 again.answer({cards:[archived('t_0000aaaa','Restored since')],total:1,next:null});
 await expect.poll(titles).toEqual(['Restored since']);
 expect(asked.length).toBe(3);
});

// A year of archived Tasks: a restore from the third page threw the reader back to the first fifty, and a Task restored by
// someone else made the next "Show more" skip one.
test('the list is read again as far as it was read, and another search begins again at fifty', async () => {
 const searched=(version:number,query:string)=><LooksProvider looks={{agents:{},removed:{}}}>
  <ArchivedList company={company} writer query={query} version={version} cardHref={id=>`#${id}`} openCard={()=>{}} restore={()=>{}} total={()=>{}}/></LooksProvider>;
 const cards=(from:number,to:number)=>Array.from({length:to-from},(_,n)=>archived(`t_${String(from+n).padStart(8,'0')}`,`Old task ${from+n}`));
 const screen=await render(searched(0,''));
 (await nth(1)).answer({cards:cards(0,50),total:120,next:100});
 await page.getByRole('button',{name:'Show more'}).click();
 // Someone else restored the first Task meanwhile: the read begins at the start, so none is skipped.
 (await nth(2)).answer({cards:cards(1,101),total:119,next:150});
 await expect.poll(()=>titles().length).toBe(100);
 expect([titles()[0],titles()[49],titles()[50]]).toEqual(['Old task 1','Old task 50','Old task 51']);
 // The reader's own restore reads the list again: as far as it was read, never back to its first fifty.
 await screen.rerender(searched(1,''));
 const again=await nth(3);
 expect(again.url).toContain('count=100');
 again.answer({cards:cards(2,102),total:118,next:150});
 await expect.poll(()=>titles()[0]).toBe('Old task 2');
 expect(titles().length).toBe(100);
 await screen.rerender(searched(1,'plan'));
 expect((await nth(4)).url).toContain('count=50&q=plan');
});
