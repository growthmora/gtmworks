import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import BoardOrchestration from '@/app/board-orchestration';
import { LooksProvider } from '@/lib/agent-looks-client';
import '@/app/globals.css';
import '@/app/tokens.css';

// The board's orchestration settings (#2118; #2474, #3073, #2984): the reads of the settings and the changes a person makes
// cross on the network. Every request here is held until the test answers it, in the order the test chooses: a read on its
// way when a change begins answers from before it and is dropped (the store ADR's cut, through lib/read-order.ts), and a
// change whose write and whose read after it both failed is drawn as not confirmed, neither the refused value nor the old one.
type Asked={method:string,url:string,body:Record<string,unknown>|null,answer:(status:number,body?:unknown)=>void};
let asked:Asked[]=[];
const company='10000000-0000-0000-0000-000000002984';
const ads={id:'3b000000-0000-0000-0000-000000000011',name:'Ads',main:false,description:'',descriptionAuto:false};
const settings=(more:Record<string,unknown>={})=>({settings:{orchestrator:'',defaultAssignee:'',autoDecompose:true,autoPromoteChildren:true,orchestratorUses:null,defaultAssigneeUses:null,...more},agents:[ads]});
beforeEach(()=>{
 asked=[];
 vi.stubGlobal('fetch',(url:string,init?:RequestInit)=>new Promise<Response>(done=>{ asked.push({method:init?.method??'GET',url,body:init?.body?JSON.parse(String(init.body)):null,
  answer:(status,body={})=>done(new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}}))}); }));
});
afterEach(()=>{ vi.unstubAllGlobals(); });
const show=()=>render(<><LooksProvider looks={{agents:{},removed:{}}}><BoardOrchestration company={company} onClose={()=>{}}/></LooksProvider></>);
// The n-th request of a kind, once the page has asked it (1 is the first).
const nth=async(method:string,n:number)=>{ await expect.poll(()=>asked.filter(one=>one.method===method).length).toBeGreaterThanOrEqual(n); return asked.filter(one=>one.method===method)[n-1]; };
const frames=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
const decompose=()=>page.getByRole('checkbox',{name:'Break up new triage tasks automatically'});
const orchestrator=()=>page.getByRole('combobox',{name:/^Orchestrator/});

test('a read on its way when a change begins answers from before it, and does not put back what the person changed', async () => {
 show();
 (await nth('GET',1)).answer(200,settings());
 await expect.element(decompose()).toBeChecked();
 await page.getByRole('combobox',{name:/^Default Agent/}).selectOptions('Ads');
 (await nth('PUT',1)).answer(200,{logged:true});
 // The read the save ends with is on its way: the person takes the tick off before it lands.
 const before=await nth('GET',2);
 await decompose().click();
 const write=await nth('PUT',2);
 expect(write.body).toEqual({company,change:{autoDecompose:false}});
 before.answer(200,settings({defaultAssignee:ads.id}));
 await frames();
 await expect.element(decompose()).not.toBeChecked();
 write.answer(200,{logged:true});
 (await nth('GET',3)).answer(200,settings({defaultAssignee:ads.id,autoDecompose:false}));
 await expect.element(page.getByRole('status').filter({hasText:'Saved.'})).toBeVisible();
 await expect.element(decompose()).not.toBeChecked();
});

test('a change whose write and whose read after it both failed is not drawn as saved: it is not confirmed until a read succeeds', async () => {
 show();
 (await nth('GET',1)).answer(200,settings());
 await expect.element(decompose()).toBeChecked();
 await decompose().click();
 (await nth('PUT',1)).answer(500,{error:'unreachable'});
 (await nth('GET',2)).answer(502,{});
 await expect.element(page.getByRole('alert').filter({hasText:'Couldn’t save. Try again.'})).toBeVisible();
 await expect.element(page.getByRole('alert').filter({hasText:'Couldn’t read the orchestration settings.'})).toBeVisible();
 // Neither the refused value nor the old one: the box is mixed and says it cannot be trusted.
 await expect.element(decompose()).toBePartiallyChecked();
 await expect.element(page.getByText('Not confirmed: the Engine may or may not hold this change.')).toBeVisible();
 // An Agent choice the same way: no Agent is drawn as chosen.
 await orchestrator().selectOptions('Ads');
 (await nth('PUT',2)).answer(500,{error:'unreachable'});
 (await nth('GET',3)).answer(502,{});
 await expect.element(page.getByText('Not confirmed: the Engine may or may not hold this change.').nth(1)).toBeVisible();
 await expect.element(orchestrator()).toHaveDisplayValue('');
 // A read that succeeds draws what the Engine holds, and the settings are confirmed again.
 await page.getByRole('button',{name:'Read again'}).click();
 (await nth('GET',4)).answer(200,settings({orchestrator:ads.id,orchestratorUses:ads.id}));
 await expect.element(decompose()).toBeChecked();
 await expect.element(orchestrator()).toHaveDisplayValue('Ads');
 await expect.element(page.getByText('Not confirmed: the Engine may or may not hold this change.').first()).not.toBeInTheDocument();
 await expect.element(page.getByText('Couldn’t read the orchestration settings.')).not.toBeInTheDocument();
});

test('a choice left to the Engine names the Agent it takes now, and an Agent chosen that the Engine does not use says which it uses (#4457)', async () => {
 show();
 (await nth('GET',1)).answer(200,settings({orchestratorUses:ads.id,defaultAssignee:ads.id,defaultAssigneeUses:ads.id}));
 await expect.element(orchestrator()).toHaveDisplayValue('Engine’s choice: Ads');
 // Chosen and used: said once, by the choice itself.
 await expect.element(page.getByRole('combobox',{name:/^Default Agent/})).toHaveDisplayValue('Ads');
 await expect.element(page.getByText('Uses Ads now')).not.toBeInTheDocument();
});
