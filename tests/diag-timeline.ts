// TEMPORARY diagnostics for #1945: never merged. A timeline of what a page drew and read, printed when a test fails.
import type { Page, TestInfo } from '@playwright/test';

const logs=new WeakMap<TestInfo,string[]>();
export function diag(info:TestInfo,line:string) { const log=logs.get(info); if(log) log.push(`${Date.now()} ${line}`); }
export async function watchPage(page:Page,info:TestInfo,name='p') {
 if(!logs.has(info)) logs.set(info,[]);
 const log=logs.get(info)!;
 const at=()=>Date.now();
 page.on('console',m=>{ if(m.text().startsWith('DIAG')) log.push(`${at()} ${name} ${m.text().slice(5)}`); });
 page.on('request',r=>{ if(r.url().includes('/api/')) log.push(`${at()} ${name} REQ ${r.method()} ${r.url().replace(/^.*\/api\//,'').replace(/company=[0-9a-f-]+&?/,'').slice(0,90)}`); });
 page.on('requestfinished',async r=>{ if(r.url().includes('/api/')&&!r.url().includes('conversation-live')) { const res=await r.response().catch(()=>null); log.push(`${at()} ${name} END ${res?.status()} ${r.url().replace(/^.*\/api\//,'').replace(/company=[0-9a-f-]+&?/,'').slice(0,60)} ${r.method()==='POST'?(await res?.text().catch(()=>'')??'').slice(0,200):''}`); } });
 page.on('requestfailed',r=>{ if(r.url().includes('/api/')) log.push(`${at()} ${name} FAIL ${r.url().replace(/^.*\/api\//,'').slice(0,60)} ${r.failure()?.errorText}`); });
 await page.addInitScript(()=>{
  const t=()=>Math.round(performance.now());
  const real=window.fetch.bind(window);
  window.fetch=async(...args:Parameters<typeof fetch>)=>{
   const answer=await real(...args);
   const url=String(args[0] instanceof Request?args[0].url:args[0]); if(url.includes('conversation-live')) console.log(`DIAG ${t()} FETCH live ${answer.status} body=${!!answer.body}`);
   if(url.includes('/api/conversation-live')&&answer.body) {
    const [mine,theirs]=answer.body.tee();
    void (async()=>{ const reader=mine.pipeThrough(new TextDecoderStream()).getReader(); let n=0; for(;;) { const {done,value}=await reader.read(); if(done) { console.log(`DIAG ${t()} LIVE#close`); break; } n++; for(const line of value.split('\n').filter(Boolean)) console.log(`DIAG ${t()} LIVE ${line.slice(0,220)}`); } })().catch(e=>console.log(`DIAG ${t()} LIVE#err ${e}`));
    return new Response(theirs,{status:answer.status,statusText:answer.statusText,headers:answer.headers});
   }
   return answer;
  };
  let prev='';
  const look=()=>{ const sum=[...document.querySelectorAll('.turns > li')].map(l=>(l.getAttribute('data-kind')??'')+'/'+(l.hasAttribute('data-live')?'L':'')+'/'+(l.getAttribute('data-author')??'')+[...l.querySelectorAll('[data-outcome]')].map(o=>'!'+o.getAttribute('data-outcome')).join('')+':'+(l.textContent??'').replace(/\s+/g,' ').slice(0,40)).join(' | ')+[...document.querySelectorAll('.transcript [data-outcome]')].filter(o=>!o.closest('.turns')).map(o=>' ##'+o.getAttribute('data-outcome')).join('')+' @'+[...document.querySelectorAll('.activity')].map(a=>(a.textContent??'').slice(0,40)).join(',')+' btn:'+[...document.querySelectorAll('button')].filter(b=>/^(Stop|Try again)/.test(b.getAttribute('aria-label')??b.textContent??'')).map(b=>(b.getAttribute('aria-label')??b.textContent)).join(','); if(sum!==prev){ prev=sum; console.log(`DIAG ${t()} DOM ${sum}`); } };
  const start=()=>new MutationObserver(look).observe(document,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['data-outcome','data-kind','aria-label']});
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',start); else start();
 });
}
export function printIfFailed(info:TestInfo) {
 const log=logs.get(info); logs.delete(info);
 if(!log||info.status===info.expectedStatus) return;
 const t0=Number(log[0]?.split(' ')[0]??0);
 console.log(`DIAGLOG ${info.title}\n`+log.map(l=>{ const [t,...rest]=l.split(' '); return `${Number(t)-t0} ${rest.join(' ')}`; }).join('\n'));
}
