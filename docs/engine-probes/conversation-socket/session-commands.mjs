// Probe of #1509: a command's arguments completed, and the typed session commands `/steer`, `/queue`, `/undo` and `/retry`,
// on the management listener's JSON-RPC socket (/api/ws) as Hermes Desktop drives them (apps/desktop/src/app/chat/composer
// hooks/use-slash-completions.ts, and app/session/hooks/use-prompt-actions/slash-session-commands.ts in the pinned
// v0.23.0): `complete.slash` with the words typed after a command, and `slash.exec` for each of the four. On a throwaway
// Engine of the pinned image with the fake model; run it through session-commands.sh beside it. It prints one line per
// answer, with no ids and no times in it, so two runs print the same lines.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,makeProfile,sleep} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';

const PROFILE='chat';
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const say=line=>console.log(line);
const answer=(id,label,value)=>say(`${id} ${label}: ${value}`);
const mark=()=>`probe ${randomUUID().slice(0,8)}`;
const plain=value=>String(value??'').replace(/\b[0-9a-f]{8}\b/g,'<id>').replace(/\b\d{8}_\d{6}_[0-9a-f]+\b/g,'<session>')
 .replace(/probe [0-9a-f-]{8}/g,'<marker>').replace(/\s*\n\s*/g,' | ').trim();
const short=(value,most=160)=>{ const text=plain(value); return text.length>most?`${text.slice(0,most)}…`:text; };
const errorOf=got=>got.error?`error ${got.error.code}: ${short(got.error.message,160)}`:null;

function openSocket() {
 const ws=engineSocket(connection,{path:'/api/ws',search:{token:engine.key}});
 const waiting=new Map(); const events=[]; let id=0;
 const ready=new Promise((resolve,reject)=>{
  ws.addEventListener('error',()=>reject(new Error('socket error')));
  ws.addEventListener('close',event=>reject(new Error(`socket closed ${event.code}`)));
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { events.push(frame.params); if(frame.params?.type==='gateway.ready') resolve(frame.params); return; }
   if(frame.method) return;
   waiting.get(frame.id)?.(frame); waiting.delete(frame.id);
  });
 });
 const call=(method,params={},timeout=60000)=>new Promise((resolve,reject)=>{
  const at=++id;
  // The timer goes with its answer, or it keeps Node alive after the socket is closed: the last call waits 90 s.
  const timer=setTimeout(()=>{ if(waiting.delete(at)) reject(new Error(`${method}: no answer in ${timeout/1000} s`)); },timeout);
  waiting.set(at,frame=>{ clearTimeout(timer); resolve(frame); });
  ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
 });
 const must=async(method,params,timeout)=>{ const got=await call(method,params,timeout); if(got.error) fail(method,JSON.stringify(got.error)); return got.result; };
 const event=async(type,session,{from=0,match=()=>true,timeout=120000}={})=>{
  const until=Date.now()+timeout;
  for(;;) {
   const found=events.slice(from).find(each=>each.type===type&&each.session_id===session&&match(each.payload??{}));
   if(found) return found.payload??{};
   if(Date.now()>until) fail(`${type} on ${session}`,`none in ${timeout/1000} s`);
   await sleep(100);
  }
 };
 const close=()=>new Promise(resolve=>{ ws.addEventListener('close',()=>resolve(),{once:true}); setTimeout(resolve,3000); ws.close(); });
 return {ready,call,must,event,events,close};
}

const turn=async(socket,session,text)=>{
 const from=socket.events.length;
 await socket.must('prompt.submit',{session_id:session,text});
 return socket.event('message.complete',session,{from});
};
const history=async(socket,session)=>((await socket.must('session.history',{session_id:session})).messages??[])
 .filter(message=>message.role==='user'||message.role==='assistant').map(message=>`${message.role} "${short(message.text,40)}"`).join(', ');

await main(async()=>{
 say(`engine ${engine.image}`);
 const have=await must('list profiles',manage('/api/profiles'));
 if(!(Array.isArray(have)?have:have.profiles).some(row=>row.name===PROFILE)) await makeProfile(PROFILE);
 const socket=openSocket();
 await socket.ready;
 await socket.must('client.capabilities',{server_requests:true});
 const made=await socket.must('session.create',{profile:PROFILE});
 const live=made.session_id;

 say('--- 21. a command\'s arguments, and the typed session commands');
 // 1. Arguments: complete.slash with the words after a command, as the box asks while they are typed.
 const complete=async(id,text)=>{
  const got=await socket.call('complete.slash',{session_id:live,text});
  const items=got.result?.items??[];
  answer(id,`complete.slash {text: "${text}"} answers`,errorOf(got)??`${items.length} items, replace_from ${got.result?.replace_from}; ${items.slice(0,8).map(item=>`${item.text} (${item.kind}${item.meta?`, "${short(item.meta,40)}"`:''})`).join(', ')}`);
  return items;
 };
 await complete('21.1','/personality ');
 await complete('21.2','/skills ');
 await complete('21.3','/skills ap');
 await complete('21.4','/reasoning ');
 await complete('21.5','/resume ');
 await complete('21.6','/goal ');
 await complete('21.7','/undo ');
 // Every built-in of the catalogue, each asked for what follows it: the commands whose arguments the Engine completes.
 const catalog=await socket.must('commands.catalog',{session_id:live});
 const builtIns=(catalog.categories??[]).filter(category=>!['Plugin commands','User commands'].includes(category.name)).flatMap(category=>category.pairs.map(pair=>pair[0]));
 const completing=[];
 for(const name of builtIns) {
  const got=await socket.call('complete.slash',{session_id:live,text:`${name} `});
  if((got.result?.items??[]).length) completing.push(`${name} (${got.result.items.length})`);
 }
 answer('21.8','the built-ins whose arguments complete',`${completing.length} of ${builtIns.length}: ${completing.join(', ')}`);
 await complete('21.9','/launch ');

 // 2. The four typed commands, with slash.exec, as the Desktop's legacy path and the TUI run them.
 const exec=async(id,command)=>{
  const got=await socket.call('slash.exec',{session_id:live,command},90000);
  const result=got.result??{};
  answer(id,`slash.exec {command: "${plain(command)}"} answers`,errorOf(got)??(result.type?`type ${result.type}; ${Object.keys(result).join(', ')}; message "${short(result.message,100)}"${result.notice?`; notice "${short(result.notice,160)}"`:''}`:`output "${short(result.output,200)}"`));
  return got;
 };
 await exec('21.10','/undo');
 await exec('21.11','/retry');
 await exec('21.12','/steer');
 await exec('21.13','/queue');
 await exec('21.14','/steer turn left now');
 await turn(socket,live,`${mark()}\nREPLY first answer`);
 await turn(socket,live,`${mark()} second ask\nREPLY second answer`);
 answer('21.15','the session holds',await history(socket,live));
 // While a Turn runs: it holds a tool call, so a steer has a Step to land after.
 const from=socket.events.length;
 await socket.must('prompt.submit',{session_id:live,text:`${mark()} third ask\nDELAY 4\nCALL skills_list {}\nREPLY third answer`});
 await socket.event('message.start',live,{from});
 await sleep(1000);
 await exec('21.16','/steer turn left now');
 await exec('21.17','/queue after this one');
 await exec('21.18','/undo');
 await exec('21.19','/retry');
 const ended=await socket.event('message.complete',live,{from});
 answer('21.20','the running Turn ends',`"${short(ended.text,80)}", status ${ended.status??'none'}`);
 await sleep(1500);
 answer('21.21','the session holds',await history(socket,live));
 const retried=socket.events.length;
 const retry=await exec('21.22','/retry');
 answer('21.23','the session holds after /retry, before its message is sent',await history(socket,live));
 // What /retry sent of its own is read before its message is sent, so the next Turn's events are not counted as its.
 const ofItsOwn=socket.events.slice(retried).filter(each=>each.session_id===live).map(each=>each.type).filter((type,at,all)=>all.indexOf(type)===at).join(', ')||'none';
 if(retry.result?.message) await turn(socket,live,retry.result.message);
 answer('21.24','after its message is sent as the next Turn',await history(socket,live));
 answer('21.25','events /retry sent of its own',ofItsOwn);
 await exec('21.26','/undo');
 answer('21.27','the session holds after /undo',await history(socket,live));
 await exec('21.28','/undo 9');
 answer('21.29','the session holds after /undo 9',await history(socket,live));
 await exec('21.30','/undo two');
 await exec('21.31','/steer idle words');
 await socket.close();
});
