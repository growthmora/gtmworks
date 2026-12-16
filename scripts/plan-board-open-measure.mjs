// How fast a Plan board is where a person waits on it (#3081, #3419), measured in a real browser against the app
// `npm run cloud:up` started. It makes the fixture board as the seeded Manager (eight lists, 200 Plan cards, labels on a
// third of them, a colour cover on 20 and a comment on 50) and measures four acts, each in the board's own frame:
//   warm      the board's frame sent to the board again, the browser's cache kept: navigation to the first card's name
//             drawn with a width (the frame in which it showed);
//   cold      a new browser context, nothing cached, the board's address typed: the same, plus how many requests the
//             frame made until then;
//   card      a press on a Plan card to its description drawn;
//   writes    a card dragged to another list, a comment sent and a checklist item ticked: from the act (the drop, the
//             send, the tick) to the board showing it (`drawn`) and to the Add-on's answer (`saved`).
// The targets (#3419), on the production install at p95: warm under 1 s, cold under 3 s, card under 0.5 s, a write
// drawn under 0.1 s and saved under 1 s. Wall-clock budgets live here, in a measurement a person runs on one machine,
// never in a CI assertion. It measures from outside the page alone, so it measures a checkout of `main` the same way
// for the before figures; the page's own timing lines (`plan_opened`, `card_opened`, `plan_wrote`,
// docs/production-logs.md) are in the Add-on's log beside it.
//   node scripts/plan-board-open-measure.mjs [--runs N] [--out FILE] [--shot FILE]
// With --shot, the fixture board as it was first drawn is saved to FILE (a PNG), to set beside another checkout's.
// It prints each act's median and 95th percentile (N runs each, default 20; cold runs at most 10) and writes every run
// to FILE (default $TMPDIR/gtmworks-cloud/plan-board-open.json).
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';
import { assertLocalTarget } from './first-run-db.mjs';

const origin='http://127.0.0.1:3000';
const shell='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const args=process.argv.slice(2);
const option=(name,fallback)=>{ const at=args.indexOf(name); return at>=0&&args[at+1]?args[at+1]:fallback; };
const runs=Number(option('--runs','20'));
const out=option('--out',join(tmpdir(),'gtmworks-cloud','plan-board-open.json'));
const shot=option('--shot',null);
if(!Number.isInteger(runs)||runs<1) { console.error('usage: node scripts/plan-board-open-measure.mjs [--runs N] [--out FILE] [--shot FILE]'); process.exit(2); }
assertLocalTarget(origin);

// Set in every frame before its own scripts run: when a card's name was first drawn with a width (looked for at each
// animation frame, so the time is the frame's that showed it).
const probe=()=>{
 if(!/\/addon(\/|$)/.test(location.pathname)) return;
 const seen={visible:null};
 Object.defineProperty(window,'__opened',{value:seen});
 const look=()=>{
  const name=document.querySelector('.card[data-card] .card-name');
  if(name&&name.getBoundingClientRect().width>0) { seen.visible=performance.now(); return; }
  requestAnimationFrame(look);
 };
 requestAnimationFrame(look);
};

const browser=await chromium.launch();
const signedIn=async()=>{
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 await context.addInitScript(probe);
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
 return answer.status()===204?null:answer.json();
};
const coverColours=['green','amber','red','violet','blue','sky','teal','rose','indigo','slate'];
/** The fixture (#3419): eight lists of 25 Plan cards, a label on every third, a colour cover on 20, a comment on 50. */
const fixture=async page=>{
 const board=(await call(page,'POST','boards',{name:`Measured board ${Date.now()}`})).id;
 const labels=(await call(page,'GET',`boards/${board}`)).labels.map(label=>label.id);
 const lists=[], cards=[];
 for(let l=0;l<8;l++) {
  const list=(await call(page,'POST',`boards/${board}/lists`,{name:`List ${l+1}`})).id;
  lists.push(list);
  for(let c=0;c<25;c++) cards.push((await call(page,'POST',`lists/${list}/cards`,{name:`Card ${l+1}.${c+1}`})).id);
 }
 for(const [n,card] of cards.entries()) {
  if(n%3===0) await call(page,'POST',`cards/${card}/labels`,{label:labels[n%labels.length]});
  if(n%10===0) await call(page,'PUT',`cards/${card}/cover`,{colour:coverColours[n/10%coverColours.length]});
  if(n%4===1) await call(page,'POST',`cards/${card}/comments`,{body:`A comment on card ${n+1}`});
 }
 return {board,lists,cards};
};

const frameOf=page=>page.frames().find(frame=>/\/addon(\/|$)/.test(new URL(frame.url()).pathname));
const shown=async(page,within=60000)=>{
 const until=Date.now()+within;
 for(;;) {
  const frame=frameOf(page);
  const seen=frame&&await frame.evaluate(()=>window.__opened?.visible??null).catch(()=>null);
  if(typeof seen==='number') return frame;
  if(Date.now()>until) throw new Error(`no Plan card was shown within ${within} ms`);
  await page.waitForTimeout(30);
 }
};
/** An open: navigation to the first card shown, and the requests the frame made until then. */
const opened=async page=>{
 const frame=await shown(page);
 return frame.evaluate(()=>({
  ms:Math.round(window.__opened.visible),
  // The frame's own document and each resource started before the first card showed, and how many of them came over
  // the network rather than from the browser's cache.
  requests:performance.getEntriesByType('resource').filter(entry=>entry.startTime<=window.__opened.visible).length+1,
  fetched:[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource').filter(entry=>entry.startTime<=window.__opened.visible)].filter(entry=>entry.transferSize>0).length,
 }));
};

// In the frame: waits, from `start`, for an animation frame showing `drawnSelector` (holding `drawnText`, when given)
// and for the answer to a request whose address ends with `savedPath`.
const settle=async(frame,{start,drawnSelector,drawnText=null,savedPath})=>frame.evaluate(async({start,drawnSelector,drawnText,savedPath})=>{
 const until=performance.now()+15000;
 const showing=()=>[...document.querySelectorAll(drawnSelector)].some(one=>drawnText===null||one.textContent.includes(drawnText));
 let drawn=null;
 while(drawn===null&&performance.now()<until) {
  await new Promise(done=>requestAnimationFrame(done));
  if(showing()) drawn=performance.now()-start;
 }
 let saved=null;
 while(saved===null&&performance.now()<until) {
  const entry=performance.getEntriesByType('resource').find(one=>one.startTime>=start&&new URL(one.name).pathname.endsWith(savedPath));
  if(entry&&entry.responseEnd>0) saved=entry.responseEnd-start;
  else await new Promise(done=>setTimeout(done,10));
 }
 return {drawn:drawn===null?null:Math.round(drawn),saved:saved===null?null:Math.round(saved)};
},{start,drawnSelector,drawnText,savedPath});

const cardOpen=async(frame,card)=>frame.evaluate(async card=>{
 const start=performance.now();
 document.querySelector(`.card[data-card="${card}"] .card-name`).click();
 for(;;) {
  await new Promise(done=>requestAnimationFrame(done));
  const description=document.querySelector('.card-window #card-description');
  if(description&&description.getBoundingClientRect().width>0) return Math.round(performance.now()-start);
  if(performance.now()-start>15000) return null;
 }
},card);
// Escape folds what the card holds open (the composer) before it closes the card.
const closeCard=async(frame,page)=>{
 for(let i=0;i<4&&await frame.locator('.card-window').count();i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(100); }
 if(await frame.locator('.card-window').count()) throw new Error('the card did not close');
};

const comment=async(frame,card,n)=>{
 await frame.locator('[data-focus="compose"]').first().click();
 const text=`Measured comment ${n} ${Date.now()}`;
 await frame.locator('.comment-editor textarea').first().fill(text);
 const start=await frame.evaluate(()=>{
  const area=document.querySelector('.comment-editor textarea'), at=performance.now();
  area.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true,cancelable:true}));
  return at;
 });
 return settle(frame,{start,drawnSelector:'[data-comment] .comment-text',drawnText:text,savedPath:`/api/cards/${card}/comments`});
};
const tick=async(frame,item)=>{
 const start=await frame.evaluate(item=>{ const at=performance.now(); document.querySelector(`li.item[data-item="${item}"] input[type=checkbox]`).click(); return at; },item);
 const checked=await frame.evaluate(item=>document.querySelector(`li.item[data-item="${item}"] input[type=checkbox]`).checked,item);
 return settle(frame,{start,drawnSelector:`li.item[data-item="${item}"]${checked?'.checked':':not(.checked)'}`,savedPath:`/api/items/${item}`});
};
// The board drawn again under a press drags nothing (drag.js): a drag starts once the board has been still a moment, as a
// person sees it before pressing.
const still=frame=>frame.evaluate(()=>new Promise(done=>{
 let timer=setTimeout(finish,400);
 const watcher=new MutationObserver(()=>{ clearTimeout(timer); timer=setTimeout(finish,400); });
 const end=setTimeout(finish,5000);
 function finish() { watcher.disconnect(); clearTimeout(timer); clearTimeout(end); done(); }
 watcher.observe(document.body,{subtree:true,childList:true});
}));
const move=async(frame,page,card,toList)=>{
 await still(frame);
 await frame.evaluate(()=>{ window.__dropped=null; window.addEventListener('pointerup',()=>{ window.__dropped=performance.now(); },{capture:true,once:true}); });
 await frame.locator(`.card[data-card="${card}"]`).scrollIntoViewIfNeeded();
 await still(frame);
 const from=await frame.locator(`.card[data-card="${card}"] .card-name`).boundingBox();
 const target=await frame.locator(`.list[data-list="${toList}"] [data-cards]`).boundingBox();
 await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
 await page.mouse.down();
 await page.mouse.move(from.x+from.width/2+10,from.y+from.height/2+10,{steps:2});
 await page.mouse.move(target.x+target.width/2,target.y+12,{steps:12});
 await page.mouse.move(target.x+target.width/2,target.y+16,{steps:2});
 // Where the card would go is drawn at the next frame: let go once it is, as a hand does.
 await frame.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
 await page.mouse.up();
 // The press reaches the board's frame after the call returns: its time is the frame's own, once it came.
 const start=await (await frame.waitForFunction(()=>window.__dropped,null,{timeout:5000,polling:20})).jsonValue();
 return settle(frame,{start,drawnSelector:`.list[data-list="${toList}"] .card[data-card="${card}"]:not(.ghost)`,savedPath:`/api/cards/${card}`});
};

const percentile=(values,p)=>{ const sorted=values.filter(value=>typeof value==='number').sort((a,b)=>a-b); return sorted.length?Math.round(sorted[Math.min(sorted.length-1,Math.ceil(p*sorted.length)-1)]):null; };
const line=(label,values,target,extra='')=>console.log(`${label.padEnd(20)} n=${String(values.length).padStart(2)}  median ${percentile(values,0.5)} ms, p95 ${percentile(values,0.95)} ms (target p95 < ${target} ms)${extra}`);

const results={};
try {
 const {context,page}=await signedIn();
 // The page's own timing lines (#3419), as it sends them to the Add-on's log: kept here beside what this script measures.
 const sent=[];
 await context.route(url=>url.pathname.endsWith('/api/timings'),async route=>{
  try { sent.push(...route.request().postDataJSON().acts); } catch { /* not a report */ }
  await route.continue();
 });
 const {board,lists,cards}=await fixture(page);
 // One open first, not counted: a dev server compiles each page the first time it is asked for.
 await page.goto(`${origin}${shell}/b/${board}`);
 await shown(page,180000);
 if(shot) { await page.waitForTimeout(1000); await page.screenshot({path:shot}); }
 // Cold: a context with nothing cached opens the board's address.
 const cold=[];
 for(let i=0;i<Math.min(10,runs);i++) {
  const fresh=await signedIn();
  await fresh.page.goto(`${origin}${shell}/b/${board}`);
  cold.push(await opened(fresh.page));
  await fresh.context.close();
 }
 // Warm: the board's frame sent to the board again, the shell and the browser's cache kept.
 const warm=[];
 for(let i=0;i<runs;i++) {
  await frameOf(page).goto(`${origin}${addon}/b/${board}`);
  warm.push(await opened(page));
 }
 const frame=frameOf(page);
 // A card opened, a comment sent on it and an item of its checklist ticked, a card each run.
 const card=[], comments=[], ticks=[], moves=[];
 for(let i=0;i<runs;i++) {
  const one=cards[i*7%cards.length];
  const list=await call(page,'POST',`cards/${one}/checklists`,{name:'Measured'});
  const item=(await call(page,'POST',`checklists/${list.made.id}/items`,{name:'Measured item'})).made.id;
  card.push(await cardOpen(frame,one));
  await frame.locator(`li.item[data-item="${item}"]`).waitFor({timeout:15000});
  comments.push(await comment(frame,one,i));
  ticks.push(await tick(frame,item));
  await closeCard(frame,page);
 }
 // A card of the first list dragged to the second: one with no cover, as a cover card of a full list was squashed before
 // #3419 and had no place to press.
 const plain=cards.slice(0,25).filter((_,n)=>n%10!==0);
 for(let i=0;i<runs;i++) {
  const one=plain[i%plain.length];
  moves.push(await move(frame,page,one,lists[1]));
  await page.waitForTimeout(300);
 }
 // The frame sent away, so the page sends what it still holds.
 await frame.goto('about:blank');
 await page.waitForTimeout(1000);
 results.fixture={lists:8,cards:cards.length};
 Object.assign(results,{warm,cold,card,comments,ticks,moves,sent});
 const asked=set=>`; requests median ${percentile(set.map(run=>run.requests),0.5)}, over the network ${percentile(set.map(run=>run.fetched),0.5)}`;
 line('warm open',warm.map(run=>run.ms),1000,asked(warm));
 line('cold open',cold.map(run=>run.ms),3000,asked(cold));
 line('card open',card,500);
 for(const [name,set] of [['move',moves],['comment',comments],['tick',ticks]]) {
  line(`${name} drawn`,set.map(run=>run.drawn),100);
  line(`${name} saved`,set.map(run=>run.saved),1000);
 }
 // What the page itself measured: from its own event to the frame after it drew, and to the answer.
 if(sent.length) for(const act of ['move','comment','tick']) {
  const own=sent.filter(one=>one.event==='plan_wrote'&&one.act===act);
  line(`${act} drawn (page)`,own.map(one=>one.ms.drawn),100);
  line(`${act} saved (page)`,own.map(one=>one.ms.saved),1000);
 }
 else console.log('the page sends no timing lines');
 await context.close();
} finally { await browser.close(); }
mkdirSync(dirname(out),{recursive:true});
writeFileSync(out,JSON.stringify(results,null,1));
console.log(`every run: ${out}`);
