// The seventeenth ten: the hand's own acts, at 1440x900 in a Company with a year of work and sixteen Agents, at this machine's
// speed and four times slower (a modest laptop on battery):
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/year.mjs && node lab/measure/seventeenth.mjs [out.json] [161,162]
// Not presses but what the hand feels: how long a letter takes to be on the screen, how many frames a second follow the
// pointer, a scroll or a carried card, and how much of a processor's core the page takes meanwhile. FACES=off takes the Agents'
// faces off the page, to tell their share.
import { writeFileSync } from 'node:fs';
import { signIn, origin, letGo } from './walk.mjs';
const company=`${origin}/c/copperleaf-coffee`, words='Write the week for the harbour shop, with the price once.';
const main=page=>page.locator('.app-content'), box=page=>main(page).getByRole('textbox',{name:'Message',exact:true}).first(), pause=(page,ms)=>page.waitForTimeout(ms);
const plan=page=>page.frameLocator('iframe[name="gw-plan"]');
const chat=async page=>{ await page.goto(`${company}/chat`); await box(page).waitFor(); };
const team=async page=>{ await page.goto(company); await page.waitForURL(/\/team\//); await box(page).waitFor(); await pause(page,2000); };
// The chat of 600 messages is the newest of the year's: its address is read from the list.
const oldest=async page=>{ await page.goto(`${company}/conversations`); const row=page.locator('a[href*="/conversations/"]').filter({hasText:'Winter blend launch email 1.1'}).first(); const href=await row.getAttribute('href'); await page.goto(origin+href); await box(page).waitFor(); await pause(page,2500); };
const kanban=async page=>{ await page.goto(`${company}/work/kanban`); await page.locator('.kcard').first().waitFor(); await pause(page,1500); };
const card=page=>plan(page).locator('#canvas [data-card]');
const board=async page=>{ await page.goto(`${company}/plan`); const its=plan(page).locator('li.btile-cell[data-name="Content calendar"] a').first(); await its.or(card(page).first()).first().waitFor({timeout:30000}); if(await its.isVisible()) await its.click(); await card(page).first().waitFor({timeout:30000}); await pause(page,2000); };
const type=async page=>{ await page.keyboard.type(words,{delay:90}); };
const carry=async(page,at)=>{ await page.mouse.move(at.x+60,at.y+20); await page.mouse.down(); for(let k=0;k<120;k++) { await page.mouse.move(at.x+60+300*Math.sin(k/20),at.y+20+120*Math.sin(k/13)); await pause(page,16); } await page.keyboard.press('Escape'); await page.mouse.up(); };
const wheel=async(page,x,y,dx,dy)=>{ await page.mouse.move(x,y); for(let k=0;k<120;k++) { await page.mouse.wheel(k<60?dx:-dx,k<60?dy:-dy); await pause(page,20); } };
const tasks={
 'Write a message in a private chat':['letter',async page=>{ await chat(page); await box(page).click(); },type],
 'Write a message in the Team chat of 1,200':['letter',async page=>{ await team(page); await box(page).click(); },type],
 'Write while the Agent’s answer is being written':['letter',async page=>{ await chat(page); await box(page).fill('DELAY 60\nREPLY Done.'); await page.keyboard.press('Enter'); await page.getByRole('button',{name:/^Stop/}).first().waitFor({timeout:30000}); await pause(page,2000); await box(page).click(); },type],
 'Look for something: ten letters in the search box':['letter',async page=>{ await chat(page); await pause(page,1500); await page.keyboard.press('Control+k'); await page.getByRole('combobox').or(page.getByRole('searchbox')).first().waitFor(); },async page=>{ await page.keyboard.type('launch email draft',{delay:150}); }],
 'Move the pointer about the page':['frames',chat,async page=>{ for(let k=0;k<180;k++) { await page.mouse.move(500+400*Math.sin(k/20),400+250*Math.cos(k/14)); await pause(page,16); } }],
 'Scroll a chat of 600 messages':['frames',oldest,page=>wheel(page,700,400,0,-120)],
 'Carry a Task on the Kanban board':['frames',kanban,async page=>carry(page,await page.locator('.kcard').nth(2).boundingBox())],
 'Carry a card on the Plan board':['frames',board,async page=>carry(page,await card(page).nth(1).boundingBox())],
 'Go across the Plan board and back':['frames',board,page=>wheel(page,700,450,60,0)],
 'Leave a chat open and read':['rest',async page=>{ await chat(page); await page.mouse.move(700,30); await pause(page,1500); },page=>pause(page,6000)],
};
const only=process.argv[3]?.split(',').map(Number), out=[], {page:first,browser}=await signIn(); await first.goto(company); await pause(first,3000);
if(await first.locator('#fr-mode-team').count()) { await first.locator('#fr-mode-team').click(); await first.locator('#fr-go').click(); await pause(first,800); const skip=first.getByRole('button',{name:/^Skip/}).first(); if(await skip.count()) await skip.click(); await pause(first,1500); }
const state=await first.context().storageState(); await first.goto('about:blank');
let n=160; for(const [name,[kind,before,act]] of Object.entries(tasks)) { n++; if(only&&!only.includes(n)) continue; const row={n,name,kind};
 for(const slow of [1,4]) { const context=await browser.newContext({viewport:{width:1440,height:900},colorScheme:'dark',storageState:state}); const page=await context.newPage(); try {
  await page.addInitScript(()=>{ window.__felt=[]; new PerformanceObserver(list=>{ for(const one of list.getEntries()) if(/^key(down|press)$/.test(one.name)) window.__felt.push(one.duration); }).observe({type:'event',durationThreshold:16}); });
  if(process.env.FACES==='off') await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{ const style=document.createElement('style'); style.textContent='.gw .fw{display:none!important}'; document.head.append(style); }));
  await before(page); await pause(page,2500); const cdp=await context.newCDPSession(page); await cdp.send('Performance.enable'); await cdp.send('Emulation.setCPUThrottlingRate',{rate:slow}); await pause(page,1500);
  const read=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(one=>[one.name,one.value]));
  await page.evaluate(frames=>{ window.__felt=[]; window.__frames=[]; if(!frames) return; let last=performance.now(); window.__on=true; const frame=now=>{ window.__frames.push(now-last); last=now; if(window.__on) requestAnimationFrame(frame); }; requestAnimationFrame(frame); },kind==='frames');
  const from=await read(), at=performance.now(); await act(page); const seconds=(performance.now()-at)/1000, to=await read(); await pause(page,400);
  const felt=await page.evaluate(()=>{ window.__on=false; const middle=list=>list.sort((a,b)=>a-b)[list.length>>1], frames=window.__frames.slice(2); return {letter:middle([...window.__felt])??16,worst:Math.max(16,...window.__felt),frames:frames.length?Math.round(1000*frames.length/frames.reduce((a,b)=>a+b,0)):null}; });
  row[`x${slow}`]={...(kind==='letter'?{letter:Math.round(felt.letter),worst:Math.round(felt.worst)}:kind==='frames'?{frames:felt.frames}:{}),busy:Math.round(100*(to.TaskDuration-from.TaskDuration)/seconds)}; } catch(error) { row.failed=String(error).split('\n')[0]; console.log('FAILED',n,name,String(error).slice(0,400)); } finally { await context.close(); if(n===163) await letGo(); } }
 out.push(row); const said=one=>one?`${one.letter?`a letter ${one.letter} ms (worst ${one.worst})`:one.frames?`${one.frames} frames/s`:''} ${one.busy}% of a core`.trim():'-'; console.log(n,name.padEnd(52),'|',said(row.x1),'| 4x slower:',said(row.x4)); }
await browser.close(); if(process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(out,null,1));
