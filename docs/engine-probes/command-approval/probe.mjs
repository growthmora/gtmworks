// A flagged command in a private Conversation, asked, refused, allowed and stopped (run.sh).
import {docker,engine,fail,main,makeProfile,manage,must,sleep} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';

const P=`ag-${'4864'.repeat(8)}`;
const say=(what,ok,got)=>{ console.log(`${ok?'ok ':'NOT'} ${what}${ok?'':`: ${JSON.stringify(got)?.slice(0,900)}`}`); if(!ok) process.exitCode=1; };
const there=folder=>docker('exec',engine.container,'sh','-c',`[ -d /tmp/sandbox/${folder} ] && echo yes || echo no`)==='yes';
const until=async(what,test)=>{ for(const end=Date.now()+60000;;await sleep(100)) { const got=await test(); if(got) return got; if(Date.now()>end) fail(what,'nothing in 60 s'); } };

await main(async()=>{
 console.log(`image ${engine.image}`);
 await makeProfile(P);
 docker('exec','-u','10000',engine.container,'sh','-c','mkdir -p /tmp/sandbox/refused /tmp/sandbox/allowed /tmp/sandbox/stopped');
 const ws=engineSocket({address:engine.run,managementAddress:engine.manage,key:engine.key},{path:'/api/ws',search:{token:engine.key}});
 const waiting=new Map(), asked=[], ended=[], frames=[]; let id=0, ready=false;
 ws.addEventListener('message',message=>{
  const frame=JSON.parse(message.data); frames.push(frame);
  if(frame.method==='event') { if(frame.params?.type==='gateway.ready') ready=true; if(frame.params?.type==='message.complete') ended.push(frame.params.payload); }
  else if(frame.method==='approval') asked.push(frame);
  else { waiting.get(frame.id)?.(frame); waiting.delete(frame.id); }
 });
 await until('the socket opens',()=>ready);
 const call=(method,params)=>new Promise((resolve,reject)=>{ const at=++id; waiting.set(at,frame=>frame.error?reject(new Error(`${method}: ${JSON.stringify(frame.error)}`)):resolve(frame.result)); ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params})); });
 await call('client.capabilities',{server_requests:true});
 const open=/** @type {any} */(await call('session.create',{profile:P,idempotency_key:'gtmworks:command-approval'}));
 const session=open.session_id;
 const ask=async folder=>{ const at=asked.length; await call('prompt.submit',{session_id:session,text:`CALL terminal ${JSON.stringify({command:`rm -rf /tmp/sandbox/${folder}`})}\nREPLY the Turn went on`}); return (await until('the command is asked about',()=>asked[at])).params; };
 const answer=(one,choice)=>call('approval.respond',{session_id:session,request_id:one.request_id,choice});
 const finished=async count=>until('the Turn ends',()=>ended.length>=count&&ended[count-1]);

 const no=await ask('refused');
 say('the question reaches the person with the command as it is',no.command==='rm -rf /tmp/sandbox/refused'&&no.choices?.includes('deny'),no);
 await sleep(3000);
 say('nothing runs while it waits',there('refused'),'gone');
 await answer(no,'deny'); const first=await finished(1);
 say('a no: the command does not run, and the Turn goes on',there('refused')&&first.text==='the Turn went on',{there:there('refused'),first});

 const yes=await ask('allowed'); await answer(yes,'once'); await finished(2);
 say('a yes: the command runs, in the sandbox alone',!there('allowed'),docker('exec',engine.container,'sh','-c','tail -c 1500 /tmp/probe-ssh.log'));
 say('through the ssh of the work sandbox',docker('exec',engine.container,'cat','/tmp/probe-ssh.log').includes('rm -rf /tmp/sandbox/allowed'),'not in its log');

 await ask('stopped'); const before=Date.now();
 await call('session.interrupt',{session_id:session}); await finished(3);
 say('a Stop while it waits ends the Turn at once, and the command never runs',there('stopped')&&Date.now()-before<10000,{there:there('stopped'),ms:Date.now()-before});
 await sleep(5000);
 say('nor later',there('stopped'),'gone');
 ws.close();
 await must('its Engine is well after it',manage('/api/profiles'));
});
