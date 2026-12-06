import { socketSession } from './screen.mjs';
import { engineName } from './sessions.mjs';

// The wake word "hey hermes" (#1506): the pinned Engine's own listener (tui_gateway/methods_voice.py wake.*,
// tools/wake_word.py), driven as Hermes Desktop's renderer drives it for a remote Engine (apps/desktop/src/store/
// wake-word.ts, src/lib/wake-client-capture.ts). The Engine has no microphone, so the listener is armed with client capture:
// the person's page records, and its 16 kHz mono PCM is fed to the Engine's detector (openWakeWord) with wake.feed. When it
// hears the phrase the Engine pauses the detector and sends `wake.detected` on the connection that armed it.
//
// The Engine names the listener's owner by the connection (one detector per Engine, `owned` for any other), so each
// listening page has a connection of its own, held while it listens; closing it releases the listener. Read in the pinned
// Engine (docs/engine-probes/conversation-socket.md section 12): the wake methods are not profile-scoped and read the
// Engine's launch profile; `persist: true` on the person's gesture writes that profile's `wake_word.enabled`, without which
// every arm is refused `disabled`, as Desktop's click does; letting it go writes it back off, as Desktop's off does.
// The first arm installs the detector, which can take minutes.
// Nothing of the connection or the audio leaves this file but whether the phrase was heard. The phrase is the Engine's
// label for what its detector hears; one that names the Engine (its bundled "hey hermes") is no phrase here, since no
// page may show the Engine's name (#286), as a Step's preview that names it is dropped (lib/engine/sessions.mjs).
const startTime=240000;
// The Engine's own limit on one feed (64000 bytes, two seconds).
export const feedLimit=64000;

/** @param {any} connection @param {{heard:(phrase:string)=>void,ended:()=>void}} hears @returns {Promise<import('../engine.mjs').WakeListenerOpen>} */
export async function openWakeListener(connection,{heard,ended}) {
 let phrase='';
 /** @param {unknown} said */
 const shown=said=>typeof said==='string'&&said.trim()&&!engineName.test(said)?said.trim():'';
 const session=await socketSession(connection,{
  event:event=>{ if(event?.type==='wake.detected') heard(shown(event.payload?.phrase)||phrase); },
  ended,
 });
 if(!session) return {state:'unreachable'};
 /** @param {string} method @param {object} [params] */
 const result=async(method,params)=>{ const answer=await session.call(method,params); return answer&&'result' in answer?answer.result:null; };
 return {state:'open',listener:{
  async start() {
   const answer=await session.call('wake.start',{surface:'gui',client_capture:true,persist:true},startTime);
   if(!answer||'error' in answer) return {state:'failed'};
   const started=answer.result;
   if(started?.started===true) { phrase=shown(started.phrase); return {state:'listening',phrase}; }
   if(started?.reason==='owned') return {state:'owned'};
   // `unavailable` (no detector for this Engine, or no speech-to-text on its launch profile), `disabled_for_surface`.
   return {state:started?.reason==='unavailable'||started?.reason==='disabled_for_surface'?'unavailable':'failed'};
  },
  async feed(pcm) {
   const fed=await result('wake.feed',{pcm:Buffer.from(pcm).toString('base64'),sample_rate:16000});
   return fed?fed.fed!==false:null;
  },
  async resume() { return (await result('wake.resume'))?.resumed===true; },
  // The listener let go, and the launch profile's `wake_word.enabled` written back off, as Desktop's own off writes it.
  async stop() { await result('wake.stop',{persist:true}); },
  close:()=>session.close(),
 }};
}
