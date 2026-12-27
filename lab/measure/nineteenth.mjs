// The nineteenth ten: from one place to the next, at 1440x900 in a Company with a year of work and sixteen Agents, as a person has
// it: a modest laptop (four times slower than this machine) and a server 100 ms away (LATENCY=100, 20 Mbit/s), and at this machine's speed:
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/year.mjs && node lab/measure/nineteenth.mjs [out.json] [181,182]
// The middle of three goes each, from the press until what the person went for is drawn and the page answers; for a chat, until a
// letter pressed is in the box.
import { writeFileSync } from 'node:fs';
import { signIn, origin, lookOften } from './walk.mjs';
const company=`${origin}/c/copperleaf-coffee`, pause=(page,ms)=>page.waitForTimeout(ms), middle=list=>[...list].sort((a,b)=>a-b)[list.length>>1];
const main=page=>page.locator('.app-content'), box=page=>main(page).getByRole('textbox',{name:'Message',exact:true}).first(), rail=(page,name)=>page.locator('.shell-rail').getByRole('link',{name,exact:false}).first();
const plan=page=>page.frameLocator('iframe[name="gw-plan"]'), planCard=page=>plan(page).locator('#canvas [data-card]').first();
/** A letter that gets into the message box, from a press that has just been made. */
const letter=async page=>{ await box(page).waitFor(); for(const end=performance.now()+20000;performance.now()<end;) { await box(page).focus(); await page.keyboard.type('a'); if((await box(page).inputValue().catch(()=>'')).includes('a')) break; } await box(page).fill(''); };
const chatOf=(page,name)=>page.locator('.sidebar a[href*="/conversations/"]').filter({hasText:name}).first(), words=(page,text)=>main(page).getByText(text,{exact:false}).last();
const kanban=async page=>{ await page.goto(`${company}/work/kanban`); await page.locator('.kcard').first().waitFor(); }, chats=async page=>{ await page.goto(`${company}/conversations/d0c0ffee-0000-4000-8000-000000000001`); await box(page).waitFor(); };
const longOne=async page=>{ await page.goto(`${company}/conversations`); return page.locator('a[href*="/conversations/"]').filter({hasText:'Winter blend launch email 1.1'}).first().getAttribute('href'); };
const board=async page=>{ await page.goto(`${company}/plan`); const its=plan(page).locator('li.btile-cell[data-name="Content calendar"] a').first(); await its.or(planCard(page)).first().waitFor({timeout:30000}); if(await its.isVisible()) await its.click(); await planCard(page).waitFor({timeout:30000}); };
const tasks={
 'Open gtmworks in the morning, until a letter can be written':[async()=>{},async page=>{ await page.goto(company); await letter(page); }],
 'Go to another chat of the side panel':[chats,async page=>{ await chatOf(page,'Arabic brew guide keywords').click(); await page.waitForURL(url=>!url.pathname.endsWith('d0c0ffee-0000-4000-8000-000000000001')); await letter(page); }],
 'Back to a chat of 600 messages, by its tab':[async page=>{ const href=await longOne(page); await page.goto(origin+href); await box(page).waitFor(); await pause(page,1500); await chatOf(page,'Autumn launch email').click(); await page.waitForURL(url=>!url.pathname.endsWith(href)); await box(page).waitFor(); page.its=href; },
  async page=>{ await page.locator(`.chat-tab a[href="${page.its}"]`).click(); await page.waitForURL(url=>url.pathname===page.its); await letter(page); }],
 'From a chat to the Kanban board of 380 Tasks':[async page=>{ await kanban(page); await pause(page,1000); await chats(page); },async page=>{ await page.locator('.chat-tab a[href*="/work/kanban"]').first().click(); await page.locator('.kcard').nth(20).waitFor(); }],
 'Open a Task of that board and read it':[kanban,async page=>{ await page.locator('.kcard').nth(2).click(); await page.locator('.cw').getByRole('button',{name:'Close'}).or(page.locator('.cw textarea')).first().waitFor(); }],
 'From a chat to the Plan board of 420 cards':[async page=>{ await board(page); await pause(page,1000); await chats(page); },async page=>{ await page.locator('.chat-tab a[href*="/plan/b/"]').first().click(); await planCard(page).waitFor({timeout:30000}); }],
 'From the Plan board to the Inbox':[board,async page=>{ await rail(page,'Inbox').click(); await main(page).locator('a[href*="card="]').first().waitFor(); }],
 'From the Agents to one Agent':[async page=>{ await page.goto(`${company}/agents`); await main(page).locator('a[href*="/agents/c0"]').first().waitFor(); },async page=>{ await main(page).locator('a[href*="/agents/c0"]').nth(3).click(); await page.waitForURL(/\/agents\/c0/); await main(page).getByRole('heading').nth(1).waitFor(); }],
 'From a chat to the Numbers':[chats,async page=>{ await rail(page,'Numbers').click(); await main(page).getByText('412').first().waitFor(); }],
 'Open a chat by its name in the search box':[chats,async page=>{ await page.keyboard.press('Control+k'); const find=page.getByRole('combobox').or(page.getByRole('searchbox')).first(); await find.waitFor(); await find.pressSequentially('Arabic brew',{delay:60}); await page.getByRole('option',{name:/Arabic brew guide keywords/}).first().waitFor(); await page.keyboard.press('Enter'); await page.waitForURL(url=>!url.pathname.endsWith('d0c0ffee-0000-4000-8000-000000000001')); await letter(page); }],
};
const only=process.argv[3]?.split(',').map(Number), out=[], {page:first,browser}=await signIn(); await first.goto(company); await pause(first,3000); await chats(first); await pause(first,1000);
const state=await first.context().storageState(); await first.goto('about:blank');
let n=180; for(const [name,[before,act]] of Object.entries(tasks)) { n++; if(only&&!only.includes(n)) continue; const row={n,name};
 for(const slow of [1,4]) { const all=[]; for(let go=0;go<3;go++) { const context=await browser.newContext({viewport:{width:1440,height:900},colorScheme:'dark',storageState:state}), page=await context.newPage(); lookOften(page); page.setDefaultTimeout(40000); try {
  // The app's own files are in the browser's store already, as they are every day but the first.
  await page.goto(`${company}/chat`); await box(page).waitFor(); await before(page); await pause(page,2500);
  const cdp=await context.newCDPSession(page); if(slow>1) { await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:100,downloadThroughput:20e6/8,uploadThroughput:10e6/8}); } await cdp.send('Emulation.setCPUThrottlingRate',{rate:slow});
  await pause(page,800); const from=performance.now(); await act(page); all.push(performance.now()-from); } catch(error) { row.failed=String(error).split('\n')[0].slice(0,140); } await context.close(); }
  if(all.length) row[`x${slow}`]=+(middle(all)/1000).toFixed(2); }
 out.push(row); console.log(n,name.padEnd(62),`${row.x1??'-'} s | modest laptop, 100 ms away: ${row.x4??'-'} s`,row.failed??''); }
await browser.close(); if(process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(out,null,1));
