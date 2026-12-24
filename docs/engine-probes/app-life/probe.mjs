// The app-life probe (run.sh beside it, docs/engine-probes/app-life.md): what becomes of an App's sign-in through its life,
// on the pinned Engine, against a vendor that can behave as each kind does. Every step is gtmworks's own driver.
import {main,fail,makeProfile,sleep} from '../engine-stack/engine.mjs';
import {add,start,consent,state,ended,log,sh,conn,call,VENDOR,TTL} from './lib.mjs';
import {joinSignIn,shareSignIn} from '../../../lib/engine/app-sign-ins.mjs';
import {disconnectApp} from '../../../lib/engine/apps.mjs';
import {removeAgent} from '../../../lib/engine/agents.mjs';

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

await main(async()=>{
 for(const profile of [A,B,C,D]) await makeProfile(profile);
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
