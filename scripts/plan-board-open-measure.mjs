// How long a Plan board takes to show Plan cards a person can use (#3081), measured in a real browser against the app
// `npm run cloud:up` started. Each open is timed in the board's own frame, from the frame's navigation to the first frame
// in which a card's name has a width; the board's socket's hello, its read (`api/boards/<id>`, start and end) and every
// other read of the Add-on are taken from the same frame's timings, so a slow open says which of them it waited for.
// Reads are counted once they have gone quiet after the card is shown; any still unanswered then is reported as such.
// Wall-clock budgets live here, in a measurement a person runs on one machine, never in a CI assertion.
//   node scripts/plan-board-open-measure.mjs [--runs N] [--out FILE]
// It makes two boards as the seeded Manager, a small one (three lists, two Plan cards) and a larger one (eight lists of
// fifteen), then measures, for each:
//   cold      a new browser context, nothing cached: the Plan board's address in the shell, typed;
//   tile      the boards page, then a press on the board's tile (warm);
//   embedded  the board's frame sent to the same board again without the shell reloading (warm), N times (default 30).
// It prints each set's median and 95th percentile, and writes every run to FILE (default
// $TMPDIR/gtmworks-cloud/plan-board-open.json). The same script measures a checkout of `main` for the before figures.
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';
import { assertLocalTarget } from './first-run-db.mjs';

const origin='http://127.0.0.1:3000';
const shell='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const args=process.argv.slice(2);
const option=(name,fallback)=>{ const at=args.indexOf(name); return at>=0&&args[at+1]?args[at+1]:fallback; };
const runs=Number(option('--runs','30'));
const out=option('--out',join(tmpdir(),'gtmworks-cloud','plan-board-open.json'));
if(!Number.isInteger(runs)||runs<1) { console.error('usage: node scripts/plan-board-open-measure.mjs [--runs N] [--out FILE]'); process.exit(2); }
assertLocalTarget(origin);

// Set in every frame before its own scripts run: when the board socket's hello came, and when a card's name was first
// drawn with a width (looked for at each animation frame, so the time is the frame's that showed it).
const probe=()=>{
 if(!/\/addon(\/|$)/.test(location.pathname)) return;
 const seen={hello:null,visible:null};
 Object.defineProperty(window,'__opened',{value:seen});
 const Socket=window.WebSocket;
 window.WebSocket=class extends Socket {
  constructor(...given) {
   super(...given);
   if(String(given[0]).includes('board=')) this.addEventListener('message',event=>{
    try { if(seen.hello===null&&JSON.parse(event.data).kind==='hello') seen.hello=performance.now(); } catch {}
   });
  }
 };
 const look=()=>{
  const name=document.querySelector('.card[data-card] .card-name');
  if(name&&name.getBoundingClientRect().width>0) { seen.visible=performance.now(); return; }
  requestAnimationFrame(look);
 };
 requestAnimationFrame(look);
};

const browser=await chromium.launch();
/** @type {Map<import('playwright').BrowserContext,Set<import('playwright').Request>>} */
const unanswered=new Map();
const signedIn=async()=>{
 const context=await browser.newContext({viewport:{width:1280,height:800}});
 await context.addInitScript(probe);
 // The Add-on's reads on their way, for what a run reports still unanswered.
 const open=new Set();
 const isRead=request=>request.resourceType()!=='websocket'&&new URL(request.url()).pathname.includes('/addon/api/');
 context.on('request',request=>{ if(isRead(request)) open.add(request); });
 for(const end of ['requestfinished','requestfailed']) context.on(end,request=>open.delete(request));
 unanswered.set(context,open);
 const page=await context.newPage();
 await page.goto(`${origin}/sign-in`);
 await page.getByLabel('Email',{exact:true}).fill('manager@example.com');
 await page.getByLabel('Password',{exact:true}).fill('local-seed-password');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.waitForURL(url=>!url.pathname.startsWith('/sign-in'),{timeout:60000});
 return {context,page};
};
const call=async(page,method,path,body)=>{
 const answer=await page.request.fetch(`${origin}${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 if(!answer.ok()) throw new Error(`${method} ${path}: ${answer.status()} ${await answer.text()}`);
 return answer.json();
};
const boardOf=async(page,name,lists,cards)=>{
 const board=(await call(page,'POST','boards',{name})).id;
 for(let l=0;l<lists;l++) {
  const list=(await call(page,'POST',`boards/${board}/lists`,{name:`List ${l+1}`})).id;
  for(let c=0;c<cards[l];c++) await call(page,'POST',`lists/${list}/cards`,{name:`Card ${l+1}.${c+1}`});
 }
 return board;
};

const frameOf=page=>page.frames().find(frame=>/\/addon(\/|$)/.test(new URL(frame.url()).pathname));
// One open, read from the board's frame once it showed a card: its times are from the frame's own navigation.
const reading=async(page,board,within=60000)=>{
 let frame;
 const until=Date.now()+within;
 for(;;) {
  frame=frameOf(page);
  const seen=frame&&await frame.evaluate(()=>window.__opened?.visible??null).catch(()=>null);
  if(seen!==null&&seen!==undefined) break;
  if(Date.now()>until) throw new Error(`no Plan card was shown within ${within} ms`);
  await page.waitForTimeout(30);
 }
 // Reads started beside the board's own (the bell's, the panels') may end after the first card is shown: the run is
 // counted once the frame's reads have been quiet for half a second, or after five seconds, and what is still on its
 // way then is reported as unanswered, not left out.
 const quietBy=Date.now()+5000;
 let seenReads=-1, quietSince=Date.now();
 while(Date.now()<quietBy) {
  const now=await frame.evaluate(()=>performance.getEntriesByType('resource').length).catch(()=>seenReads);
  if(now!==seenReads) { seenReads=now; quietSince=Date.now(); }
  else if(Date.now()-quietSince>=500&&(unanswered.get(page.context())?.size??0)===0) break;
  await page.waitForTimeout(50);
 }
 const stillOpen=unanswered.get(page.context())?.size??0;
 return {unanswered:stillOpen,...await frame.evaluate(({board})=>{
  const reads=performance.getEntriesByType('resource').filter(entry=>new URL(entry.name).pathname.includes('/addon/api/'));
  const snapshot=reads.find(entry=>new URL(entry.name).pathname.endsWith(`/api/boards/${board}`));
  return {
   visible:Math.round(window.__opened.visible),
   hello:window.__opened.hello===null?null:Math.round(window.__opened.hello),
   snapshotStart:snapshot?Math.round(snapshot.startTime):null,
   snapshotEnd:snapshot?Math.round(snapshot.responseEnd):null,
   snapshotReads:reads.filter(entry=>new URL(entry.name).pathname.endsWith(`/api/boards/${board}`)).length,
   reads:reads.length,
   failed:reads.filter(entry=>entry.responseStatus>=400).length,
  };
 },{board})};
};

const percentile=(values,p)=>{ const sorted=[...values].sort((a,b)=>a-b); return sorted[Math.min(sorted.length-1,Math.ceil(p*sorted.length)-1)]; };
const summary=(label,set)=>{
 const visible=set.map(run=>run.visible);
 const hello=set.map(run=>run.hello).filter(value=>value!==null);
 const ends=set.map(run=>run.snapshotEnd).filter(value=>value!==null);
 console.log(`${label.padEnd(22)} n=${String(set.length).padStart(2)}  cards shown median ${percentile(visible,0.5)} ms, p95 ${percentile(visible,0.95)} ms;`
  +` hello median ${hello.length?percentile(hello,0.5):'-'} ms; board read ends median ${ends.length?percentile(ends,0.5):'-'} ms;`
  +` board reads per open ${Math.max(...set.map(run=>run.snapshotReads))} at most; Add-on reads median ${percentile(set.map(run=>run.reads),0.5)}; failed ${set.reduce((sum,run)=>sum+run.failed,0)}; unanswered ${set.reduce((sum,run)=>sum+run.unanswered,0)}`);
};

const results={};
try {
 const {context,page}=await signedIn();
 const boards={small:await boardOf(page,'Measured small board',3,[1,1,0]),large:await boardOf(page,'Measured larger board',8,Array(8).fill(15))};
 // One open first, not counted: a dev server compiles each page the first time it is asked for.
 await page.goto(`${origin}${shell}/b/${boards.small}`);
 await reading(page,boards.small,180000);
 for(const [size,board] of Object.entries(boards)) {
  // Cold: a context with nothing cached opens the board's address.
  const cold=[];
  for(let i=0;i<Math.min(5,runs);i++) {
   const fresh=await signedIn();
   await fresh.page.goto(`${origin}${shell}/b/${board}`);
   cold.push(await reading(fresh.page,board));
   await fresh.context.close();
  }
  // Tile: the boards page, then the board's tile, in the warm context.
  const tile=[];
  for(let i=0;i<Math.min(10,runs);i++) {
   await page.goto(`${origin}${shell}`);
   const frame=await (async()=>{ for(;;) { const found=frameOf(page); if(found) return found; await page.waitForTimeout(30); } })();
   await frame.locator(`a[href$="b/${board}"]`).first().click();
   await frame.waitForURL(url=>url.pathname.includes(`/b/${board}`));
   tile.push(await reading(page,board));
  }
  // Embedded: the frame sent to the same board again, the shell kept.
  await page.goto(`${origin}${shell}/b/${board}`);
  await reading(page,board);
  const embedded=[];
  for(let i=0;i<runs;i++) {
   await frameOf(page).goto(`${origin}${addon}/b/${board}`);
   embedded.push(await reading(page,board));
  }
  results[size]={cold,tile,embedded};
  summary(`${size} cold`,cold); summary(`${size} tile (warm)`,tile); summary(`${size} embedded (warm)`,embedded);
 }
 await context.close();
} finally { await browser.close(); }
mkdirSync(dirname(out),{recursive:true});
writeFileSync(out,JSON.stringify(results,null,1));
console.log(`every run: ${out}`);
