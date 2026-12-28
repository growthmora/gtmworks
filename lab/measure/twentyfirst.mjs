// The twenty-first ten: a text worked on with an Agent until it is final, at 1440x900 in a Company with a year of work:
//   node lab/measure/twentyfirst.mjs [out.json] [201,202]
// A launch email goes back and forth: two words changed by hand, two versions merged, compared, an old one taken up again,
// a teammate's correction, Arabic beside English, a caption's length, the final text put where the team finds it, a rule kept.
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const here=fileURLToPath(new URL('./walk.mjs',import.meta.url));
const { signIn, Walk, origin, door, answer }=await import(existsSync(here)?here:'../report/lab/measure/walk.mjs');
const company=`${origin}/c/copperleaf-coffee`, shots=process.env.SHOTS??'/tmp', run=Date.now()%100000;

const subject=['Subject: Toffee & Fig is back for autumn!','Subject: Your autumn cup is here: Toffee & Fig','Subject: Your autumn cup is here: Toffee & Fig'];
const opening=['The mornings have turned, and so has our roaster. From Monday 5 October, Toffee & Fig is back on every Copperleaf counter, and it is warmer than you remember it!',
 'You know that first morning when you reach for a jumper? We roasted for that morning. Toffee & Fig returns on Monday 5 October, a little rounder and a little deeper than last year.',
 'The first cold morning of the year deserves better than a rushed cup. Toffee & Fig returns on Monday 5 October, and we have spent all summer making it worth the wait.'];
const second=['This year the blend leans on a washed Colombian lot from a family farm we have bought from three seasons running. It gives the toffee its depth, while a natural Ethiopian brings the fig. We roast it in small batches on Tuesdays and Fridays, so the bag you open is never more than a week from the drum!',
 'This year the blend leans on a washed Colombian lot from a family farm we have bought from three seasons running. It gives the toffee its depth, while a natural Ethiopian brings the fig. We roast on Tuesdays and Fridays, so the bag you open is never more than a week from the drum.',
 'Two coffees do the work. A washed Colombian, from a family farm we have bought from three seasons running, gives the toffee. A natural Ethiopian gives the fig. We roast them apart on Tuesdays and Fridays and blend by hand, so your bag is never more than a week from the drum.'];
const third=['If you take milk, it turns into something close to a caramel pudding. If you take it black, wait two minutes: the fruit comes forward as the cup cools, and the finish stays clean.',
 'With milk it drinks like caramel pudding. Black, give it two minutes: the fruit comes forward as the cup cools.',
 'With milk it drinks like caramel pudding. Black, give it two minutes and the fig steps out as the cup cools. Either way the finish is clean.'];
const list=[['A free 100 g sample with any bag of 500 g or more, until Sunday 11 October','The autumn tasting on Saturday 17 October, ten to one, at the roastery','Our brew guide for the French press, which suits this blend best'],
 ...[1,2].map(()=>['A free 100 g sample with any 500 g bag until Sunday 11 October','The autumn tasting on Saturday 17 October, 10:00 to 13:00, at the roastery','The French press brew guide, which suits this blend best'])];
const closing=['Come and say hello. The kettle is on, and the first cup of the new season is on us if you bring a friend!\n\nWarmly,\nThe Copperleaf team',
 'Come by this week. Bring a friend and the first cup of the season is ours to pour.\n\nSee you at the counter,\nThe Copperleaf team',
 'Order your first bag before Sunday, or come by and taste it at the bar. Bring a friend: their first cup is on us.\n\nSee you at the counter,\nThe Copperleaf team'];
const email=(n,parts={})=>[subject[n],'Hi there,',opening[parts.opening??n],second[n],third[n],'Three things to try in the first week:',list[n].map(one=>`- ${one}`).join('\n'),closing[n]].join('\n\n');
const preamble=["Here's a first draft of the launch email.","Here's the second version, warmer at the top and tighter in the middle.","Here's the third version, with a plainer middle and a clear ask at the end."];
const tail=['Want it shorter, or warmer?','Shall I tighten anything else?','Happy to adjust the ask.'];
const version=n=>`${preamble[n]}\n\n${email(n)}\n\n${tail[n]}`;
const arabic=['الموضوع: كوبك الخريفي وصل: توفي آند فيج','أهلاً بيك،','أول صباح برد في السنة يستاهل أكتر من فنجان مستعجل. توفي آند فيج راجعة يوم الاثنين ٥ أكتوبر، وقضينا الصيف كله عشان تستاهل الانتظار.','القهوتين هما اللي بيعملوا الشغل: كولومبي مغسول من مزرعة عيلة بنشتري منها من تلات مواسم ويدّي طعم التوفي، وإثيوبي طبيعي يدّي طعم التين. بنحمّصهم كل واحدة لوحدها يوم التلات والجمعة ونخلطهم بإيدينا.','مع اللبن طعمها قريب من بودنج الكراميل. ومن غير لبن استنى دقيقتين والتين يظهر كل ما الفنجان يبرد.','تلات حاجات تجربها في أول أسبوع:','عينة ١٠٠ جرام هدية مع أي كيس ٥٠٠ جرام لحد الأحد ١١ أكتوبر','تذوق الخريف يوم السبت ١٧ أكتوبر من ١٠ لـ١ في المحمصة','دليل تحضير الفرنش برس، وهو أنسب طريقة للخلطة دي','اطلب أول كيس قبل الأحد، أو عدّي علينا ودوقها على البار. هات صاحبك وأول فنجان ليه علينا.','نشوفك على الكاونتر، فريق كوبرليف'];
const english=[subject[2],'Hi there,',opening[2],second[2],third[2],'Three things to try in the first week:',...list[2],'Order your first bag before Sunday, or come by and taste it at the bar. Bring a friend: their first cup is on us.','See you at the counter, The Copperleaf team'];
const caption='The first cold morning deserves a better cup. Toffee & Fig is back on Monday 5 October: a washed Colombian for the toffee, a natural Ethiopian for the fig, roasted apart and blended by hand. Bring a friend, their first cup is on us. #copperleafcoffee #autumnblend';
const merged=`Here it is as one text.\n\n${email(2,{opening:1})}`;
const asks={202:'Take the opening of your second version and the rest of your third, as one text.',204:'Go back to your first version and go on from it.',205:'Make the third paragraph shorter, and give me the whole email with it in place.',
 206:'Put the third version on a Task for Jonah to check.',206.5:'Read the Task again and take Jonah’s correction.',207:'Give me the email in English and Arabic side by side, line for line.',208:'How long is the caption, and where does it cut at 125?',210:'From now on: no exclamation marks, and call it Toffee & Fig.'};
for(const [when,say] of [['please draft the Toffee launch email',version(0)],['warmer opening, please',version(1)],['one more pass, please',version(2)],['autumn caption, please',`Here is a caption.\n\n${caption}`],
 ['Go on from this text',`Good, I will work on from your wording.\n\n${email(0).replace('warmer than','richer than')}`],[asks[202],merged],[asks[204],`Back to the first one.\n\n${email(0)}`],[asks[205],`Here is the whole email with the third paragraph shorter.\n\n${email(2)}`],
 [asks[206],'I put it on a Task. The link is under this reply.'],[asks[206.5],'I read the Task again: Jonah changed one sentence, and I will go on from his words.'],
 [asks[207],`Here they are line for line.\n\n| English | Arabic |\n| --- | --- |\n${english.map((line,at)=>`| ${line} | ${arabic[at]} |`).join('\n')}`],
 [asks[208],`It is ${caption.length} characters. The first 125 end at: “${caption.slice(0,125)}”.`],[asks[210],'Understood. From now on I write Toffee & Fig and use no exclamation marks.'],['a caption for the tasting',caption.replace('!','.')]]) await answer(when,say);

const main=page=>page.locator('.app-content'), box=page=>main(page).getByRole('textbox',{name:'Message',exact:true}).first(), pause=(page,ms)=>page.waitForTimeout(ms);
const replies=page=>main(page).locator('li[data-author="agent"][data-reply]');
const said=(page,part)=>main(page).locator('li[data-author="person"], .msg[data-author=person], .turn--person').filter({hasText:part}).last();
const answered=(page,part)=>replies(page).filter({hasText:part}).last().locator('[data-copy="one"]');
const cw=page=>page.locator('dialog.cw');
const send=async(page,words,part)=>{ await box(page).fill(words); await page.keyboard.press('Enter'); await answered(page,part).waitFor({state:'attached',timeout:20000}); await pause(page,900); };
/** A new private chat with the Copywriter that holds `many` versions of the email; the message box keeps the focus. */
const drafted=async(page,n,many)=>{ await page.goto(`${company}/chat/c0a1eaf0-0000-4000-8000-000000000001`); await box(page).waitFor(); await pause(page,1500);
 await send(page,`Text ${n}: please draft the Toffee launch email`,'first draft'); if(many>1) await send(page,'warmer opening, please','second version'); if(many>2) await send(page,'one more pass, please','third version'); };
/** What the Engine's kanban_create leaves in the session: the Task, and the link the page draws under that reply. */
const onTask=(n,title,body)=>door(`const all=[...fake.settings.sessions.values()].filter(s=>s.messages.some(m=>m.role==='user'&&String(m.content).includes(${JSON.stringify(`Text ${n}:`)})));
 const session=all.at(-1), board=fake.settings.kanban, id=board.task({title:${JSON.stringify(title)},status:'todo',assignee:session.profile,body:${JSON.stringify(body)}}).id;
 let at=session.messages.length-1; while(session.messages[at].role!=='assistant') at--; const when=session.messages[at].timestamp;
 session.messages.splice(at,0,{role:'assistant',content:'',finish_reason:'tool_calls',timestamp:when-0.4,tool_calls:[{id:'call_'+id,type:'function',function:{name:'kanban_create',arguments:JSON.stringify({title:${JSON.stringify(title)},assignee:session.profile})}}]},
  {role:'tool',tool_name:'kanban_create',tool_call_id:'call_'+id,content:JSON.stringify({ok:true,task_id:id}),timestamp:when-0.2}); return id;`);
const bodyOf=title=>door(`const t=fake.settings.kanban.tasks; return [...(t.values?t.values():t)].find(one=>one.title===${JSON.stringify(title)})?.body??null;`);
/** Where a word of the message box stands, and whether its line is in sight; then the word is taken, as a double-click takes it. */
const take=async(walk,page,word)=>{ const hidden=await box(page).evaluate((area,word)=>{ const at=area.value.indexOf(word), copy=document.createElement('div'), look=getComputedStyle(area);
  for(const one of ['width','font','lineHeight','letterSpacing','padding','boxSizing','whiteSpace','overflowWrap','wordBreak']) copy.style[one]=look[one];
  copy.style.position='absolute'; copy.style.visibility='hidden'; copy.style.whiteSpace='pre-wrap'; copy.textContent=area.value.slice(0,at); const mark=document.createElement('span'); mark.textContent=word; copy.append(mark); document.body.append(copy);
  const top=mark.offsetTop; copy.remove(); const out=top<area.scrollTop||top+20>area.scrollTop+area.clientHeight; if(out) area.scrollTop=Math.max(0,top-60); area.focus(); area.setSelectionRange(at,at+word.length); return out; },word);
 if(hidden) { walk.presses++; walk.steps.push(`scrolls inside the box to “${word}”`); } walk.presses++; walk.steps.push(`double-clicks “${word}”`); };
const shot=(page,name)=>page.screenshot({path:`${shots}/w-${name}.png`});

const tasks={
 'Change two words of the draft by hand, and go on from it':[page=>drafted(page,201,1),async(walk,page)=>{
  await walk.press('Copy under the reply',replies(page).last().locator('[data-copy="one"]')); await walk.press('The message box',box(page)); await walk.key('Paste','Control+V');
  const sizes=await box(page).evaluate(area=>({shown:area.clientHeight,all:area.scrollHeight}));
  await walk.key('New line','Shift+Enter'); await page.keyboard.type('Go on from this text.'); walk.typed+=21;
  await take(walk,page,'warmer'); await page.keyboard.type('richer'); walk.typed+=6; await shot(page,'201-box'); await take(walk,page,'pudding'); await page.keyboard.type('sauce'); walk.typed+=5;
  await walk.key('Send','Enter',said(page,'richer than'));
  walk.carry(`finds the two words through a box ${sizes.shown}px tall over ${sizes.all}px of text, and sends the whole email back, the Agent’s opening and closing lines with it`); }],
 'Take the opening of the second version and the rest of the third':[page=>drafted(page,202,3),async(walk,page)=>{
  walk.typed+=asks[202].length; await box(page).fill(asks[202]); await walk.key('Send','Enter',answered(page,'as one text')); walk.carry('which paragraph came from which is checked by eye'); }],
 'See what changed between the second version and the third':[page=>drafted(page,203,3),async(walk,page)=>{
  const second=replies(page).filter({hasText:'second version'}), now=replies(page).filter({hasText:'third version'});
  const tall=await now.evaluate(one=>Math.round(one.getBoundingClientRect().height)), room=await main(page).locator('.convo__scroll, [data-scroll], .thread').first().evaluate(one=>one.clientHeight).catch(()=>null);
  for(const [what,target] of [['scrolls to the second',second],['scrolls to the third',now]]) { walk.presses++; walk.steps.push(what); await target.evaluate(one=>one.scrollIntoView({block:'start'})); await pause(page,200); }
  walk.carry(`holds one reply of ${tall}px in her head while reading the other${room?` in ${room}px of chat`:''}: nothing marks a change`); }],
 'Set the two versions side by side':[page=>drafted(page,'203b',3),async(walk,page)=>{
  const second=replies(page).filter({hasText:'second version'}); walk.presses++; walk.steps.push('scrolls to the second'); await second.scrollIntoViewIfNeeded(); await second.hover();
  await walk.press('⋯',second.locator('.mact-more button'),page.getByRole('menuitem',{name:'Branch into a new Conversation'}));
  await walk.press('Branch',page.getByRole('menuitem',{name:'Branch into a new Conversation'}),page.locator('dialog.branch-dlg'));
  await walk.key('Confirm','Enter',main(page).getByRole('link',{name:'Open the original'}).or(main(page).getByRole('button',{name:'Open the original'})).first());
  const row=page.locator('.sidebar').getByRole('link',{name:/^Text 203b/}).filter({hasNotText:'branch'}).first();
  await walk.press('Right-click the first chat',row,page.getByRole('menuitem',{name:/Open beside/}),{button:'right'});
  await walk.press('Open beside',page.getByRole('menuitem',{name:/Open beside/}),()=>page.frameLocator('iframe').last().getByText('Happy to adjust the ask.').waitFor()); await pause(page,800); await shot(page,'203-beside');
  walk.carry('reads the two panes against each other; a second chat, the branch, stays in the list'); }],
 'Go back to the first version and go on from it':[page=>drafted(page,204,3),async(walk,page)=>{
  walk.typed+=asks[204].length; await box(page).fill(asks[204]); await walk.key('Send','Enter',answered(page,'Back to the first one')); }],
 'Ask for one paragraph shorter, the whole text with it':[page=>drafted(page,205,3),async(walk,page)=>{
  walk.typed+=asks[205].length; await box(page).fill(asks[205]); await walk.key('Send','Enter',answered(page,'paragraph shorter')); }],
 'Have a teammate correct one sentence, and take it over':[page=>drafted(page,206,3),async(walk,page)=>{
  const title=`Text 206: Toffee & Fig launch email ${run}`;
  walk.typed+=asks[206].length; await box(page).fill(asks[206]); await walk.key('Ask for a Task','Enter',answered(page,'on a Task'));
  await onTask(206,title,email(2)); await page.reload(); await box(page).waitFor(); await main(page).getByText(title).first().waitFor(); await pause(page,1200); await shot(page,'206-link');
  const chat=page.url();
  await walk.press('The Copywriter’s Team chat',page.locator('.sidebar').getByRole('link',{name:'Copywriter',exact:true}).first().or(page.locator('.sidebar a').filter({hasText:/^Copywriter$/}).first()),()=>page.waitForURL(/\/team\//).then(()=>box(page).waitFor()));
  await pause(page,800); await box(page).click(); await page.keyboard.type('@Jon'); await page.getByRole('option').filter({hasText:'Jonah'}).first().waitFor(); walk.typed+=4; await walk.key('Picks Jonah','Enter');
  const tell='the Task has the draft, please check the second paragraph'; await page.keyboard.type(tell); walk.typed+=tell.length; await walk.key('Send','Enter',said(page,'second paragraph'));
  // Jonah, on his own computer: the Task on the board, one sentence changed by hand.
  const {page:his,browser}=await signIn('jonah.reed@example.com'); await his.goto(`${company}/work/kanban`); const its=his.locator('.kcard').filter({hasText:title}).first(); await its.waitFor(); await its.locator('a').first().click();
  await his.getByRole('button',{name:'Edit the description'}).click(); const area=his.locator('#cw-desc-in'); await area.fill((await area.inputValue()).replace('Two coffees do the work.','Two coffees do all the work.')); await cw(his).getByRole('button',{name:'Done'}).click(); await pause(his,1500); await browser.close();
  if(!(await bodyOf(title))?.includes('do all the work')) throw new Error('Jonah’s change was not kept');
  await walk.press('Back to her chat',page.locator('.chat-tab, [role=tab]').filter({hasText:'Text 206'}).first(),()=>page.waitForURL(chat).then(()=>box(page).waitFor())); await pause(page,800);
  await walk.press('The message box',box(page)); walk.typed+=asks[206.5].length; await box(page).fill(asks[206.5]); await walk.key('Send','Enter',answered(page,'read the Task again'));
  walk.carry('a private chat is hers alone, so the text goes to a Task and she says so to Jonah herself; he changes it there (Work, the Task, Edit, Done)'); }],
 'Read the text in Arabic beside the English':[page=>drafted(page,207,3),async(walk,page)=>{
  walk.typed+=asks[207].length; await box(page).fill(asks[207]); await walk.key('Send','Enter',answered(page,'line for line'));
  const wide=await main(page).locator('table').last().evaluate(table=>({table:table.scrollWidth,holder:table.parentElement.clientWidth})); if(wide.table>wide.holder+1) walk.carry(`the table is ${wide.table}px in ${wide.holder}px`); await shot(page,'207-table'); }],
 'How long is this caption':[async page=>{ await page.goto(`${company}/chat/c0a1eaf0-0000-4000-8000-000000000001`); await box(page).waitFor(); await pause(page,1500); await send(page,'Text 208: an autumn caption, please','Here is a caption'); },async(walk,page)=>{
  walk.typed+=asks[208].length; await box(page).fill(asks[208]); await walk.key('Send','Enter',answered(page,'characters')); walk.carry('takes a model’s count on trust: nothing on screen counts a text'); }],
 'Put the final text on the Task in place of the old draft':[async page=>{ await drafted(page,209,1); await onTask(209,`Text 209: Toffee & Fig launch email ${run}`,email(0)); await send(page,'warmer opening, please','second version'); await send(page,'one more pass, please','third version'); },async(walk,page)=>{
  const title=`Text 209: Toffee & Fig launch email ${run}`, last=replies(page).filter({hasText:'third version'});
  // The email alone, without the Agent's lines around it: from its subject to its signature.
  const first=last.getByText(subject[2]), end=last.getByText('See you at the counter').last();
  walk.presses++; walk.steps.push('scrolls to the subject'); await first.evaluate(one=>one.scrollIntoView({block:'start'})); await pause(page,300);
  const a=await first.boundingBox(); await page.mouse.click(a.x+1,a.y+a.height/2); walk.presses++; walk.steps.push('clicks before the subject');
  if(!await end.evaluate(one=>{ const r=one.getBoundingClientRect(), view=document.querySelector('.composer').getBoundingClientRect(); return r.bottom<view.top; })) { walk.presses++; walk.steps.push('scrolls to the signature'); await end.evaluate(one=>one.scrollIntoView({block:'center'})); await pause(page,300); }
  const z=await end.boundingBox(); await page.keyboard.down('Shift'); await page.mouse.click(z.x+z.width-2,z.y+z.height-4); await page.keyboard.up('Shift'); walk.presses++; walk.steps.push('Shift-clicks after the signature');
  await walk.key('Copy','Control+C'); await shot(page,'209-selected');
  // The Task's link stands under the reply in which it was made, two versions up.
  const link=main(page).locator('li[data-kind="card"]').filter({hasText:title}).getByRole('link',{name:'Open the task'}); walk.presses++; walk.steps.push('scrolls up to the Task’s link'); await link.scrollIntoViewIfNeeded(); await pause(page,300);
  await walk.press('The Task’s link',link,page.getByRole('button',{name:'Edit the description'}));
  await walk.press('Edit the description',page.getByRole('button',{name:'Edit the description'}),page.locator('#cw-desc-in')); await walk.key('All of it','Control+A'); await walk.key('Paste','Control+V'); await shot(page,'209-pasted');
  await walk.press('Done',cw(page).getByRole('button',{name:'Done'}),()=>page.locator('#cw-desc-in').waitFor({state:'hidden'})); await pause(page,1200);
  const kept=await bodyOf(title); process.env.STEPS&&console.log(JSON.stringify(kept));
  walk.carry(`the Agent that wrote the new version has no tool to put it in the Task: she carries it across (${kept?.startsWith(subject[2])&&kept.includes('The Copperleaf team')&&!kept.includes('third version')?'kept whole':'NOT kept whole'})`); }],
 'Have the Agent write so from now on, and check it in a new chat':[page=>drafted(page,210,3),async(walk,page)=>{
  walk.typed+=asks[210].length; await box(page).fill(asks[210]); await walk.key('Tell it','Enter',answered(page,'From now on I write'));
  const fresh=page.locator('.sidebar').getByRole('button',{name:/New (chat|conversation).*Copywriter|Copywriter.*New/i}).first().or(page.getByRole('button',{name:/^New (private )?(chat|conversation)/i}).or(page.getByRole('link',{name:/^New (private )?(chat|conversation)/i})).last());
  await walk.press('New chat',fresh,()=>page.waitForURL(/\/chat(\/|$|\?)/).then(()=>box(page).waitFor())); await pause(page,800);
  if(await box(page).evaluate(one=>document.activeElement!==one)) await walk.press('The message box',box(page));
  const ask='Text 210: a caption for the tasting'; walk.typed+=ask.length-10; await box(page).fill(ask); await walk.key('Send','Enter',answered(page,'#autumnblend'));
  walk.carry('holds for this one Agent; whether it was kept is read on its Memory tab'); }],
 'The same rule for every Agent':[async page=>{ await page.goto(`${company}/chat/c0a1eaf0-0000-4000-8000-000000000001`); await box(page).waitFor(); await pause(page,1500); },async(walk,page)=>{
  await walk.press('Settings',page.getByRole('link',{name:'Settings',exact:true}).first(),page.getByRole('link',{name:'Company knowledge'}));
  await walk.press('Company knowledge',page.getByRole('link',{name:'Company knowledge'}),page.getByRole('button',{name:'Edit',exact:true}));
  await walk.press('Edit',page.getByRole('button',{name:'Edit',exact:true}),page.locator('.app-content textarea').first()); const area=page.locator('.app-content textarea').first();
  if(await area.evaluate(one=>document.activeElement!==one)) await walk.press('The box',area);
  await walk.type(area,'No exclamation marks. Call it Toffee & Fig.',{again:true}); walk.presses++; walk.steps.push('Save (not pressed: the rule is the whole Company’s)'); await shot(page,'210-knowledge');
  walk.carry('the rule said once in the chat is typed again here, by an Owner or Manager; no Agent can write it'); }],
};
const [out,only]=[process.argv[2],process.argv[3]?.split(',')]; const results=[]; const {page,browser}=await signIn('maya.chen@example.com');
const numbers=['201','202','203','203b','204','205','206','207','208','209','210','210b'];
for(const [at,[name,[before,run]]] of Object.entries(tasks).entries()) {
 const n=numbers[at]; if(only&&!only.includes(n)) continue;
 try { await page.goto(`${company}/numbers`); await page.locator('.dash').waitFor(); await pause(page,600); await before(page); const walk=new Walk(page,name); await run(walk,page); const one={n,...walk.end()}; results.push(one); console.log(n,name,`${one.presses} presses, ${one.pages} pages, ${one.waited} s, typed ${one.typed}, again ${one.again}; ${one.carried.join('; ')||'nothing wrong'}`); if(process.env.STEPS) console.log(one.steps.map(step=>`   ${step}`).join('\n')); }
 catch(error) { console.log(n,name,'FAILED',String(error.message).slice(0,600),page.url()); await shot(page,`failed-${n}`).catch(()=>{}); }
 await page.keyboard.press('Escape'); await pause(page,400);
}
if(out) writeFileSync(out,JSON.stringify(results,null,1)); await browser.close();
