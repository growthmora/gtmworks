// The eighteenth ten: the browser's own tools round gtmworks (its tabs, its history, Ctrl+click, Ctrl+P, F5, Back), at
// 1440x900 in a Company with a year of work:
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/year.mjs && node lab/measure/eighteenth.mjs [out.json]
// Each line says whether the browser's own way works, and what came out instead. Printing is read back with pdftotext.
import { writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signIn, origin } from './walk.mjs';
const company=`${origin}/c/copperleaf-coffee`, out=[], {page,browser}=await signIn(), context=page.context(), pause=ms=>page.waitForTimeout(ms);
const plan=()=>page.frame({name:'gw-plan'}), open=async path=>{ await page.goto(company+path); await pause(2200); };
const say=(n,name,right,what)=>{ out.push({n,name,right,what}); console.log(n,name.padEnd(62),right?'works ':'BROKEN',what); };
const chat='/conversations/d0c0ffee-0000-4000-8000-000000000001'; await open('/work/kanban');
const task=`/work/kanban?card=${await page.locator('.kcard').first().getAttribute('data-card-id')}&board=default`;
await open('/plan'); const its=plan().getByRole('link',{name:'Content calendar'}).first(); if(await its.isVisible().catch(()=>false)) { await its.click(); await pause(2000); }
const board=new URL(page.url()).pathname.replace(/^\/c\/[^/]+/,''), cards=()=>plan().locator('#canvas [data-card]');

// 171, 172: five pages open as five browser tabs, and what each is called there and in the history.
const names={}; for(const [what,path] of [['a chat',chat],['Kanban',"/work/kanban"],['a Task',task],['a Plan board',board],['an Agent','/agents/c0a1eaf0-0000-4000-8000-000000000001']]) { await open(path); names[what]=(await page.title()).replace(/^\(\d+\) /,''); }
const different=new Set(Object.values(names)).size; say(171,'Find the Plan board among five browser tabs',different===5,`${different} different names: ${JSON.stringify(names)}`);
say(172,'Go back to a chat of this morning by its name, in the address bar',/Autumn launch email/.test(names['a chat']),names['a chat']);

// 173: Ctrl+click on three cards of the Plan board.
await open(board); let tabs=0; for(const at of [0,1,2]) { const popup=context.waitForEvent('page',{timeout:2500}).catch(()=>null); await cards().nth(at).click({modifiers:['Control'],timeout:3000}).catch(()=>{}); const tab=await popup; if(tab) { tabs++; await tab.close(); } }
say(173,'Open three Plan cards beside each other in browser tabs (Ctrl+click)',tabs===3,`${tabs} tabs, this one at ${new URL(page.url()).pathname.replace(/[0-9a-f-]{36}/,'…')}`);

// 174 to 177: Ctrl+P. Right when all of it is there and nothing of the app round it is.
const folder=mkdtempSync(join(tmpdir(),'print-')); const print=async name=>{ const file=join(folder,`${name}.pdf`); await page.pdf({path:file,format:'A4'}); return {text:execFileSync('pdftotext',['-layout',file,'-'],{encoding:'utf8'}),pages:Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo',[file],{encoding:'utf8'}))[1])}; };
const printed=async(n,name,path,holds)=>{ await open(path); const {text,pages}=await print(String(n)), flat=text.replace(/\s+/g,' '); const missing=holds.filter(one=>!flat.includes(one)), round=['Arabic Copywriter New','All conversations','Search or jump to'].filter(one=>flat.includes(one)); say(n,name,!missing.length&&!round.length,`${pages} page${pages>1?'s':''}${missing.length?`, without ${JSON.stringify(missing)}`:''}${round.length?`, with the app round it: ${JSON.stringify(round)}`:''}`); };
await open(chat); const words=await page.evaluate(()=>[...document.querySelectorAll('.turns .bubble')].map(one=>one.innerText.trim().replace(/\s+/g,' ').slice(0,28))); await printed(174,'Save a chat as a PDF, for a client',chat,[words[0],words.at(-1)]);
await printed(175,'Print the Numbers for Monday’s meeting','/numbers',['By day','Visits','Campaign']);
await open(task); const title=await page.locator('.cw').first().evaluate(one=>one.innerText.split('\n').map(line=>line.trim()).sort((a,b)=>b.length-a.length)[0].slice(0,24)).catch(()=>''); await printed(176,'Print a Task and what was said on it',task,[title]);
await open(board); await cards().first().click(); await pause(1500); const card=new URL(page.url()).pathname.replace(/^\/c\/[^/]+/,''); await printed(177,'Print a Plan card, for a supplier',card,['Description']);

// 178 to 180: a word searched for, then F5, or a look at a chat and Back.
const search=async()=>{ await page.evaluate(()=>sessionStorage.clear()); await open('/work/kanban'); await page.getByRole('button',{name:'Search tasks'}).click(); await page.keyboard.type('brew'); await pause(900); return page.locator('.kcard').count(); };
const some=await search(); await page.reload(); await pause(2200); const again=await page.locator('.kcard').count(); say(178,'Load the Kanban board again with a word in its search',some===again,`${some} Tasks, then ${again}`);
await search(); await page.getByRole('link',{name:'Chats'}).first().click(); await pause(1800); await page.goBack(); await pause(2000); const back=await page.locator('.kcard').count(); say(179,'From a search on the Kanban board to a chat, and Back',some===back,`${some} Tasks, then ${back}`);
await open('/conversations'); const rows=()=>page.locator('.app-content a[href*="/conversations/"]').count(); await page.locator('.app-content input').first().fill('launch'); await pause(1500); const found=await rows(); await page.reload(); await pause(2000); const left=await rows(); say(180,'Load the list of all conversations again with a word in its search',found===left,`${found} rows, then ${left}`);
await browser.close(); if(process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(out,null,1));
