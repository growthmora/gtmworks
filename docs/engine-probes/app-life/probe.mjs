// The app-life probe (run.sh beside it, docs/engine-probes/app-life.md): what becomes of an App's sign-in through its life,
// on the pinned Engine, against a vendor that can behave as each kind does. Every step is gtmworks's own driver.
import {main,fail,must,manage,makeProfile,sleep,restartEngine} from '../engine-stack/engine.mjs';
import {add,back,start,consent,state,ended,log,sh,conn,call,vendor,VENDOR,TTL} from './lib.mjs';
import {joinSignIn,shareSignIn} from '../../../lib/engine/app-sign-ins.mjs';
import {cancelAppSignIn,disconnectApp,pollAppSignIn} from '../../../lib/engine/apps.mjs';
import {removeAgent} from '../../../lib/engine/agents.mjs';
import {readWorkFaults} from '../../../lib/engine/work-faults.mjs';

if(!VENDOR||!TTL) { console.error('run this through run.sh'); process.exit(2); }
const A=`co-${'1'.repeat(32)}`; const [B,C,D]=['b','c','d'].map(one=>`ag-${one.repeat(32)}`);
let bad=0;
/** @param {string} id @param {unknown} got @param {unknown} want */
const answer=(id,got,want)=>{ const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++; console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}`); };
// One App for these Agents, signed in to once and called by each, so each has it in the gateway.
const shared=async(app,mode,...profiles)=>{
 for(const profile of profiles) await add(profile,app,mode);
 await joinSignIn(conn(A),{app,profiles});
 const done=await consent(profiles[0],app,await start(profiles[0],app,mode)); if(done.state!=='approved') fail(`sign in to ${app}`,done.state);
 await shareSignIn(conn(profiles[0]),app);
 for(const profile of profiles) if(await call(profile,app)!==true) fail(`call ${app}`,profile);
};
const tokensOf=(profile,app)=>Number(sh(`cat /opt/data/profiles/${profile}/mcp-tokens/${app}.* 2>/dev/null | grep -cE '"[ar]t-' || true`));
const refused=async mode=>(await log(mode,'refresh-refused')).length;

const both=async app=>[await state(A,app),await state(B,app)];
const works=async app=>[await call(A,app),await call(B,app)];
const look=async app=>{ const told=await readWorkFaults(conn(A),{[A]:[],[B]:[]}); return [A,B].map(profile=>told?.[profile]?.apps?.find(one=>one.app===app)?.state??null); };
const apart=()=>Number(sh('ls -A /opt/data/mcp-tokens/shared/apart 2>/dev/null | wc -l'));
// Each profile has a lock of its own, always empty, for the file that says whose server a client is for (since v1).
const linked=app=>Number(sh(`find /opt/data/profiles/*/mcp-tokens -name "${app}.*" ! -name "*.client-binding.lock" ! -type l | wc -l`))===0;

// K. What each kind of vendor comes to: the start, the way back, then a test at once and after each of three renewals.
const ok=['connected','connected','connected','connected'];
const kinds={keep:ok,rot:ok,'offline.rot':ok,'secret.rot':ok,
 norefresh:['connected','attention','attention','attention'],'noend.rot':['connected','attention','attention','attention'],
 form:'failed',loop:'redirect',shut403:'registration',gone404:'registration',nodoor:'registration','wantsecret.rot':'registration',html:'other',few:ok,slow:'silent',torn:'other',nobody:'silent'};
const life=async mode=>{
 const app=`k-${mode.replaceAll('.','-')}`; await add(A,app,mode,mode==='nobody'?'http://127.0.0.1:9':VENDOR);
 if(mode==='slow') await vendor(mode,{slow:60000}); if(mode==='torn') await vendor(mode,{metadata:500});
 const started=await start(A,app,mode); if(started.state!=='started') return started.reason??started.state;
 await joinSignIn(conn(A),{app,profiles:[A]});
 const done=await consent(A,app,started); if(done.state!=='approved') return done.state;
 await shareSignIn(conn(A),app);
 const said=[await state(A,app)];
 for(let round=0;round<3;round++) { await ended(); said.push(await state(A,app)); }
 return said;
};

await main(async()=>{
 for(const profile of [A,B,C,D]) await makeProfile(profile);
 // W. A person who takes six minutes at the vendor, while the rest runs.
 await add(A,'late','keep.late'); const late=await start(A,'late','keep.late'), asked=Date.now();
 for(const [mode,want] of Object.entries(kinds)) answer(`K ${mode}`,await life(mode),want);

 // C. A client the Company made at the vendor, in the entry as the Engine's catalogue writes Asana's.
 await must('its secret',manage(`/api/env?profile=${A}`,{method:'PUT',body:{key:'OWN_CLIENT_SECRET',value:'own-secret'}}));
 await add(A,'mine','nodoor.own');
 await must('its client',manage(`/api/config?profile=${A}`,{method:'PUT',body:{config:{mcp_servers:{mine:{oauth:{client_id:'own-client',client_secret:'${OWN_CLIENT_SECRET}',redirect_host:'localhost',redirect_port:27890,redirect_uri:back('mine')}}}}}}));
 await joinSignIn(conn(A),{app:'mine',profiles:[A]});
 const finished=(await consent(A,'mine',await start(A,'mine','nodoor.own'))).state; await shareSignIn(conn(A),'mine'); await ended();
 answer('C a client of the Company\'s own, then a renewal',[finished,await state(A,'mine'),(await log('nodoor.own','register')).length],['approved','connected',0]);

 // P. Pressed twice, cancelled, refused at the vendor.
 await add(A,'press','keep.press');
 const first=await start(A,'press','keep.press'), second=await start(A,'press','keep.press');
 answer('P pressed again with the first still open',[second.state,(await pollAppSignIn(conn(A),first.flow)).state],['started','failed']);
 // The Engine takes some seconds to end a sign-in it was told to end, and the next one begins meanwhile.
 await cancelAppSignIn(conn(A),second.flow); await sleep(4000);
 const next=await start(A,'press','keep.press'); await sleep(10000);
 answer('P four seconds after a cancel, then the vendor\'s answer ten seconds later',[next.state,(await consent(A,'press',next)).state],['started','approved']);
 const third=await start(A,'press','keep.press');
 answer('P once more, refused at the vendor',[third.state,(await consent(A,'press',third,{deny:true})).state],['started','failed']);
 const fourth=await start(A,'press','keep.press');
 answer('P and again, approved',(await consent(A,'press',fourth)).state,'approved');

 await sleep(Math.max(0,360000-(Date.now()-asked)));
 answer('W six minutes at the vendor, Apps tested all the while',(await consent(A,'late',late)).state,'approved');
 await joinSignIn(conn(A),{app:'late',profiles:[A]}); await shareSignIn(conn(A),'late');

 // T. An App tested while a person is at the vendor for another one, as Settings › Apps does whenever it is opened.
 await add(B,'other','keep.other'); const other=await start(B,'other','keep.other');
 const tested=await state(A,'late');
 answer('T another App tested meanwhile, then the vendor\'s answer',[tested,(await consent(B,'other',other)).state],['connected','approved']);

 // H. A sign-in both Agents work on, begun again and left, with a renewal by each meanwhile, then a restart in the middle.
 await shared('half','rot.half',A,B);
 await start(A,'half','rot.half'); await ended();
 answer('H left half way: the Agents go on through a renewal',[await works('half'),await look('half')],[[true,true],['connected','connected']]);
 await restartEngine();
 answer('H and after a restart in the middle',[await both('half'),await works('half'),linked('half'),apart()],[['connected','connected'],[true,true],true,0]);
 const again=await start(B,'half','rot.half'); await consent(B,'half',again); await shareSignIn(conn(B),'half'); await ended();
 answer('H finished by the other Agent instead',[await both('half'),(await log('rot.half','refresh-refused')).length,apart()],[['connected','connected'],0,0]);

 // M. Many windows open at once: every one starts, and an App already connected is still answered.
 for(let at=0;at<12;at++) await add(B,`many-${at}`,`keep.many${at}`);
 const many=await Promise.all(Array.from({length:12},(_,at)=>start(B,`many-${at}`,`keep.many${at}`)));
 answer('M twelve windows open, an App tested, then the first one finished',[many.filter(one=>one.state==='started').length,await both('half'),(await consent(B,'many-0',many[0])).state],[12,['connected','connected'],'approved']);

 // O. What a vendor's bad hour leaves. The Engine looks at a server it gave up on every five minutes.
 await shared('down','rot.down',A,B); await vendor('rot.down',{token:500}); await ended(); await both('down'); await works('down');
 await vendor('rot.down',{token:null}); const from=Date.now(); let well=null;
 while(Date.now()-from<400000&&JSON.stringify(well=await look('down'))!=='["connected","connected"]') await sleep(10000);
 answer('O renewals refused with 500, then well again, within six minutes',[well,await works('down')],[['connected','connected'],[true,true]]);
 await shared('cut','rot.cut',A,B); await vendor('rot.cut',{cut:true}); await ended();
 answer('O a renewal the vendor made and whose answer was lost',[...new Set((await both('cut')))],['attention']);

 // L. An App turned off for one Agent, an Agent deleted, an App removed, each with an access token that has ended, while
 // the gateway still holds the App. The vendor ends the whole sign-in when a used refresh token comes again.
 await shared('off','strict.off',A,B); await shared('gone','strict.gone',A); await shared('del','strict.del',C,D);
 await ended();
 for(const app of ['off','gone']) { const stopped=await disconnectApp(conn(A),app); if(stopped.state!=='disconnected') fail(`turn ${app} off`,stopped.state); }
 const removed=await removeAgent(conn(A),C); if(removed.state!=='removed') fail('delete the Agent',removed.state);
 await sleep(240000);
 answer('L tokens in the Agent that lost them, four minutes later',[tokensOf(A,'off'),tokensOf(A,'gone')],[0,0]);
 answer('L the Agent that kept the App, and a call of it',[await state(B,'off'),await call(B,'off'),await refused('strict.off')],['connected',true,0]);
 answer('L the App of an Agent beside a deleted one',[await state(D,'del'),await call(D,'del'),await refused('strict.del')],['connected',true,0]);
 await add(A,'off','strict.off');
 answer('L turned on again',[(await joinSignIn(conn(A),{app:'off',profiles:[A]})).shared,await state(A,'off'),await call(A,'off')],[true,'connected',true]);
 if(bad) fail(`${bad} answer(s)`,'something else than recorded');
 console.log('every answer is as recorded');
});
