// The thinking sound a person chose in Your voice (#1481), made with the browser's own audio: a soft tick every 600 ms,
// or a low hum. Your voice plays it to listen to; a live voice conversation (#1496) plays it while the Agent thinks.
// It plays until the returned stop is called.
export function playThinkingSound(sound:'tick'|'hum'):()=>void {
 const Context=typeof window!=='undefined'?window.AudioContext:undefined;
 if(!Context) return ()=>{};
 let context:AudioContext;
 try { context=new Context(); } catch { return ()=>{}; }
 const gain=context.createGain(); gain.connect(context.destination);
 let timer:ReturnType<typeof setInterval>|null=null;
 if(sound==='hum') {
  const tone=context.createOscillator(); tone.type='sine'; tone.frequency.value=110;
  gain.gain.value=0.04; tone.connect(gain); tone.start();
 } else {
  const tick=()=>{
   const at=context.currentTime;
   const tone=context.createOscillator(); tone.type='triangle'; tone.frequency.value=1200;
   const level=context.createGain(); level.gain.setValueAtTime(0.06,at); level.gain.exponentialRampToValueAtTime(0.0001,at+0.05);
   tone.connect(level); level.connect(gain); tone.start(at); tone.stop(at+0.06);
  };
  tick(); timer=setInterval(tick,600);
 }
 return ()=>{ if(timer) clearInterval(timer); void context.close().catch(()=>{}); };
}
