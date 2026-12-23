import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { AgentEffort } from '@/app/settings-agent-effort';
import { AgentSaveBar } from '@/app/settings-agent-form';
import { ToastHost } from '@/app/toast';
import { messages as appMessages } from '@/lib/i18n.mjs';
const en = appMessages;
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/settings' }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'> & { replace?: boolean }) => <a {...Object.fromEntries(Object.entries(props).filter(([name]) => name !== 'replace'))}/> }));

// #179: an Agent's thinking level is the Engine's eight levels and no other, in its own order. The four the reference
// words carry its line under the control and the other four no line; the arrow keys move the choice forward to
// the right; only the Owner gets the control, every other Role reads the level as text; the choice is
// one key of the page's draft and goes in the Save bar's request.
const company='10000000-0000-0000-0000-000000000001';
let count=0;
const effortPage=(effort:string|null='medium',editable=true)=>{
 const agent=`ag-effort-${++count}`;
 return render(<>
  <ToastHost />
  <div id="sov-agent-panel"><AgentEffort agent={agent} effort={effort} editable={editable}/></div>
  <AgentSaveBar company={company} agent={agent} name="Lead"/>
 </>);
};
const answer=(body:object)=>new Response(JSON.stringify(body),{status:200,headers:{'Content-Type':'application/json'}});
afterEach(()=>{ vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test('the control lists the Engine\'s eight levels and no other, the reference\'s words for the four it words',async()=>{
 const screen=await effortPage();
 const radios=screen.getByRole('radio');
 await expect.poll(()=>document.querySelectorAll('[role=radio]').length).toBe(8);
 for(const [index,label] of [en.settingsEffortNone,en.settingsEffortMinimal,en.settingsEffortLow,en.settingsEffortMedium,en.settingsEffortHigh,en.settingsEffortXhigh,en.settingsEffortMax,en.settingsEffortUltra].entries())
  await expect.element(radios.nth(index)).toHaveTextContent(label);
 await expect.element(screen.getByRole('radio',{name:en.settingsEffortMedium})).toHaveAttribute('aria-checked','true');
});

test('the choice carries no explanation line under it',async()=>{
 const screen=await effortPage();
 for(const label of [en.settingsEffortNone,en.settingsEffortMinimal,en.settingsEffortLow,en.settingsEffortMedium,en.settingsEffortHigh,en.settingsEffortXhigh,en.settingsEffortMax,en.settingsEffortUltra]) {
  await screen.getByRole('radio',{name:label}).click();
  expect(document.getElementById('set-effort-hint')).toBeNull();
  await expect.element(screen.getByRole('radio',{name:label})).toHaveAttribute('aria-checked','true');
 }
});

test('the arrow keys move the choice: right is forward, left is back',async()=>{
 const screen=await effortPage('medium',true);
 await screen.getByRole('radio',{name:en.settingsEffortMedium}).click();
 await userEvent.keyboard('{ArrowRight}');
 await expect.element(screen.getByRole('radio',{name:en.settingsEffortHigh})).toHaveAttribute('aria-checked','true');
 await expect.element(screen.getByRole('radio',{name:en.settingsEffortHigh})).toHaveFocus();
 expect(document.getElementById('set-effort-hint')).toBeNull();
 await userEvent.keyboard('{ArrowLeft}');
 await expect.element(screen.getByRole('radio',{name:en.settingsEffortMedium})).toHaveAttribute('aria-checked','true');
 await userEvent.keyboard('{ArrowRight}');
 // The first and last levels are where the arrow stops.
 await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}');
 await expect.element(screen.getByRole('radio',{name:en.settingsEffortUltra})).toHaveAttribute('aria-checked','true');
});

test('a Manager, a Contributor and a Viewer read the level as text with no control',async()=>{
 await effortPage('high',false);
 expect(document.querySelectorAll('[role=radio]')).toHaveLength(0);
 await expect.poll(()=>document.getElementById('set-effort-val')?.textContent).toBe(en.settingsEffortHigh);
});

test('the chosen level joins the page draft and is saved with the bar in one request',async()=>{
 const sent:{url:string,body:{changes:Record<string,unknown>}}[]=[];
 vi.stubGlobal('fetch',(url:string,init:RequestInit)=>{
  const body=JSON.parse(String(init.body)) as {changes:Record<string,unknown>};
  sent.push({url,body});
  return Promise.resolve(answer({saved:{effort:body.changes.effort}}));
 });
 const screen=await effortPage('medium');
 const bar=document.getElementById('dp-savebar')!;
 expect(bar.hidden).toBe(true);
 await screen.getByRole('radio',{name:en.settingsEffortHigh}).click();
 await expect.poll(()=>bar.hidden).toBe(false);
 await screen.getByRole('button',{name:'Save',exact:true}).click();
 await expect.poll(()=>sent.length).toBe(1);
 expect(sent[0].url).toBe('/api/agent-page');
 expect(sent[0].body.changes).toEqual({effort:'high'});
 await expect.poll(()=>document.getElementById('dp-savebar')?.hidden).toBe(true);
 expect(document.getElementById('set-effort-hint')).toBeNull();
});

// #4182: eight levels in one row were 37px wide each on a phone, their words broken over two lines.
test('on a phone each level is a finger\'s 44px each way, its words on one line and none over another',async()=>{
 await page.viewport(390,844);
 try {
  await render(<div className="gw"><div className="ag-page"><AgentEffort agent={`ag-effort-${++count}`} effort="medium" editable/></div></div>);
  await expect.poll(()=>document.querySelectorAll('[role=radio]').length).toBe(8);
  const boxes=[...document.querySelectorAll('[role=radio]')].map(level=>level.getBoundingClientRect());
  for(const {width,height} of boxes) { expect(width).toBeGreaterThanOrEqual(44); expect(Math.round(height)).toBe(44); }
  expect(new Set(boxes.map(({top})=>Math.round(top))).size,'two rows').toBe(2);
  for(const [at,one] of boxes.entries()) for(const other of boxes.slice(at+1)) expect(one.right<=other.left||one.bottom<=other.top,'one beside or above the next').toBe(true);
 } finally { await page.viewport(1280,720); }
});
