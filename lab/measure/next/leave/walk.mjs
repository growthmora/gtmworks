// The twenty-fifth ten: somebody goes on leave and somebody takes over.  node setup.mjs && node walk.mjs [out.json] [241,242]
// Run in the order 241 244 242 243 245 246 247 248 249 250 (the access Maya gives comes before the cards can be given).
import { writeFileSync } from 'node:fs';
import { signIn, Walk, origin, door, answer, sql, company, cid, maya, layla, jonah, scout, CARDS, TASKS, PRIVATE, pause, main, box, B } from './lib.mjs';
const [out,only]=[process.argv[2],process.argv[3]?.split(',').map(Number)];
const shots=process.env.SHOTS; const shot=(page,name)=>shots?page.screenshot({path:`${shots}/${name}.png`}):null;
const people={}; const as=async email=>(people[email]??=await signIn(`${email}@example.com`)).page;
const home=async page=>{ await page.goto(`${company}/chats`); await box(page).waitFor({timeout:30000}); await pause(page,2500); };
const palette=page=>page.locator('.pal [role=option]');
// Ctrl+K, some letters of the name, Enter: the shortest way to any page.
const jump=async(walk,page,words,name,ready)=>{ await walk.key('Ctrl+K','Control+k',page.locator('.pal input, [role=combobox]').first()); walk.typed+=words.length; walk.steps.push(`types “${words}”`); await page.keyboard.type(words); await palette(page).filter({hasText:name}).first().waitFor(); await walk.key(`Enter: ${name}`,'Enter',ready); };
const choose=async(walk,page,select,label,ready)=>{ walk.presses+=2; await walk.timed(`chooses ${label}`,async()=>{ await select.selectOption({label}); },ready); };
const cardFront=(page,name)=>B(page).getByRole('listitem',{name:new RegExp(name)}).first();
const pop=page=>B(page).locator('.popover');
const give=async(walk,page,name,from,to)=>{
 const front=cardFront(page,name); await front.hover(); await walk.key(`M on “${name}”`,'m',pop(page).getByRole('button',{name:new RegExp(to)}));
 await walk.press(to,pop(page).getByRole('button',{name:new RegExp(to)}),pop(page).getByRole('button',{name:new RegExp(to),pressed:true}));
 await walk.press(`${from}, off`,pop(page).getByRole('button',{name:new RegExp(from)}),pop(page).getByRole('button',{name:new RegExp(from),pressed:false}));
 await walk.key('Esc: the list','Escape',()=>pop(page).waitFor({state:'hidden'})); await walk.key('Esc: the card','Escape',()=>B(page).getByText('Open full').waitFor({state:'hidden'})); };
const tasks={
 241:['Maya sees everything on Layla’s plate',async()=>{ const page=await as('maya.chen'); await home(page); return page; },async(walk,page,note)=>{
  const f=B(page);
  await walk.press('Plan board',page.locator('a').filter({hasText:'Plan board'}).first(),f.getByRole('link',{name:'Your cards',exact:true}).first());
  await walk.press('Your cards',f.getByRole('link',{name:'Your cards',exact:true}),f.getByRole('link',{name:'Search',exact:true}).first());
  await walk.press('Search',f.getByRole('link',{name:'Search',exact:true}),f.locator('#search-page input').first());
  await walk.press('the box',f.locator('#search-page input'),f.locator('#search-page input').first()); await walk.type(f.locator('#search-page input'),'@layla is:incomplete');
  await walk.key('Enter','Enter',f.getByText(/Cards found/).first()); note.found=await f.getByText(/Cards found/).first().innerText(); note.hl=await f.locator('.search-card').filter({hasText:'Hl '}).count(); await shot(page,'241-cards');
  walk.carry(`the Plan board’s search has no way in from gtmworks but Your cards > Search, and her ${note.found.match(/\d+/)[0]} open cards come back with everything else; Ctrl+K finds nothing for “@layla”`);
  await jump(walk,page,'activity','Activity log',page.getByLabel('Who'));
  await choose(walk,page,page.getByLabel('Who'),'Layla Haddad',()=>page.waitForURL(/person|who|actor|member/,{timeout:3000}).catch(()=>pause(page,800)));
  await choose(walk,page,page.getByLabel('Kind'),'Tasks',main(page).getByText(TASKS.question).first()); await shot(page,'241-log');
  for(const title of Object.values(TASKS)) { await walk.press(title,main(page).getByRole('link',{name:title}).first(),page.locator('dialog.cw').getByText(title).first()); await walk.press('Back',page.getByRole('button',{name:'Back',exact:true}).first(),main(page).getByRole('link',{name:title}).first()); }
  walk.carry('which of her Tasks still wait: the log says how each was made, not where it stands, so each is opened');
  await jump(walk,page,'routines','Routines',main(page).getByText('Hl Friday summary for Layla').first()); await shot(page,'241-routines');
  walk.carry('which Routine is for Layla: no Routine says who asked for it or who it is for; she reads them all');
  await jump(walk,page,'all conv','All conversations',main(page).getByRole('button',{name:'Select several'}));
  await walk.press('Filter',main(page).getByRole('button',{name:/^Filter/}),page.getByRole('checkbox',{name:/Layla Haddad/}).or(page.getByRole('menuitemcheckbox',{name:/Layla Haddad/})).first());
  await walk.press('Layla Haddad',page.getByRole('checkbox',{name:/Layla Haddad/}).or(page.getByRole('menuitemcheckbox',{name:/Layla Haddad/})),main(page).getByText('Hl draft the tasting invite').first()); await shot(page,'241-chats');
  walk.carry('what waits on Layla herself (a question put to her in a comment): her Inbox is hers alone');
 },async page=>{ await page.getByRole('button',{name:'Clear filters'}).first().click().catch(()=>{}); await page.keyboard.press('Escape'); }],
 244:['Maya sees that Jonah can reach every board and Agent, and gives what is missing',async()=>{ const page=await as('maya.chen'); await home(page); return page; },async(walk,page,note)=>{
  await walk.press('Settings',page.getByRole('link',{name:'Settings',exact:true}),page.getByRole('link',{name:'Members',exact:true}));
  const row=page.getByRole('button',{name:/Jonah Reed/}).first(); await walk.press('Members',page.getByRole('link',{name:'Members',exact:true}),row);
  note.before=(await row.innerText()).replace(/\n/g,' '); await shot(page,'244-members');
  const scoutSwitch=page.getByRole('switch',{name:'Jonah Reed · Partnerships Scout'});
  await walk.press('Jonah Reed',row,scoutSwitch); await shot(page,'244-jonah');
  await walk.press('Partnerships Scout on',scoutSwitch,()=>page.getByRole('switch',{name:'Jonah Reed · Partnerships Scout',checked:true}).waitFor());
  walk.carry('which Agent her work needs: read off her chat and Tasks; which board: “Boards (12)” against her “Boards (13)”, and no screen names the one');
  await jump(walk,page,'Hl Partner','Hl Partner offers',B(page).getByRole('button',{name:'Share',exact:true}));
  await walk.press('Share',B(page).getByRole('button',{name:'Share',exact:true}),B(page).getByRole('dialog').getByRole('textbox').first());
  await walk.type(B(page).getByRole('dialog').getByRole('textbox'),'jon'); const pick=B(page).getByRole('option',{name:/Jonah Reed/}).or(B(page).getByRole('dialog').getByRole('button',{name:/^(JR )?Jonah Reed$/})).first(); await pick.waitFor();
  await walk.press('Jonah Reed',pick,B(page).getByRole('dialog').getByRole('button',{name:'Share',exact:true}).first());
  await walk.press('Share',B(page).getByRole('dialog').getByRole('button',{name:'Share',exact:true}),B(page).getByRole('dialog').getByText('Board members (3)').first()); await shot(page,'244-shared');
  await walk.key('Closed','Escape',()=>B(page).getByRole('dialog').waitFor({state:'hidden'}));
 }],
 242:['Maya gives Layla’s six cards to Jonah',async()=>{ const page=await as('maya.chen'); await home(page); return page; },async(walk,page,note)=>{
  for(const board of ['Content calendar',PRIVATE]) { const mine=CARDS.filter(card=>card[0]===board);
   await jump(walk,page,board===PRIVATE?'Hl Partner':'Content cal',board,cardFront(page,mine[0][1]));
   for(const [,name] of mine) await give(walk,page,name,'Layla Haddad','Jonah Reed'); await shot(page,`242-${board.split(' ')[0]}`); }
  walk.carry('the same five presses for each card: cards can be chosen together (Shift), but the bar over them has no Members');
 }],
 243:['Maya gives the two reviews and the Agent’s question to Jonah',async()=>{ const page=await as('maya.chen'); await page.goto(company); await box(page).waitFor(); await pause(page,2500); return page; },async(walk,page,note)=>{
  walk.carry('there is no such act: a Task is given to an Agent only, and a review or a question waits on every Member who may write (ADR 0050), Layla included; she can only tell him');
  await walk.press('the box',box(page),box(page)); await page.keyboard.type('@Jon',{delay:30}); walk.typed+=4; await page.getByRole('option',{name:/Jonah Reed/}).first().waitFor(); await walk.key('Jonah','Enter');
  const words=`these wait and are yours: ${Object.values(TASKS).join('; ')}.`; const rest=words.length; walk.again+=Object.values(TASKS).join('').length; walk.typed+=rest-Object.values(TASKS).join('').length; walk.steps.push(`types “${words}”`); await page.keyboard.type(words);
  await walk.key('Send','Enter',main(page).getByText('these wait and are yours').last()); walk.carry('the three titles, typed again from the Inbox'); await shot(page,'243-sent');
 }],
 245:['Layla hands over the half-done text of her private chat',async()=>{ const page=await as('layla.haddad'); await home(page); return page; },async(walk,page,note)=>{
  await walk.press('her chat',page.getByRole('link',{name:/^Hl draft the tasting/}),main(page).getByText('still to do').first());
  const copy=main(page).getByRole('button',{name:/^Copy/}).last(); await walk.press('Copy the reply',copy);
  await walk.press('Partnerships Scout’s Team chat',page.getByRole('link',{name:/^Partnerships Scout/}).first(),()=>page.waitForURL(/\/team\//).then(()=>main(page).getByText('Everyone who works with').first().waitFor()).then(()=>box(page).waitFor()));
  await walk.press('the box',box(page),box(page)); await page.keyboard.type('@Jon',{delay:30}); walk.typed+=4; await page.getByRole('option',{name:/Jonah Reed/}).first().waitFor(); await walk.key('Jonah','Enter');
  const words='Hl please finish this invite, the booking line is left: '; walk.typed+=words.length; await page.keyboard.type(words);
  await walk.key('Paste','Control+V'); await walk.key('Send','Enter',main(page).getByText('Hl please finish this invite').last());
  walk.carry('the text on the clipboard: only the one reply goes, not the chat; Jonah (a Manager) cannot open her chat, and a Team chat’s box links no conversation'); await shot(page,'245-sent');
 }],
};
const results=[]; const order=[241,244,242,243,245,246,247,248,249,250];
export async function run(tasks,order) {
 for(const n of order) { if(!tasks[n]||only&&!only.includes(n)) continue; const [name,before,act,after]=tasks[n]; const note={}; let page,walk;
  try { page=await before(note); walk=new Walk(page,name); await act(walk,page,note); const one={n,...walk.end(),note}; results.push(one); console.log(n,name,`${one.presses} presses, ${one.pages} pages, ${one.waited} s, typed ${one.typed}, again ${one.again}; ${one.carried.join('; ')||'nothing wrong'}`); console.log(JSON.stringify(note)); if(process.env.STEPS) console.log(one.steps.map(s=>`   ${s}`).join('\n')); }
  catch(error) { console.log(n,name,'FAILED',String(error.message).split('\n').slice(0,6).join(' ').slice(0,600),page?.url()); if(page) await page.screenshot({path:`shots/failed-${n}.png`}).catch(()=>{}); if(process.env.STEPS&&walk) console.log(walk.steps.map(s=>`   ${s}`).join('\n')); results.push({n,name,failed:String(error).slice(0,300)}); }
  if(after&&page) await after(page); if(out) writeFileSync(out,JSON.stringify(results,null,1)); }
}
await import('./more.mjs').then(more=>run({...tasks,...more.more({as,home,jump,choose,shot,cardFront,pop,give,people})},order)).catch(async error=>{ console.log('no more.mjs',error.message.slice(0,200)); await run(tasks,order); });
for(const one of Object.values(people)) await one.browser.close();
