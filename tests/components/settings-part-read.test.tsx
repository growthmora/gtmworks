import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { DrawnParts, PartsReader, partUrl, partsSaved, useSettingsPart } from '@/app/settings-part-read';
import { goodInShape, waitingInShape } from '@/lib/settings-part-good.mjs';
import { fakeClock, untilDrawn } from './fake-clock';
import { readsApart } from './reads-apart';

// #898: a part's kept read belongs to the signed-in reader who asked for it. Another person who signs in in the same tab
// never sees it: not from the part still on screen, not from a read asked for the first person that lands after the
// change, and not from the browser's kept copy afterwards.
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function Part({url}:{url:string}) {
 const read=useSettingsPart<{who:string}>(url,1,data=>typeof data?.who==='string');
 return <><p data-testid="shown">{read.data?.who??'nothing'}</p><p data-testid="state">{read.state}</p></>;
}
// Each read answers when the test lets it, with the reader it is told; one no longer wanted ends as fetch ends it,
// except the first when `late`: it ignores being stopped and still answers, as a response already on its way does.
// The web process's kept read (#2477) is asked for first, beside the read: `kept` is what it answers (nothing, by default).
function held({late=false,kept}:{late?:boolean,kept?:{who:string}}={}) {
 const waiting:((who:string,partial?:boolean)=>void)[]=[];
 vi.stubGlobal('fetch',(url:string,init?:RequestInit)=>new Promise<Response>((resolve,reject)=>{
  if(url.endsWith('&kept=1')) { resolve(new Response(JSON.stringify(kept?{data:kept,readAt:5,kept:true}:{kept:false}),{status:200})); return; }
  if(!(late&&waiting.length===0)) init?.signal?.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError')));
  waiting.push((who,partial=false)=>resolve(new Response(JSON.stringify({data:{who},readAt:Date.now(),...(partial?{partial:true}:{})}),{status:200})));
 }));
 return waiting;
}
// The overlay names its reader before any part draws (app/settings-page.tsx).
const draw=(person:string,url:string,mount='first')=><><PartsReader person={person}/><Part key={mount} url={url}/></>;

test('a read asked for one reader that lands after another signs in is never shown to the new one, nor kept for them',async()=>{
 const url=partUrl('co-reader-switch','about',{agent:'a'});
 const answers=held({late:true});
 const screen=await render(draw('person-a',url));
 await expect.poll(()=>answers.length).toBe(1);
 // Another person signs in in the same tab while the first read is on its way.
 await screen.rerender(draw('person-b',url));
 await expect.poll(()=>answers.length).toBe(2);
 // The first reader's answer lands after the change.
 answers[0]('person-a');
 await new Promise(resolve=>setTimeout(resolve,100));
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('nothing');
 await expect.element(screen.getByTestId('state')).toHaveTextContent('reading');
 // A part drawn again for the new reader, before their own read lands, finds nothing kept from the first reader.
 await screen.rerender(draw('person-b',url,'again'));
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('nothing');
 // The part drawn again asked for its own read; the new reader's answer lands and is shown, and a part drawn again for
 // them is given it.
 await expect.poll(()=>answers.length).toBe(3);
 answers[2]('person-b');
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('person-b');
 held();
 await screen.rerender(draw('person-b',url,'third'));
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('person-b');
});

test('a part still on screen when the reader changes stops showing the first reader\'s read',async()=>{
 const url=partUrl('co-reader-shown','about',{agent:'a'});
 const answers=held();
 const screen=await render(draw('person-a',url));
 await expect.poll(()=>answers.length).toBe(1);
 answers[0]('person-a');
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('person-a');
 await screen.rerender(draw('person-b',url));
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('nothing');
});

// #1924: a part drawn again after a save (a newer `asked`) keeps showing its last read while the new one is on its way,
// and says which drawing that read answers, so a caller can tell it is from before the save.
function AskedPart({url,asked}:{url:string,asked:number}) {
 const read=useSettingsPart<{who:string}>(url,asked,data=>typeof data?.who==='string');
 return <><p data-testid="shown">{read.data?.who??'nothing'}</p><p data-testid="for">{`${read.state}@${read.asked}`}</p></>;
}
const drawAsked=(url:string,asked:number)=><><PartsReader person="person-a"/><AskedPart url={url} asked={asked}/></>;

test('a read kept while the part is read again for a newer drawing says it answers the older one until the new one lands',async()=>{
 const url=partUrl('co-asked','knowledge');
 const answers=held();
 const screen=await render(drawAsked(url,1));
 await expect.poll(()=>answers.length).toBe(1);
 answers[0]('before');
 await expect.element(screen.getByTestId('for')).toHaveTextContent('read@1');
 await screen.rerender(drawAsked(url,2));
 await expect.poll(()=>answers.length).toBe(2);
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('before');
 await expect.element(screen.getByTestId('for')).toHaveTextContent('read@1');
 answers[1]('after');
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('after');
 await expect.element(screen.getByTestId('for')).toHaveTextContent('read@2');
});

test('a part with nothing shown asks the web process for its last read and shows it at once, still reading, until its own read lands',async()=>{
 const url=partUrl('co-web-kept','about',{agent:'a'});
 const answers=held({kept:{who:'web process'}});
 const screen=await render(draw('person-a',url));
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('web process');
 await expect.element(screen.getByTestId('state')).toHaveTextContent('reading');
 await expect.poll(()=>answers.length).toBe(1);
 answers[0]('new read');
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('new read');
 await expect.element(screen.getByTestId('state')).toHaveTextContent('read');
});

test('a web process that kept nothing leaves the part reading until its read lands, and its kept read never covers a read that landed first',async()=>{
 const url=partUrl('co-web-none','about',{agent:'a'});
 const answers=held();
 const screen=await render(draw('person-a',url));
 await expect.poll(()=>answers.length).toBe(1);
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('nothing');
 answers[0]('own read');
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('own read');
});

test('a part this browser already shows is not asked of the web process',async()=>{
 const url=partUrl('co-browser-kept','about',{agent:'a'});
 const first=held();
 const screen=await render(draw('person-a',url));
 await expect.poll(()=>first.length).toBe(1);
 first[0]('browser read');
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('browser read');
 const asked:string[]=[];
 vi.stubGlobal('fetch',(asking:string,init?:RequestInit)=>{ asked.push(asking); return new Promise<Response>((_,reject)=>init?.signal?.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError')))); });
 await screen.rerender(draw('person-a',url,'again'));
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('browser read');
 await expect.poll(()=>asked.length).toBe(1);
 expect(asked[0]).not.toContain('kept=1');
});

// A read the web process says an Engine call of did not answer looks read (the part's own shape is there, a list is just
// empty), but it is a failed read: it never replaces the read the part shows, which stays shown, saying it is being read again.
test('a partial read never replaces the last good read the part shows, and with nothing shown it draws as it always has',async()=>{
 const url=partUrl('co-partial','about',{agent:'a'});
 const answers=held({kept:{who:'last good'}});
 const screen=await render(draw('person-a',url));
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('last good');
 await expect.poll(()=>answers.length).toBe(1);
 answers[0]('half a read',true);
 await expect.element(screen.getByTestId('state')).toHaveTextContent('failed');
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('last good');
 // With nothing shown and nothing kept, a partial read is the only read there is.
 await screen.unmount();
 const bare=held();
 const other=await render(draw('person-b',partUrl('co-partial-bare','about',{agent:'a'}),'bare'));
 await expect.poll(()=>bare.length).toBe(1);
 bare[0]('only read',true);
 await expect.element(other.getByTestId('shown')).toHaveTextContent('only read');
 await expect.element(other.getByTestId('state')).toHaveTextContent('read');
});

// #2997: a part drawn from a partial read (unread model choices, a quota not read) is not left as it is: it is asked again
// after the same pause a failed read waits, and a whole read then replaces it.
test('a partial read drawn with nothing kept is asked again, and the whole read replaces it',async()=>{
 const answers=held();
 const screen=await render(draw('person-a',partUrl('co-partial-again','about',{agent:'a'})));
 await expect.poll(()=>answers.length).toBe(1);
 answers[0]('half a read',true);
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('half a read');
 await expect.poll(()=>answers.length,{timeout:6000}).toBe(2);
 answers[1]('whole read');
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('whole read');
 await expect.element(screen.getByTestId('state')).toHaveTextContent('read');
 await screen.unmount();
});

// The page itself draws a part with what the web process kept (#2477): it is in the first bytes, so the browser asks for no
// kept read after it, only for the new one, and the part says it is being read again.
test('a part the page drew with a kept read shows it at once, asks no one for it, and the new read replaces it',async()=>{
 const company='0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90';
 const url=partUrl(company,'about',{agent:'a-1'});
 const asked:string[]=[];
 const waiting:((who:string)=>void)[]=[];
 vi.stubGlobal('fetch',(asking:string)=>{ asked.push(asking); return new Promise<Response>(resolve=>waiting.push(who=>resolve(new Response(JSON.stringify({data:{who},readAt:Date.now()}),{status:200})))); });
 const drawn={company,reads:{['about|a-1||7']:{data:{who:'drawn with the page'},readAt:5},['about|other||7']:{data:{who:'another Agent'},readAt:5}}};
 const screen=await render(<><PartsReader person="person-a"/><DrawnParts kept={drawn}><Part url={url}/></DrawnParts></>);
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('drawn with the page');
 await expect.element(screen.getByTestId('state')).toHaveTextContent('reading');
 await expect.poll(()=>asked.length).toBe(1);
 expect(asked[0]).not.toContain('kept=1');
 waiting[0]('new read');
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('new read');
 await expect.element(screen.getByTestId('state')).toHaveTextContent('read');
 // Another Company's page, and a read the part would not call good, are never drawn with.
 await screen.unmount();
 const other=await render(<><PartsReader person="person-a"/><DrawnParts kept={{company:'another',reads:{['about|a-2||7']:{data:{who:'another Company'},readAt:5}}}}><Part url={partUrl(company,'about',{agent:'a-2'})}/></DrawnParts></>);
 await expect.element(other.getByTestId('shown')).toHaveTextContent('nothing');
});

// #3109: two good reads say something is missing: a stopped Engine's sign-ins (`noEngine`) and Models whose choices are
// unread while no Engine call failed (`default.options: null`). Each replaces what is shown, as a good read does, and is
// still asked again on the failed-read pause while the part is open, so an open tab follows the Engine coming back.
function ShapedPart<T>({url,part,show}:{url:string,part:string,show:(data:T|undefined)=>string}) {
 const read=useSettingsPart<T>(url,1,data=>goodInShape(part,data),data=>waitingInShape(part,data));
 return <><p data-testid="shown">{show(read.data)}</p><p data-testid="state">{read.state}</p></>;
}
// Each read answers when the test lets it, with the data it is given; the web process kept nothing.
function answering() {
 const waiting:((data:unknown)=>void)[]=[];
 vi.stubGlobal('fetch',(url:string)=>new Promise<Response>(resolve=>{
  if(url.endsWith('&kept=1')) { resolve(new Response(JSON.stringify({kept:false}),{status:200})); return; }
  waiting.push(data=>resolve(new Response(JSON.stringify({data,readAt:Date.now()}),{status:200})));
 }));
 return waiting;
}
type SignIns={noEngine?:boolean,profiles?:string[]|null,signIns?:Record<string,{state:string}>|null};
const signInsShown=(data:SignIns|undefined)=>data===undefined?'nothing':data.noEngine?'no engine':Object.keys(data.signIns??{}).join(',');
test('a stopped Engine\'s sign-ins replace what is shown and are asked again on the pause, and the found list then replaces them',async()=>{
 const answers=answering();
 const url=partUrl('co-no-engine-again','signIns');
 const screen=await render(<><PartsReader person="person-a"/><ShapedPart<SignIns> url={url} part="signIns" show={signInsShown}/></>);
 await expect.poll(()=>answers.length).toBe(1);
 answers[0]({profile:null,profiles:null,signIns:null,noEngine:true});
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('no engine');
 await expect.element(screen.getByTestId('state')).toHaveTextContent('read');
 // The Engine starts again: the next read, after the pause, finds the sign-ins.
 await expect.poll(()=>answers.length,{timeout:6000}).toBe(2);
 answers[1]({profile:'co-1',profiles:['co-1'],signIns:{'openai-codex':{state:'connected'}},accounts:[]});
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('openai-codex');
 await expect.element(screen.getByTestId('state')).toHaveTextContent('read');
 // A found read ends the asking.
 await new Promise(resolve=>setTimeout(resolve,3500));
 expect(answers.length).toBe(2);
 await screen.unmount();
});

type Models={models:{default:{options:{model:string}[]|null},agents:unknown[]}|null};
const modelsShown=(data:Models|undefined)=>data===undefined?'nothing':data.models?.default.options===null?'choices unread':(data.models?.default.options??[]).map(option=>option.model).join(',');
test('Models whose choices are unread replace what is shown and are asked again on the pause, and the read choices then replace them',async()=>{
 const answers=answering();
 const url=partUrl('co-choices-again','models');
 const screen=await render(<><PartsReader person="person-a"/><ShapedPart<Models> url={url} part="models" show={modelsShown}/></>);
 await expect.poll(()=>answers.length).toBe(1);
 answers[0]({models:{default:{options:null},agents:[]}});
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('choices unread');
 await expect.element(screen.getByTestId('state')).toHaveTextContent('read');
 await expect.poll(()=>answers.length,{timeout:6000}).toBe(2);
 answers[1]({models:{default:{options:[{model:'anthropic/claude-opus-4-6'}]},agents:[]}});
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('anthropic/claude-opus-4-6');
 await new Promise(resolve=>setTimeout(resolve,3500));
 expect(answers.length).toBe(2);
 await screen.unmount();
});

// #3216: on production the keys and the sign-ins, with nothing to show, answered 30 s after the page, behind the reads of the
// parts it had drawn with kept reads. A part of the section the page was drawn for that it brought nothing of asks the Engine
// at once, never the web process first, and its first read names the drawing (`since`), so the server answers it with what the
// page's other parts asked of the Engine since; the read behind a kept part waits until it is read; and a read asked again
// after a failed one names no drawing, so it asks the Engine itself.
test('a part the page was drawn without asks the Engine at once and first, and the read behind a kept part waits for it',async()=>{
 const company='co-nothing-first';
 const asked:string[]=[];
 const open=new Map<string,(status:number,who:string)=>void>();
 vi.stubGlobal('fetch',(url:string,init?:RequestInit)=>new Promise<Response>((resolve,reject)=>{
  asked.push(url);
  if(url.endsWith('&kept=1')) { resolve(new Response(JSON.stringify({kept:false}),{status:200})); return; }
  init?.signal?.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError')));
  open.set(new URLSearchParams(url.split('?')[1]).get('part')!,(status,who)=>resolve(new Response(JSON.stringify(status===200?{data:{who},readAt:Date.now()}:{error:'settingFailed'}),{status})));
 }));
 const drawn={company,section:'models',reads:{['models|||7']:{data:{who:'kept models'},readAt:5}}};
 const screen=await render(<><PartsReader person="person-a"/><DrawnParts kept={drawn}>
  <div data-testid="models"><Part url={partUrl(company,'models')}/></div><div data-testid="keys"><Part url={partUrl(company,'keys')}/></div></DrawnParts></>);
 await expect.element(screen.getByTestId('models').getByTestId('shown')).toHaveTextContent('kept models');
 await expect.poll(()=>asked).toEqual([`${partUrl(company,'keys')}&since=1`]);
 await new Promise(resolve=>setTimeout(resolve,200));
 expect(asked,'the kept part is not read again while the keys are read').toHaveLength(1);
 // The keys' read fails: nothing with nothing to show is being read now, so the read behind the kept models goes.
 open.get('keys')!(500,'');
 await expect.poll(()=>asked.at(-1)).toBe(`${partUrl(company,'models')}&since=1`);
 open.get('models')!(200,'new models');
 await expect.element(screen.getByTestId('models').getByTestId('shown')).toHaveTextContent('new models');
 // The keys are asked again after the pause, of the Engine itself.
 await expect.poll(()=>asked.at(-1),{timeout:6000}).toBe(partUrl(company,'keys'));
 open.get('keys')!(200,'keys');
 await expect.element(screen.getByTestId('keys').getByTestId('shown')).toHaveTextContent('keys');
 expect(asked.filter(url=>url.endsWith('&kept=1'))).toEqual([]);
 await screen.unmount();
});

// #3884: a secondary part whose data is not needed to draw the controls is asked after the screen's other parts have
// read, so it neither holds up the controls nor competes with their Engine reads.
test('a secondary part is asked only after the screen\'s other parts have read', async () => {
 const asked:string[]=[]; let release=()=>{};
 const hold=new Promise<void>(done=>{ release=done; });
 vi.stubGlobal('fetch',readsApart((url:string)=> {
  if(url.endsWith('&kept=1')) return Promise.resolve(new Response(JSON.stringify({kept:false}),{status:200}));
  asked.push(url);
  if(url.includes('part=about')) return hold.then(()=>new Response(JSON.stringify({data:{who:'primary'},readAt:Date.now()}),{status:200}));
  return Promise.resolve(new Response(JSON.stringify({data:{who:'secondary'},readAt:Date.now()}),{status:200}));
 }));
 function Primary() { useSettingsPart<{who:string}>(partUrl('co-after','about',{agent:'a'}),1,data=>typeof data?.who==='string'); return null; }
 function Secondary() { useSettingsPart<{who:string}>(partUrl('co-after','knowledge'),1,data=>typeof data?.who==='string',()=>false,true); return null; }
 const screen=await render(<><PartsReader person="person-a"/><Primary/><Secondary/></>);
 await expect.poll(()=>asked.length).toBe(1);
 release();
 await expect.poll(()=>asked.length).toBe(2);
 await screen.unmount();
});

// #5022: the oldest browser the app is built for (Firefox 120, package.json) has no `AbortSignal.any`.
test('a part shows what the web process kept of it in a browser without `AbortSignal.any`',async()=>{
 vi.spyOn(AbortSignal,'any').mockImplementation(()=>{ throw new TypeError('AbortSignal.any is not a function'); });
 const answers=held({kept:{who:'web process'}});
 const screen=await render(draw('person-a',partUrl('co-no-any','about',{agent:'a'})));
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('web process');
 await expect.poll(()=>answers.length).toBe(1);
 answers[0]('new read');
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('new read');
});

// #5022: an Engine read never answered (a phone changed network, a computer slept) kept the part on "Reading…" for good, and
// kept its place among the four the page opens at once.
const said=(words:string)=>document.body.textContent?.includes(words)??false;
test('a part whose Engine read is never answered asks again, and that read answered late changes nothing',async()=>{
 fakeClock(); const answers=held({late:true});
 const screen=await render(draw('person-a',partUrl('co-never','about',{agent:'a'})));
 await vi.advanceTimersByTimeAsync(10);
 await untilDrawn(()=>answers.length===1,'the first read');
 // A slow Engine's answer is still waited for, and no second read is asked beside it.
 await vi.advanceTimersByTimeAsync(55_000);
 expect(answers).toHaveLength(1);
 expect(said('reading')).toBe(true);
 await vi.advanceTimersByTimeAsync(5000);
 await untilDrawn(()=>said('failed'),'the read that failed');
 await vi.advanceTimersByTimeAsync(3000);
 await untilDrawn(()=>answers.length===2,'the second read');
 answers[1]('second read');
 await untilDrawn(()=>said('second read'),'the second read\'s answer');
 answers[0]('first read, late');
 await vi.advanceTimersByTimeAsync(100);
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('second read');
});

test('four reads never answered give their places to the parts behind them, and the limit is not counted while a read waits its turn',async()=>{
 fakeClock(); const asked:string[]=[]; let answerLast=()=>{}; let last:AbortSignal|null|undefined;
 vi.stubGlobal('fetch',readsApart((url,init)=>{
  if(url.endsWith('&kept=1')) return new Response(JSON.stringify({kept:false}),{status:200});
  asked.push(new URLSearchParams(url.split('?')[1]).get('agent')!);
  return new Promise<Response>(resolve=>{ if(url.includes('agent=last')) { last=init?.signal; answerLast=()=>resolve(new Response(JSON.stringify({data:{who:'the last part'},readAt:Date.now()}),{status:200})); } });
 }));
 // Two rounds of four are never answered, so the ninth part waits its turn for two minutes, twice the limit.
 const agents=['1','2','3','4','5','6','7','8','last'];
 await render(<><PartsReader person="person-a"/>{agents.map(agent=><Part key={agent} url={partUrl('co-places','about',{agent})}/>)}</>);
 await vi.advanceTimersByTimeAsync(10);
 await untilDrawn(()=>asked.length===4,'the first four reads');
 await vi.advanceTimersByTimeAsync(59_000);
 expect(asked).toEqual(['1','2','3','4']);
 await vi.advanceTimersByTimeAsync(1000);
 await untilDrawn(()=>asked.length===8,'the next four reads');
 await vi.advanceTimersByTimeAsync(60_000);
 await untilDrawn(()=>asked.includes('last'),'the ninth read');
 expect(last?.aborted).toBe(false);
 await vi.advanceTimersByTimeAsync(30_000);
 answerLast();
 await untilDrawn(()=>said('the last part'),'the ninth part');
});

test('a read of a part still on its way when its Agent is saved is dropped and asked again, and another Agent\'s save leaves it alone (#4455)',async()=>{
 const url=partUrl('co-saved','voice',{agent:'a'});
 const answers=held({kept:{who:'as kept'}});
 const screen=await render(draw('person-saved',url));
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('as kept');
 await expect.poll(()=>answers.length).toBe(1);
 partsSaved('co-saved','b');
 partsSaved('co-saved','a');
 await expect.poll(()=>answers.length,{message:'read again after its own Agent\'s save, once'}).toBe(2);
 answers[1]('as saved');
 await expect.element(screen.getByTestId('shown')).toHaveTextContent('as saved');
 // With no read on its way there is nothing older to drop, and nothing is asked again.
 partsSaved('co-saved','a');
 expect(answers.length).toBe(2);
});
