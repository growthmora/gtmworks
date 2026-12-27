// The twelfth ten: somebody looks away in the middle of something, and comes back to it, at 1440x900 in a Company with a year of work:
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/year.mjs && node lab/measure/twelfth.mjs [out.json] [111,114]
// The person is part of the way through a chat, a board or a long page, presses the tab of another chat to look something up, and
// presses their way back. `screens`: how many times they then turn the wheel, a screen at a time, before what they were at is in sight again.
import { writeFileSync } from 'node:fs';
import { signIn, Walk, origin } from './walk.mjs';
const company=`${origin}/c/copperleaf-coffee`;
const box=page=>page.getByRole('textbox',{name:'Message',exact:true}).first();
const board=page=>page.frameLocator('iframe[name="gw-plan"]');
const frame=page=>page.frames().find(one=>one.name()==='gw-plan')??page.mainFrame();
const tab=(page,name)=>page.locator('.chat-tab').filter({hasText:name}).first();
const chat=async(page,name)=>{ await page.locator('.sidebar').getByRole('link',{name}).first().click(); await box(page).waitFor(); await page.waitForTimeout(1800); };
const turn=async(page,at,by)=>{ await page.mouse.move(...at); await page.mouse.wheel(...by); await page.waitForTimeout(250); };
// What stands in the middle of the place: its words, by which the person knows it again.
const midst=(page,at,row)=>frame(page).evaluate(([[x,y],row,inner])=>{ const off=inner?window.frameElement.getBoundingClientRect():{left:0,top:0};
 for(const dy of [0,30,-30,60,-60,100,-100]) { const one=document.elementFromPoint(x-off.left,y-off.top+dy)?.closest(row); if(one) return one.textContent.trim().replace(/\s+/g,' ').slice(0,70); } return null; },[at,row,frame(page)!==page.mainFrame()]);
const inSight=(page,words,row)=>frame(page).evaluate(([words,row])=>[...document.querySelectorAll(row)].some(one=>{ if(one.textContent.trim().replace(/\s+/g,' ').slice(0,70)!==words) return false; const its=one.getBoundingClientRect();
 for(const y of [its.top+8,(its.top+its.bottom)/2,its.bottom-8]) { const seen=document.elementFromPoint((its.left+its.right)/2,y); if(seen&&one.contains(seen)) return true; } return false; }),[words,row]);
// Leaves a place that was scrolled, by the tab of another chat, and comes back: `back` is the press that brings it, `row` a thing of it, `ways` the turns that find it again.
const awayAndBack=({open,at=[700,450],go,row,ways,back,ready,again})=>[async page=>{ await open(page); for(const by of go) await turn(page,...(Array.isArray(by[0])?by:[at,by])); await page.waitForTimeout(700); page.spot=await midst(page,at,row); if(!page.spot) throw new Error('nothing in the middle'); if(!await inSight(page,page.spot,row)) throw new Error(`lost at once: ${page.spot}`); },
 async(walk,page)=>{ await walk.press('Another chat',tab(page,'Autumn launch email'),page.locator('.transcript').getByText('autumn').first()); await page.waitForTimeout(900);
  await walk.timed('Back',async()=>{ walk.presses++; await back(page); },()=>ready(page)); await page.waitForTimeout(900);
  if(again&&!await again(page).seen()) { walk.carry(again(page).what); walk.presses++; await walk.timed('Again',()=>again(page).press(),()=>ready(page)); await page.waitForTimeout(900); }
  let screens=0; const spot=page.spot; for(const [where,by,most] of ways) for(let n=0;n<most&&!await inSight(page,spot,row);n++) { screens++; await turn(page,where??at,by); }
  if(!await inSight(page,spot,row)) throw new Error(`not found again: ${spot}`); walk.screens=screens; if(screens) walk.carry(`where they were (“${spot.slice(0,24)}…”)`); }];
const wheel=n=>Array.from({length:n},()=>[0,-600]);
const kanban=async page=>{ await page.goto(`${company}/work/kanban`); await page.locator('.kcard').first().waitFor(); await page.waitForTimeout(1500); };
const plan=async page=>{ await page.goto(`${company}/plan`); const its=board(page).locator('li.btile-cell[data-name="Content calendar"] a').first(), one=board(page).locator('#canvas [data-card]').first(); await its.or(one).first().waitFor(); if(await its.isVisible()) await its.click(); await one.waitFor(); await page.waitForTimeout(1500); };
const card=page=>board(page).locator('.card-window');
const found=(page,name)=>page.locator('.pal [role=option]').filter({hasText:name}).first();
const tasks={
 'Read on in a long private chat after a look at another':awayAndBack({open:page=>chat(page,/^Winter blend launch email/),go:wheel(5),row:'.turns > li',ways:[[null,[0,-600],30]],back:page=>tab(page,'Winter blend launch email').click(),ready:page=>page.locator('.transcript').getByText('part 300').first().waitFor({state:'attached'})}),
 'Read on in a Team chat after a look at another':awayAndBack({open:async page=>{ await page.locator('.sidebar').getByText('Lead',{exact:true}).first().click(); await page.locator('.transcript').getByText('Agreed. I will share the draft').first().waitFor({state:'attached'}); await page.waitForTimeout(1500); },go:wheel(5),row:'.turns > li',ways:[[null,[0,-600],30]],back:page=>tab(page,'Lead').click(),ready:page=>page.locator('.transcript').getByText('Agreed. I will share the draft').first().waitFor({state:'attached'})}),
 'Go on from the card one was at, on a Plan board':awayAndBack({open:plan,at:[700,600],go:[[700,0],[0,600],[0,600],[0,600]],row:'#canvas [data-card]',ways:[[null,[340,0],3],[null,[0,600],20]],back:page=>tab(page,'Content calendar').click(),ready:page=>board(page).locator('#canvas [data-card]').first().waitFor()}),
 'Go on from the Task one was at, on the Kanban board':awayAndBack({open:kanban,at:[1230,500],go:[[1500,0],[0,600],[0,600],[0,600],[0,600]],row:'.kcard',ways:[[[700,500],[1000,0],2],[null,[0,600],20]],back:page=>tab(page,/Kanban board$/).click(),ready:page=>page.locator('.kcard').first().waitFor()}),
 'Look at three results of one search':[async page=>{ await page.goto(company); await box(page).waitFor(); await page.waitForTimeout(1500); },async(walk,page)=>{
  const words='landing page',field=page.locator('.pal__in'); for(const [at,name] of ['1.5','1.4','1.6'].entries()) { await walk.key('Search','Control+K',field); const row=found(page,`landing page ${name}`); await page.waitForTimeout(400);
   if(await field.inputValue()===words) { await walk.timed('The results',()=>{},row); await walk.press('Its row',row,()=>page.waitForURL(/conversations/)); } else { if(at) { walk.carry('the words of the search'); walk.again+=words.length; } await page.keyboard.type(words,{delay:40}); if(!at) walk.typed+=words.length; await walk.timed('The results',()=>{},row); await walk.press('Its row',row,()=>page.waitForURL(/conversations/)); } await page.waitForTimeout(1500); } }],
 'Read on in a Plan card’s comments':awayAndBack({open:async page=>{ await plan(page); await board(page).locator('#canvas [data-card]').first().click(); await card(page).waitFor(); await page.waitForTimeout(1200); const id=new URL(page.url()).pathname.split('/').at(-1);
   await frame(page).evaluate(async([id,at])=>{ for(let n=1;n<=24;n++) await fetch(`${at}/addon/api/cards/${id}/comments`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({body:`Note ${n}: the second picture reads better than the first, and the price belongs under it.`})}); },[id,new URL(company).pathname+'/plan']); await page.goto(page.url()); await card(page).waitFor(); await page.waitForTimeout(1500); },
  at:[1000,500],go:[[0,600],[0,600]],row:'.card-window li',ways:[[null,[0,600],14]],back:page=>tab(page,'Content calendar').click(),ready:page=>card(page).or(board(page).locator('#canvas [data-card]')).first().waitFor(),
  again:page=>({what:'which card was open',seen:()=>card(page).isVisible(),press:async()=>{ await board(page).locator('#canvas [data-card]').first().click(); await card(page).waitFor(); }})}),
 'Read on in an Agent’s own page':awayAndBack({open:async page=>{ await page.goto(`${company}/agents`); await page.locator('main a').filter({hasText:'Lead'}).first().click(); await page.locator('.ag-tabs').waitFor(); await page.waitForTimeout(2000); },go:[[0,600]],row:'main p, main li, main h2, main h3, main label, main a, main button',ways:[[null,[0,600],5]],back:page=>page.goBack(),ready:page=>page.locator('.ag-tabs').waitFor()}),
 'Go on in a long page of Settings':awayAndBack({open:async page=>{ await page.goto(`${company}/settings?section=capabilities`); await page.locator('.sov-main').waitFor(); await page.waitForTimeout(2000); },go:[[0,600],[0,600],[0,600]],row:'.sov-main li, .sov-main p, .sov-main h3',ways:[[null,[0,600],12]],back:page=>page.goBack(),ready:page=>page.locator('.sov-main').waitFor()}),
 'Go on in the list of all conversations':awayAndBack({open:async page=>{ await page.goto(`${company}/conversations`); await page.locator('main a[href*="/conversations/"]').first().waitFor(); await page.waitForTimeout(1500); },go:[[0,600],[0,600]],row:'main li',ways:[[null,[0,600],8]],back:page=>page.goBack(),ready:page=>page.locator('main a[href*="/conversations/"]').first().waitFor()}),
 'Write a message from what another chat says, in two looks':[async page=>{ await chat(page,/^Winter blend launch email/); for(const by of wheel(4)) await turn(page,[700,450],by); await page.waitForTimeout(700); page.spot=await midst(page,[700,450],'.turns > li'); },async(walk,page)=>{
  walk.screens=0; for(const look of [1,2]) { await walk.press('The chat written in',tab(page,'Autumn launch email'),page.locator('.transcript').getByText('autumn').first()); await page.waitForTimeout(700); if(look===2&&!(await box(page).inputValue()).startsWith('Line 1')) throw new Error('the draft is gone'); await box(page).click(); await page.keyboard.press('Control+End'); await page.keyboard.type(`Line ${look} of the other chat. `); walk.typed+=27;
   if(look===2) break; await walk.press('The chat read',tab(page,'Winter blend launch email'),()=>page.locator('.transcript').getByText('part 300').first().waitFor({state:'attached'})); await page.waitForTimeout(900);
   for(let n=0;n<30&&!await inSight(page,page.spot,'.turns > li');n++) { walk.screens++; await turn(page,[700,450],[0,-600]); } if(!await inSight(page,page.spot,'.turns > li')) throw new Error('not found again'); if(walk.screens) walk.carry('where they were'); } }],
};
const [out,only]=[process.argv[2],process.argv[3]?.split(',').map(Number)]; const results=[]; const {page,browser}=await signIn('maya.chen@example.com');
// The first sign-in reads its page once more as it takes its flag off the address, and drops a press made meanwhile.
await page.waitForTimeout(1500); await page.locator('.sidebar').getByRole('link',{name:/^Autumn launch email/}).first().click(); await tab(page,'Autumn launch email').waitFor({timeout:20000}); await page.locator('.transcript').getByText('autumn').first().waitFor({timeout:20000}); await page.waitForTimeout(1500);
let n=110;
for(const [name,[before,run]] of Object.entries(tasks)) {
 n++; if(only&&!only.includes(n)) continue;
 try { await before(page); const walk=new Walk(page,name); await run(walk,page); const one={n,...walk.end(),screens:walk.screens??0}; results.push(one); console.log(n,name,`${one.presses} presses, ${one.screens} screens scrolled, ${one.waited} s, ${one.again} again; ${one.carried.join('; ')||'nothing wrong'}`); }
 catch(error) { if(process.env.SHOT) await page.screenshot({path:`${process.env.SHOT}-${n}-failed.png`}).catch(()=>{}); results.push({n,name,failed:String(error).slice(0,300)}); console.log(n,name,'FAILED\n',String(error).slice(0,300)); }
}
if(out) writeFileSync(out,JSON.stringify(results,null,1)); await browser.close();
