// The twenty-third ten: a new client begins. 1440x900, English, maya.chen@example.com in copperleaf-coffee.
// After up.sh, team.sh and year.mjs, in this order, as each task finds what the one before left:
//   node lab/measure/client/reset.mjs && node lab/measure/twentythird.mjs a.json 221,2211,222,223,224,225 && node lab/measure/twentythird.mjs b.json 226,227,228,229,230
//   node lab/measure/client/reset.mjs
// Everything it makes begins "Hb"; reset.mjs takes it away again. STEPS=1 prints each press. CLIENT_OUT=<folder> keeps the pictures.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { signIn, Walk, origin, door, answer } from './walk.mjs';
const here=dirname(fileURLToPath(import.meta.url)), S=process.env.CLIENT_OUT??join(tmpdir(),'gtmworks-client');
for(const folder of ['out','shots']) mkdirSync(join(S,folder),{recursive:true});
const [out,only]=[process.argv[2],process.argv[3]?.split(',').map(Number)];
const co=`${origin}/c/copperleaf-coffee`, CW='ag-c0a1eaf0000040008000000000000001', WORK=`/opt/data/work/${CW}`;
const file=name=>readFileSync(`${here}/client/files/${name}`,'utf8');
const {page,browser}=await signIn();
const pause=ms=>page.waitForTimeout(ms);
const main=()=>page.locator('.app-content').last();
const box=()=>page.locator('.app-content').first().getByRole('textbox',{name:'Message',exact:true}).first();
const shot=n=>page.screenshot({path:`${S}/shots/m-${n}.png`});
const made=()=>existsSync(`${S}/out/made.json`)?JSON.parse(readFileSync(`${S}/out/made.json`,'utf8')):[];
const noteChat=()=>{ const id=new URL(page.url()).pathname.match(/conversations\/([0-9a-f-]{36})/)?.[1]; if(id&&!made().includes(id)) writeFileSync(`${S}/out/made.json`,JSON.stringify([...made(),id])); };
const goHome=async()=>{ await page.goto(`${co}/chats`); await box().waitFor(); await pause(2000); };
const clip=text=>page.evaluate(t=>navigator.clipboard.writeText(t),text);
const link=(name,exact=true)=>page.getByRole('link',{name,exact}).first();
const rail=name=>page.getByRole('link',{name}).first();
const tile=agent=>page.locator(`a.agent-tile[aria-label^="Team chat with ${agent}"]`).first();
const pen=agent=>page.locator(`a.agent-cell__pen[aria-label="New private conversation with ${agent}"]`).first();
const projectRow=()=>page.getByRole('button',{name:/^Hb Harbor Lane, \d/}).first();
const projectChat=()=>page.locator('.prj-conv a').first();
const openProjectChat=async(walk,ready)=>{ if(walk) { if(!await projectChat().isVisible()) await walk.press('The project',projectRow(),projectChat()); await walk.press('Its last chat',projectChat(),ready); } else { if(!await projectChat().isVisible()) await projectRow().click(); await projectChat().click(); await ready.waitFor(); } };
const send=async(walk,words,ready,opts)=>{ await walk.press('The message box',box(),box()); await walk.type(box(),words,opts); await walk.key('Send','Enter',ready); await pause(800); noteChat(); };
const own='Harbor Lane Beans is our roastery client: we write for its mail-order shop.';
const price=words=>page.getByText(words).last();

const tasks={
 221:['Tell every Agent what the new client is and how it sounds',goHome,async(walk,note)=>{
  await walk.press('Settings',rail('Settings'),link('Company knowledge')); await walk.press('Company knowledge',link('Company knowledge'),page.locator('#know-edit-btn'));
  await walk.press('Edit (Brand voice)',page.locator('#know-edit-btn'),page.locator('#know-edit')); await walk.type(page.locator('#know-edit'),`${own}\n`);
  await page.locator('#know-edit').press('End'); await clip(file('harbor-lane-voice.txt')); await walk.key('Paste the voice page','Control+V'); walk.carry('the voice page, copied from the file on the computer');
  await walk.press('Save',page.locator('#know-save'),()=>page.locator('#know-edit').waitFor({state:'hidden'})); await pause(1200); note.said=(await page.locator('[role=status], .toast').allInnerTexts()).join(' / '); await shot('221-saved'); }],
 2211:['...and make it a Business line too, as a new line of work',async()=>{ await page.goto(`${co}/settings?section=knowledge`); await link('Business lines').waitFor(); await pause(1500); },async(walk,note)=>{
  await walk.press('Business lines',link('Business lines'),page.locator('#bl-name')); await walk.press('Name',page.locator('#bl-name'),page.locator('#bl-name')); await walk.type(page.locator('#bl-name'),'Hb Harbor Lane Beans',{again:true});
  await walk.press('Description',page.locator('#bl-description'),page.locator('#bl-description')); await walk.type(page.locator('#bl-description'),'A roastery’s mail-order shop: beans by post and subscriptions.');
  walk.presses--; await walk.press('Add',page.locator('#bl-add'),page.getByText('Hb Harbor Lane Beans').first()); walk.presses++; await pause(1200);
  note.max=await page.locator('#bl-description').getAttribute('maxlength'); await shot('221-line'); }],
 222:['Give one Agent the price list and the brief to keep, and ask it something only they answer',goHome,async(walk,note)=>{
  await walk.press('Agents',rail(/^Agents/),main().getByRole('link',{name:/^Copywriter/})); await walk.press('Copywriter',main().getByRole('link',{name:/^Copywriter/}),page.locator('#agt-files'));
  await walk.press('Files',page.locator('#agt-files'),main().getByRole('button',{name:'Add',exact:true}));
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),walk.press('Add',main().getByRole('button',{name:'Add',exact:true}))]);
  walk.presses+=2; walk.steps.push('picks the two files, Open'); await walk.timed('the two files listed',()=>chooser.setFiles([`${here}/client/files/harbor-lane-brief.txt`,`${here}/client/files/harbor-lane-prices.csv`]),page.getByText('harbor-lane-prices.csv').first());
  await pause(1000); note.listed=(await main().innerText()).replace(/\n+/g,' | ').slice(-500); await shot('222-files');
  await walk.press('Talk',page.getByText('Talk',{exact:true}),box()); await pause(1200);
  await send(walk,'What goes in a first subscription box, and what does Low Tide 1 kg cost?',page.getByText('Reply to:').last());
  walk.carry('whether it read the two files: nothing on the chat or the Files tab says so'); await shot('222-asked'); }],
 223:['Start a project of an Agent for the client, write its idea, and start a chat in it',async()=>{ await goHome();
   await door(`fake.settings.files.set(${JSON.stringify(`${WORK}/Hb Harbor Lane`)},[{name:'launch-plan.md',size:54,mtime:Date.now()/1000}]); return 1`); },async(walk,note)=>{
  await door(`const kept=fake.settings.files.get(${JSON.stringify(`${WORK}/Hb Harbor Lane`)}); fake.settings.files.delete(${JSON.stringify(`${WORK}/Hb Harbor Lane`)}); return 1`);
  await walk.press('Agents',rail(/^Agents/),main().getByRole('link',{name:/^Copywriter/})); await walk.press('Copywriter',main().getByRole('link',{name:/^Copywriter/}),page.locator('#agt-files'));
  const folderButton=main().getByRole('button',{name:'New folder'}); await walk.press('Files',page.locator('#agt-files'),folderButton);
  await walk.press('New folder',folderButton,main().locator('.lib-confirm input')); await walk.type(main().locator('.lib-confirm input'),'Hb Harbor Lane',{again:true});
  await walk.press('Create the folder',main().locator('.lib-confirm button[type=submit]'),main().getByText('Hb Harbor Lane').first()); await pause(800);
  const plus=page.getByRole('button',{name:'Open a folder as a project'}); await walk.press('Chats',rail(/^Chats/),plus);
  const dlg=page.locator('dialog[open]').first(); await walk.press('+ on Projects',plus,dlg.getByRole('radio',{name:'Copywriter'}));
  await walk.press('Copywriter',dlg.getByRole('radio',{name:'Copywriter',exact:true}),dlg.getByRole('radio',{name:'Hb Harbor Lane',exact:true}));
  await walk.press('The folder',dlg.getByRole('radio',{name:'Hb Harbor Lane',exact:true}),dlg.getByRole('button',{name:'Open as a project'}));
  const write=page.getByRole('button',{name:'Write the idea'}).or(page.getByRole('link',{name:'Write the idea'}));
  await walk.press('Open as a project',dlg.getByRole('button',{name:'Open as a project'}),write); await pause(800);
  const idea=page.locator('dialog.idea'); await walk.press('Write the idea',write,idea.getByRole('button',{name:'Write it yourself'}));
  note.ideaSays=(await idea.innerText()).replace(/\n+/g,' | '); await shot('223-idea-empty');
  await walk.press('Write it yourself',idea.getByRole('button',{name:'Write it yourself'}),page.locator('#idea-text'));
  const said='A roastery client’s mail-order shop, warm and plain. ', fresh='This spring: the Low Tide launch on 1 March and more subscriptions.';
  await walk.timed('the idea saved',()=>page.locator('#idea-text').fill(said+fresh),idea.getByText('Saved',{exact:true})); walk.again+=said.length; walk.typed+=fresh.length; walk.carry('what the client is and how it sounds, written again as the idea');
  await walk.press('Close the idea',idea.getByRole('button',{name:'Close'}),()=>idea.waitFor({state:'hidden'})); await pause(600);
  await door(`fake.settings.files.set(${JSON.stringify(`${WORK}/Hb Harbor Lane`)},[...(fake.settings.files.get(${JSON.stringify(`${WORK}/Hb Harbor Lane`)})??[]).filter(f=>f.name!=='launch-plan.md'),{name:'launch-plan.md',size:54,mtime:Date.now()/1000}]); fake.settings.fileBytes.set(${JSON.stringify(`${WORK}/Hb Harbor Lane/launch-plan.md`)},{body:'# Launch plan\\nLow Tide opens 1 March.\\n'}); return 1`);
  await answer('Hb: draft the launch plan',`I wrote the plan and saved it in this project.\nMEDIA:/work/${CW}/Hb Harbor Lane/launch-plan.md`);
  await send(walk,'Hb: draft the launch plan for the shop',page.getByText('I wrote the plan and saved it').last());
  note.idea=await door(`return [...fake.settings.fileBytes].filter(([k])=>k.endsWith('Hb Harbor Lane/IDEA.md')).map(([k,v])=>String(v.body))`); await shot('223-chat'); }],
 224:['Next day: back to the project, go on with its last chat, find the file the Agent put there',goHome,async(walk,note)=>{
  await openProjectChat(walk,page.getByText('I wrote the plan and saved it').last());
  const eye=page.getByRole('button',{name:/(Preview|Open|View).*launch-plan/}).last(); note.fileButtons=await page.getByRole('button',{name:/launch-plan/}).evaluateAll(es=>es.map(e=>e.getAttribute('aria-label')||e.innerText));
  await walk.press('Look at the file',eye,page.getByText('Low Tide opens 1 March.').first()); await shot('224-file');
  await walk.key('Close it','Escape'); await pause(600); note.stillOpen=await page.getByText('Low Tide opens 1 March.').count();
  await send(walk,'Hb: now the dates for it',page.getByText('Reply to: Hb: now the dates').last()); }],
 225:['Teach the Agent a way of working from a good answer, and have a second Agent use it',async()=>{ await goHome(); await openProjectChat(null,page.getByText('I wrote the plan and saved it').last());
   await answer('Hb: write the Low Tide launch mail','Subject: Low Tide is in.\n\nOne line on the coffee, one on the day it ships, one button. No exclamation marks.\n\nRosa signs it.');
   await box().fill('Hb: write the Low Tide launch mail'); await page.keyboard.press('Enter'); await page.getByText('Rosa signs it.').last().waitFor(); await pause(2000); },async(walk,note)=>{
  const reply=page.getByText('Rosa signs it.').last(); await reply.hover(); await clip('');
  await walk.press('Copy the answer',page.getByRole('button',{name:'Copy',exact:true}).last()); await pause(700); note.clip=await page.evaluate(()=>navigator.clipboard.readText());
  if(!note.clip.includes('Rosa signs it.')) throw new Error('copy missed: '+note.clip.slice(0,80));
  const more=page.getByRole('button',{name:/^More for Copywriter/}).last();
  const hand=page.getByRole('menuitem',{name:/Hand to an Agent/}); await walk.press('More on the answer',more,hand);
  const teach=page.locator('dialog[open]').getByRole('button',{name:/Teach it to the Agent/}); await walk.press('Hand to an Agent',hand,teach);
  note.window=(await page.locator('dialog[open]').innerText()).replace(/\n+/g,' | ').slice(0,500);
  await walk.press('Teach it to the Agent',teach,()=>page.locator('dialog[open]').waitFor({state:'hidden'})); await pause(2500); await shot('225-taught');
  await page.locator('a.agent-tile[aria-label^="Team chat with Lead"]').first().hover();
  await walk.press('New private chat with Lead (its pen in the list)',pen('Lead'),page.getByText('A private chat with Lead').first()); await pause(1500);
  await walk.press('The message box',box(),box()); await walk.type(box(),'/learn '); await box().press('End'); await walk.key('Paste the answer','Control+V'); walk.again+=note.clip.length; walk.carry('the answer, to the second Agent, which gets its own copy of the Skill');
  await walk.key('Send','Enter',()=>pause(2500)); note.afterSend=await box().inputValue();
  await send(walk,'Hb: write the Night Shift launch mail',page.getByText(/Night Shift launch mail/).last()); await shot('225-second');
  note.skills=await door(`return [...fake.settings.skills].map(([p,m])=>[p.slice(0,8),[...m.keys()]]).filter(([p])=>p.startsWith('ag-'))`); }],
 226:['Correct a price everywhere an Agent may read it',async()=>{ await page.goto(`${co}/settings?section=knowledge`); await page.locator('#know-tab-products').click(); await page.getByRole('heading',{name:'Products and prices'}).waitFor(); await pause(600); await page.locator('#know-edit-btn').click(); await page.locator('#know-edit').fill('Harbor Lane Beans, Low Tide 1 kg: €34.'); await page.locator('#know-save').click(); await page.locator('#know-edit').waitFor({state:'hidden'}); await goHome(); },async(walk,note)=>{
  const field=page.getByRole('combobox',{name:'Search'}); await page.keyboard.press('Control+K'); await field.waitFor(); await page.keyboard.type('34.00'); await pause(1500); note.search=((await page.locator('body').innerText()).match(/Nothing matches[^\n]*/)??['(results)'])[0]; await shot('226-search'); await page.keyboard.press('Escape'); await pause(600);
  await walk.press('Settings',rail('Settings'),link('Company knowledge')); await walk.press('Company knowledge',link('Company knowledge'),page.locator('#know-tab-products'));
  await walk.press('Products and prices',page.locator('#know-tab-products'),page.getByText('Harbor Lane Beans, Low Tide 1 kg').first()); await pause(600); await walk.press('Edit',page.locator('#know-edit-btn'),page.locator('#know-edit'));
  await page.locator('#know-edit').fill('Harbor Lane Beans, Low Tide 1 kg: €35.'); walk.typed+=2; walk.presses+=1; walk.steps.push('selects the old figure, types 35');
  await walk.press('Save',page.locator('#know-save'),()=>page.locator('#know-edit').waitFor({state:'hidden'})); await pause(800);
  await walk.press('Chats',rail(/^Chats/),tile('Copywriter')); await walk.press('New private chat with Copywriter (its pen)',pen('Copywriter'),page.getByText('A private chat with Copywriter').first()); await pause(1500);
  await send(walk,'Hb: Low Tide 1 kg is now €35, change it in your price lists.',page.getByText(/Reply to:.*Low Tide 1 kg is now/).last(),{});
  walk.again+=2; walk.carry('which places hold the price: Search finds none of them'); walk.carry('that the file was changed: opened again to see'); await shot('226-asked'); }],
 227:['See what the Agents know about the client now',goHome,async(walk,note)=>{
  await walk.press('Settings',rail('Settings'),link('Company knowledge')); await walk.press('Company knowledge (voice)',link('Company knowledge'),page.locator('#know-tab-products'));
  await walk.press('Products and prices',page.locator('#know-tab-products'),page.getByText('Harbor Lane Beans, Low Tide 1 kg').first());
  await walk.press('Business lines',link('Business lines'),page.getByText('Hb Harbor Lane Beans').first()); note.lines=(await main().innerText()).replace(/\n+/g,' | ').slice(-400); await shot('227-lines');
  await walk.press('Agents',rail(/^Agents/),main().getByRole('link',{name:/^Copywriter/})); await walk.press('Copywriter',main().getByRole('link',{name:/^Copywriter/}),page.locator('#agt-files'));
  const row=main().locator('button.lib-file__main').filter({hasText:'harbor-lane-brief.txt'}); await walk.press('Files',page.locator('#agt-files'),row); await walk.press('The brief',row,page.locator('dialog[open]').getByText(/Rosa/).first()); await walk.key('Close it','Escape',()=>page.locator('dialog[open]').waitFor({state:'hidden'}));
  await walk.press('Memory',page.locator('#agt-memory'),page.getByText(/What Copywriter remembers/).first()); await walk.press('Its Settings',page.getByRole('tab',{name:'Settings',exact:true}),page.getByText(/Standing instructions for Copywriter/).first()); note.soul=await main().locator('textarea').first().inputValue(); await shot('227-instructions');
  const moreProject=page.getByRole('button',{name:'More: Hb Harbor Lane'}); await walk.press('Chats',rail(/^Chats/),projectRow()); await projectRow().hover(); await walk.press('More on the project',moreProject,page.getByRole('menuitem',{name:'The idea'}));
  await walk.press('The idea',page.getByRole('menuitem',{name:'The idea'}),page.locator('#idea-text')); note.idea=await page.locator('#idea-text').inputValue(); await walk.press('Close',page.locator('dialog.idea').getByRole('button',{name:'Close'}),()=>page.locator('dialog.idea').waitFor({state:'hidden'}));
  walk.carry('the answer, put together from six places; what a Business line’s own Skill holds is shown in none'); }],
 228:['Set up the client’s first weekly Routine from a chat, in the project',goHome,async(walk,note)=>{
  await openProjectChat(walk,page.getByText('I wrote the plan and saved it').last());
  await answer('Hb: every Monday','Done. I set up a weekly Routine, Mondays at 9:00.');
  await send(walk,'Hb: every Monday at 9, draft the shop mail from the price list and brief.',page.getByText('Done. I set up a weekly Routine').last());
  await shot('228-asked'); }],
 229:['Make the client’s Plan board from an older one, with two teammates and one Agent on it',goHome,async(walk,note)=>{
  const f=page.frameLocator('iframe').first(); const old=f.getByText('Autumn Campaign',{exact:true}).last();
  await walk.press('Plan board',link('Plan board'),old); const menu=f.getByRole('button',{name:/Board menu|Show menu|Menu/}).first(); await walk.press('Autumn Campaign',old,menu);
  const copy=f.getByText('Copy board',{exact:true}).last(); await walk.press('Board menu',menu,copy); await walk.press('Copy board',copy,f.getByLabel('Board name'));
  await walk.type(f.getByLabel('Board name'),'Hb Harbor Lane Beans',{again:true}); await walk.press('Keep cards off',f.getByLabel('Keep cards'));
  const share=f.getByRole('button',{name:'Share',exact:true}); await walk.press('Create board',f.getByRole('button',{name:'Create board',exact:true}).last(),()=>f.getByText('Hb Harbor Lane Beans').first().waitFor()); await pause(2000);
  const input=f.getByPlaceholder('Name or email address'); await walk.press('Share',share,input); let people=1;
  for(const [typed,who,found] of [['Jon','Jonah Reed',()=>f.getByText('Jonah Reed').first()],['Lay','Layla Haddad',()=>f.getByText('Layla Haddad').first()],['Copy','Copywriter',()=>f.getByText('Copywriter',{exact:true}).last()]]) {
   await walk.press('The name box',input,input); await walk.timed('the suggestion',async()=>{ await page.keyboard.type(typed); },()=>found().waitFor()); walk.typed+=typed.length;
   await walk.press(who,found(),input); people++; await walk.press('Share',share.last(),f.getByText(`Board members (${people})`)); }
  await walk.press('Close',f.getByRole('button',{name:'Close'}).first()); note.board=page.url(); await shot('229-board'); }],
 230:['Connect a tool by its address and let one Agent use it',goHome,async(walk,note)=>{
  await walk.press('Copywriter in the list',tile('Copywriter'),page.getByText('Team chat with Copywriter').first()); await pause(1200);
  const plus=page.getByRole('button',{name:/^More: attach/}).first(); const apps=page.getByRole('menuitem').filter({hasText:'Connect apps'}); await walk.press('+ in the box',plus,apps);
  const d=page.locator('dialog[open]').first(); const add=d.getByRole('button',{name:'Add your own tool'}); await walk.press('Connect apps',apps,add); await walk.press('Add your own tool',add,page.locator('#own-name'));
  await walk.press('Name',page.locator('#own-name')); await walk.type(page.locator('#own-name'),'hb-shop'); walk.presses+=2; walk.steps.push('opens "How it connects", picks Token'); await page.locator('#own-kind').selectOption({label:'Token'});
  await walk.press('Address',page.locator('#own-url')); await walk.type(page.locator('#own-url'),'https://mcp.harborlane.invalid/mcp');
  await walk.press('Token',page.locator('#own-token')); await clip('test-token-not-real-123'); await walk.key('Paste the token','Control+V'); walk.carry('the token, on the clipboard');
  await walk.press('Test',d.getByRole('button',{name:'Test',exact:true}),page.getByText(/Tools it lists/).first()); await pause(800); note.tokenAfterTest=await page.locator('#own-token').inputValue(); await shot('230-tested');
  await walk.press('Add',d.getByRole('button',{name:'Add',exact:true}),page.getByText('Paste the token this server needs.').or(page.getByText('Connected',{exact:true})).first()); await pause(1200);
  if(await page.getByText('Paste the token this server needs.').count()) { await shot('230-refused'); note.refused=true;
   await walk.press('Token again',page.locator('#own-token')); await walk.key('Paste the token again','Control+V'); walk.again+='test-token-not-real-123'.length; walk.carry('the token a second time: Test emptied its box');
   await walk.press('Add again',d.getByRole('button',{name:'Add',exact:true}),page.getByText('Connected',{exact:true}).first()); }
  await pause(1500); note.end=(await d.innerText().catch(()=>'')).replace(/\n+/g,' | ').slice(0,300); await shot('230-added'); }],
};
const results=[];
for(const [n,[name,before,run]] of Object.entries(tasks).sort(([a],[b])=>Number(String(a).slice(0,3))-Number(String(b).slice(0,3)))) {
 if(only&&!only.includes(Number(n))) continue; const note={};
 try { await before(); const walk=new Walk(page,name); await run(walk,note); const one={n:Number(n),...walk.end()}; results.push({...one,note}); console.log(n,name,`${one.presses} presses, ${one.pages} pages, ${one.waited} s, typed ${one.typed}, again ${one.again}; ${one.carried.join('; ')||'nothing'}`); if(process.env.STEPS) console.log(one.steps.map(s=>`   ${s}`).join('\n'),`\n   ${JSON.stringify(note)}`); }
 catch(error) { console.log(n,name,'FAILED',String(error.message).slice(0,500),page.url(),JSON.stringify(note)); await shot(`failed-${n}`).catch(()=>{}); }
 await page.keyboard.press('Escape'); await pause(800);
 if(out) writeFileSync(out,JSON.stringify(results,null,1));
}
await browser.close();
