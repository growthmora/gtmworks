// The probe of #4621 (`run.sh loopback`, docs/engine-probes/shared-app-sign-in.md): a vendor that registers an App only with
// a way back on the person's own computer (`/loop`), and one that takes none (`/shut`). Each step is gtmworks's own driver;
// the person's side is this script, which opens the vendor's page and carries the address it ends on.
import {engine,main,fail,makeProfile} from '../engine-stack/engine.mjs';
import {prepareServer,startAppSignIn,finishAppSignIn,testServer,readWayBack,writeWayBack} from '../../../lib/engine/apps.mjs';
import {joinSignIn,shareSignIn} from '../../../lib/engine/app-sign-ins.mjs';
import {loopbackAnswer,loopbackBack} from '../../../lib/app-loopback.mjs';

const VENDOR=process.env.VENDOR_ADDRESS;
if(!VENDOR) { console.error('run this through run.sh'); process.exit(2); }
const A=`co-${'1'.repeat(32)}`, B=`ag-${'b'.repeat(32)}`;
const conn=profile=>({address:engine.run,managementAddress:engine.manage,profile,key:engine.key});
const back=app=>`https://gtmworks.example/api/apps/callback/${app}`;
let bad=0;
/** @param {string} id @param {unknown} got @param {unknown} want */
const answer=(id,got,want)=>{ const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++; console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}`); };
// What the Engine's own test says of an App, with none of gtmworks's reading of it.
const raw=async app=>{ const said=await fetch(`${engine.manage}/api/mcp/servers/${app}/test?profile=${A}`,{method:'POST',headers:{Authorization:`Bearer ${engine.key}`}}).then(response=>response.json()); return String(said.error??'ok').replace(/\s+/g,' ').slice(0,200); };
const add=async(profile,app,mode)=>{ const stopped=await prepareServer(conn(profile),{key:app,url:`${VENDOR}/${mode}/mcp`,auth:'oauth',redirectUri:back(app)}); if(stopped) fail(`add ${app}`,stopped); };
const start=(app,way,mode)=>startAppSignIn(conn(A),app,way,{url:`${VENDOR}/${mode}/mcp`,auth:'oauth',prepared:true});
const refusal=started=>[started.state,started.reason,/invalid_redirect_uri/.test(started.detail??'')];

await main(async()=>{
 await makeProfile(A); await makeProfile(B);
 for(const profile of [A,B]) await add(profile,'probe-loop','loop');
 await joinSignIn(conn(A),{app:'probe-loop',profiles:[A,B]});
 answer('L1 gtmworks\'s own way back',refusal(await start('probe-loop',back('probe-loop'),'loop')),['vendorRefused','redirect',true]);
 answer('L1 the Engine\'s own test after it',/no cached tokens found|no token found/i.test(await raw('probe-loop')),true);
 answer('L1 as gtmworks reads it',await testServer(conn(A),'probe-loop'),{state:'waiting',tools:[]});
 for(const profile of [A,B]) await writeWayBack(conn(profile),'probe-loop',loopbackBack);
 const started=await start('probe-loop',await readWayBack(conn(A),'probe-loop'),'loop');
 answer('L2 the loopback one, at once',[started.state,new URL(started.url??'http://none').searchParams.get('redirect_uri')],['started',loopbackBack]);
 answer('L2 a list read while it is open',await testServer(conn(A),'probe-loop'),{state:'waiting',tools:[]});
 const last=(await fetch(started.url,{redirect:'manual'})).headers.get('location');
 const read=loopbackAnswer(last);
 answer('L3 another state',await finishAppSignIn(conn(A),{key:'probe-loop',flow:started.flow,answer:{...read,state:'another'}}),{state:'expired'});
 answer('L3 the last page\'s address',await finishAppSignIn(conn(A),{key:'probe-loop',flow:started.flow,answer:read}),{state:'approved'});
 await shareSignIn(conn(A),'probe-loop');
 answer('L3 each Agent',[(await testServer(conn(A),'probe-loop')).state,(await testServer(conn(B),'probe-loop')).state],['connected','connected']);
 await add(A,'probe-shut','shut');
 answer('L4 a vendor that takes neither: ours',refusal(await start('probe-shut',back('probe-shut'),'shut')),['vendorRefused','redirect',true]);
 await writeWayBack(conn(A),'probe-shut',loopbackBack);
 answer('L4 and the loopback one',refusal(await start('probe-shut',loopbackBack,'shut')),['vendorRefused','redirect',true]);
 answer('L4 the App after it',await testServer(conn(A),'probe-shut'),{state:'waiting',tools:[]});
 if(bad) fail(`${bad} answer(s)`,'something else than recorded');
 console.log('every answer is as recorded');
});
