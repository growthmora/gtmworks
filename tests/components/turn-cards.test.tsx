import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { FilesChanged, withRelay } from '@/app/turn-cards';
import { useConversationText } from '@/app/conversation/text';
import type { ChangedFile, SubagentCard } from '@/lib/conversations';
import type { FileChange } from '@/lib/file-changes.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';

// A sub-agent's card as the page draws it (#1488): the session's state, with what the live relay of the socket says of
// that sub-agent.
type View=Parameters<typeof withRelay>[1] extends ReadonlyMap<string,infer V>?V:never;
const card=(state:SubagentCard['state'],seconds?:number):SubagentCard=>({id:'sa-0-a',goal:'Draft ideas',state,...(seconds===undefined?{}:{seconds})});
const relay=(state:View['state']):ReadonlyMap<string,View>=>new Map([['sa-0-a',{id:'sa-0-a',goal:'Draft ideas',state,lines:[{tool:'web_search',preview:'reels'}],count:1}]]);

test('the relay says how a sub-agent the session still has working is now, and the session\'s own end is kept over a relay that lost it',()=>{
 expect(withRelay(card('working'),relay('working')).state).toBe('working');
 expect(withRelay(card('working'),relay('done')).state).toBe('done');
 expect(withRelay(card('done',20),relay('working'))).toMatchObject({state:'done',seconds:20,lines:[{tool:'web_search',preview:'reels'}]});
 expect(withRelay(card('failed',3),relay('done')).state).toBe('failed');
 expect(withRelay(card('working'),new Map())).toEqual(card('working'));
});

test('in a batch the session says only ended of, each sub-agent shows how the relay saw it end, never a failed one as ended well',()=>{
 expect(withRelay(card('ended',12),relay('failed')).state).toBe('failed');
 expect(withRelay(card('ended',12),relay('stopped')).state).toBe('stopped');
 expect(withRelay(card('ended',12),relay('done'))).toMatchObject({state:'done',seconds:12});
 expect(withRelay(card('ended',12),relay('working')).state).toBe('ended');
});

test('an older page\'s card whose result was not read takes the relay\'s state, working included',()=>{
 const unread:SubagentCard={...card('ended'),unread:true};
 expect(withRelay(unread,relay('working')).state).toBe('working');
 expect(withRelay(unread,relay('failed')).state).toBe('failed');
 expect(withRelay(unread,new Map()).state).toBe('ended');
});

// #5485: a row of the "files changed" card opens in place to the lines the Turn removed and added in that file.
const file=(over:Partial<ChangedFile>={}):ChangedFile=>({id:0,at:'7-0',name:'plans/report.md',key:'c7-0',kind:'edited',added:1,removed:1,...over});
const change:FileChange={kind:'diff',parts:[[{sign:' ',text:'# التقرير'},{sign:'-',text:'one'},{sign:'+',text:'السعر one and a half'}],[{sign:'+',text:null}]]};
type ReadChange=FileChange[]|'gone';
// The server's answer to a read of a file's change: `read` stands for it, one that throws for a server that cannot be reached.
const answers=(read:()=>Promise<ReadChange>)=>vi.spyOn(window,'fetch').mockImplementation(async()=>{ const got=await read(); return got==='gone'?Response.json({state:'missing'},{status:404}):Response.json({state:'found',changes:got}); });
afterEach(()=>{ vi.restoreAllMocks(); });
function Card({files}:{files:ChangedFile[]}) {
 const {c}=useConversationText();
 return <div className="gw" style={{width:352}}><FilesChanged files={files} href={each=>`/f/${each.key}`} from={{company:'co',conversation:'con',reply:7}} c={c} t={(key,name)=>`${key} ${name}`}/></div>;
}
const card5485=async(files:ChangedFile[],read:()=>Promise<ReadChange>)=>{
 answers(read);
 const screen=await render(<Card files={files}/>);
 await screen.getByRole('button',{name:/files? changed/}).click();
 return screen;
};
const drawn=()=>[...document.querySelectorAll('.fchg__l')].map(line=>line.textContent);

test('a changed file\'s row opens and closes by press and keyboard to its removed and added lines with their signs, read once',async()=>{
 const read=vi.fn(async():Promise<ReadChange>=>[change]);
 const screen=await card5485([file()],read);
 const button=screen.getByRole('button',{name:'Show what changed in plans/report.md, 1 lines added, 1 removed'});
 await expect.element(button).toHaveAttribute('aria-expanded','false');
 expect(read).not.toHaveBeenCalled();
 await button.click();
 await expect.element(button).toHaveAttribute('aria-expanded','true');
 await expect.poll(drawn).toEqual(['# التقرير','−one','+السعر one and a half','+This line is not shown, as it may hold a secret or a system name.']);
 expect(document.getElementById(button.element().getAttribute('aria-controls')??'')?.querySelectorAll('.fchg__part')).toHaveLength(2);
 // Told by more than the sign: a background of its own each, and a name for who hears the page.
 const backs=[...document.querySelectorAll('.fchg__l')].slice(0,3).map(line=>getComputedStyle(line).backgroundColor);
 expect(new Set(backs).size).toBe(3);
 await expect.element(screen.getByRole('img',{name:'Removed'})).toBeVisible();
 // An Arabic line reads right to left, its sign in the same column as every other's.
 const lines=[...document.querySelectorAll('.fchg__l')];
 expect(getComputedStyle(lines[2].querySelector('.fchg__x')!).direction).toBe('rtl');
 expect(new Set(lines.map(line=>line.querySelector('.fchg__s')!.getBoundingClientRect().left)).size).toBe(1);
 const list=document.querySelector('.flist')!; expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth);
 (button.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(button).toHaveAttribute('aria-expanded','false');
 expect(drawn()).toEqual([]);
 await userEvent.keyboard('{Enter}');
 await expect.poll(drawn).toHaveLength(4);
 expect(read).toHaveBeenCalledTimes(1);
 expect(vi.mocked(window.fetch).mock.calls.map(([url,init])=>[url,init?.cache])).toEqual([['/api/conversation-change?company=co&conversation=con&reply=7&file=7-0','no-store']]);
 // The name still opens the file.
 await expect.element(screen.getByRole('link',{name:'attachOpen plans/report.md'})).toHaveAttribute('href','/f/c7-0');
});

test('a read that failed says so with Try again, which reads it; one the Engine holds no longer says that',async()=>{
 const read=vi.fn<()=>Promise<ReadChange>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([change]).mockResolvedValueOnce('gone');
 const screen=await card5485([file(),file({id:1,name:'old.md',key:undefined,kind:'deleted'})],read);
 await screen.getByRole('button',{name:/report\.md, /}).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('What changed could not be read. Try again');
 await screen.getByRole('button',{name:'Try again'}).click();
 await expect.poll(drawn).toHaveLength(4);
 await screen.getByRole('button',{name:/old\.md/}).click();
 await expect.element(screen.getByText('What changed here is no longer kept.')).toBeVisible();
});

test('the card adds up its lines only where every file\'s are known, and a row whose change the Engine cut says so in place of a count',async()=>{
 const cut=file({id:1,name:'long.md',added:undefined,removed:undefined,cut:true});
 const screen=await card5485([file(),cut],async()=>[change]);
 await expect.element(screen.getByRole('button',{name:'Show what changed in long.md, Part not shown'})).toBeVisible();
 expect(document.querySelector('.tcard__head .diffn')).toBeNull();
 await screen.rerender(<Card files={[file(),file({id:2,name:'b.md'})]}/>);
 await expect.element(screen.getByLabelText('2 lines added, 2 removed')).toBeVisible();
});

test('every change of a file shows in order; one written whole says what is not known, and one cut says the rest is not shown',async()=>{
 const screen=await card5485([file({kind:'written',added:undefined,removed:undefined})],async()=>[{kind:'written',parts:[[{sign:' ',text:'first words'}]]},{...change,cut:true}]);
 await expect.element(screen.getByText('1 written',{exact:true})).toBeVisible();
 await expect.element(screen.getByText('Written',{exact:true})).toBeVisible();
 expect(document.querySelector('.diffn')).toBeNull();
 await screen.getByRole('button',{name:'Show what changed in plans/report.md',exact:true}).click();
 await expect.poll(()=>[...document.querySelectorAll('.fchg__n')].map(line=>line.textContent)).toEqual(['Change 1 of 2','The Agent wrote the whole file. The version before it was not kept, so what changed cannot be marked.','Change 2 of 2','The rest of this change is not shown.']);
 expect(drawn()[0]).toBe('first words');
});
