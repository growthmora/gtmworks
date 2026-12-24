'use client';
// The wake word's microphone (#1506), as Hermes Desktop's renderer captures it for a remote Engine (apps/desktop/src/lib/
// wake-client-capture.ts): the browser's microphone, with its echo cancelling, brought down to 16 kHz mono and cut into
// the Engine detector's 80 ms frames of 16-bit PCM. A frame of digital silence is not sent (Desktop's own floor); each
// other frame goes to `frame`, which the page sends on gtmworks's wake socket (lib/wake-stream.mjs) while `sending` says
// so. Null when the microphone cannot be opened: the browser refused it, has none to give, or cannot run its audio.
const RATE=16000;
const FRAME=1280;
// -60 dBFS: a live microphone's noise floor is far above it; exact zeros are not.
const SILENCE_PEAK=0.001;

export type WakeCapture={stop:()=>void};

function downsample(input:Float32Array,rate:number):Float32Array {
 if(rate===RATE) return input;
 const ratio=rate/RATE; const out=new Float32Array(Math.max(1,Math.floor(input.length/ratio)));
 for(let at=0;at<out.length;at+=1) {
  const from=Math.floor(at*ratio), to=Math.min(input.length,Math.floor((at+1)*ratio));
  let sum=0; for(let index=from;index<to;index+=1) sum+=input[index]??0;
  out[at]=to>from?sum/(to-from):0;
 }
 return out;
}
function pcmOf(frame:Float32Array):ArrayBuffer {
 const out=new ArrayBuffer(frame.length*2); const view=new DataView(out);
 for(let at=0;at<frame.length;at+=1) { const sample=Math.max(-1,Math.min(1,frame[at]??0)); view.setInt16(at*2,sample<0?sample*0x8000:sample*0x7fff,true); }
 return out;
}

/** The microphone, sending its frames to `frame` while `sending()`; null when it cannot be opened. `gone`: it was unplugged,
 * or the browser took it back, so nothing more is heard. */
export async function startWakeCapture({frame,sending,gone}:{frame:(pcm:ArrayBuffer)=>void,sending:()=>boolean,gone:()=>void}):Promise<WakeCapture|null> {
 let stream:MediaStream;
 try {
  if(!navigator.mediaDevices?.getUserMedia||!window.AudioContext) return null;
  stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
 } catch { return null; }
 if(!stream.getAudioTracks().some(track=>track.readyState==='live')) { for(const track of stream.getTracks()) track.stop(); return null; }
 let context:AudioContext|null=null;
 const nodes:AudioNode[]=[]; let stopped=false;
 const stop=()=>{
  if(stopped) return; stopped=true;
  for(const node of nodes) { try { node.disconnect(); } catch { /* already apart */ } }
  void context?.close().catch(()=>undefined);
  for(const track of stream.getTracks()) track.stop();
 };
 // An audio graph that cannot be made, or a context that will not run, gives no frames: the microphone is let go, and the
 // page says so as for a refused one.
 try {
  const audio=new AudioContext(); context=audio;
  const source=audio.createMediaStreamSource(stream);
  // ScriptProcessor, as Desktop's capture: plain PCM out, with no worklet module to load.
  const processor=audio.createScriptProcessor(4096,1,1);
  const mute=audio.createGain(); mute.gain.value=0;
  nodes.push(processor,source,mute);
  let pending=new Float32Array(0);
  processor.onaudioprocess=event=>{
   if(stopped) return;
   if(!sending()) { pending=new Float32Array(0); return; }
   const at16k=downsample(event.inputBuffer.getChannelData(0),audio.sampleRate);
   const joined=new Float32Array(pending.length+at16k.length); joined.set(pending,0); joined.set(at16k,pending.length);
   let offset=0;
   for(;offset+FRAME<=joined.length;offset+=FRAME) {
    const one=joined.subarray(offset,offset+FRAME);
    let peak=0; for(const sample of one) peak=Math.max(peak,Math.abs(sample));
    if(peak>=SILENCE_PEAK) frame(pcmOf(one));
   }
   pending=joined.slice(offset);
  };
  source.connect(processor); processor.connect(mute); mute.connect(audio.destination);
  if(audio.state==='suspended') await audio.resume();
 } catch { stop(); return null; }
 for(const track of stream.getAudioTracks()) track.addEventListener('ended',()=>{ if(!stopped) gone(); });
 return {stop};
}
