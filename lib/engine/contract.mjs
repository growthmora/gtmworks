import { createAgent, giveProviders, provideAgent, readAgent, removeAgent, takeRemovedKeys } from './agents.mjs';
import { readApps } from './apps.mjs';
import { readFallbackChain, readModels } from './models.mjs';
import { readProviderKeys } from './providers.mjs';
import { answerRun, keyConflict, permitAlwaysRun, permitRun, readRun, readRunEvents, resolveUnknownRun, startRun, startUnknown, stopRun, earlierFileDeliveries, withFileDelivery } from './runs.mjs';
import { openWakeListener } from './wake.mjs';
import { openScreenViewer, readScreen, readScreenPicture, wakeScreen } from './screen.mjs';
import { markSession, pausedWords, readSession } from './sessions.mjs';
import { readDictation, transcribe } from './speech.mjs';

// The Hermes driver of the engine contract (lib/engine.mjs): one conversation is one Hermes session, and Hermes's
// cancelled and interrupted runs are the contract's stopped. Only this driver talks to Hermes.
export function hermesEngine(connection) {
 return {
  // Every Run carries how its Agent hands a file in its reply (#708, a generated video since #1141, a generated image
  // since #1190). A start an earlier release sent with an earlier note, or without one, and lost the answer to is
  // retried here under the same key: Hermes holds that key for the earlier body and refuses this one (409), so the
  // retry sends each earlier body in turn, newest first, and the one Hermes holds replays the Run it started.
  start:async({conversation,input,idempotencyKey,instructions,history,model,retry})=>{
   const sent={...connection,input,history,model,sessionKey:conversation,idempotencyKey,retry:retry===true};
   // The Engine's "retry" and its full queue (#877) are refusals here, as the old record's turns always took them; once
   // an answer was lost they stay unknown, as a replay past the cap is refused the same way.
   const settled=(/** @type {Awaited<ReturnType<typeof startRun>>} */ answer)=>answer&&typeof answer==='object'&&(answer.state==='busy'||answer.state==='queueFull')?(retry===true?startUnknown:null):answer;
   const started=settled(await startRun({...sent,instructions:withFileDelivery(instructions,connection.profile)}));
   if(started!==keyConflict) return started;
   if(retry!==true) return null;
   for(const earlier of [...earlierFileDeliveries(instructions,connection.profile),instructions]) {
    const replayed=settled(await startRun({...sent,instructions:earlier}));
    if(replayed!==keyConflict) return replayed;
   }
   return startUnknown;
  },
  transcribe:audio=>transcribe(connection,audio),
  dictation:()=>readDictation(connection),
  models:()=>readModels(connection),
  // The profile's own Fallback model, read by a Run's closer to tell a move to it (#644, #937).
  fallbackChain:()=>readFallbackChain(connection),
  read:async run=>{
   const {status,output,session,usage,question,permission,noModel,modelRefused,resetsAt,served,chosen,delivery,queued,discardId}=await readRun({...connection,run});
   const reply=output===null?null:output;
   const said=(question||permission)&&session?await pausedWords(connection,session):null;
   // A turn lost in an Engine restart (#1407) is `paused`: it never finishes, and holds every Run behind it until it is
   // discarded (`discard`, with the `discardId` its record names). A Run waiting its turn says so (`queued`, #877).
   return {state:status==='cancelled'||status==='interrupted'?'stopped':status==='unknown'?'paused':status,reply,session,usage,...(discardId?{discardId}:{}),...(queued?{queued}:{}),...(delivery?{delivery}:{}),...(question?{question}:{}),...(permission?{permission}:{}),...(said?{said}:{}),...(noModel?{noModel}:{}),...(modelRefused?{modelRefused}:{}),...(resetsAt?{resetsAt}:{}),...(served?{served}:{}),...(chosen?{chosen}:{})};
  },
  stop:run=>stopRun({...connection,run}),
  discard:(run,discardId)=>resolveUnknownRun({...connection,run,discardId}),
  answer:(run,question,text)=>answerRun({...connection,run,question,text}),
  permit:(run,permission,choice)=>permitRun({...connection,run,permission,choice}),
  permitAlways:(run,permission)=>permitAlwaysRun({...connection,run,permission}),
  session:session=>readSession(connection,session),
  markSession:(session,archived)=>markSession(connection,session,archived),
  steps:(run,{signal}={})=>readRunEvents({...connection,run,signal}),
  createAgent:agent=>createAgent(connection,agent),
  readAgent:name=>readAgent(connection,name),
  provideAgent:agent=>provideAgent(connection,agent),
  giveProviders:target=>giveProviders(connection,target),
  takeRemovedKeys:target=>takeRemovedKeys(connection,target),
  removeAgent:name=>removeAgent(connection,name),
  readKeys:space=>readProviderKeys(connection,{space,profiles:[]}),
  apps:()=>readApps(connection),
  screen:()=>readScreen(connection),
  wakeScreen:()=>wakeScreen(connection),
  screenPicture:()=>readScreenPicture(connection),
  screenViewer:()=>openScreenViewer(connection),
  wakeListener:hears=>openWakeListener(connection,hears),
 };
}
