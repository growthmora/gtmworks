// The probe of #5604 (run.sh beside it): what the pinned Engine keeps of a model and a thinking level picked on one session, driven
// by gtmworks's own code (lib/engine/turns/choice.mjs) where that is what a person's pick runs, and by the bare socket where the
// question is what the Engine does without it. Each line is checked, and says so.
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {docker,engine,fail,main,makeProfile,manage,must,restartEngine,sleep} from '../engine-stack/engine.mjs';
import {readModels} from '../../../lib/engine/models.mjs';
import {readSessionRuntime} from '../../../lib/engine/sessions.mjs';
import {choose,forgetTurns,openTurns,readChoice,sendTurn,turnEvents} from '../../../lib/engine/turns.mjs';
import {chatOf} from '../../../lib/engine/turns/chats.mjs';
import {call} from '../../../lib/engine/turns/socket.mjs';

const PROFILE='choice'; const everyone=rows=>rows;
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage,profile:PROFILE};
const config=(keys='')=>`model:
  provider: stand-in
  default: model-a
  persist_switch_by_default: true
agent:
  reasoning_effort: low
providers:
  stand-in:
    name: Stand-in
    base_url: http://fake-model:8080/v1
    api_key: fake-model-key
    models:
      model-a: {context_length: 128000}
      model-b: {context_length: 128000}
      model-c: {context_length: 128000, reasoning_efforts: [low, high]}
${keys}`;
const place=`/opt/data/profiles/${PROFILE}/config.yaml`;
const writeConfig=text=>execFileSync('docker',['exec','-i','-u','10000',engine.container,'sh','-c',`cat > ${place}`],{input:text});
const readConfig=()=>docker('exec',engine.container,'cat',place);
const line=(id,question,answer,want)=>{ const got=JSON.stringify(answer); console.log(`${id} ${question}: ${got}`); if(got!==JSON.stringify(want)) fail(`${id} is ${JSON.stringify(want)}`,got); };

/** A Conversation of gtmworks's, one Turn in. */
async function conversation() {
 const id=randomUUID(); const opened=await openTurns(connection,{conversation:id,session:null});
 if(opened.state!=='open') fail('a session is made',JSON.stringify(opened));
 const at={conversation:id,session:opened.session};
 const chat={...at,
  open:async()=>{ const state=(await openTurns(connection,{...at,resumeOnly:true})).state; if(state!=='open') fail('the session is resumed',state); },
  // The model and the level the stand-in was asked for by the Turn's own call.
  turn:async()=>{
   const mark=`m-${randomUUID().slice(0,8)}`; const sent=await sendTurn({conversation:id,text:`${mark}\nREPLY ok`});
   const until=Date.now()+60000; while(!turnEvents(id,0).some(event=>event.kind==='end'&&event.turn===sent.turn)) { if(Date.now()>until) fail('the Turn ends',JSON.stringify(sent)); await sleep(100); }
   const kept=await (await fetch(`${process.env.MODEL_ADDRESS}/requests`)).json();
   const asked=kept.findLast(request=>request.tools.length&&request.users.some(text=>text.includes(mark)));
   return [asked?.model,asked?.effort];
  },
  row:async()=>{ const {model,effort}=await readSessionRuntime(connection,at.session); return [model,effort]; },
  pick:async(key,value)=>{ const done=await choose(connection,{...at,key,value,offered:everyone}); return done.state; },
  bare:async(key,value)=>{ const chat=chatOf(id); const answer=await call(chat.link,'config.set',{session_id:chat.live,key,value,confirm_expensive_model:true}); return answer.value; },
  choice:async()=>{ const read=await readChoice(connection,{...at,agent:true}); return read.choice??read.state; }};
 await chat.turn();
 return chat;
}
const restarted=async()=>{ forgetTurns(); await restartEngine(); };

await main(async()=>{
 console.log(`engine ${engine.image}`);
 await makeProfile(PROFILE); writeConfig(config()); await restartEngine();
 const [a,b,early]=[await conversation(),await conversation(),await conversation()];
 line('1.1','the levels each model takes, by the Engine\'s list',(await readModels(connection)).models.map(({model,levels})=>[model,levels.length]),[['model-a',8],['model-b',8],['model-c',3]]);
 line('1.2','with no pick the session keeps no level, and thinks as its profile says',[await a.row(),await a.turn(),await a.choice()],[['model-a',null],['model-a','low'],{model:'model-a',provider:'stand-in',effort:'low',levels:['none','minimal','low','medium','high','xhigh','max','ultra'],agent:{provider:'stand-in',model:'model-a',effort:'low'}}]);

 // The Engine writes a mark of its own into a profile as its first turns run (`onboarding.seen`): before any pick, not by one.
 const before=readConfig();
 await restarted();
 await early.open();
 line('2.1','a level and a model set at once after a resume, before its agent is built, are answered',[await early.bare('reasoning','high'),await early.bare('model','model-b --provider stand-in --session')],['high','model-b']);
 await sleep(12000);
 line('2.2','and are gone once it is built: the row, and the next turn',[await early.row(),await early.turn()],[['model-a',null],['model-a','low']]);

 await a.open();
 line('3.1','the same picks made as gtmworks makes them, on a session just resumed',[await a.pick('model','stand-in/model-b'),await a.pick('effort','high')],['saved','saved']);
 line('3.2','are on the stored session',await a.row(),['model-b','high']);
 await restarted();
 line('3.3','after a restart, before its next Turn, gtmworks reads',await a.choice().then(({model,effort})=>[model,effort]),['model-b','high']);
 await a.open();
 line('3.4','its next Turn asks the model for',await a.turn(),['model-b','high']);
 await restarted(); await a.open();
 line('3.5','after a restart that came after a Turn, its next one asks for',await a.turn(),['model-b','high']);
 await b.open();
 line('3.6','the profile\'s other session asks for',await b.turn(),['model-a','low']);
 line('3.7','with model.persist_switch_by_default: true the profile\'s config.yaml is as it was',readConfig()===before,true);

 line('4.1','a switch with no level puts the profile\'s back',[await a.bare('model','model-c --provider stand-in --session'),await a.row()],['model-c',['model-c','low']]);
 line('4.2','a pick of a model by gtmworks takes the level along, or the nearest the model takes',[await a.pick('effort','high'),await a.pick('model','stand-in/model-b'),await a.pick('effort','max'),await a.pick('model','stand-in/model-c'),await a.row()],['saved','saved','saved','saved',['model-c','high']]);
 line('4.3','a level the model does not declare',await a.pick('effort','medium'),'levelNotOffered');
 line('4.4','"Use the Agent\'s default": the row, and the next Turn',[await a.pick('default'),await a.row(),await a.turn()],['saved',['model-a','low'],['model-a','low']]);
 const flags=await a.bare('model','reset --session').then(value=>`taken as ${value}`,error=>error.message);
 line('4.5','a reset with a flag is refused',/takes no flags/.test(flags),true);
 line('4.6','the profile\'s config.yaml is still as it was',readConfig()===before,true);
 await a.bare('model','model-b --provider stand-in');
 line('4.7','the same switch with no --session leaves it so',readConfig()===before,false);

 // A second Provider at an address of its own: two at one address are one row of the Engine's list. Then that
 // Provider is taken out of the profile: the session's agent cannot be built any more.
 writeConfig(config('  gone:\n    base_url: http://fake-model:8080/second/v1\n    api_key: fake-model-key\n    models: {model-g: {context_length: 128000}}\n')); await restarted(); await b.open();
 line('5.1','a model of a second Provider is picked',await b.pick('model','gone/model-g'),'saved');
 writeConfig(config()); await restarted(); await b.open();
 line('5.2','with that Provider gone the Conversation is moved to another by a pick, and answers on it',[await b.pick('model','stand-in/model-b'),await b.turn()],['saved',['model-b','low']]);

 // The bare `custom` endpoint, which no Provider of a Company is, is no route the Engine restores a level by.
 writeConfig('model:\n  provider: custom\n  default: fake-model\n  base_url: http://fake-model:8080/v1\n  api_key: fake-model-key\n  context_length: 128000\n'); await restarted();
 const bare=await conversation(); await bare.pick('effort','high');
 line('6.1','on a bare custom endpoint a level is kept on the row and used',[await bare.row(),await bare.turn()],[['fake-model','high'],['fake-model','high']]);
 await restarted(); await bare.open();
 line('6.2','and after a restart the row holds it and the next Turn does not use it',[await bare.row(),await bare.turn()],[['fake-model','high'],['fake-model','medium']]);
 process.exit(0);
});
