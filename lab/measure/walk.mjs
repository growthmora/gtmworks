// What a person spends on a task: presses, words typed, page changes, waiting, and what they carry in their head or
// clipboard. A press is one click, or one key or key pair that does something (Enter, Ctrl+V). Waiting runs from a
// press until the next thing the person needs can be used, never the Agent's own thinking, which the fake Engine has none of.
import { createRequire } from 'node:module';
const { chromium }=createRequire(import.meta.url)('playwright');
export const origin=process.env.ORIGIN??'http://127.0.0.1:3000';
export const door=async code=>{ const answer=await fetch('http://127.0.0.1:8655/eval',{method:'POST',body:JSON.stringify({code})}); if(!answer.ok) throw new Error(await answer.text()); return answer.json(); };
export const letGo=()=>door('const chat=fake.settings.chat; const held=[...chat.held.keys()]; for(const one of held) chat.release(one); return held.length;');
export const answer=(when,say)=>fetch('http://127.0.0.1:8655/answer',{method:'POST',body:JSON.stringify({when,say})});

export async function signIn(email='maya.chen@example.com') {
 const browser=await chromium.launch();
 const context=await browser.newContext({viewport:{width:1440,height:900},permissions:['clipboard-read','clipboard-write']});
 const page=await context.newPage(); lookOften(page); page.setDefaultTimeout(process.env.LATENCY?20000:8000);
 // LATENCY=100: a connection as a person has it, that many ms there and back and 20 Mbit/s, in place of this machine's own.
 if(process.env.LATENCY) { const net=await context.newCDPSession(page); await net.send('Network.enable'); await net.send('Network.emulateNetworkConditions',{offline:false,latency:Number(process.env.LATENCY),downloadThroughput:20e6/8,uploadThroughput:10e6/8}); }
 await page.goto(`${origin}/sign-in`); await page.waitForLoadState('networkidle');
 await page.getByLabel('Email',{exact:true}).fill(email); await page.getByLabel('Password',{exact:true}).fill('local-seed-password');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.waitForURL(url=>!url.pathname.startsWith('/sign-in'),{timeout:20000}); await page.waitForTimeout(1200);
 if(await page.locator('#fr-mode-team').count()) { await page.locator('#fr-mode-team').check(); await page.locator('#fr-go').click(); await page.getByRole('button',{name:'Skip'}).click(); await page.waitForTimeout(500); }
 const news=page.getByRole('dialog',{name:'What’s new'}); if(await news.count()) await news.getByRole('button',{name:'Got it'}).click();
 return {browser,page};
}
// Playwright's own waitFor looks at 0, 20, 70, 170 and 270 ms and then only every 500 ms, so what was drawn after 300 ms
// was written down as 800. This one looks again at once: what it says is within about 20 ms of when the thing was there.
export function lookOften(page) {
 const locator=Object.getPrototypeOf(page.locator('html')); if(locator.looksOften) return; locator.looksOften=true; const slow=locator.waitFor;
 locator.waitFor=async function({state='visible',timeout=8000}={}) {
  if(state!=='visible'&&state!=='hidden') return slow.call(this,{state,timeout});
  for(const end=performance.now()+timeout;;) { if(await this.isVisible()===(state==='visible')) return; if(performance.now()>end) throw new Error(`${this} was not ${state} within ${timeout} ms`); await new Promise(next=>setTimeout(next,8)); }
 };
}
const shownBy=(target,timeout=8000)=>typeof target==='function'?target():target.first().waitFor({state:'visible',timeout});

export class Walk {
 constructor(page,name) { this.page=page; this.name=name; this.presses=0; this.typed=0; this.again=0; this.pages=0; this.waited=0; this.longest={ms:0,at:''}; this.carried=[]; this.steps=[]; this.path=new URL(page.url()).pathname;
  this.onMove=frame=>{ if(frame!==page.mainFrame()) return; const path=new URL(frame.url()).pathname; if(path!==this.path) { this.path=path; this.pages++; } };
  page.on('framenavigated',this.onMove); }
 async timed(what,act,ready) {
  const from=performance.now(); await act(); if(ready) await shownBy(ready); const ms=performance.now()-from;
  this.waited+=ms; if(ms>this.longest.ms) this.longest={ms,at:what}; this.steps.push(`${what} · ${Math.round(ms)} ms`);
 }
 // A click on a thing, and the thing the person needs next.
 press(what,target,ready,options) { this.presses++; return this.timed(what,()=>target.first().click(options),ready); }
 key(what,keys,ready) { this.presses++; return this.timed(what,()=>this.page.keyboard.press(keys),ready); }
 // New words are the person's own; `again` are words that already stand somewhere in the app.
 async type(target,words,{again=false,script=''}={}) { await target.first().fill(script?`${words}\n${script}`:words); if(again) this.again+=words.length; else this.typed+=words.length; this.steps.push(`${again?'types again':'types'} “${words.slice(0,60)}”`); }
 // Something the person must keep in their head, copy by hand or say again.
 carry(what) { this.carried.push(what); }
 end() { this.page.off('framenavigated',this.onMove);
  return {name:this.name,presses:this.presses,typed:this.typed,again:this.again,pages:this.pages,waited:+(this.waited/1000).toFixed(1),longest:{at:this.longest.at,seconds:+(this.longest.ms/1000).toFixed(1)},carried:this.carried,steps:this.steps}; }
}
