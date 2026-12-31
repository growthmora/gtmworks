import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import BoardSwitcher from '@/app/board-switcher';
import { BoardTabs } from '@/app/board-tabs';
import { boardChoice, chooseBoard, useBoardChoice } from '@/app/board-read';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/board.css';

// The Kanban board's switcher (#2162, #4908) over a fetch that answers as the boards' routes do: what is sent when a board is
// made, changed and archived, what an import says it changed, and the boards pinned as tabs.
type Sent={method:string,url:string,body:Record<string,unknown>|null};
let sent:Sent[]=[]; let importAnswer:object={};
let boards:{slug:string,name:string,total:number,running?:number,description?:string,icon?:string,folder?:string}[]=[];
let count=0; let company='';
beforeEach(()=>{
 company=`10000000-0000-0000-0000-0000490800${String(++count).padStart(2,'0')}`; sent=[]; importAnswer={};
 boards=[{slug:'default',name:'Default',total:2,description:'',icon:'',folder:''},{slug:'launch',name:'Launch',total:1,description:'The spring one',icon:'🚀',folder:'/work/launch'}];
 vi.stubGlobal('fetch',async (url:string,init?:RequestInit)=>{
  const method=init?.method??'GET'; const body=typeof init?.body==='string'?JSON.parse(init.body) as Record<string,unknown>:null;
  if(method!=='GET') sent.push({method,url,body});
  if(method==='POST'&&url.includes('/import')) return Response.json(importAnswer);
  if(method==='POST'&&url.includes('/export')) return new Response(new Blob(['x']));
  if(method==='POST') { const made={slug:String(body?.slug),name:String(body?.name),total:0}; boards=[...boards,made]; return Response.json({board:made}); }
  if(method==='PATCH') return body?.folder==='/nowhere'?Response.json({error:'boardFolderInvalid'},{status:400}):Response.json({board:boards.find(board=>board.slug===body?.board)});
  if(method==='DELETE') { boards=boards.filter(board=>board.slug!==body?.board); return Response.json({archived:body?.board}); }
  return Response.json({boards});
 });
});
afterEach(()=>{ vi.unstubAllGlobals(); });
function Head({manage=true}:{manage?:boolean}) { const choice=useBoardChoice(company); return <div className="gw"><div className="board-view"><BoardSwitcher company={company} manage={manage}/><BoardTabs company={company} choice={choice} choose={slug=>chooseBoard(company,slug)}/></div></div>; }
const openList=async()=>{ await render(<Head/>); await page.getByRole('button',{name:'Boards: Default'}).click(); };

test('a new board is made with its icon, description and folder, and opens only when asked', async () => {
 await openList();
 await page.getByRole('button',{name:'New board'}).click();
 await page.getByLabelText('Board name').fill('Autumn');
 await page.getByLabelText('Icon (an emoji)').fill('🍂');
 await page.getByLabelText('Description').fill('What we ship next');
 await page.getByLabelText(/^Default work folder/).fill('/work/autumn');
 await page.getByLabelText('Open it now').click();
 await page.getByRole('button',{name:'Make board'}).click();
 await expect.element(page.getByRole('button',{name:/^Autumn/})).toBeVisible();
 expect(sent[0].body).toMatchObject({slug:'autumn',name:'Autumn',icon:'🍂',description:'What we ship next',folder:'/work/autumn'});
 expect(boardChoice(company)).toBe('default');
});

test('a board\'s settings send only what was changed, and a folder that is not there is said', async () => {
 await openList();
 // The switcher shows what each board is for.
 await expect.element(page.getByText('The spring one')).toBeVisible();
 await page.getByRole('button',{name:'Settings of “Launch”'}).click();
 await page.getByLabelText(/^Default work folder/).fill('/nowhere');
 await page.getByRole('button',{name:'Save'}).click();
 await expect.element(page.getByRole('alert')).toHaveTextContent('That folder isn’t on the server. Write its full path.');
 expect(sent[0].body).toEqual({company,board:'launch',name:'Launch',was:'Launch',folder:'/nowhere'});
});

test('archiving says what becomes of the board and offers its export first', async () => {
 await openList();
 await expect.element(page.getByRole('button',{name:'Archive “Default”'})).not.toBeInTheDocument();
 await page.getByRole('button',{name:'Pin “Launch” as a tab'}).click();
 await page.getByRole('button',{name:'Archive “Launch”'}).click();
 const question=page.getByRole('alertdialog');
 await expect.element(question.getByText('It leaves gtmworks with its tasks. Its files stay on the server, and only whoever runs the server can bring it back.')).toBeVisible();
 await expect.element(question.getByText(/is working on one of its tasks/)).not.toBeInTheDocument();
 await question.getByRole('button',{name:'Export board'}).click();
 await expect.poll(()=>sent.map(one=>one.method)).toEqual(['POST']);
 await question.getByRole('button',{name:'Archive',exact:true}).click();
 await expect.element(page.getByRole('button',{name:/^Launch/})).not.toBeInTheDocument();
 expect(sent.at(-1)).toMatchObject({method:'DELETE',body:{board:'launch'}});
 expect(document.querySelector('.board-pins')).toBeNull();
});

test('archiving a board an Agent is working on says the Agent goes on and its result is not kept', async () => {
 boards[1].running=1;
 await openList();
 await page.getByRole('button',{name:'Archive “Launch”'}).click();
 await expect.element(page.getByRole('alertdialog').getByText('An Agent is working on one of its tasks now. Archiving does not stop the Agent, and that task’s result is not kept. To stop it, move the task to Triage first.')).toBeVisible();
 await page.getByRole('alertdialog').getByRole('button',{name:'Cancel'}).click();
 expect(sent).toEqual([]);
});

test('an import that landed under another address, or lost something, says so and waits to be read', async () => {
 importAnswer={board:{slug:'launch-2',name:'Launch',total:0},renamed:{from:'launch',to:'launch-2'},warnings:[{kind:'files',count:2},{kind:'triage',count:1}]};
 await openList();
 await page.getByRole('button',{name:'Import board'}).click();
 await userEvent.upload(page.getByLabelText('Board file (.tar.gz)'),new File(['x'],'launch.tar.gz',{type:'application/gzip'}));
 await page.getByRole('button',{name:'Import',exact:true}).click();
 const said=page.getByRole('dialog').getByRole('status');
 await expect.element(said.getByText('The address “launch” was taken, so this board’s is “launch-2”.')).toBeVisible();
 await expect.element(said.getByText('Two files weren’t in the archive, so they’re missing here.')).toBeVisible();
 await expect.element(said.getByText('1 task is in Triage: its work folder isn’t on this server.')).toBeVisible();
});

test('boards are pinned as tabs, moved with Alt and an arrow, and nothing is drawn while none is pinned', async () => {
 await render(<Head manage={false}/>);
 await page.getByRole('button',{name:'Boards: Default'}).click();
 expect(document.querySelector('.board-pins')).toBeNull();
 await page.getByRole('button',{name:'Pin “Default” as a tab'}).click();
 await page.getByRole('button',{name:'Pin “Launch” as a tab'}).click();
 await expect.element(page.getByRole('button',{name:'Pin “Launch” as a tab'})).toHaveAttribute('aria-pressed','true');
 await page.getByRole('button',{name:'Close'}).click();
 const tabs=()=>[...document.querySelectorAll('.board-pin bdi')].map(tab=>tab.textContent);
 expect(tabs()).toEqual(['Default','Launch']);
 const nav=page.getByRole('navigation',{name:'Pinned boards'});
 (document.querySelectorAll<HTMLElement>('.board-pin')[1]).focus();
 await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}');
 expect(tabs()).toEqual(['Launch','Default']);
 await expect.element(nav.getByText('“Launch” is now 1 of 2')).toBeInTheDocument();
 await nav.getByRole('button',{name:'Launch'}).click();
 await expect.poll(()=>boardChoice(company)).toBe('launch');
 // Kept in this browser alone.
 expect(JSON.parse(localStorage.getItem(`gtmworks.kanban.pins.${company}`)??'[]')).toEqual(['launch','default']);
});

// #5171: a Kanban board's address names it, so each act that changes the board says where the address goes.
test('the board chosen, the boards\' list closed, and a board that is gone each say where the address goes', async () => {
 const went=vi.fn(), listed=vi.fn();
 function Page({listing=false}:{listing?:boolean}) { return <div className="gw"><div className="board-view"><BoardSwitcher company={company} manage onSwitch={went} listing={listing} listed={listed}/></div></div>; }
 const screen=await render(<Page listing/>);
 // Open by its address, and closed with no board chosen.
 await expect.element(page.getByRole('dialog')).toBeVisible(); await page.getByRole('button',{name:'Close'}).click(); expect(listed).toHaveBeenCalledTimes(1); expect(went).not.toHaveBeenCalled();
 await screen.rerender(<Page/>); await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
 await page.getByRole('button',{name:'Boards: Default'}).click(); await page.getByRole('button',{name:/^Launch/}).click(); expect(went.mock.calls).toEqual([['launch',{gone:false}]]);
 // Archived elsewhere: the next read of the boards says so, and the default board takes its place with the address's Task kept.
 boards=boards.slice(0,1); await screen.unmount(); await render(<Page/>); await expect.poll(()=>went.mock.lastCall).toEqual(['default',{gone:true,keeps:true}]); expect(boardChoice(company)).toBe('default');
});

test('a board archived from the boards\' list leaves the list open and the address the list\'s', async () => {
 const went=vi.fn(); chooseBoard(company,'launch'); await render(<div className="gw"><div className="board-view"><BoardSwitcher company={company} manage onSwitch={went} listing listed={vi.fn()}/></div></div>);
 await page.getByRole('button',{name:'Archive “Launch”'}).click(); await page.getByRole('alertdialog').getByRole('button',{name:'Archive',exact:true}).click();
 await expect.poll(()=>boardChoice(company)).toBe('default'); await expect.element(page.getByRole('button',{name:'New board'})).toBeVisible(); expect(went).not.toHaveBeenCalled();
});
