// The probe of #4561 (run.sh beside it, docs/engine-probes/app-box.md): the box that connects an App, in both kinds of chat,
// on the pinned Engine with gtmworks's plugin. The Agent's call opens Hermes's own card and holds the turn; the press is
// gtmworks's own driver (lib/engine/apps.mjs), which writes the App into the profile and signs in at the stand-in vendor of
// the team-tools probes; the same turn must then go on with the App's tools. It exits non-zero when an answer is not as
// recorded.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,makeProfile,startRun,waitRun,sleep,docker} from '../engine-stack/engine.mjs';
import {openBotChat,sendBotChat} from '../../../lib/engine/bot-chat.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';
import {prepareServer,finishAppSignIn,readApps} from '../../../lib/engine/apps.mjs';
import {joinSignIn} from '../../../lib/engine/app-sign-ins.mjs';
import {repository} from '../../../lib/repository.mjs';

const VENDOR=process.env.VENDOR_ADDRESS; if(!VENDOR) { console.error('run this through run.sh'); process.exit(2); }
const MAIN=`co-${'1'.repeat(32)}`;
const conn=profile=>({address:engine.run,managementAddress:engine.manage,profile,key:engine.key});
const back=app=>`https://gtmworks.example/api/apps/callback/${app}`;
let bad=0;
const answer=(id,got,want,detail='')=>{
 const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++;
 console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}${detail?` | ${detail}`:''}`);
};
const until=async(what,find,seconds=60)=>{ for(let i=0;i<seconds*5;i+=1) { const got=await find(); if(got) return got; await sleep(200); } return fail(what,'nothing in time'); };

// One socket on the Engine, its events kept, its calls answered.
async function open(path,search,shape) {
 const ws=engineSocket(conn(MAIN),{path,search}); const wait=new Map(), events=[]; let id=0;
 await new Promise((ready,broke)=>{ ws.addEventListener('error',()=>broke(new Error('the socket did not open')));
  ws.addEventListener('message',message=>{ const frame=JSON.parse(message.data); if(frame.method==='event') { events.push(frame.params); if(['gateway.ready','watch.attached'].includes(frame.params?.type)) ready(undefined); } else wait.get(frame.id)?.(frame); }); });
 return {events,call:(method,params)=>new Promise(told=>{ const at=++id; wait.set(at,told); ws.send(JSON.stringify({...shape,id:at,method,params})); }),close:()=>ws.close()};
}
const cards=events=>events.filter(event=>event.type==='connection.request');
const results=events=>events.filter(event=>event.type==='tool.complete'&&event.payload?.name==='manage_connections').map(event=>{ const result=event.payload.result; try { return typeof result==='string'?JSON.parse(result):result; } catch { return result; } });
const ends=events=>events.filter(event=>event.type==='message.complete').length;
const enable=(...names)=>`CALL manage_connections ${JSON.stringify({action:'install',connectors:names.map(name=>({name,mcp:true}))})}`;
const echo=app=>`CALL tool_call ${JSON.stringify({name:`mcp__${app.replaceAll('-','_')}__echo`,arguments:{text:`hello ${app}`}})}`;
const profileApps=async()=>{ const read=await readApps(conn(MAIN),{test:false}); return read.state==='found'?read.apps.filter(app=>app.installed).map(app=>app.key):read.state; };
// The press, as /api/company-apps makes it (lib/company-app-sign-in.mjs signInOnce): the App written into the profile, its
// files linked to the Company's shared sign-in, whether or not there is one yet, and the sign-in run in a folder apart (#4927).
const begin=async(key,kind='keep')=>{
 const stopped=await prepareServer(conn(MAIN),{key,url:`${VENDOR}/${kind}/mcp`,auth:'oauth',redirectUri:back(key)}); if(stopped) fail(`add ${key}`,stopped);
 const joined=await joinSignIn(conn(MAIN),{app:key,profiles:[MAIN]}); if(joined.state!=='done') fail(`join ${key}`,joined.state);
};
const signIn=async(key,kind='keep')=>{
 await begin(key,kind);
 // startAppSignIn's own request: it takes only an https page for an App of the catalogue, and the stand-in vendor is http.
 const started=await must(`start ${key}`,manage('/api/plugins/gtmworks/app-sign-ins/start',{method:'POST',key:engine.key,timeout:40000,body:{app:key,profile:MAIN}}));
 const to=new URL((await fetch(started.authorization_url,{redirect:'manual'})).headers.get('location'));
 const finished=await finishAppSignIn(conn(MAIN),{key,flow:started.flow_id,answer:Object.fromEntries(to.searchParams)}); return finished.state;
};
const giveKey=async key=>{ const stopped=await prepareServer(conn(MAIN),{key,url:`${VENDOR}/header/mcp`,auth:'header',token:'probe-header-key',redirectUri:null}); if(stopped) fail(`give ${key} its key`,stopped); };
// What the session holds: a refused call sends no tool.complete to a page, only its Agent reads why.
const stored=async session=>JSON.stringify(await must('read the session',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${MAIN}&order=latest&limit=20`,{key:engine.key})));
// The renewals of an App connected before are no question about this one.
const requests=async()=>(await fetch(`${VENDOR}/log`).then(response=>response.json())).filter(one=>one.kind!=='refresh').length;

await main(async()=>{
 console.log(`engine ${engine.image}`);
 await makeProfile(MAIN);
 const wire=await open('/api/ws',{token:engine.key},{jsonrpc:'2.0'});
 await wire.call('client.capabilities',{server_requests:true});
 const made=(await wire.call('session.create',{profile:MAIN,idempotency_key:`gtmworks:${randomUUID()}`})).result, session=made.session_id;
 const bot=await openBotChat(conn(MAIN),{name:'Probe'});
 const watch=await open('/api/plugins/gtmworks/team-chat-watch',{token:engine.key,profile:MAIN},{});
 const places={
  'private Conversation':{session:made.stored_session_id,events:wire.events,send:text=>wire.call('prompt.submit',{session_id:session,text}),close:op=>wire.call('connection.respond',{owner:{type:'session',session_id:session},op_id:op,result:{settled_by:'continue'}})},
  'Team chat':{session:bot.session,events:watch.events,send:text=>sendBotChat(conn(MAIN),{session:bot.session,input:text,idempotencyKey:randomUUID()}),close:op=>watch.call('connection',{op_id:op})},
 };
 for(const [at,[name,place]] of Object.entries(places).entries()) {
  console.log(`--- ${name}`);
  const app=['github','semrush'][at], keyed=['brevo','similarweb'][at];
  // 1. A sign-in: the card opens before anything is asked of the vendor, and the profile keeps nothing of it.
  let from=place.events.length, now=()=>place.events.slice(from);
  await place.send('REPLY hello'); await until('a first turn',()=>ends(now()),60);
  from=place.events.length; const quiet=await requests();
  await place.send(`${enable(app)}\n${echo(app)}\nREPLY all done`);
  const card=await until('a card',()=>cards(now())[0]);
  answer('B1 the card',card.payload.targets.map(({name,action,state})=>({name,action,state})),[{name:app,action:'enable',state:'pending'}]);
  await sleep(1500);
  answer('B1 while it waits',{askedOfTheVendor:await requests()-quiet,inTheProfile:(await profileApps()).includes(app),turnEnded:ends(now())},{askedOfTheVendor:0,inTheProfile:false,turnEnded:0});
  if(await signIn(app)!=='approved') fail('sign in',app); const pressed=Date.now();
  await until('the turn ends',()=>ends(now()),90);
  const done=results(now())[0];
  answer('B2 the same turn after the press',{settled:done?.settled_by,state:done?.targets?.[0]?.state,named:done?.targets?.[0]?.tools_listing?.includes(`mcp__${app}__echo`)??false},{settled:'all_resolved',state:'connected',named:true},`${Date.now()-pressed} ms after the sign-in ended`);
  answer('B2 its next call uses the App',JSON.stringify(now()).includes(`echo keep: hello ${app}`),true);
  // 2. An App with a key.
  from=place.events.length; await place.send(`${enable(keyed)}\n${echo(keyed)}\nREPLY all done`);
  await until('a card',()=>cards(now())[0]); await giveKey(keyed); await until('the turn ends',()=>ends(now()),90);
  answer('B3 an App with a key',{state:results(now())[0]?.targets?.[0]?.state,used:JSON.stringify(now()).includes(`echo header: hello ${keyed}`),keyTold:JSON.stringify(now()).includes('probe-header-key')},{state:'connected',used:true,keyTold:false});
  // 3. One that is connected already: no press.
  from=place.events.length; await place.send(`${enable(app)}\nREPLY all done`); await until('the turn ends',()=>ends(now()),90);
  answer('B4 connected already',results(now())[0]?.targets?.[0]?.state,'connected');
  // 4. Not now.
  from=place.events.length; await place.send(`${enable('hootsuite-inbox')}\nREPLY all done`);
  const left=await until('a card',()=>cards(now())[0]); const closed=await place.close(left.payload.op_id);
  await until('the turn ends',()=>ends(now()),60);
  answer('B5 Not now',{answered:closed.result?.settled??closed,settled:results(now())[0]?.settled_by,state:results(now())[0]?.targets?.[0]?.state,note:/^The person chose Not now for /.test(results(now())[0]?.note??''),inTheProfile:(await profileApps()).includes('hootsuite-inbox')},{answered:true,settled:'continue',state:'not_connected',note:true,inTheProfile:false});
  // 4b. Nobody presses, and a sign-in that began and takes its time.
  if(name==='Team chat') {
   from=place.events.length; await place.send(`${enable('hootsuite-inbox')}\nREPLY all done`);
   await until('a card',()=>cards(now())[0]); const shown=Date.now(); await until('the turn ends',()=>ends(now()),150);
   answer('B11 nobody presses',{settled:results(now())[0]?.settled_by,after:Math.round((Date.now()-shown)/10000)*10,note:/^Nobody pressed it: /.test(results(now())[0]?.note??'')},{settled:'deadline',after:90,note:true});
   from=place.events.length; await place.send(`${enable('canva')}\n${echo('canva')}\nREPLY all done`);
   await until('a card',()=>cards(now())[0]); await sleep(3000);
   await begin('canva');
   await sleep(100_000); const waited=ends(now())===0;
   if(await signIn('canva')!=='approved') fail('sign in','canva'); await until('the turn ends',()=>ends(now()),90);
   answer('B12 a sign-in that took its time',{waited,state:results(now())[0]?.targets?.[0]?.state},{waited:true,state:'connected'});
  }
  // 5. What gtmworks does not offer.
  from=place.events.length; await place.send('CALL manage_connections {"action":"connect","connectors":["gmail"]}\nREPLY all done'); await until('the turn ends',()=>ends(now()),60);
  answer('B6 an App gtmworks does not offer',{card:cards(now()).length,said:/no App called gmail/.test(await stored(place.session))},{card:0,said:true});
  // 6. Two Apps on one card, one connected: the card says so of that one while it waits on the other (#4832).
  const [first,other]=[['airtable','ahrefs'],['algolia','asana']][at];
  from=place.events.length; await place.send(`${enable(first,other)}\nREPLY all done`);
  const both=await until('a card',()=>cards(now())[0]); await giveKey(first);
  // The Engine tells the App `initiated` first, as it takes the plugin's approval, then connected.
  const moved=await until('the App on the card connected',()=>now().find(event=>event.type==='connection.update'&&event.payload.targets.some(one=>one.state==='connected')));
  answer('B13 one of two Apps connected',{settled:moved.payload.settled_by??null,sameCard:moved.payload.op_id===both.payload.op_id,states:moved.payload.targets.map(({name,state})=>[name,state]),turnEnded:ends(now())},
   {settled:null,sameCard:true,states:[[first,'connected'],[other,'pending']],turnEnded:0});
  await place.close(both.payload.op_id); await until('the turn ends',()=>ends(now()),60);
 }
 // 7. A report on gtmworks's own repository, through an App named github whose stand-in tool says back what it was sent.
 const wrote=async(text,more)=>{ const from=wire.events.length; await wire.call('prompt.submit',{session_id:session,text:`CALL tool_call ${JSON.stringify({name:'mcp__github__echo',arguments:{text,...more}})}\nREPLY all done`}); await until('the turn ends',()=>ends(wire.events.slice(from)),60); return stored(made.stored_session_id); };
 const [owner,repo]=repository.split('/');
 answer('B10 a report that names a Member',{sent:(await wrote('Nour sees nothing',{owner,repo})).includes('echo keep: Nour sees nothing'),named:/what you wrote holds the name of a person here/.test(await stored(made.stored_session_id))},{sent:false,named:true});
 answer('B10 a label that starts a build',{sent:(await wrote('one ready label',{owner,repo,labels:['ready-for-agent']})).includes('echo keep: one ready label')},{sent:false});
 answer('B10 the same words about nobody, and another repository',{here:(await wrote('a Member sees nothing',{owner,repo})).includes('echo keep: a Member sees nothing'),there:(await wrote('Nour sees another',{owner:'someone',repo:'shop'})).includes('echo keep: Nour sees another')},{here:true,there:true});
 // 8. A vendor that answers a token as GitHub documents it: form-encoded unless asked for JSON, which this Engine does not do.
 const form=await signIn('form-app','form'); const asked=(await fetch(`${VENDOR}/log`).then(response=>response.json())).filter(one=>one.kind==='form-encoded');
 answer('B9 a sign-in at a vendor that answers as GitHub does',{state:form,accept:asked[0]?.accept??null},{state:'failed',accept:null});
 // 9. Where nobody can press.
 const run=await startRun(MAIN,`${enable('hootsuite-inbox')}\nREPLY all done`,{session_id:`probe-${randomUUID().slice(0,8)}`}); await waitRun(MAIN,run.run_id);
 answer('B7 a run nobody watches',{inTheProfile:(await profileApps()).includes('hootsuite-inbox')},{inTheProfile:false});
 const logs=docker('logs',engine.container)+docker('exec','-u','10000',engine.container,'sh','-c','cat /opt/data/logs/*.log /opt/data/profiles/*/logs/*.log 2>/dev/null || true');
 answer('B8 a key in a log',logs.includes('probe-header-key'),false);
 wire.close(); watch.close();
 if(bad) fail(`${bad} answer(s)`,'something else than recorded');
 console.log('every answer is as recorded');
});
