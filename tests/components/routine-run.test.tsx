import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { RoutineRow } from '@/app/settings-routines';
import { i18n } from '@/lib/i18n.mjs';
import { RoutineRun, type RoutineRunData } from '@/app/c/[slug]/routines/[agent]/runs/[session]/routine-run';
import { fakeClock, untilDrawn } from './fake-clock';
import { openRows } from './open-rows';
import { takeComposerFocus, takeComposerPaste } from '@/lib/composer-focus';
import type { Routine } from '@/lib/engine.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// One router for every draw, as Next gives: an effect that depends on it starts again only when the router changes (#5411).
vi.mock('next/navigation', () => {
 const router={ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() };
 return { useRouter: () => router, useParams: () => ({ slug: 'pq-learning' }) };
});
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// #1825: a Routine's last result offers "Open the run", and the run's page draws its prompt, the Conversation's own
// line and card (what was done, each step in words, Failed as a reply draws it) and the final text, reading again every
// five seconds while it runs.
const agent='3a000000-0000-0000-0000-000000000011';
const routine:Routine={id:'aa000000a1',name:'Weekly report',prompt:'Write the weekly report.',schedule:{kind:'cron',expr:'0 9 * * 1',minutes:null,display:'0 9 * * 1'},timezone:null,on:true,
 state:'scheduled',nextRunAt:null,lastRunAt:'2026-12-08T09:00:00Z',lastStatus:'ok',lastCause:null,toTeamChat:false,model:null,skills:[],options:{repeat:{times:null,completed:0},graceMinutes:null,catchUp:null,effort:null,toolsets:null,alsoTo:[],failuresTo:null,watchUrl:null,after:[],onEngineDisk:false}};
const t=i18n().t;
const result=(session:string|null)=>({at:'2026-12-08T09:00:00Z',session,outcome:'text',text:'Spend 806 EGP, 22 leads.'});

test('the last result of a Routine that ran offers Open the run, naming that run\'s session', async () => {
 const session='cron_aa000000a1_1765184400000';
 vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({result:result(session)}),{status:200})));
 const screen = await render(<><div className="gw"><RoutineRow t={t} company="co-1" agent={agent} agentName="Meta Ads" routine={routine} canManage={false} now={new Date().toISOString()}/></div></>);
 await expect.element(screen.getByText('Spend 806 EGP, 22 leads.')).not.toBeInTheDocument();
 await openRows();
 await expect.element(screen.getByText('Spend 806 EGP, 22 leads.')).toBeVisible();
 const open=screen.getByRole('link', { name: 'Open the run' });
 await expect.element(open).toBeVisible();
 expect(open.element().getAttribute('href')).toBe(`/c/pq-learning/routines/${agent}/runs/${session}?routine=${routine.id}`);
 // A run the Engine keeps no session for opens nothing.
 await screen.unmount();
 vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({result:result(null)}),{status:200})));
 const again = await render(<><div className="gw"><RoutineRow t={t} company="co-1" agent={agent} agentName="Meta Ads" routine={routine} canManage={false} now={new Date().toISOString()}/></div></>);
 await openRows();
 await expect.element(again.getByText('Spend 806 EGP, 22 leads.')).toBeVisible();
 expect(again.getByRole('link', { name: 'Open the run' }).query()).toBeNull();
});

// #5155: a Routine is opened to read what it made, so its result is there with the row, and leads to a chat about it.
test('a row that has run opens on its last result, read anew each time, and one that never ran asks the Engine for nothing', async () => {
 let text='Spend 806 EGP, 22 leads.';
 const reads=vi.fn(async () => new Response(JSON.stringify({result:{...result(null),text}}),{status:200}));
 vi.stubGlobal('fetch', reads);
 const screen = await render(<div className="gw"><RoutineRow t={t} company="co-1" agent={agent} agentName="Meta Ads" routine={routine} canManage={false} now={new Date().toISOString()}/>
  <RoutineRow t={t} company="co-1" agent={agent} agentName="Meta Ads" routine={{...routine,id:'aa000000a2',name:'New one',lastRunAt:null}} canManage={false} now={new Date().toISOString()}/></div>);
 const opener=screen.getByRole('button', { name: 'Weekly report', exact: true });
 await expect.element(opener).toBeVisible();
 expect(reads).not.toHaveBeenCalled();
 await opener.click();
 await expect.element(screen.getByText('Spend 806 EGP, 22 leads.')).toBeVisible();
 // A Viewer reads it and is offered no chat.
 expect(screen.getByRole('link', { name: 'Ask about it' }).query()).toBeNull();
 await opener.click();
 text='Spend 910 EGP, 25 leads.';
 await opener.click();
 await expect.element(screen.getByText('Spend 910 EGP, 25 leads.')).toBeVisible();
 expect(reads).toHaveBeenCalledTimes(2);
 await screen.getByRole('button', { name: 'New one', exact: true }).click();
 await expect.element(screen.getByRole('button', { name: 'Show the last result of “New one”' })).toBeVisible();
 expect(reads).toHaveBeenCalledTimes(2);
});

test('Ask about it opens a new chat with the Agent, the result quoted for its box under the Routine and the run\'s time', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({result:{...result(null),text:'Spend 806 EGP.\n\nThe first campaign is out.'}}),{status:200})));
 const stay=(event:Event)=>event.preventDefault(); document.addEventListener('click',stay);
 try {
  const screen = await inRow({canWrite:true});
  await openRows();
  const ask=screen.getByRole('link', { name: 'Ask about it' });
  await expect.element(ask).toHaveAttribute('href',`/c/pq-learning/chat/${agent}`);
  await ask.click();
  expect(takeComposerFocus(`/c/pq-learning/chat/${agent}`)).toBe('');
  expect(takeComposerPaste()).toMatch(/^From your Routine “Weekly report”, Dec 8, 2026, 9:00\sAM:\n\n> Spend 806 EGP\.\n>\n> The first campaign is out\.\n\n$/);
 } finally { document.removeEventListener('click',stay); }
});

// #4382: a run that failed may have written something first, which read as its result.
test('what a failed run wrote before it failed is never shown as its result', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({result:{...result(null),outcome:'failed',text:'Reading the ads'}}),{status:200})));
 const screen = await render(<><div className="gw"><RoutineRow t={t} company="co-1" agent={agent} agentName="Meta Ads" routine={{...routine,lastStatus:'failed'}} canManage={false} now={new Date().toISOString()}/></div></>);
 await openRows();
 await expect.element(screen.getByText('The last run didn’t finish. This is what it wrote before that:')).toBeVisible();
 await expect.element(screen.getByText('Reading the ads')).toBeVisible();
});

// #4382: the Engine holds a Routine that made its last run as switched off and completed, and refuses to switch it on.
test('a Routine that has made all its runs is done, not paused, and has no switch that cannot work', async () => {
 const once:Routine={...routine,schedule:{kind:'once',expr:null,minutes:null,display:null},on:false,state:'completed'};
 const row=(one:Routine)=><div className="gw"><RoutineRow t={t} company="co-1" agent={agent} agentName="Meta Ads" routine={one} canManage now={new Date().toISOString()}/></div>;
 const screen = await render(row(once));
 await expect.element(screen.getByText('Done · it has made all its runs')).toBeVisible();
 expect(screen.getByText(/Paused/).query()).toBeNull();
 expect(screen.getByRole('switch', { name: 'Weekly report', exact: true }).query()).toBeNull();
 await screen.rerender(row({...once,state:'paused'}));
 // One switched off says so by its switch alone (#4465).
 await expect.element(screen.getByRole('switch', { name: 'Weekly report', exact: true })).toHaveAttribute('aria-checked', 'false');
 expect(document.querySelector('.rt-next')).toBeNull();
});

// #3996: the earlier runs of a Routine read from the Engine when asked: each with when it started, how long it took, how
// it ended and what it answered, newest first, and a run with a session opens its run page.
test('the earlier runs of a Routine show their time, duration, outcome and result when asked', async () => {
 const run=(session:string|null)=>({at:'2026-12-08T09:00:00Z',duration:125,outcome:'failed' as const,result:'The model did not answer.',session});
 const opened=run('cron_aa000000a1_1765184400000');
 const finished={...opened,outcome:'finished' as const,duration:40,result:'Spend 806 EGP, 22 leads.'};
 const fetchMock=vi.fn(async (url:string)=>new Response(JSON.stringify(String(url).includes('runs=1')?{runs:[opened,finished]}:{result:result(opened.session)}),{status:200}));
 vi.stubGlobal('fetch', fetchMock);
 const screen = await render(<><div className="gw"><RoutineRow t={t} company="co-1" agent={agent} agentName="Meta Ads" routine={routine} canManage={false} now="2026-12-14T12:00:00Z"/></div></>);
 await openRows();
 await screen.getByRole('button', { name: 'Show the earlier runs of “Weekly report”' }).click();
 await expect.element(screen.getByText('The model did not answer.')).toBeVisible();
 await expect.element(screen.getByRole('list').getByText('Spend 806 EGP, 22 leads.')).toBeVisible();
 expect([...document.querySelectorAll('.rt-runs__outcome')].map(node => node.textContent)).toEqual(['Failed', 'Finished']);
 await expect.element(screen.getByText('2 min 5 s', { exact: true })).toBeVisible();
 await expect.element(screen.getByText('40 s', { exact: true })).toBeVisible();
 expect(fetchMock.mock.calls.some(([url])=>String(url).includes(`/api/agent-routines?company=co-1&agent=${agent}&routine=${routine.id}&runs=1`))).toBe(true);
 const links=screen.getByRole('list').getByRole('link', { name: 'Open the run' }).elements();
 expect(links.length).toBe(2);
 expect(links[0].getAttribute('href')).toBe(`/c/pq-learning/routines/${agent}/runs/${opened.session}?routine=${routine.id}`);
 // A history the server could not read says so, never "no earlier runs".
 await screen.unmount();
 vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', {status:503})));
 const again = await render(<><div className="gw"><RoutineRow t={t} company="co-1" agent={agent} agentName="Meta Ads" routine={routine} canManage={false} now="2026-12-14T12:00:00Z"/></div></>);
 await openRows();
 await again.getByRole('button', { name: 'Show the earlier runs of “Weekly report”' }).click();
 await expect.element(again.getByText('The earlier runs could not be read. Try again in a moment.')).toBeVisible();
});

const running:RoutineRunData={agent,agentName:'Meta Ads',routine:routine.id,routineName:'Weekly report',outcome:'running',
 prompt:'Write the weekly report.',steps:{list:[{tool:'web_search',preview:'weekly leads',state:'started'}],seconds:null},text:null};
const ended:RoutineRunData={...running,outcome:'text',text:'Spend 806 EGP, 22 leads.',steps:{list:[
 {tool:'web_search',preview:'weekly leads',state:'done'},
 {tool:'terminal',preview:'fetch report',state:'failed',error:'exit 1'},
],seconds:null}};
const drawn=(initial:RoutineRunData) => render(<><div className="gw"><RoutineRun initial={initial} company="co-1" agent={agent} routine={routine.id} session="cron_aa000000a1_1765184400000"/></div></>);

// #4344: what a run wrote before it failed is shown, and never as if it were its result.
test('a run that failed says so above what it wrote', async () => {
 const screen = await drawn({...ended,outcome:'failed',text:'Half of the report.'});
 await expect.element(screen.getByText('Half of the report.')).toBeVisible();
 expect([...document.querySelectorAll('.plan-run-note, .plan-run-text, .plan-run-reply')].map(node => node.textContent)).toEqual(['Write the weekly report.', 'Failed', 'Half of the report.']);
});

// #3996: a Routine's run page lists the earlier runs apart from the one shown, with time, duration, outcome and result.
test('a run page lists the earlier runs without repeating the run shown', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
 const earlier = [{ at: '2026-12-07T09:00:00Z', duration: 40, outcome: 'failed' as const, result: 'The model did not answer.', session: 'cron_aa000000a1_1765098000000' },
  { at: '2026-11-30T09:00:00Z', duration: null, outcome: 'finished' as const, result: null, session: 'cron_aa000000a1_1764493200000' }];
 const screen = await render(<><div className="gw"><main className="plan-run"><RoutineRun initial={ended} earlier={{runs:earlier,next:null}} now="2026-12-14T12:00:00Z" company="co-1" agent={agent} routine={routine.id} session="cron_aa000000a1_1765184400000"/></main></div></>);
 await expect.element(screen.getByRole('heading', { name: 'Earlier runs', exact: true })).toBeVisible();
 await expect.element(screen.getByText('The model did not answer.', { exact: true })).toBeVisible();
 expect([...document.querySelectorAll('.rt-runs__outcome')].map(node => node.textContent)).toEqual(['Failed', 'Finished']);
 await expect.element(screen.getByText('40 s', { exact: true })).toBeVisible();
 await expect.element(screen.getByText('No result', { exact: true })).toBeVisible();
 const links = screen.getByRole('link', { name: 'Open the run' }).elements();
 expect(links.map(link => link.getAttribute('href'))).toEqual(earlier.map(run => `/c/pq-learning/routines/${agent}/runs/${run.session}?routine=${routine.id}`));
});

// A Routine of every hour is past its newest ten runs before the day is out: the list reads on to its first, and says so there.
test('the earlier runs go on past the first ten, to the first run there is', async () => {
 const run=(n:number,outcome:'finished'|'failed'='finished')=>({at:new Date(Date.UTC(2026,11,14-n)).toISOString(),duration:40,outcome,result:`Report ${n}`,session:`cron_aa000000a1_${n}`});
 let down=false;
 const fetchMock=vi.fn(async (url:string)=>down?new Response('{}',{status:503}):new Response(JSON.stringify(String(url).includes('before=500')?{runs:[run(3),run(4,'failed')],next:null}:{runs:[run(1),run(2)],next:500}),{status:200}));
 vi.stubGlobal('fetch', fetchMock);
 const screen = await render(<div className="gw"><RoutineRow t={t} company="co-1" agent={agent} agentName="Meta Ads" routine={routine} canManage={false} now="2026-12-14T12:00:00Z"/></div>);
 await openRows();
 await screen.getByRole('button', { name: 'Show the earlier runs of “Weekly report”' }).click();
 const more=screen.getByRole('button', { name: 'Show older runs' });
 await expect.element(more).toBeVisible();
 // A read that fails keeps what is listed and the way to try again.
 down=true; await more.click();
 await expect.element(screen.getByText('The earlier runs could not be read. Try again in a moment.')).toBeVisible();
 expect(document.querySelectorAll('.rt-runs__run').length).toBe(2);
 down=false; await more.click();
 await expect.element(screen.getByText('Report 4')).toBeVisible();
 expect([...document.querySelectorAll('.rt-runs__run .rt-result__text')].map(node=>node.textContent)).toEqual(['Report 1','Report 2','Report 3','Report 4']);
 const end=screen.getByText('No older runs. These are all the runs that are kept.');
 await expect.element(end).toBeVisible();
 await expect.element(end).toHaveFocus();
 expect(more.query()).toBeNull();
});

// Omar, 2026-12-23: a Routine's result is read as a chat's reply is: Markdown drawn, and its files under it.
test('a run\'s result is drawn as a reply, with the files it handed over under it', async () => {
 const asked: string[] = [];
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => { asked.push(`${init?.method} ${url}`); return new Response(null, { headers: { 'X-File-Size': '2048' } }); }));
 const screen = await drawn({...ended, text: '## This week\n\n| Ad | Leads |\n| --- | --- |\n| One | 22 |', files: [{ id: 0, key: '0', name: 'report.pdf' }], missed: ['draft.pdf']});
 await expect.element(screen.getByRole('heading', { name: 'This week' })).toBeVisible();
 await expect.element(screen.getByRole('cell', { name: '22' })).toBeVisible();
 await expect.element(screen.getByText('2 KB')).toBeVisible();
 const at = `/c/pq-learning/files/routine/${agent}/cron_aa000000a1_1765184400000/0?routine=${routine.id}`;
 expect(screen.getByRole('link', { name: 'Open report.pdf' }).element().getAttribute('href')).toBe(at);
 expect(asked).toEqual([`HEAD ${at}`]);
 await expect.element(screen.getByText(/draft\.pdf.* is outside the folders/)).toBeVisible();
});

test('a run still going says Running with its steps so far, reads again after five seconds and shows what it ended with', async () => {
 fakeClock();
 const fetchMock=vi.fn(async () => new Response(JSON.stringify({run:ended}),{status:200}));
 vi.stubGlobal('fetch', fetchMock);
 const screen = await drawn(running);
 await expect.element(screen.getByText('Running…')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Searching the web' })).toBeVisible();
 await vi.advanceTimersByTimeAsync(4999);
 expect(fetchMock).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(1);
 await untilDrawn(() => document.body.textContent?.includes('Spend 806 EGP, 22 leads.') ?? false, 'the run\'s final text');
 expect(screen.getByText('Running…').query()).toBeNull();
 await expect.element(screen.getByText('Spend 806 EGP, 22 leads.')).toBeVisible();
 expect(fetchMock).toHaveBeenCalledTimes(1);
 // The line and its card are the Conversation's own: each step in words with its subject, and Failed as a reply draws it.
 await screen.getByRole('button', { name: 'Searched the web, ran a command, 1 failed' }).click();
 await expect.element(screen.getByText('weekly leads')).toBeVisible();
 await expect.element(screen.getByText('fetch report')).toBeVisible();
 await expect.element(screen.getByText('Failed', { exact: true })).toBeVisible();
 await screen.getByRole('button', { name: /^Ran a command fetch report/ }).click();
 await expect.element(screen.getByText('exit 1', { exact: true })).toBeVisible();
});

// #5811: a run still going shows its steps as they happen, as a chat does, and what is read under them stays where it is.
test('the steps of a run still going are seen with no press, and fold once it ended, with what is read under them left in its place', async () => {
 fakeClock();
 const many=(count:number)=>({list:Array.from({length:count},(_,n)=>({tool:`tool_${n}`,preview:null,state:'done' as const})),seconds:null});
 const answers:RoutineRunData[]=[{...running,steps:many(6)},{...ended,steps:many(12)}];
 vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({run:answers.shift()}),{status:200})));
 const earlier=Array.from({length:12},(_,n)=>({at:`2026-12-0${n%7+1}T09:00:00Z`,duration:40,outcome:'finished' as const,result:`Report ${n}`,session:`cron_aa000000a1_${n}`}));
 await render(<div className="gw"><div className="app-content" style={{height:400,overflowY:'auto',overflowAnchor:'none'}}><main className="plan-run"><RoutineRun initial={{...running,steps:many(3)}} earlier={{runs:earlier,next:null}} now="2026-12-14T12:00:00Z" company="co-1" agent={agent} routine={routine.id} session="cron_aa000000a1_1765184400000"/></main></div></div>);
 const steps=()=>[...document.querySelectorAll('.steps__list:not([hidden]) > li')].map(row=>row.textContent);
 expect(steps()).toEqual(['tool_0','tool_1','tool_2']);
 const view=document.querySelector('.app-content')!; const head=document.getElementById('run-earlier-h')!; const place=()=>head.getBoundingClientRect().top-view.getBoundingClientRect().top;
 view.scrollTop+=place()-100;
 await vi.advanceTimersByTimeAsync(5000);
 await untilDrawn(() => steps().length===6, 'the steps made since');
 expect(place()).toBeCloseTo(100,0);
 await vi.advanceTimersByTimeAsync(5000);
 await untilDrawn(() => document.body.textContent?.includes('Used 12 tools') ?? false, 'the end of the run');
 expect(steps()).toEqual([]);
 expect(place()).toBeCloseTo(100,0);
});

// A read that is out until its own signal ends it, as the browser's is.
const neverAnswered=(init?:RequestInit)=>new Promise<Response>((_answer,refuse)=>init?.signal?.addEventListener('abort',()=>refuse(init.signal!.reason)));

// #5016: a read whose answer never comes (a phone changed network, a computer slept) held the page on "Running…" until a reload.
test('a run still going is read again when a read of it is never answered, and shows what it ended with', async () => {
 fakeClock();
 const fetchMock=vi.fn((_url:string,init?:RequestInit)=>fetchMock.mock.calls.length>1?Promise.resolve(new Response(JSON.stringify({run:ended}),{status:200})):neverAnswered(init));
 vi.stubGlobal('fetch', fetchMock);
 const screen = await drawn(running);
 await vi.advanceTimersByTimeAsync(5000);
 expect(fetchMock).toHaveBeenCalledTimes(1);
 // A long run on a slow Engine takes the server over a minute: its read is not given up on, and no second is asked beside it.
 await vi.advanceTimersByTimeAsync(80_000);
 expect(fetchMock).toHaveBeenCalledTimes(1);
 expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false);
 await expect.element(screen.getByText('Running…')).toBeVisible();
 await vi.advanceTimersByTimeAsync(15_000);
 expect(fetchMock).toHaveBeenCalledTimes(2);
 await untilDrawn(() => document.body.textContent?.includes('Spend 806 EGP, 22 leads.') ?? false, 'the run\'s final text');
 expect(screen.getByText('Running…').query()).toBeNull();
});

test('leaving the page of a run still going cancels the read it has out', async () => {
 fakeClock();
 const fetchMock=vi.fn<typeof fetch>(()=>new Promise<Response>(()=>{}));
 vi.stubGlobal('fetch', fetchMock);
 const screen = await drawn(running);
 await vi.advanceTimersByTimeAsync(5000);
 expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false);
 await screen.unmount();
 expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
});

// #5021: the same in a Routine's row in Settings, whose reads had no limit either.
const row=(props:Partial<ComponentProps<typeof RoutineRow>>={}) => <div className="gw"><RoutineRow t={t} company="co-1" agent={agent} agentName="Meta Ads" routine={routine} canManage={false} now="2026-12-14T12:00:00Z" {...props}/></div>;
const inRow=(props?:Partial<ComponentProps<typeof RoutineRow>>) => render(row(props));
const said=(words:string)=>document.body.textContent?.includes(words) ?? false;

test('the reads of a Routine do without `AbortSignal.any`, which the oldest browser the app is built for lacks', async () => {
 vi.spyOn(AbortSignal, 'any').mockImplementation(()=>{ throw new TypeError('AbortSignal.any is not a function'); });
 vi.stubGlobal('fetch', vi.fn(async (url:string) => new Response(JSON.stringify(url.includes('runs=1')?{runs:[],next:null}:{result:result(null)}),{status:200})));
 const screen = await inRow();
 await openRows();
 await expect.element(screen.getByText('Spend 806 EGP, 22 leads.')).toBeVisible();
 await screen.getByRole('button', { name: 'Show the earlier runs of “Weekly report”' }).click();
 await expect.element(screen.getByText('No earlier runs yet.')).toBeVisible();
});

test('a run started from its row is followed past a read that is never answered, until its result ends "Running"', async () => {
 const reads=vi.fn((init?:RequestInit)=>reads.mock.calls.length>1?Promise.resolve(new Response(JSON.stringify({result:result(null)}),{status:200})):neverAnswered(init));
 vi.stubGlobal('fetch', vi.fn((_url:string,init?:RequestInit)=>init?.method==='POST'?Promise.resolve(new Response(JSON.stringify({routine,logged:true}),{status:200})):reads(init)));
 const onChanged=vi.fn();
 const screen = await inRow({canManage:true,onChanged});
 fakeClock();
 await screen.getByRole('button', { name: 'Run “Weekly report” now' }).click();
 await untilDrawn(() => vi.getTimerCount()>0 && said('Running…'), 'Running');
 await vi.advanceTimersByTimeAsync(2000);
 expect(reads).toHaveBeenCalledTimes(1);
 // The row drawn again while its read is out keeps that read (#5411).
 await screen.rerender(row({canManage:true,onChanged}));
 // The server may need twenty seconds of a slow Engine: that read is not given up on, and no second is asked beside it.
 await vi.advanceTimersByTimeAsync(30_000);
 expect(reads).toHaveBeenCalledTimes(1);
 expect(reads.mock.calls[0][0]?.signal?.aborted).toBe(false);
 expect(said('Running…')).toBe(true);
 await vi.advanceTimersByTimeAsync(40_000);
 expect(reads).toHaveBeenCalledTimes(2);
 await untilDrawn(() => !said('Running…'), 'the end of the run');
 expect(onChanged).toHaveBeenCalledTimes(1);
});

test('a last result and earlier runs whose read is never answered say they could not be read', async () => {
 vi.stubGlobal('fetch', vi.fn((_url:string,init?:RequestInit)=>neverAnswered(init)));
 const screen = await inRow();
 fakeClock();
 await screen.getByRole('button', { name: 'Weekly report', exact: true }).click();
 await screen.getByRole('button', { name: 'Show the earlier runs of “Weekly report”' }).click();
 await untilDrawn(() => document.querySelectorAll('.rt-result .shimmer').length===2, 'both loading lines');
 await vi.advanceTimersByTimeAsync(65_000);
 await untilDrawn(() => said('The earlier runs could not be read. Try again in a moment.'), 'the earlier runs unread');
 await untilDrawn(() => document.querySelectorAll('.rt-result[role="alert"]').length===2, 'the last result unread');
});

test('older runs whose read is never answered say so, and are asked again with a press', async () => {
 const run={at:'2026-12-08T09:00:00Z',duration:40,outcome:'finished' as const,result:'Report 1',session:null};
 const older=vi.fn((init?:RequestInit)=>older.mock.calls.length>1?Promise.resolve(new Response(JSON.stringify({runs:[{...run,result:'Report 2'}],next:null}),{status:200})):neverAnswered(init));
 vi.stubGlobal('fetch', vi.fn((url:string,init?:RequestInit)=>url.includes('before=')?older(init):Promise.resolve(new Response(JSON.stringify({runs:[run],next:500}),{status:200}))));
 const screen = await inRow();
 await openRows();
 await screen.getByRole('button', { name: 'Show the earlier runs of “Weekly report”' }).click();
 const more=screen.getByRole('button', { name: 'Show older runs' });
 await expect.element(more).toBeVisible();
 fakeClock();
 await more.click();
 await vi.advanceTimersByTimeAsync(65_000);
 await untilDrawn(() => said('The earlier runs could not be read. Try again in a moment.'), 'the older runs unread');
 await more.click();
 await untilDrawn(() => said('Report 2'), 'the older runs');
});

test('a run that ended reads its final text, and a silent one says so', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => new Response('{"state":"unreadable"}',{status:503})));
 const screen = await drawn(ended);
 await expect.element(screen.getByText('Spend 806 EGP, 22 leads.')).toBeVisible();
 await expect.element(screen.getByText('Running…')).not.toBeInTheDocument();
 const silent = await drawn({...ended,outcome:'silent',text:null,prompt:null,steps:{list:[],seconds:null}});
 await expect.element(silent.getByText('The last run stayed silent: it had nothing to say.')).toBeVisible();
 await expect.element(silent.getByText('What it was asked isn’t available.')).toBeVisible();
});

// #4093: on a phone a Routine's own switch stands beside its name, with a form of it open or none: a form that held a choice sent
// the switch under the whole form, where a press meant for the form turned the Routine off.
test('on a phone the switch stays beside the Routine when its time or how it runs is being changed', async () => {
 await page.viewport(390, 844);
 vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })));
 const screen = await render(<div className="gw"><div className="sov"><ul className="panel-card"><RoutineRow t={t} company="co-1" agent={agent} agentName="Meta Ads" routine={routine} canManage now={new Date().toISOString()}/></ul></div></div>);
 const top = () => Math.round(document.querySelector('.rt-row > .switch')!.getBoundingClientRect().top - document.querySelector('.rt-row')!.getBoundingClientRect().top);
 const closed = top();
 await openRows();
 expect(top()).toBe(closed);
 await screen.getByRole('button', { name: 'Change when “Weekly report” runs' }).click();
 await expect.element(screen.getByRole('combobox').first()).toBeVisible();
 expect(top()).toBe(closed);
 await screen.getByRole('button', { name: 'Cancel' }).click();
 await screen.getByRole('button', { name: 'How Weekly report runs' }).click();
 await expect.element(screen.getByRole('combobox').first()).toBeVisible();
 expect(top()).toBe(closed);
});

// #4391: the text another person saved while this one was being written stays, is shown, and is replaced only by a second Save.
test('a Routine\'s text another person changed meanwhile is not written over without a word', async () => {
 let held='Write the weekly report.'; const sent:{prompt?:string,was?:string}[]=[];
 vi.stubGlobal('fetch', vi.fn(async (_url:string,init?:RequestInit) => {
  if(init?.method!=='POST') return new Response('{}',{status:503});
  const body=JSON.parse(String(init.body)); sent.push(body);
  if(body.was!==held) return new Response(JSON.stringify({error:'routineTextChanged',routine:{...routine,prompt:held}}),{status:409});
  held=body.prompt; return new Response(JSON.stringify({routine:{...routine,prompt:held},logged:true}),{status:200});
 }));
 const screen = await render(<><div className="gw"><RoutineRow t={t} company="co-1" agent={agent} agentName="Meta Ads" routine={routine} canManage now={new Date().toISOString()} onChanged={()=>{}}/></div></>);
 await openRows();
 await screen.getByRole('button', { name: 'Edit “Weekly report”' }).click();
 const box=screen.getByLabelText('What to do'); await box.fill('Mine'); held='Theirs, by campaign';
 await screen.getByRole('button', { name: 'Save', exact: true }).click();
 await expect.element(screen.getByText('Someone changed this text while you were writing, so it wasn’t saved. Save again to replace theirs:')).toBeVisible();
 await expect.element(screen.getByText('Theirs, by campaign')).toBeVisible(); await expect.element(box).toHaveValue('Mine'); expect(held).toBe('Theirs, by campaign');
 await screen.getByRole('button', { name: 'Save', exact: true }).click();
 await expect.poll(()=>held).toBe('Mine'); expect(sent.map(one=>one.was)).toEqual(['Write the weekly report.','Theirs, by campaign']);
});

// #4465: a closed row is its name, when it runs, its next run, Run now and its switch, with a last run that didn't finish;
// the other actions and what a result sent to the team chat costs wait in the row, opened with the keyboard as with a press.
test('a Routine\'s row opens in place to its other actions and to what the team chat costs, and closes with an edit kept', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
 const screen = await render(<><div className="gw"><RoutineRow t={t} company="co-1" agent={agent} agentName="Meta Ads" routine={{...routine,lastStatus:'failed',nextRunAt:'2026-12-14T09:00:00Z'}} canManage now="2026-12-10T12:00:00Z"/></div></>);
 const inside = ['Hide the result', 'Show the earlier runs of “Weekly report”', 'Edit “Weekly report”', 'Change when “Weekly report” runs', 'How Weekly report runs'];
 const cost = screen.getByText('Meta Ads answers each result in the chat, one more reply for each run.');
 await expect.element(screen.getByText(/didn’t finish/)).toBeVisible();
 await expect.element(screen.getByText(/^Next run:/)).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Run “Weekly report” now' })).toBeVisible();
 await expect.element(screen.getByRole('switch', { name: 'Weekly report', exact: true })).toBeVisible();
 for (const name of inside) expect(screen.getByRole('button', { name }).query(), name).toBeNull();
 await expect.element(cost).not.toBeVisible();
 const opener = screen.getByRole('button', { name: 'Weekly report', exact: true });
 (opener.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(opener).toHaveAttribute('aria-expanded', 'true');
 for (const name of inside) await expect.element(screen.getByRole('button', { name })).toBeVisible();
 const chat = screen.getByRole('switch', { name: 'Send the result of “Weekly report” to the team chat' });
 await expect.element(chat).toBeVisible();
 await expect.element(cost).toBeVisible();
 expect(document.getElementById(chat.element().getAttribute('aria-describedby')!)?.textContent).toBe(cost.element().textContent);
 await screen.getByRole('button', { name: 'Edit “Weekly report”' }).click();
 await screen.getByLabelText('What to do').fill('Mine');
 await opener.click();
 await expect.element(screen.getByLabelText('What to do')).not.toBeVisible();
 await opener.click();
 await expect.element(screen.getByLabelText('What to do')).toHaveValue('Mine');
});

// The Engine turns a finished Routine on again for no change here, so its time and how it runs are not offered.
test('a finished Routine offers its removal, asked twice, and neither Change time nor How it runs', async () => {
 const sent: unknown[] = [];
 vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => { if(init?.body) sent.push(JSON.parse(String(init.body))); return new Response(JSON.stringify(init?.body?{ok:true}:{result:result(null)}),{status:200}); }));
 const done={...routine,state:'completed' as const,on:false,options:{...routine.options,repeat:{times:1,completed:1}}};
 const screen = await render(<div className="gw"><RoutineRow t={t} company="co-1" agent={agent} agentName="Meta Ads" routine={done} canManage now={new Date().toISOString()}/></div>);
 await screen.getByRole('button', { name: 'Weekly report', exact: true }).click();
 await expect.element(screen.getByRole('button', { name: 'Edit “Weekly report”' })).toBeVisible();
 expect(screen.getByRole('button', { name: /Change when|How .* runs/ }).query()).toBeNull();
 expect(screen.getByRole('switch', { name: 'Weekly report', exact: true }).query()).toBeNull();
 await screen.getByRole('button', { name: 'Delete “Weekly report”' }).click();
 expect(sent).toEqual([]);
 await expect.element(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
 await screen.getByRole('button', { name: 'Delete “Weekly report”' }).click();
 await vi.waitFor(() => expect(sent).toEqual([expect.objectContaining({ action: 'delete', routine: routine.id })]));
});

// The Engine starts a finished one-time job again at a new time (`cron resume --at`), and refuses it a repeating one.
test('a finished one-time Routine keeps Change time, which offers one time only and sends it', async () => {
 const sent: Record<string,unknown>[] = [];
 vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => { if(init?.body) sent.push(JSON.parse(String(init.body))); return new Response(JSON.stringify(init?.body?{ok:true}:{result:result(null)}),{status:200}); }));
 const done={...routine,schedule:{kind:'once' as const,expr:'2026-12-08T09:00:00+00:00',minutes:null,display:'once at 2026-12-08 09:00'},state:'completed' as const,on:false};
 const screen = await render(<div className="gw"><RoutineRow t={t} company="co-1" agent={agent} agentName="Meta Ads" routine={done} canManage now={new Date().toISOString()}/></div>);
 await screen.getByRole('button', { name: 'Weekly report', exact: true }).click();
 expect(screen.getByRole('button', { name: /How .* runs/ }).query()).toBeNull();
 expect(screen.getByRole('switch', { name: 'Weekly report', exact: true }).query()).toBeNull();
 await screen.getByRole('button', { name: t('routineChangeLabel','Weekly report') }).click();
 const kinds=screen.getByRole('combobox', { name: t('routineWhen') });
 expect([...kinds.element().querySelectorAll('option')].map(option=>option.value)).toEqual(['once']);
 await screen.getByRole('button', { name: t('routineSave') }).click();
 const tomorrow=new Date(Date.now()+864e5); tomorrow.setHours(9,0,0,0);
 await vi.waitFor(() => expect(sent).toEqual([expect.objectContaining({ action: 'change', routine: routine.id, schedule: tomorrow.toISOString().replace('.000Z','Z') })]));
});
