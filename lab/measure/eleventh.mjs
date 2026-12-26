// The eleventh ten: the daily jobs of somebody who writes Arabic, on a keyboard set to Arabic, at 1440x900:
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/eleventh.mjs [out.json] [101,104]
// The names of Agents, teammates, boards and commands are mostly in Latin letters, the words around them in Arabic. The person
// types a name as the keyboard stands. Where that finds it, they go on. Where it finds nothing they do what everybody does: clear
// the word, change the keyboard, type it again and change back. Each of those presses counts, and the word is `again`. (An open menu forgets the letters by itself.)
import { writeFileSync } from 'node:fs';
import { signIn, Walk, origin, answer } from './walk.mjs';
const company=`${origin}/c/copperleaf-coffee`;
// The Arabic (101) keyboard of Windows and Linux: what each key writes.
const layout={q:'ض',w:'ص',e:'ث',r:'ق',t:'ف',y:'غ',u:'ع',i:'ه',o:'خ',p:'ح','[':'ج',']':'د',a:'ش',s:'س',d:'ي',f:'ب',g:'ل',h:'ا',j:'ت',k:'ن',l:'م',';':'ك',"'":'ط',z:'ئ',x:'ء',c:'ؤ',v:'ر',b:'لا',n:'ى',m:'ة',',':'و','.':'ز','/':'ظ'};
const shifted={'?':['Slash','؟'],'@':['Digit2','@'],'/':['KeyL','/']};
const codes={'[':['BracketLeft',219],']':['BracketRight',221],';':['Semicolon',186],"'":['Quote',222],',':['Comma',188],'.':['Period',190],'/':['Slash',191],' ':['Space',32]};
// One key pressed with the keyboard on Arabic: the page is told the Arabic letter and the key's own place, as a browser tells it.
const press=async(page,letter)=>{ const net=page.arab??=await page.context().newCDPSession(page);
 const up=shifted[letter], key=up?.[1]??(letter===' '?' ':layout[letter]); const [code,number]=up?[up[0],up[0]==='Slash'?191:up[0]==='KeyL'?76:50]:codes[letter]??[`Key${letter.toUpperCase()}`,letter.toUpperCase().charCodeAt(0)];
 const one={key,code,windowsVirtualKeyCode:number,modifiers:up?8:0}; await net.send('Input.dispatchKeyEvent',{type:'keyDown',...one,text:key,unmodifiedText:key}); await net.send('Input.dispatchKeyEvent',{type:'keyUp',...one}); };
const arabic=async(page,word)=>{ for(const letter of word) { await press(page,letter); await page.waitForTimeout(40); } };
const soon=async(shown,ms=1500)=>{ for(const end=performance.now()+ms;performance.now()<end;) { if(await shown()) return true; await new Promise(next=>setTimeout(next,15)); } return false; };
// Types `word` as the keyboard stands and waits for what it names; found nowhere, types it again on the other keyboard.
const byName=async(walk,page,word,shown,{lead='',back=true,clear='Control+A',other=text=>page.keyboard.type(text,{delay:40}),first=text=>arabic(page,text)}={})=>{
 await first(lead+word); walk.typed+=word.length; const from=performance.now();
 if(await soon(shown)) { walk.waited+=performance.now()-from; return; }
 walk.carry(`the keyboard is on the other language: “${word}” finds nothing`); if(clear) { walk.presses+=2; await page.keyboard.press(clear); await page.keyboard.press('Backspace'); } else { walk.presses++; await page.waitForTimeout(800); } await other(lead+word); walk.again+=word.length;
 const then=performance.now(); if(!await soon(shown,6000)) throw new Error(`“${word}” finds nothing on either keyboard`); walk.waited+=performance.now()-then; if(back) walk.presses++;
};
const seen=target=>()=>target.first().isVisible();
const box=page=>page.getByRole('textbox',{name:'Message',exact:true}).first();
const option=(page,name)=>page.getByRole('option').filter({hasText:name});
const board=page=>page.frameLocator('iframe[name="gw-plan"]');
const team=async page=>{ await page.goto(company); await box(page).waitFor(); await page.waitForTimeout(1500); await box(page).click(); await box(page).fill(''); };
const plan=async page=>{ await page.goto(`${company}/plan`); const its=board(page).getByRole('link',{name:'Autumn Campaign'}).first(), card=board(page).locator('[data-card]').first(); await its.or(card).first().waitFor(); if(!await card.isVisible()) await its.click(); await card.waitFor(); await page.waitForTimeout(1200); await page.keyboard.press('Escape'); await card.focus(); await card.hover(); };
const kanban=async page=>{ await page.goto(`${company}/work/kanban`); await page.locator('.kcard').first().waitFor(); await page.waitForTimeout(1000); };
const called=(name,word)=>[team,async(walk,page)=>{
 await byName(walk,page,word,seen(option(page,name)),{lead:'@'}); const chosen=()=>page.locator('[role=option][aria-selected=true]').first().innerText().then(text=>text.split('\n').some(line=>line.trim().startsWith(name))); if(!await chosen()) { walk.carry('another name stands first'); for(let n=0;n<6&&!await chosen();n++) { walk.presses++; await page.keyboard.press('ArrowDown'); await page.waitForTimeout(60); } } await walk.key('Take it','Enter',async()=>{ if(!await soon(async()=>(await box(page).inputValue()).startsWith(`@${name}`))) throw new Error(await box(page).inputValue()); });
 const words='اكتب لنا عنوانا لرسالة الأحد'; await page.keyboard.type(words); walk.typed+=words.length; if(!(await box(page).inputValue()).endsWith(words)) throw new Error('the message lost its words'); await box(page).fill('');
}];
const tasks={
 'Call an Agent by its name in an Arabic message':called('Copywriter','copy'),
 'Call a teammate by their name in an Arabic message':called('Jonah','jonah'),
 'Start a command from the “/” list':[async page=>{ await page.goto(`${company}/chat`); await box(page).waitFor(); await page.waitForTimeout(1500); await box(page).click(); await box(page).fill(''); },async(walk,page)=>{
  await byName(walk,page,'goal',seen(option(page,'/goal')),{lead:'/'}); await walk.key('Take it','Enter',async()=>{ if(!await soon(async()=>(await box(page).inputValue()).startsWith('/goal'))) throw new Error(await box(page).inputValue()); }); await box(page).fill(''); }],
 'Go to a chat by its English name from the search box':[team,async(walk,page)=>{
  await walk.key('Search','Control+K',page.locator('.pal__in')); await byName(walk,page,'autumn',seen(option(page,'Autumn launch email'))); await option(page,'Autumn launch email').first().click(); walk.presses++; await page.waitForURL(/conversations/); }],
 'Go to a chat by its Arabic name, the keyboard on English':[async page=>{ await answer('خطة العلبة الشتوية','تمام، نبدأ بثلاث رسائل.'); await page.goto(`${company}/chat`); await box(page).waitFor(); await page.waitForTimeout(1200); await box(page).fill('خطة العلبة الشتوية'); await page.keyboard.press('Enter'); await page.getByText('نبدأ بثلاث رسائل').first().waitFor(); await page.waitForTimeout(1200); await team(page); },async(walk,page)=>{
  await walk.key('Search','Control+K',page.locator('.pal__in')); const keys="o'm"; if([...keys].map(key=>layout[key]).join('')!=='خطة') throw new Error('the keys do not write the word');
  await byName(walk,page,'خطة',seen(option(page,'خطة العلبة')),{first:()=>page.keyboard.type(keys,{delay:40}),other:()=>arabic(page,keys)}); await option(page,'خطة العلبة').first().click(); walk.presses++; await page.waitForURL(/conversations/); }],
 'Find a Task on the Kanban board by an English word':[kanban,async(walk,page)=>{
  const all=()=>page.locator('.kcard').evaluateAll(cards=>cards.filter(card=>card.checkVisibility()).map(card=>card.textContent)); await walk.press('Search',page.getByRole('button',{name:'Search tasks'}),page.getByRole('textbox',{name:'Search tasks'}).or(page.getByRole('searchbox',{name:'Search tasks'})));
  await byName(walk,page,'newsletter',async()=>{ const now=await all(); return now.length===1&&now[0].includes('newsletter'); }); }],
 'Give a Plan card to a teammate by their name':[plan,async(walk,page)=>{
  const list=board(page).getByRole('dialog',{name:'Members'}), field=list.getByRole('textbox').or(list.getByRole('searchbox')).first(); walk.presses++; await walk.timed('M',()=>press(page,'m'),field); await field.click(); walk.presses++;
  await byName(walk,page,'theo',async()=>await list.getByRole('button',{name:/Theo/}).first().isVisible()&&!await list.getByRole('button',{name:/Maya/}).first().isVisible()); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); }],
 'Go to another Plan board by its name':[plan,async(walk,page)=>{ const list=board(page).getByRole('dialog',{name:'Switch boards'}); walk.presses++; await walk.timed('B',()=>press(page,'b'),list); await byName(walk,page,'autumn',seen(list.getByRole('link',{name:/Autumn/}).or(list.getByRole('option',{name:/Autumn/})))); await page.keyboard.press('Escape'); }],
 'Choose an Agent for a new Task by its first letters':[kanban,async(walk,page)=>{
  await walk.press('New task',page.getByRole('button',{name:'New task'}),page.locator('dialog[open]')); const dialog=page.locator('dialog[open]').first(); await walk.press('Agent',dialog.getByRole('button',{name:/^Agent/}),page.getByRole('menu').or(page.getByRole('listbox')).last()); await page.waitForTimeout(300); await page.keyboard.press('ArrowDown');
  const on=()=>page.evaluate(()=>(document.activeElement?.textContent??'').includes('SEO')); await byName(walk,page,'seo',on,{clear:null}); await walk.key('Take it','Enter',dialog.getByRole('button',{name:/SEO Writer/})); await page.keyboard.press('Escape'); }],
 'See the Plan board’s keys':[plan,async(walk,page)=>{ const list=board(page).getByRole('dialog',{name:/shortcuts/i}); walk.presses++; const from=performance.now(); await press(page,'?'); if(await soon(seen(list))) walk.waited+=performance.now()-from;
  else { walk.carry('“؟” does nothing on an Arabic keyboard'); walk.presses+=3; await walk.timed('Again on the other keyboard',()=>page.keyboard.press('Shift+Slash'),list); } await page.keyboard.press('Escape'); }],
};
const [out,only]=[process.argv[2],process.argv[3]?.split(',').map(Number)]; const results=[]; const {page,browser}=await signIn('maya.chen@example.com');
let n=100;
for(const [name,[before,run]] of Object.entries(tasks)) {
 n++; if(only&&!only.includes(n)) continue;
 try { await before(page); const walk=new Walk(page,name); await run(walk,page); const one={n,...walk.end()}; results.push(one); console.log(n,name,`${one.presses} presses, ${one.pages} pages, ${one.waited} s, ${one.again} again; ${one.carried.join('; ')||'nothing wrong'}`); }
 catch(error) { if(process.env.SHOT) await page.screenshot({path:`${process.env.SHOT}-${n}-failed.png`}).catch(()=>{}); results.push({n,name,failed:String(error).slice(0,300)}); console.log(n,name,'FAILED\n',String(error).slice(0,500)); }
}
if(out) writeFileSync(out,JSON.stringify(results,null,1)); await browser.close();
