// The tenth ten: working while others work, an answer being written or a teammate on the same thing, at 1440x900:
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/tenth.mjs [out.json] [91,94]
// A person's hand does not know that the page is about to move: every press and every line drawn goes where the thing was a moment
// before. What came out otherwise than meant is written down (`carried`), and put right as a person would, which counts too.
import { writeFileSync } from 'node:fs';
import { signIn, Walk, origin, door, answer } from './walk.mjs';
const company=`${origin}/c/copperleaf-coffee`;
const box=page=>page.getByRole('textbox',{name:'Message',exact:true}).first();
const chat=page=>page.locator('.chat');
const said=(word,n=12)=>Array.from({length:n},(_,at)=>`${word} ${at+1} says what the cafe should do in week ${at+1} and why it matters for the season, with one example and one number to check later on.`).join('\n\n');
// A private chat's answer is written by lab/measure/engine.mjs's own pace, a Team chat's by the fake's `livePace`.
const pace=ms=>door(`globalThis.pace=${ms}; globalThis.liveWas??=fake.settings.livePace; fake.settings.livePace=${ms}||globalThis.liveWas; return 0;`);
// A chat with one long answer in it already.
const opened=async(page,where,word)=>{ await pace(0); await answer(`${word} first`,said(`${word}A`)); await page.goto(where==='team'?company:`${company}/chat`); await box(page).waitFor(); await page.waitForTimeout(1200); await box(page).click(); await page.keyboard.type(`${word} first`); await page.keyboard.press('Enter'); await chat(page).getByText(`${word}A 12 says`).first().waitFor({timeout:20000}); await page.waitForTimeout(1500); };
// The next answer, being written: 40 ms a word, as a model writes.
const writing=async(page,word)=>{ await answer(`${word} second`,said(`${word}B`)); await pace(40); await box(page).click(); await page.keyboard.type(`${word} second`); await page.keyboard.press('Enter'); await chat(page).getByText(`${word}B 4 says`).first().waitFor({timeout:30000}); };
const written=async(page,word)=>{ await pace(0); await chat(page).getByText(`${word}B 12 says`).first().waitFor({state:'attached',timeout:60000}); await page.waitForTimeout(800); };
const inSight=async(page,words)=>{ const view=await page.locator('.transcript').first().boundingBox(); const its=await chat(page).getByText(words,{exact:true}).last().boundingBox().catch(()=>null); return !!its&&its.y>=view.y-2&&its.y+its.height<=view.y+view.height+2; };
// Writes under an answer read higher up: the message is there where the person looks, or they go and find it.
const under=(where,word)=>[page=>opened(page,where,word),async(walk,page)=>{
 await page.locator('.transcript').first().hover(); await page.mouse.wheel(0,-900); await page.waitForTimeout(500);
 const words=`About ${word}A 2, make it shorter`; await box(page).click(); walk.presses++; await walk.type(box(page),words);
 await walk.key('Send','Enter',async()=>{ await chat(page).getByText(words,{exact:true}).last().waitFor({state:'attached'}); await page.waitForTimeout(250); });
 if(!await inSight(page,words)) { walk.carry('the message sent, and its answer, are out of sight'); await walk.press('Down to it',page.getByRole('button',{name:/new message|newest/i}),async()=>{ for(const end=Date.now()+5000;Date.now()<end&&!await inSight(page,words);) await page.waitForTimeout(20); }); }
}];
// Draws over one line of the answer being written, at a person's pace, and copies it.
const oneLine=(where,word)=>[async page=>{ await opened(page,where,word); await writing(page,word); },async(walk,page)=>{
 const draw=async over=>{ const its=chat(page).getByText(new RegExp(`${word}B 4 says`)).first(); const view=await page.locator('.transcript').first().boundingBox(); let at=await its.boundingBox(); if(over&&(at.y<view.y+20||at.y>view.y+view.height-20)) { await page.locator('.transcript').first().hover(); await page.mouse.wheel(0,at.y-view.y-200); await page.waitForTimeout(400); at=await its.boundingBox(); } await page.mouse.move(at.x+2,at.y+9); await page.mouse.down(); for(let step=1;step<=15;step++) { await page.mouse.move(at.x+24*step,at.y+9); await page.waitForTimeout(80); } await page.mouse.up(); walk.presses++; return (await page.evaluate(()=>getSelection().toString())).trim(); };
 const got=await draw(), one=words=>words.startsWith(`${word}B 4 says`)&&words.length<70; if(!one(got)) { walk.carry(`${got.length} letters taken in place of one line of about 45`); await written(page,word); for(let tries=1,again='';!one(again);tries++) { if(tries>3) throw new Error(`the last try took ${again.length} letters: ${again.slice(0,80)}`); if(tries>1) walk.carry(`try ${tries}: ${again.length} letters taken, the chat moved by a line as the answer ended`); await page.mouse.click(700,140); await page.waitForTimeout(300); walk.presses++; again=await draw(true); } }
 await written(page,word);
}];
// The menu of an earlier message, opened while an answer is written: a second and a half to read it, then an item.
const menuOf=(where,word)=>[async page=>{ await opened(page,where,word); await answer(`${word} second`,said(`${word}B`)); await pace(40); await box(page).click(); await page.keyboard.type(`${word} second`); await page.keyboard.press('Enter'); await chat(page).getByText(`${word}B 1 says`).first().waitFor({timeout:30000}); },async(walk,page)=>{
 const more=chat(page).getByRole('button',{name:/^More for .*reply/}).last(), menu=page.getByRole('menu').last(); await walk.press('Its menu',more,menu); const first=menu.getByRole('menuitem').first(), at=await first.boundingBox(); const label=await first.innerText(); await page.waitForTimeout(1500);
 const hit=await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.closest('[role=menuitem]')?.innerText??null,[at.x+20,at.y+at.height/2]); walk.presses++;
 if(hit!==label) { walk.carry('the menu had moved from under the hand'); await page.keyboard.press('Escape'); await written(page,word); await walk.press('Its menu again',more,menu); walk.presses++; }
 await page.keyboard.press('Escape'); await written(page,word);
}];
const board=page=>page.frameLocator('iframe[name="gw-plan"]');
const task=(page,name)=>page.locator('.kcard').filter({hasText:name}).first();
const column=(page,key)=>page.locator(`[data-column="${key}"]`);
const kanban=async page=>{ await page.goto(`${company}/work/kanban`); await task(page,'Refresh the Google').waitFor(); await page.waitForTimeout(1500); };
const carry=async(page,name,to,down)=>{ const a=await task(page,name).boundingBox(), b=await column(page,to).boundingBox(); await page.mouse.move(a.x+60,a.y+14); await page.mouse.down(); await page.mouse.move(b.x+80,b.y+down,{steps:20}); await page.waitForTimeout(80); await page.mouse.up(); };
const stands=(page,name,to)=>column(page,to).locator('.kcard').filter({hasText:name}).first();
const people={}; const jonah=async()=>(people.jonah??=await signIn('jonah.reed@example.com')).page;
const card=async page=>{ await page.goto(`${company}/plan`); const its=board(page).getByRole('link',{name:'Autumn Campaign'}).first(), one=board(page).getByRole('listitem',{name:/Tasting box for subscribers/}).first(); await its.or(one).first().waitFor(); if(!await one.isVisible()) await its.click(); await one.click(); await board(page).locator('#card-title').waitFor(); await page.waitForTimeout(1000); };
const dialog=page=>board(page).getByRole('dialog').first();
const tasks={
 'Write under an answer read again higher up, in a private chat':under('chat','Aspen'),
 'Write under an answer read again higher up, in a Team chat':under('team','Birch'),
 'Take one line out of an answer still being written, in a private chat':oneLine('chat','Cedar'),
 'Take one line out of an answer still being written, in a Team chat':oneLine('team','Dogwood'),
 'Use an earlier message’s menu while an answer is written, in a private chat':menuOf('chat','Elder'),
 'Use an earlier message’s menu while an answer is written, in a Team chat':menuOf('team','Fir'),
 'Write the next message while an answer is written':[async page=>{ await opened(page,'chat','Gorse'); await writing(page,'Gorse'); },async(walk,page)=>{ await box(page).click(); walk.presses++; const words='And after that, the budget for each week'; await page.keyboard.type(words,{delay:40}); walk.typed+=words.length; const kept=await box(page).inputValue(); if(kept!==words) walk.carry(`“${kept}” in the box`); await written(page,'Gorse'); if(await box(page).inputValue()!==kept) walk.carry('the words left the box'); await box(page).fill(''); }],
 'Put a Task in an empty column, let go in the space under it':[kanban,async(walk,page)=>{
  const name='Refresh the Google', to='todo'; const empty=async()=>{ if(await column(page,to).locator('.kcard').count()) { await carry(page,'Write the October','triage',60); await stands(page,'Write the October','triage').waitFor(); await page.waitForTimeout(500); } }; await empty();
  walk.presses++; const from=performance.now(); await carry(page,name,to,260); const there=await stands(page,name,to).waitFor({timeout:3000}).then(()=>true,()=>false); if(there) walk.waited+=performance.now()-from;
  else { walk.carry('it goes back where it was, and nothing says so'); walk.presses++; await walk.timed('Carried again, onto its box',()=>carry(page,name,to,40),()=>stands(page,name,to).waitFor()); }
 }],
 'See on the board what a teammate just moved':[kanban,async(walk,page)=>{ const other=await jonah(); await kanban(other); const now=await column(other,'triage').locator('.kcard').filter({hasText:'Shoot three'}).count(); const to=now?'ready':'triage'; await carry(other,'Shoot three',to,60); await stands(other,'Shoot three',to).waitFor(); await walk.timed('It shows',async()=>{},()=>stands(page,'Shoot three',to).waitFor()); }],
 'Change a card’s description while a teammate does':[card,async(walk,page)=>{
  const other=await jonah(); await card(other); await walk.press('Edit',dialog(page).getByRole('button',{name:'Edit',exact:true}),dialog(page).getByRole('textbox').first()); await page.keyboard.press('Control+End'); await page.keyboard.type(' The lid opens from the front.'); walk.typed+=30;
  await dialog(other).getByRole('button',{name:'Edit',exact:true}).first().click(); await other.waitForTimeout(500); await other.keyboard.press('Control+End'); await other.keyboard.type(' The price is agreed.'); await other.keyboard.press('Control+Enter'); await dialog(other).getByText('The price is agreed.').first().waitFor();
  await walk.key('Save','Control+Enter',dialog(page).getByText('Someone changed this description').first()); if(!await dialog(page).getByText('The price is agreed.').first().isVisible()) walk.carry('what the teammate wrote is not shown'); await dialog(page).getByRole('button',{name:'Cancel',exact:true}).first().click();
 }],
};
const [out,only]=[process.argv[2],process.argv[3]?.split(',').map(Number)]; const results=[]; const {page,browser}=await signIn('maya.chen@example.com');
let n=90;
for(const [name,[before,run]] of Object.entries(tasks)) {
 n++; if(only&&!only.includes(n)) continue; await pace(0);
 try { await before(page); const walk=new Walk(page,name); await run(walk,page); const one={n,...walk.end()}; results.push(one); console.log(n,name,`${one.presses} presses, ${one.pages} pages, ${one.waited} s; ${one.carried.join('; ')||'nothing wrong'}`); }
 catch(error) { if(process.env.SHOT) await page.screenshot({path:`${process.env.SHOT}-${n}-failed.png`}).catch(()=>{}); results.push({n,name,failed:String(error).slice(0,300)}); console.log(n,name,'FAILED\n',String(error).slice(0,500)); }
}
if(out) writeFileSync(out,JSON.stringify(results,null,1)); await browser.close(); await people.jonah?.browser.close();
