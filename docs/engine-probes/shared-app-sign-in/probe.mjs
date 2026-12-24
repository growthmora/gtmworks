// The probe of #4449 (run.sh beside it, docs/engine-probes/shared-app-sign-in.md): several Agents' profiles that link to one
// sign-in of an App, against a vendor whose refresh token works once. Every step is gtmworks's own driver (lib/engine/),
// which asks the Engine's routes and gtmworks's plugin; the person's side of a sign-in is this script, which opens the
// vendor's page and carries its answer back.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,makeProfile,startRun,waitRun,sleep,docker} from '../engine-stack/engine.mjs';
import {prepareServer,startAppSignIn,cancelAppSignIn,finishAppSignIn,testServer,disconnectApp} from '../../../lib/engine/apps.mjs';
import {joinSignIn,shareSignIn} from '../../../lib/engine/app-sign-ins.mjs';
import {removeAgent} from '../../../lib/engine/agents.mjs';

const VENDOR=process.env.VENDOR_ADDRESS; const TTL=Number(process.env.ACCESS_TTL);
if(!VENDOR||!TTL) { console.error('run this through run.sh'); process.exit(2); }
const A=`co-${'1'.repeat(32)}`; const [B,C,D,E]=['b','c','d','e'].map(one=>`ag-${one.repeat(32)}`);
const letter={[A]:'A',[B]:'B',[C]:'C',[D]:'D',[E]:'E'};
const key='probe-rot'; const alone='probe-alone';
const back=app=>`https://gtmworks.example/api/apps/callback/${app}`;
const conn=profile=>({address:engine.run,managementAddress:engine.manage,profile,key:engine.key});
let bad=0;
/** @param {string} id @param {unknown} got @param {unknown} want @param {string} [detail] */
const answer=(id,got,want,detail='')=>{
 const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++;
 console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}${detail?` | ${detail}`:''}`);
};
const log=()=>fetch(`${VENDOR}/log`).then(response=>response.json());
const counts=async()=>{ const rows=await log(); const of=kind=>rows.filter(row=>row.kind===kind).length; return {signIns:of('authorize'),renewals:of('refresh'),refused:of('refresh-refused')}; };
const add=async(profile,app)=>{ const stopped=await prepareServer(conn(profile),{key:app,url:`${VENDOR}/rot/mcp`,auth:'oauth',redirectUri:back(app)}); if(stopped) fail(`add ${app} to ${letter[profile]}`,stopped); };
const states=async(profiles,app=key)=>Object.fromEntries(await Promise.all(profiles.map(async profile=>[letter[profile],(await testServer(conn(profile),app)).state])));
const begin=async(profile,app)=>{ const started=await startAppSignIn(conn(profile),app,back(app),{url:`${VENDOR}/rot/mcp`,auth:'oauth'}); if(started.state!=='started') fail(`start the sign-in of ${letter[profile]}`,JSON.stringify(started)); return started; };
// An Agent signed in on its own, as every one was before #4449: by the Engine's own route, in its own profile.
const beginAlone=async(profile,app)=>{ const said=await must(`start the sign-in of ${app}`,manage(`/api/mcp/servers/${app}/auth?profile=${profile}`,{method:'POST',timeout:40000})); return {flow:said.flow_id,url:said.authorization_url}; };
const signIn=async(profile,app,how=begin)=>{
 const started=await how(profile,app);
 const to=new URL((await fetch(started.url,{redirect:'manual'})).headers.get('location'));
 const finished=await finishAppSignIn(conn(profile),{key:app,flow:started.flow,answer:Object.fromEntries(to.searchParams)});
 if(finished.state!=='approved') fail(`finish the sign-in of ${letter[profile]}`,finished.state);
};
const join=async(app,...profiles)=>{ const joined=await joinSignIn(conn(A),{app,profiles}); if(joined.state!=='done') fail('join',joined.state); return joined.shared; };
const off=async profile=>{ const stopped=await disconnectApp(conn(profile),key); if(stopped.state!=='disconnected') fail(`turn it off for ${letter[profile]}`,stopped.state); };
const ended=()=>sleep((TTL+2)*1000);
const sh=line=>docker('exec','-u','10000',engine.container,'sh','-c',line);
// Without the empty sign-in an Agent that lost an App has until the Engine starts again (app_sign_ins.py `_empty`), and the
// vendor's addresses and an empty lock (since v1), which are no secret and which the gateway may write once more as it lets the App go.
const files=()=>sh('find /opt/data -path "*mcp-tokens*" \\( -type f -o -type l \\) ! -name "*.meta.json" ! -name "*.client-binding.lock" -exec sh -c \'grep -qsE "signed-out|\\"access_token\\": \\"\\"" "$1" || echo "$1"\' _ {} \\; | sort').split('\n').filter(Boolean);
const realFiles=app=>sh(`find /opt/data -path "*mcp-tokens*" ! -path "*/apart/*" -type f -name "${app}*" | wc -l`);
const echo=`mcp__${key.replaceAll('-','_')}__echo`;
// A Run of the Agent that calls the App's tool, in the gateway's own process.
const call=async profile=>{
 const session=`probe-${randomUUID().slice(0,8)}`; const text=`from ${letter[profile]} ${session}`;
 const run=await startRun(profile,`CALL tool_call ${JSON.stringify({name:echo,arguments:{text}})}\nREPLY ok`,{session_id:session});
 await waitRun(profile,run.run_id);
 const page=await must('read the Run\'s session',manage(`/api/sessions/${session}/messages?profile=${profile}&order=oldest&limit=50`));
 return page.messages.some(message=>message.role==='tool'&&String(message.content).includes(`echo rot: ${text}`));
};
const calls=async profiles=>Object.fromEntries(await Promise.all(profiles.map(async profile=>[letter[profile],await call(profile)])));
const all=(profiles,value)=>Object.fromEntries(profiles.map(profile=>[letter[profile],value]));

await main(async()=>{
 for(const profile of [A,B,C,D,E]) { await makeProfile(profile); if(profile!==E) await add(profile,key); }
 // 1. Three Agents picked, one sign-in in the first one's profile; D has the App in its settings and was not picked.
 answer('S1 a sign-in there to share yet',await join(key,A,B,C),false);
 await signIn(A,key);
 const shared=await shareSignIn(conn(A),key);
 answer('S1 who shares it',shared.profiles.map(profile=>letter[profile]).sort(),['A','B','C']);
 answer('S1 the App tested in each',await states([A,B,C,D]),{...all([A,B,C],'connected'),D:'waiting'},JSON.stringify(await counts()));
 answer('S1 a Run of each calls it',await calls([A,B,C]),all([A,B,C],true));
 // 2. The access token ends; one Agent renews, then the others work on what it was given.
 await ended();
 const before=await counts();
 const first=await states([B]);
 const rest=await states([A,C]);
 const after=await counts();
 answer('S2 one Agent renews, the others go on',{...first,...rest,renewals:after.renewals-before.renewals,refused:after.refused},{B:'connected',A:'connected',C:'connected',renewals:1,refused:0});
 // 3. Two renewals at one moment, in one process (two tests) and in two (a test in the dashboard, a Run in the gateway).
 let same=true, both=true;
 for(let round=0;round<3;round++) {
  await ended();
  const tested=await states([A,B]); same&&=tested.A==='connected'&&tested.B==='connected';
  await ended();
  const [one,other]=await Promise.all([states([A,C]),calls([B,C])]); both&&=one.A==='connected'&&one.C==='connected'&&other.B&&other.C;
 }
 answer('S3 two renew at one moment, three times',{twoTests:same,testAndRun:both,refused:(await counts()).refused},{twoTests:true,testAndRun:true,refused:0},JSON.stringify(await counts()));
 // 4. A fourth Agent, later: no sign-in.
 const signed=(await counts()).signIns;
 answer('S4 a fourth Agent picked later',{shared:await join(key,D),...await states([D]),call:await call(D),signIns:(await counts()).signIns-signed},{shared:true,D:'connected',call:true,signIns:0});
 answer('S4 files kept, not links',realFiles(key),'4','the token, the client, the vendor\'s addresses and the lock');
 // 5. A sign-in begun again in one Agent and cancelled, with the others renewing meanwhile.
 const left=await begin(A,key);
 await ended();
 const others=await states([B,C]);
 await cancelAppSignIn(conn(A),left.flow);
 await join(key,A);
 answer('S5 a cancelled sign-in in A',{others,after:await states([A,B,C,D]),files:realFiles(key),refused:(await counts()).refused},{others:all([B,C],'connected'),after:all([A,B,C,D],'connected'),files:'4',refused:0});
 await ended();
 answer('S5 and at the next renewals',{...await states([A,B]),refused:(await counts()).refused},{A:'connected',B:'connected',refused:0});
 // 6. One Agent signs in again: every Agent is on the new sign-in.
 await signIn(B,key); await shareSignIn(conn(B),key); await ended();
 answer('S6 B signs in again',{...await states([A,B,C,D]),calls:await calls([A,D]),refused:(await counts()).refused},{...all([A,B,C,D],'connected'),calls:all([A,D],true),refused:0});
 // 7. No token in any log or in what the plugin answers.
 const values=[...new Set(sh('grep -hoE "[ar]t-rot-[0-9a-zA-Z._-]+" /opt/data/mcp-tokens/shared/*.json || true').split('\n').filter(Boolean))];
 const logs=docker('logs',engine.container)+sh('cat /opt/data/logs/*.log /opt/data/profiles/*/logs/*.log 2>/dev/null || true');
 answer('S7 a token in a log',{read:values.length,inLogs:values.some(value=>logs.includes(value))},{read:2,inLogs:false});
 // 8. Turned off for one, one deleted, then off for the rest.
 await begin(A,key);
 await off(A);
 answer('S8 off for A, its window still open',{A:files().some(path=>path.includes(A)),...await states([B,C,D])},{A:false,...all([B,C,D],'connected')});
 const removed=await removeAgent(conn(A),B);
 await ended();
 answer('S8 B deleted',{removed:removed.state,...await states([C,D])},{removed:'removed',...all([C,D],'connected')});
 await off(C); await off(D);
 answer('S8 off for all',files().filter(path=>path.includes(key)),[]);
 // 9. An Agent signed in on its own before, then a second Agent.
 for(const profile of [C,E]) await add(profile,alone);
 await signIn(C,alone,beginAlone);
 await ended();
 const own=await states([C],alone); const asked=(await counts()).signIns;
 answer('S9 signed in alone, then shared',{own,shared:await join(alone,E),...await states([C,E],alone),signIns:(await counts()).signIns-asked},{own:{C:'connected'},shared:true,C:'connected',E:'connected',signIns:0});
 await removeAgent(conn(A),C); await removeAgent(conn(A),E);
 answer('S9 both deleted',files(),[]);
 if(bad) fail(`${bad} answer(s)`,'something else than recorded');
 console.log('every answer is as recorded');
});
