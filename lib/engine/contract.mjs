import { createAgent, giveProviders, provideAgent, readAgent, removeAgent, takeRemovedKeys } from './agents.mjs';
import { readApps } from './apps.mjs';
import { readModels } from './models.mjs';
import { readProviderKeys } from './providers.mjs';
import { readRun, stopRun } from './runs.mjs';
import { openWakeListener } from './wake.mjs';
import { openScreenViewer, readScreen, readScreenPicture, wakeScreen } from './screen.mjs';
import { markSession, pausedWords, readSession } from './sessions.mjs';
import { readDictation, transcribe } from './speech.mjs';

// The Hermes driver of the engine contract (lib/engine.mjs): one conversation is one Hermes session, and Hermes's
// cancelled and interrupted runs are the contract's stopped. Only this driver talks to Hermes.
export function hermesEngine(connection) {
 return {
  transcribe:audio=>transcribe(connection,audio),
  dictation:()=>readDictation(connection),
  models:()=>readModels(connection),
  read:async run=>{
   const {status,output,session,usage,question,permission,noModel,modelRefused,resetsAt,served,chosen,delivery}=await readRun({...connection,run});
   const reply=output===null?null:output;
   const said=(question||permission)&&session?await pausedWords(connection,session):null;
   // A turn lost in an Engine restart (#1407) is `paused`: it never finishes, and holds every Run behind it.
   return {state:status==='cancelled'||status==='interrupted'?'stopped':status==='unknown'?'paused':status,reply,session,usage,...(delivery?{delivery}:{}),...(question?{question}:{}),...(permission?{permission}:{}),...(said?{said}:{}),...(noModel?{noModel}:{}),...(modelRefused?{modelRefused}:{}),...(resetsAt?{resetsAt}:{}),...(served?{served}:{}),...(chosen?{chosen}:{})};
  },
  /** @param {string} run */ stop:run=>stopRun({...connection,run}),
  session:session=>readSession(connection,session),
  markSession:(session,archived)=>markSession(connection,session,archived),
  createAgent:agent=>createAgent(connection,agent),
  readAgent:name=>readAgent(connection,name),
  provideAgent:agent=>provideAgent(connection,agent),
  giveProviders:target=>giveProviders(connection,target),
  takeRemovedKeys:target=>takeRemovedKeys(connection,target),
  removeAgent:name=>removeAgent(connection,name),
  readKeys:space=>readProviderKeys(connection,{space,profiles:[]}),
  apps:()=>readApps(connection),
  screen:others=>readScreen(connection,others),
  wakeScreen:()=>wakeScreen(connection),
  screenPicture:()=>readScreenPicture(connection),
  screenViewer:()=>openScreenViewer(connection),
  wakeListener:hears=>openWakeListener(connection,hears),
 };
}
