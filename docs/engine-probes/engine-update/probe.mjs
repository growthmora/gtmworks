// What an Engine holds, read the same way on the release before, on the new one, and on the release before again (run.sh).
import {readFileSync,writeFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {api,docker,engine,fail,main,makeProfile,manage,must,sleep,startRun,waitRun} from '../engine-stack/engine.mjs';
import {add,call,conn,consent,ended,start,state} from '../app-life/lib.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';
import {joinSignIn,shareSignIn} from '../../../lib/engine/app-sign-ins.mjs';
import {readSubscriptionAccounts,writeAccountOrder} from '../../../lib/engine/providers.mjs';

const step=process.argv[2], P=`ag-${'4864'.repeat(8)}`, scope=`?profile=${P}`, RUN='conv-from-before';
const say=(what,ok,got)=>{ console.log(`${ok?'ok ':'NOT'} ${what}${ok?'':`: ${JSON.stringify(got).slice(0,1500)}`}`); if(!ok) process.exitCode=1; };
const python=script=>docker('exec','-u','10000','-e','HERMES_HOME=/opt/data','-w','/opt/hermes',engine.container,'.venv/bin/python','-c',script);

// A private Conversation's socket, as gtmworks holds it: one Turn, and what the Agent answered.
async function turn(stored,text) {
 const ws=engineSocket({address:engine.run,managementAddress:engine.manage,key:engine.key},{path:'/api/ws',search:{token:engine.key}});
 const waiting=new Map(), done=[]; let id=0;
 await new Promise((resolve,reject)=>{
  ws.addEventListener('error',()=>reject(new Error('socket error')));
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { if(frame.params?.type==='gateway.ready') resolve(undefined); if(frame.params?.type==='message.complete') done.push(frame.params.payload); return; }
   waiting.get(frame.id)?.(frame); waiting.delete(frame.id);
  });
 });
 const ask=(method,params)=>new Promise((resolve,reject)=>{ const at=++id; waiting.set(at,frame=>frame.error?reject(new Error(`${method}: ${JSON.stringify(frame.error)}`)):resolve(frame.result)); ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params})); });
 await ask('client.capabilities',{server_requests:true});
 const open=/** @type {any} */(stored?await ask('session.resume',{session_id:stored,profile:P}):await ask('session.create',{profile:P,idempotency_key:'gtmworks:engine-update'}));
 await ask('prompt.submit',{session_id:open.session_id,text});
 for(const until=Date.now()+60000;!done.length;await sleep(100)) if(Date.now()>until) fail('a private Turn ends','nothing in 60 s');
 ws.close();
 return {stored:stored??open.stored_session_id??open.session_key,said:String(done[0].text)};
}
const words=async session=>(await must('its messages',manage(`/api/sessions/${encodeURIComponent(session)}/messages${scope}&order=oldest&limit=50`))).messages.map(one=>`${one.role}: ${one.content}`);
async function held({chat,job,card}) {
 const config=await must('its settings',manage(`/api/config${scope}&include_defaults=false`)), routine=await must('its Routine',manage(`/api/cron/jobs/${job}${scope}`)), {task}=await must('its Task',manage(`/api/plugins/kanban/tasks/${card}`));
 const pool=JSON.parse(python('import json; print(json.dumps([[e["id"], bool(e.get("gtmworks_off"))] for e in sorted(json.load(open("/opt/data/auth.json"))["credential_pool"]["openai-codex"], key=lambda e: e.get("gtmworks_place", 99))]))'));
 return {chat:await words(chat),run:await words(RUN),settings:{timezone:config.timezone,effort:config.agent?.reasoning_effort,personality:config.display?.personality,app:config.mcp_servers},
  soul:(await must('its instructions',manage(`/api/profiles/${P}/soul`))).content,memory:docker('exec',engine.container,'cat',`/opt/data/profiles/${P}/memories/MEMORY.md`),
  routine:{name:routine.name,prompt:routine.prompt,schedule:routine.schedule_display??routine.schedule,enabled:routine.enabled},card:{title:task.title,body:task.body,status:task.status},
  accounts:(await readSubscriptionAccounts({...conn('default')})).accounts?.map(one=>one.account),pool};
}
const answers=async()=>{ for(const until=Date.now()+240000;;await sleep(2000)) { const [run,management]=await Promise.all([api('/health').catch(()=>null),manage('/api/profiles').catch(()=>null)]); if(run?.status===200&&management?.status===200) return; if(Date.now()>until) fail('the Engine answers',`${run?.status} ${management?.status}`); } };
const same=(now,was)=>{ for(const key of Object.keys(was)) say(`${key} reads as it was`,isDeepStrictEqual(now[key],was[key]),{was:was[key],now:now[key]}); };
const run=async text=>{ const end=await waitRun(P,(await startRun(P,text,{session_id:RUN})).run_id); return end.status; };

await main(async()=>{
 await answers();
 console.log(`image ${docker('inspect','-f','{{.Config.Image}}',engine.container)}`);
 if(step==='seed') {
  await makeProfile(P);
  await must('change its settings',manage(`/api/config${scope}`,{method:'PUT',body:{config:{timezone:'Africa/Cairo',agent:{reasoning_effort:'high'},display:{personality:'concise'}}}}));
  await must('its instructions',manage(`/api/profiles/${P}/soul`,{method:'PUT',body:{content:'You write for a shop in Cairo.'}}));
  docker('exec','-u','10000',engine.container,'sh','-c',`mkdir -p /opt/data/profiles/${P}/memories; echo 'The shop opens at ten.' > /opt/data/profiles/${P}/memories/MEMORY.md`);
  const chat=(await turn(null,'REPLY the first answer, and write in English')).stored;
  if(await run('REPLY the Run answered')!=='completed') fail('a Run completes','it did not');
  const job=(await must('a Routine',manage(`/api/cron/jobs${scope}`,{method:'POST',body:{name:'Morning',prompt:'Say good morning.',schedule:'30 8 * * *',deliver:'local'}}))).id;
  const card=(await must('a Task',manage('/api/plugins/kanban/tasks',{method:'POST',body:{title:'Write the launch post',body:'For the shop.'}}))).task.id;
  python(`import base64,json
from hermes_cli.web_routers import oauth
part=lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")
for who in ("one","two"):
    token=part({"alg":"none"})+"."+part({"sub":who,"exp":4102444800,"email":who+"@example.com","https://api.openai.com/auth":{"chatgpt_account_id":who,"chatgpt_user_id":who}})+".t"
    oauth._codex_request_user_code=lambda httpx:{"user_code":"A","device_auth_id":"d","interval":0}
    oauth._codex_poll_authorization=lambda *a:{"authorization_code":"c","code_verifier":"v"}
    oauth._codex_exchange_tokens=lambda *a:{"access_token":token,"refresh_token":"r-"+who}
    sid,sess=oauth._new_oauth_session("openai-codex","device_code",profile=None)
    oauth._codex_full_login_worker(sid); assert sess["status"]=="approved",sess`);
  const accounts=(await readSubscriptionAccounts(conn('default'))).accounts.map(one=>one.account);
  say('two ChatGPT accounts are signed in',accounts.length===2,accounts);
  say('the second first, and the first off',(await writeAccountOrder(conn('default'),'openai-codex',[{account:accounts[1],off:false},{account:accounts[0],off:true}])).state==='written',accounts);
  await add(P,'shop','rot.shop'); await joinSignIn(conn(P),{app:'shop',profiles:[P]});
  const signed=await consent(P,'shop',await start(P,'shop','rot.shop')); await shareSignIn(conn(P),'shop');
  say('an App is signed in to, and called',signed.state==='approved'&&await call(P,'shop')===true,signed);
  const ids={chat,job,card}; writeFileSync(process.env.SAVED??'',JSON.stringify({ids,was:await held(ids)}));
  return;
 }
 const {ids,was}=JSON.parse(readFileSync(process.env.SAVED??'','utf8'));
 same(await held(ids),was);
 // The App's access token has ended by now, so its sign-in is renewed by this release.
 await ended();
 if(step==='forward') {
  say('the App is still signed in to',(await state(P,'shop'))==='connected',await state(P,'shop'));
  say('and an Agent calls it',await call(P,'shop')===true,'no');
 }
 const {said}=await turn(ids.chat,`REPLY answered ${step}`);
 say('a Turn goes on with the old Conversation',said===`answered ${step}`,said);
 const all=await words(ids.chat);
 say('which holds the words from before and the new ones, and nothing else',isDeepStrictEqual(all.slice(0,was.chat.length),was.chat)&&all.length===was.chat.length+2,all);
 say('a Run goes on with its session',await run(`REPLY ${step}`)==='completed','not completed');
});
