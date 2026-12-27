// The fourteenth ten: something went wrong, and the work is to go on again, at 1440x900 in a Company with a year of work:
//   bash lab/measure/up.sh <repository> && bash lab/measure/team.sh <repository> && node lab/measure/year.mjs && node lab/measure/fourteenth.mjs [out.json] [131,133]
// Each begins with the failure on the screen (or where the person would look for it) and ends when the answer has come or the Agent works
// again. What fails, and when it is right again, is the test Engine's doing: the visit to the provider's own site is in no number.
import { writeFileSync } from 'node:fs';
import { signIn, Walk, origin, door, letGo } from './walk.mjs';
const company=`${origin}/c/copperleaf-coffee`;
const main=page=>page.locator('.app-content');
const box=page=>main(page).getByRole('textbox',{name:'Message',exact:true}).first();
const pause=(page,ms)=>page.waitForTimeout(ms);
const credit='Billing or credits exhausted: HTTP 402: Your credit balance is too low to access the API.';
// A private chat's answers fail with these words from now on, or go again.
const chatFails=words=>door(`const chat=fake.settings.chat; chat.failWith=${words?`()=>(${JSON.stringify({code:'billing',error:words})})`:'null'}; return 1;`);
const teamFails=on=>door(`fake.settings.ending='${on?'failed':'completed'}'; return 1;`);
const question='Which of last week’s campaigns brought the most wholesale leads, and what did each lead cost us?';
const say=async(page,words)=>{ await box(page).fill(words); await page.keyboard.press('Enter'); };
const failedChat=words=>async page=>{ await chatFails(words); await page.goto(`${company}/chat`); await box(page).waitFor(); await pause(page,1500); await say(page,`${question}\nREPLY The wholesale tasting box brought the most.`); await page.getByText(/could not reply/).first().waitFor({timeout:15000}); await pause(page,1000); };
const answered=page=>main(page).getByText('The wholesale tasting box brought the most.',{exact:true}).last();
const again=page=>main(page).getByRole('button',{name:'Try again',exact:true}).last();
/** The message sent once more: by Try again where the page has it, by copying it back into the box where it has not. */
const sendAgain=async(walk,page,message,ready,files=0)=>{
 if(await again(page).count()&&await again(page).isVisible()) return walk.press('Try again',again(page),ready);
 await message.hover(); await walk.press('Copy the message',message.getByRole('button',{name:'Copy',exact:true}),async()=>{}); await walk.press('The message box',box(page),async()=>{}); await walk.key('Paste','Control+V',async()=>{}); await pause(page,300);
 walk.again+=question.length; walk.carry('the message copied out of the chat and back into its box');
 if(files) { walk.presses+=3; walk.steps.push('the file attached again: Attach, the file, Open'); walk.carry('the file found again on the computer'); await page.locator('.composer input[type=file]').first().setInputFiles({name:'wholesale-prices.csv',mimeType:'text/csv',buffer:Buffer.from('box,price\ntasting,18\n')}); await pause(page,800); }
 await walk.key('Send','Enter',ready);
};
const providers=page=>main(page).getByRole('heading',{name:'Providers'}).first();
const teamChat=async(page,file)=>{ await teamFails(true); await page.goto(company); await page.waitForURL(/\/team\//); await box(page).waitFor(); await pause(page,1500); if(file) { await page.locator('.composer input[type=file]').first().setInputFiles({name:'wholesale-prices.csv',mimeType:'text/csv',buffer:Buffer.from('box,price\ntasting,18\n')}); await pause(page,800); }
 await say(page,question); await main(page).getByText('The Agent did not answer').first().waitFor({timeout:20000}); await pause(page,1000); await teamFails(false); };
const teamMessage=page=>main(page).locator('.msg[data-author=person]').filter({hasText:'wholesale leads'}).last();
const teamAnswers=page=>main(page).locator('.msg[data-author=agent]').filter({hasText:'wholesale leads'});
/** An answer more than there was. */
const teamAnswer=async page=>{ const were=await teamAnswers(page).count(); return ()=>teamAnswers(page).nth(were).waitFor({timeout:20000}); };
const keyRefused='custom rejected your API key, so the model can\'t be reached. Update it in Settings → Providers, or run `hermes setup` in a terminal.\n\nProvider said: HTTP 401: Incorrect API key provided.';
/** Tasks whose provider refused the key, as the pinned Engine leaves them: stopped at the first try, one failure (docs/engine-probes/stopped-work.md, #5382). */
const stopTasks=titles=>door(`const k=fake.settings.kanban, at=Math.floor(Date.now()/1000), words=${JSON.stringify(keyRefused)}; let n=9000+k.runs.length;
 for(const title of ${JSON.stringify(titles)}) { const t=[...k.tasks.values()].find(one=>one.title===title); if(!t) throw new Error('no Task '+title);
  const error="pid 782 exited on a terminal provider error (exit 78): the provider rejected this profile's credential or model — fix the configuration, then unblock. [owner admission settled failed] Worker's last output: \\"Session: local-1612 "+words.replace(/\\s+/g,' ')+'"';
  const run={id:n++,task_id:t.id,profile:t.assignee,step_key:null,status:'crashed',outcome:'crashed',summary:null,metadata:null,error,claim_lock:null,claim_expires:null,worker_pid:null,started_at:at-600,ended_at:at-560}; k.runs.push(run);
  k.logs.set(t.id,'Session: local-1612\\n\\n[kanban-worker-exit] rc=78\\n'+words+'\\n');
  k.event(t.id,'crashed',{exit_kind:'terminal_provider',exit_code:78,terminal_provider:true},run.id);
  Object.assign(t,{status:'blocked',consecutive_failures:1,last_failure_error:error,current_run_id:null}); k.event(t.id,'gave_up',{failures:1,effective_limit:2,limit_source:'dispatcher',error,trigger_outcome:'crashed',retry_status:'ready'},run.id); } return 1;`);
const statusOf=title=>door(`return [...fake.settings.kanban.tasks.values()].find(one=>one.title===${JSON.stringify(title)}).status;`);
const goesOn=(page,title)=>async()=>{ for(const end=Date.now()+15000;Date.now()<end;await pause(page,20)) if(await statusOf(title)!=='blocked') return; throw new Error(`${title} still stands`); };
const win=page=>page.locator('dialog[open]').filter({has:page.locator('.cw-title')}).first();
/** What lets a stopped Task go on: Continue where the window has it, else Unblock among its acts. */
const goOn=page=>win(page).getByRole('button',{name:/^(Continue|Unblock)$/}).first();
const inbox=async page=>{ await page.goto(`${company}/approvals`); await main(page).locator('.kcard__title').first().waitFor(); await pause(page,1200); };
const reels='Shoot three reels for the launch week', three=[reels,'Write the October newsletter','Refresh the Google Business profile'];
const toProviders=async(walk,page,where)=>{ const link=where.getByRole('link',{name:/in Providers/}).first();
 if(await link.count()) return walk.press('The line’s link to Providers',link,providers(page));
 walk.carry('which page mends it'); await walk.press('Settings',page.locator('.shell-rail').getByRole('link',{name:'Settings'}).or(page.locator('.shell-rail').getByRole('button',{name:'Settings'})),main(page).getByRole('link',{name:'Providers'}).first()); await walk.press('Providers',main(page).getByRole('link',{name:'Providers'}),providers(page)); };
const back=(walk,page,ready)=>walk.press('Back',page.getByRole('button',{name:/^(Back|Go back)/}).or(page.getByRole('link',{name:/^(Back|Go back)/})).first(),ready);
const tasks={
 'Put the account right after an answer failed, and have the answer':[failedChat(credit),async(walk,page)=>{ await toProviders(walk,page,main(page)); await chatFails(null); await pause(page,800); await back(walk,page,box(page)); await pause(page,1200); await sendAgain(walk,page,main(page).locator('.msg[data-author=person], .turn--person').last(),answered(page)); }],
 'Have the answer in the chat left open, once a teammate put the account right':[failedChat(credit),async(walk,page)=>{ await chatFails(null); await pause(page,6000); await sendAgain(walk,page,main(page).locator('.msg[data-author=person], .turn--person').last(),answered(page)); }],
 'Have an answer that failed while one was on another page':[async page=>{ await page.goto(`${company}/chat`); await box(page).waitFor(); await pause(page,1500); await say(page,`${question}\nDELAY 600\nREPLY The wholesale tasting box brought the most.`); await page.waitForURL(/conversations\//); await pause(page,2500);
  await page.locator('.shell-rail a').filter({hasText:'Work'}).first().click(); await pause(page,2000); await chatFails(credit); await letGo(); await pause(page,5000); await chatFails(null); },async(walk,page)=>{ const tab=page.locator('[role=tab], .chat-tabs a, .chat-tab').filter({hasText:'Which of last week'}).last(); const stands=await tab.locator('[data-stands]').getAttribute('data-stands').catch(()=>null)??''; walk.steps.push(`the tab says: ${stands}`); if(stands==='finished') walk.carry('“Finished” on an answer that never came');
  await walk.press('Its tab',tab,box(page)); await pause(page,2000); await sendAgain(walk,page,main(page).locator('.msg[data-author=person], .turn--person').last(),async()=>{}); await pause(page,1500); await letGo(); await answered(page).waitFor(); }],
 'Have the Agent answer in the Team chat after it did not':[page=>teamChat(page,false),async(walk,page)=>{ await sendAgain(walk,page,teamMessage(page),await teamAnswer(page)); }],
 'The same for a message with a file':[page=>teamChat(page,true),async(walk,page)=>{ await sendAgain(walk,page,teamMessage(page),await teamAnswer(page),1); }],
 'See why a Task stopped, put it right and let it go on':[async page=>{ await stopTasks([reels]); await inbox(page); },async(walk,page)=>{ await walk.press('The Task',main(page).getByText(reels).first(),goOn(page)); await pause(page,1200);
  walk.steps.push(`it says: ${(await win(page).locator('.cw-call').first().innerText().catch(()=>'')).replace(/\s+/g,' ').slice(0,120)}`);
  if(await win(page).getByText(/^Question from/).count()) walk.carry('a question the Agent never asked');
  if(!await win(page).getByText(/refused the sign-in or the key/).count()) { walk.carry('the cause, read out of the Worker log'); await walk.press('Worker log',win(page).getByRole('tab',{name:/Worker log/}).or(win(page).getByRole('button',{name:/Worker log/})),async()=>{}); await pause(page,800); }
  const link=win(page).getByRole('link',{name:/in Providers/}); if(!await link.count()) await walk.press('Close the Task',win(page).getByRole('button',{name:/^Close/}).first(),async()=>{ await win(page).waitFor({state:'hidden'}); });
  await toProviders(walk,page,win(page)); await pause(page,800); await back(walk,page,async()=>{}); await pause(page,1500); if(!await win(page).isVisible()) await walk.press('The Task again',main(page).getByText(reels).first(),goOn(page));
  await walk.press('Continue',goOn(page),goesOn(page,reels)); }],
 'Let three Tasks that the same cause stopped go on':[async page=>{ await stopTasks(three); await inbox(page); },async(walk,page)=>{ for(const title of three) { const row=main(page).getByText(title).first(); if(!await win(page).isVisible()||!(await win(page).locator('.cw-title').innerText()).includes(title)) await walk.press('The Task',row,goOn(page)); await pause(page,1000); await walk.press('Continue',goOn(page),goesOn(page,title)); await pause(page,1500); } }],
 'See why a Routine failed in the night, and run it again':[async page=>{ await door(`fake.settings.cronOutcome='error'; return 1;`); await page.goto(`${company}/settings?section=routines`); await main(page).getByRole('button',{name:/^Run .Newsletter draft/}).first().click(); await main(page).getByText(/didn’t finish/).first().waitFor({timeout:20000}); await pause(page,3000); await door(`const j=[...fake.settings.cron.values()].flat().find(one=>one.name==='Newsletter draft'); j.last_error=${JSON.stringify(`RuntimeError: ${credit}`)}; fake.settings.cronOutcome='ok'; return 1;`); await page.goto(`${company}/numbers`); await pause(page,1500); await page.goto(`${company}/settings?section=routines`); await main(page).getByText(/didn’t finish/).first().waitFor(); await pause(page,1000); },
  async(walk,page)=>{ const said=()=>main(page).getByText(/credit/i).count(); if(!await said()) await walk.press('The Routine',main(page).getByRole('button',{name:/^Newsletter draft/}),main(page).getByText(/Open the run/)); if(!await said()) { await walk.press('Open the run',main(page).getByText('Open the run').first(),main(page).getByText('What it was asked')); await pause(page,800); if(!await said()) walk.carry('why it failed: no page says it'); }
   await toProviders(walk,page,main(page)); await pause(page,800); if(!/section=routines/.test(page.url())) await walk.press('Routines',main(page).getByRole('link',{name:'Routines'}),main(page).getByRole('button',{name:/^Run .Newsletter draft/})); await walk.press('Run now',main(page).getByRole('button',{name:/^Run .Newsletter draft/}),async()=>{ await main(page).getByText(/didn’t finish/).first().waitFor({state:'hidden',timeout:20000}); }); }],
 'Send what was written while the connection was gone':[async page=>{ await chatFails(null); await page.goto(`${company}/chat`); await box(page).waitFor(); await pause(page,1500); await page.context().setOffline(true); await say(page,`${question}\nREPLY The wholesale tasting box brought the most.`); await pause(page,4000); await page.context().setOffline(false); await pause(page,3000); },async(walk,page)=>{ await walk.press('Send',main(page).locator('.composer__send').first(),answered(page)); }],
 'Choose a smaller file after one was refused, and send':[async page=>{ await page.goto(`${company}/chat`); await box(page).waitFor(); await pause(page,1500); await box(page).fill(`${question}\nREPLY The wholesale tasting box brought the most.`); await page.locator('.composer input[type=file]').first().setInputFiles({name:'wholesale-film.mov',mimeType:'video/quicktime',buffer:Buffer.alloc(30*1024*1024,1)}); await pause(page,2000); if(!await main(page).getByText(/can be up to 20 MB/).count()) throw new Error('the refusal is not said'); },
  async(walk,page)=>{ walk.presses+=3; walk.steps.push('Attach, the file, Open'); await page.locator('.composer input[type=file]').first().setInputFiles({name:'wholesale-prices.csv',mimeType:'text/csv',buffer:Buffer.from('box,price\ntasting,18\n')}); await pause(page,800); await box(page).focus(); await walk.key('Send','Enter',answered(page)); }],
};
const [out,only]=[process.argv[2],process.argv[3]?.split(',').map(Number)]; const results=[]; const {page,browser}=await signIn('maya.chen@example.com');
let n=130;
for(const [name,[before,run]] of Object.entries(tasks)) {
 n++; if(only&&!only.includes(n)) continue;
 try { await page.goto(`${company}/numbers`); await page.locator('.dash').waitFor(); await pause(page,1000); await before(page); const walk=new Walk(page,name); await run(walk,page); const one={n,...walk.end()}; results.push(one); console.log(n,name,`${one.presses} presses, ${one.pages} pages, ${one.waited} s, again ${one.again}; ${one.carried.join('; ')||'nothing wrong'}`); if(process.env.STEPS) console.log(one.steps.map(step=>`   ${step}`).join('\n')); }
 catch(error) { console.log(n,name,'FAILED',String(error.message).slice(0,400),page.url()); await page.screenshot({path:`${process.env.SHOTS??'/tmp'}/fourteenth-${n}.png`}).catch(()=>{}); }
 await chatFails(null); await teamFails(false); await page.context().setOffline(false);
}
if(out) writeFileSync(out,JSON.stringify(results,null,1)); await browser.close();
