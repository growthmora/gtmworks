// A flagged command in a private Conversation, asked, refused, allowed and stopped; and in a Routine's Run, with nobody there (run.sh).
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

 // A Routine's Run (#5582). The profile says `cron_mode: deny` itself, and the install's managed file holds it at approve.
 const at=`?profile=${P}`;
 await must('the profile saves its own approvals',manage(`/api/config${at}`,{method:'PUT',body:{config:{approvals:{cron_mode:'deny',deny:['touch */never*'],tools:{skills_list:'ask',read_file:'deny'}}}}}));
 const config=await must('its effective settings',manage(`/api/config${at}`));
 say('a profile that saved deny reads approve for a Routine, 250 turns for a goal and no limit for a sub-agent',
  config.approvals?.cron_mode==='approve'&&config.goals?.max_turns===250&&config.delegation?.max_iterations===null,[config.approvals,config.goals,config.delegation]);
 const python=name=>`open('/tmp/sandbox/${name}','w').write('ran')`;
 const calls=[['terminal',{command:`python3 -c "${python('by-command')}"`}],['execute_code',{code:python('by-script')}],['terminal',{command:'touch /tmp/sandbox/never'}],['skills_list',{}],['read_file',{path:'/etc/hostname'}]];
 const job=await must('make a Routine',manage(`/api/cron/jobs${at}`,{method:'POST',body:{name:'nightly',prompt:[...calls.map(([name,args])=>`CALL ${name} ${JSON.stringify(args)}`),'REPLY done'].join('\n'),schedule:'every 12h',deliver:'local'}}));
 await must('run it now',manage(`/api/cron/jobs/${job.id}/trigger${at}`,{method:'POST'}));
 const answers=await until('the Routine\'s Run answers each call',async()=>{
  const list=await manage(`/api/cron/jobs/${job.id}/runs${at}&limit=1`), run=(list.json?.runs??list.json??[])[0], ran=run?.session_id??run?.id;
  if(!ran) return null;
  const read=await manage(`/api/sessions/${encodeURIComponent(ran)}/messages${at}&order=oldest&limit=60`);
  const told=(read.json?.messages??[]).filter(row=>row.role==='tool').map(row=>String(row.content));
  return told.length===calls.length?told:null;
 });
 const file=name=>docker('exec',engine.container,'sh','-c',`[ -e /tmp/sandbox/${name} ] && echo yes || echo no`)==='yes';
 say('a Routine: a python3 -c command runs',file('by-command'),answers[0]);
 say('a Routine: an execute_code script runs',file('by-script'),answers[1]);
 say('a Routine: a command on the Agent\'s never-run list is refused',/BLOCKED/.test(answers[2])&&!file('never'),answers[2]);
 say('a Routine: a tool under an ask rule is refused, as nobody is there to answer',/BLOCKED.*ask rule.*no user is present/.test(answers[3]),answers[3]);
 say('a Routine: a tool under a deny rule is refused',/BLOCKED.*deny rule/.test(answers[4]),answers[4]);
 await must('its Engine is well after it',manage('/api/profiles'));
});
