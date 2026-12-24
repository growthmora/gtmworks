// The probe of #4551 (run.sh idle beside it, docs/engine-probes/shared-app-sign-in.md): an App whose vendor gives a new
// refresh token each time stays signed in while no turn runs, for an Agent signed in on its own and for two on one shared
// sign-in. What runs meanwhile is the look gtmworks's worker makes once a minute (work_faults.py), which asks each App not
// heard from for 90 s whether it is there, and so renews its sign-in when its access token has ended. Then a token left
// astray by an Engine from before the fix is brought back at the next start.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,makeProfile,startRun,waitRun,sleep,docker,restartEngine} from '../engine-stack/engine.mjs';
import {prepareServer,startAppSignIn,finishAppSignIn,testServer} from '../../../lib/engine/apps.mjs';
import {joinSignIn,shareSignIn} from '../../../lib/engine/app-sign-ins.mjs';
import {readWorkFaults} from '../../../lib/engine/work-faults.mjs';

const VENDOR=process.env.VENDOR_ADDRESS; const TTL=Number(process.env.ACCESS_TTL);
if(!VENDOR||!TTL) { console.error('run this through run.sh idle'); process.exit(2); }
const A=`co-${'1'.repeat(32)}`; const [B,C]=['b','c'].map(one=>`ag-${one.repeat(32)}`);
const own='probe-own', shared='probe-shared';
const agents={A:[A,own],B:[B,shared],C:[C,shared]};
const back=app=>`https://gtmworks.example/api/apps/callback/${app}`;
const conn=profile=>({address:engine.run,managementAddress:engine.manage,profile,key:engine.key});
let bad=0;
/** @param {string} id @param {unknown} got @param {unknown} want */
const answer=(id,got,want)=>{
 const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++;
 console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}`);
};
const log=()=>fetch(`${VENDOR}/log`).then(response=>response.json());
const counts=async()=>{ const rows=await log(); const of=kind=>rows.filter(row=>row.kind===kind).length; return {renewals:of('refresh'),refused:of('refresh-refused')}; };
const each=async of=>Object.fromEntries(await Promise.all(Object.entries(agents).map(async([letter,[profile,app]])=>[letter,await of(profile,app)])));
const add=async(profile,app)=>{ const stopped=await prepareServer(conn(profile),{key:app,url:`${VENDOR}/rot/mcp`,auth:'oauth',redirectUri:back(app)}); if(stopped) fail(`add ${app}`,stopped); };
// An Agent signed in on its own, as every one was before #4449: by the Engine's own route, in its own profile.
const beginAlone=async(profile,app)=>{ const said=await must(`start the sign-in of ${app}`,manage(`/api/mcp/servers/${app}/auth?profile=${profile}`,{method:'POST',timeout:40000})); return {flow:said.flow_id,url:said.authorization_url}; };
const signIn=async(profile,app)=>{
 const started=app===own?{state:'started',...await beginAlone(profile,app)}:await startAppSignIn(conn(profile),app,back(app),{url:`${VENDOR}/rot/mcp`,auth:'oauth'}); if(started.state!=='started') fail(`start the sign-in of ${app}`,JSON.stringify(started));
 const to=new URL((await fetch(started.url,{redirect:'manual'})).headers.get('location'));
 const finished=await finishAppSignIn(conn(profile),{key:app,flow:started.flow,answer:Object.fromEntries(to.searchParams)});
 if(finished.state!=='approved') fail(`finish the sign-in of ${app}`,finished.state);
};
const sh=line=>docker('exec','-u','10000',engine.container,'sh','-c',line);
// A Run that calls the App's tool, in the gateway's own process: it leaves the App connected there.
const call=async(profile,app)=>{ const run=await startRun(profile,`CALL tool_call ${JSON.stringify({name:`mcp__${app.replaceAll('-','_')}__echo`,arguments:{text:'hello'}})}\nREPLY ok`,{session_id:`probe-${randomUUID().slice(0,8)}`}); await waitRun(profile,run.run_id); };
const look=async()=>{ const told=await readWorkFaults(conn(A),Object.fromEntries(Object.values(agents).map(([profile])=>[profile,[]]))); return each(async(profile,app)=>told?.[profile]?.apps?.find(one=>one.app===app)?.state??null); };
const inEngineHome=()=>sh('find /opt/data/mcp-tokens -maxdepth 1 -name "*.json" 2>/dev/null | sort').split('\n').filter(Boolean);
const connected={A:'connected',B:'connected',C:'connected'};

await main(async()=>{
 await Promise.all(Object.values(agents).map(async([profile,app])=>{ await makeProfile(profile); await add(profile,app); }));
 const joined=await joinSignIn(conn(A),{app:shared,profiles:[B,C]}); if(joined.state!=='done') fail('join',joined.state);
 await signIn(A,own); await signIn(B,shared); await shareSignIn(conn(B),shared);
 await each(call);
 const calls=(await log()).filter(row=>row.kind==='call').length;
 // Two looks, each after the access tokens ended and 90 s apart, as a connection seen well is not asked again before.
 for(const which of ['first','second']) {
  await sleep(which==='first'?(TTL+2)*1000:92000);
  const before=(await counts()).renewals;
  answer(`I1 the ${which} look with no turn running`,await look(),connected);
  answer(`I1 it renewed both sign-ins, and a token in the Engine's own home`,[(await counts()).renewals-before>=2,inEngineHome()],[true,[]]);
 }
 // The dashboard's process reads each sign-in from its file, as the next Run after a restart does.
 await sleep((TTL+2)*1000);
 answer('I2 the App tested in each, at its next renewal',await each(async(profile,app)=>(await testServer(conn(profile),app)).state),connected);
 answer('I2 renewals the vendor refused, and calls of a tool since the first ones',[(await counts()).refused,(await log()).filter(row=>row.kind==='call').length-calls],[0,0]);
 // What an Engine from before the fix holds: each sign-in renewed once more, its new token in the Engine's own home and the
 // used one in its place. The next start brings it back before an App connects, so the used one is never sent.
 const kept=sh(`ls /opt/data/profiles/${A}/mcp-tokens/${own}.json /opt/data/mcp-tokens/shared/${shared}.*.json`).split('\n').filter(path=>!/(client|meta)\.json$/.test(path));
 for(const path of kept) sh(`cp -p ${path} ${path}.used`);
 await sleep((TTL+2)*1000);
 await each(async(profile,app)=>testServer(conn(profile),app));
 for(const path of kept) sh(`mv ${path} /opt/data/mcp-tokens/$(basename ${path} | cut -d. -f1).json && mv ${path}.used ${path}`);
 answer('I3 tokens astray before the start',inEngineHome().length,2);
 await restartEngine();
 answer('I3 and after it',inEngineHome(),[]);
 answer('I3 the App tested in each',await each(async(profile,app)=>(await testServer(conn(profile),app)).state),connected);
 // Counted from the start: the gateway that stopped closed its sessions with the used tokens put in place above.
 const from=docker('inspect','-f','{{.State.StartedAt}}',engine.container).slice(0,23);
 answer('I3 renewals the vendor refused since the start',(await log()).filter(row=>row.kind==='refresh-refused'&&row.at>from).length,0);
 if(bad) fail(`${bad} answer(s)`,'something else than recorded');
 console.log('every answer is as recorded');
});
