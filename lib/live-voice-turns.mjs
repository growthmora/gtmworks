// A live voice conversation's ear (#1496): when the person's turn starts and ends, from the microphone's level, and
// whether what they said is a stop phrase. As Hermes Desktop's voice loop hears them (v0.23.0 apps/desktop
// lib/voice-barge-in.ts, lib/voice-stop-word.ts): the room's quiet level is learnt before anyone speaks; a turn starts on
// speech held for 300 ms (most of it above the trigger, so the dips inside words do not reset it) and ends after the
// person's pause; while the Agent's voice plays, the trigger is held above what its own voice through the speaker reaches.
// Levels are the microphone's RMS, 0 to 1.
const CALIBRATION_MS=400;
const SUSTAINED_MS=300;
const MAJORITY=0.8;
const FLOOR_MULTIPLIER=3.5;
const MIN_TRIGGER=0.03;
const PLAYBACK_TRIGGER=0.12;
// The loudest level the room's quiet is learnt from: above it is a voice, even a soft one, so a person talking from the
// first moment never holds the trigger above their own voice. A room louder than it is learnt as no quiet at all.
const QUIET_MAX=0.03;
// The trigger never rises above what a soft voice reaches, so a room learnt as loud as QUIET_MAX allows still hears one
// half again louder than that quiet.
const MAX_TRIGGER=0.045;
// How fast the floor follows a quieter level heard after calibration, per level.
const FLOOR_FALL=0.3;

/** @param {{turnEnd:number}} options turnEnd: seconds of quiet that end a turn */
export function turnDetector({turnEnd}) {
 let started=null; const floor=[]; let learnt=null;
 let window=[]; let talking=false; let lastLoud=0;
 const quietFloor=()=>floor.length?floor.reduce((sum,level)=>sum+level,0)/floor.length:0;
 return {
  /** One level heard at `at` ms. @param {number} level @param {number} at @param {{playing?:boolean}} [state]
   * @returns {'start'|'end'|null} */
  hear(level,at,{playing=false}={}) {
   if(started===null) started=at;
   // The quiet floor is learnt from quiet moments only: never from the Agent's voice, nor from the person already talking
   // as the conversation opens, softly or not, which would hold the trigger above their own voice.
   if(at-started<CALIBRATION_MS) { if(!playing&&level<=QUIET_MAX) floor.push(level); return null; }
   // The floor then falls to the quiet heard between words, and never rises after calibration.
   if(learnt===null) learnt=quietFloor();
   if(!talking&&!playing&&level<learnt) learnt+=(level-learnt)*FLOOR_FALL;
   let trigger=Math.min(MAX_TRIGGER,Math.max(MIN_TRIGGER,learnt*FLOOR_MULTIPLIER));
   if(playing) trigger=Math.max(trigger,PLAYBACK_TRIGGER);
   const loud=level>=trigger;
   if(talking) {
    if(loud) lastLoud=at;
    if(at-lastLoud>=turnEnd*1000) { talking=false; window=[]; return 'end'; }
    return null;
   }
   window.push({at,loud});
   window=window.filter(sample=>at-sample.at<SUSTAINED_MS);
   const span=window.length?at-window[0].at:0;
   if(span>=SUSTAINED_MS-60&&window.filter(sample=>sample.loud).length>=window.length*MAJORITY) { talking=true; lastLoud=at; window=[]; return 'start'; }
   return null;
  },
  /** Whether a turn is in progress. */
  speaking:()=>talking,
  /** Forget a turn in progress (muted, sent, or ended). */
  reset() { talking=false; window=[]; },
 };
}

// Hermes Desktop's own English stop commands, which hold while the profile keeps the Engine's default `["stop"]`, and the
// words a person may put before one ("ok stop", "hey Hermes, stop").
const STOP_PHRASES=['stop','stop listening','stop it','stop please','please stop','stop stop','that is all',"that's all",'never mind','nevermind',
 'end conversation','end the conversation','goodbye','good bye','bye','cancel'];
const ADDRESS=['hey hermes','hermes','ok','okay','hey'];
/** @param {string} text */
const normal=text=>text.normalize('NFKC').toLowerCase().replace(/\p{P}+/gu,' ').replace(/\s+/g,' ').trim();
const defaults=STOP_PHRASES.map(normal);
/** Whether the whole utterance is a stop phrase: `phrases` null is the default list, an empty list none.
 * @param {string} text @param {string[]|null} phrases */
export function isStopPhrase(text,phrases) {
 const list=phrases===null?defaults:phrases.map(normal).filter(Boolean);
 const said=normal(text||'');
 if(!said||!list.length) return false;
 const prefix=ADDRESS.find(word=>said.startsWith(`${word} `));
 return list.includes(said)||!!prefix&&list.includes(said.slice(prefix.length+1));
}
