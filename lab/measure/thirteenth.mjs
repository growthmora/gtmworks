// The thirteenth ten: everyday tasks by somebody whose hands stay on the keyboard, at 1440x900 in a Company with a year of work:
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/year.mjs && node lab/measure/thirteenth.mjs [out.json] [121,124]
// Every key that does something is a press (a letter of a word is not): the shortest way the product offers, by Tab, Shift+Tab, the arrows,
// Enter, PageDown and the app's own keys. `beside`: how many of them only carry the focus past what the person does not want.
import { writeFileSync } from 'node:fs';
import { signIn, Walk, origin } from './walk.mjs';
const company=`${origin}/c/copperleaf-coffee`;
const box=page=>page.getByRole('textbox',{name:'Message',exact:true}).first();
const pause=(page,ms)=>page.waitForTimeout(ms);
/** Opens a page, a chat or a Task by its name in the search box. */
const go=async(walk,page,words,name,ready)=>{ await walk.key('Search','Control+K',page.locator('.pal__in')); await page.keyboard.type(words,{delay:30}); walk.typed+=words.length;
 await page.locator('.pal [role=option]').filter({hasText:name}).first().waitFor(); await pause(page,900); const its=page.locator('.pal [role=option][aria-selected=true]').filter({hasText:name});
 for(let n=0;!await its.count();n++) { if(n===12) throw new Error(`${name} is not in the list`); walk.presses++; await page.keyboard.press('ArrowDown'); await pause(page,60); }
 await walk.key('Open','Enter',ready); await pause(page,1500); };
/** Tabs on (or back) until the focus is on `target`, a selector in the page or in the Plan board's. */
const reach=async(walk,page,what,target,{key='Tab',most=400,says=''}={})=>{
 const there=()=>page.evaluate(([target,says])=>{ let one=document.activeElement; while(one?.tagName==='IFRAME'&&one.contentDocument) one=one.contentDocument.activeElement; one=one?.closest?.(target); return !!one&&one.textContent.includes(says); },[target,says]); let n=0;
 for(;!await there();n++) { if(n===most) throw new Error(`${what} is not reached by ${most} times ${key}`); await page.keyboard.press(key); await pause(page,8); }
 walk.presses+=n; walk.beside=(walk.beside??0)+Math.max(0,n-1); walk.steps.push(`${what} · ${n} times ${key}`); return n;
};
const top=(page,view)=>page.locator(view).first().evaluate(one=>Math.round(one.scrollTop));
/** Reads on two screens by a key; where it scrolls nothing, the focus is first carried into what is read. */
const readOn=async(walk,page,view,key,way='Tab',into=`${view} :is(a,button)`)=>{
 for(let n=0;n<2;n++) { const was=await top(page,view); walk.presses++; await page.keyboard.press(key); await pause(page,450); if(await top(page,view)!==was) continue;
  if(n) throw new Error('the second screen did not come'); walk.carry(`${key} moves nothing`); walk.beside=(walk.beside??0)+1; await reach(walk,page,'Into the page',into,{key:way}); await pause(page,300); n--; if(walk.tried) throw new Error('nothing scrolls'); walk.tried=true; }
};
const newest=async page=>page.locator('.turns > li').last();
const tasks={
 'Read on in the Activity log':[null,async(walk,page)=>{ await go(walk,page,'Activity log','Activity log',page.locator('.lgp')); await readOn(walk,page,'.lgp','PageDown'); }],
 'Read on in an Agent’s own page, opened by a click':[async page=>{ await page.goto(`${company}/agents`); await page.locator('main a').filter({hasText:'Lead'}).first().waitFor(); await pause(page,1200); },async(walk,page)=>{ await walk.press('Its page',page.locator('main a').filter({hasText:'Lead'}),page.locator('.ag-tabs')); await pause(page,1500); await readOn(walk,page,'.ag-page','PageDown'); }],
 'Read a long answer from its start, from the message box':[null,async(walk,page)=>{ await go(walk,page,'Winter blend launch email','Winter blend launch email',box(page)); await readOn(walk,page,'.transcript','PageUp','Shift+Tab'); }],
 'Open the first thing that waits in the Inbox':[null,async(walk,page)=>{ await go(walk,page,'Inbox','Inbox',page.locator('.app-content .kcard__title')); await reach(walk,page,'The first row','.app-content .kcard__title'); await walk.key('Open','Enter',async()=>{}); await pause(page,1200); }],
 'Open the third of all conversations':[null,async(walk,page)=>{ await go(walk,page,'All conversations','All conversations',page.locator('.cv-list .cv-row')); await reach(walk,page,'The third row','.cv-list .cv-row:nth-child(3) a.cv-open'); await walk.key('Open','Enter',()=>page.waitForURL(/conversations\/./)); }],
 'Copy the answer just written':[async page=>{ await page.locator('.sidebar').getByRole('link',{name:/^Autumn launch email/}).first().click(); await box(page).waitFor(); await pause(page,1500); await box(page).fill('REPLY Three subject lines are ready to choose from.'); await page.keyboard.press('Enter'); await page.locator('.transcript').getByText('Three subject lines are ready to choose from.',{exact:true}).first().waitFor(); await pause(page,2500); },
  async(walk,page)=>{ await reach(walk,page,'Its Copy','.turns > li:last-child [data-reply] button[aria-label="Copy"], .turns > li[data-reply]:last-child button[aria-label="Copy"]',{key:'Shift+Tab',most:60}); await walk.key('Copy','Enter',async()=>{}); await pause(page,300); const held=await page.evaluate(()=>navigator.clipboard.readText()); if(!held.includes('Three subject lines')) throw new Error(`copied: ${held.slice(0,60)}`); }],
 'Open the first Task that waits for a review':[null,async(walk,page)=>{ await go(walk,page,'Kanban','Kanban',page.locator('.kcard')); await reach(walk,page,'The first Task in Review','[data-column="review"] .kcard'); await walk.key('Open','Enter',page.locator('.cw-title')); }],
 'Pass a Task’s review, found by its name':[null,async(walk,page)=>{ await go(walk,page,'Decaf range brew guide 1.5',/1\.5.*Default/,page.locator('.cw-title')); await reach(walk,page,'Pass','.cw button',{says:'Pass'}); await walk.key('Pass','Enter',async()=>{}); await pause(page,1500); }],
 'Answer an Agent’s question':[async page=>{ await page.locator('.sidebar').getByRole('link',{name:/^Autumn launch email/}).first().click(); await box(page).waitFor(); await pause(page,1500); await box(page).fill('CALL clarify {"question":"Which day is the launch?","choices":["Monday","Tuesday","Friday"]}\nREPLY Friday it is.'); await page.keyboard.press('Enter'); await page.getByRole('button',{name:/Tuesday/}).first().waitFor(); await pause(page,1500); },
  async(walk,page)=>{ await reach(walk,page,'Tuesday','button:is([aria-label*="Tuesday"]), .qcard button:nth-of-type(2)',{key:'Shift+Tab',most:60}); await walk.key('Answer','Enter',page.locator('.transcript').getByText('Friday it is.')); }],
 'Tick a step on a Plan card, found by its name':[null,async(walk,page)=>{ const card=page.frameLocator('iframe[name="gw-plan"]').locator('.card-window'); await go(walk,page,'Winter blend launch email 1.1',/Content calendar/,card); await reach(walk,page,'Its first step','.card-window input[type=checkbox], .card-window [role=checkbox]'); await walk.key('Tick','Space',async()=>{}); await pause(page,800); }],
};
const [out,only]=[process.argv[2],process.argv[3]?.split(',').map(Number)]; const results=[]; const {page,browser}=await signIn('maya.chen@example.com');
let n=120;
for(const [name,[before,run]] of Object.entries(tasks)) {
 n++; if(only&&!only.includes(n)) continue;
 try { await page.goto(`${company}/numbers`); await page.locator('.dash').waitFor(); await pause(page,1500); if(before) await before(page); const walk=new Walk(page,name); await run(walk,page); const one={n,...walk.end(),beside:walk.beside??0}; results.push(one); console.log(n,name,`${one.presses} presses, ${one.beside} beside, ${one.waited} s; ${one.carried.join('; ')||'nothing wrong'}`); if(process.env.STEPS) console.log('   ',one.steps.join('\n    ')); }
 catch(error) { console.log(n,name,'FAILED',String(error.message).slice(0,400),page.url()); await page.screenshot({path:`${process.env.SHOTS??'/tmp'}/thirteenth-${n}.png`}).catch(()=>{}); }
}
if(out) writeFileSync(out,JSON.stringify(results,null,1)); await browser.close();
