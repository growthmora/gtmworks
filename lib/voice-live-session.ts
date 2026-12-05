// GPT-Live in the page (#1496), as Hermes Desktop holds it (apps/desktop/src/lib/voice-live.ts): one OpenAI voice model
// that listens and speaks over WebRTC and has no tools of its own. When the person asks for something it emits
// `session.delegation.created`; the page sends what the person last said as an ordinary message of the Conversation,
// and gives the Agent's reply back with `session.commentary.append`, which the voice says in its own words. The session
// is opened through gtmworks's gate (app/api/live-voice), and the Engine opens it with the Company's own key: no key
// reaches the page. This module holds only the transport.

export type LiveFragment={speaker:'assistant'|'user',text:string};
export type LiveHandlers={
 /** GPT-Live asks Hermes for help: `prompt` is what the person last said. */
 delegated:(id:string,prompt:string)=>void,
 /** A transcript fragment, for the panel's words. */
 heard:(fragment:LiveFragment)=>void,
 /** The voice's own audio started or stopped. */
 speaking:(on:boolean)=>void,
 /** The session ended, closed by either side or lost. */
 closed:(reason:string)=>void,
};
type ServerEvent={type?:string,delta?:string,delegation?:{id?:string},reason?:string,error?:{code?:string|null}};
export type LiveOpen=(offer:{sdp:string})=>Promise<{sdp:string}|{refused:string}>;

const APPEND_LIMIT=1400;
const CLOSE_TIMEOUT_MS=15000;
const ICE_TIMEOUT_MS=10000;

/** A reply split on sentence ends into parts the voice takes at once (the vendor's 500 tokens per append). */
function commentaryParts(text:string,limit=APPEND_LIMIT):string[] {
 const clean=text.replace(/\s+/g,' ').trim(); if(!clean) return [];
 const parts:string[]=[]; let current='';
 for(const sentence of clean.split(/(?<=[.!?؟])\s+/)) {
  if(sentence.length>limit) { if(current) parts.push(current); current=''; for(let at=0;at<sentence.length;at+=limit) parts.push(sentence.slice(at,at+limit)); continue; }
  const next=current?`${current} ${sentence}`:sentence;
  if(next.length>limit) { parts.push(current); current=sentence; } else current=next;
 }
 if(current) parts.push(current);
 return parts;
}

/** What the person last said, from the transcript: the fragments since the voice last spoke. */
function lastSaid(fragments:readonly LiveFragment[]):string {
 let at=fragments.length; while(at>0&&fragments[at-1].speaker==='user') at--;
 return fragments.slice(at).map(fragment=>fragment.text).join('').replace(/\s+/g,' ').trim();
}

export class LiveSession {
 readonly audio:HTMLAudioElement;
 private peer:RTCPeerConnection|null=null;
 private events:RTCDataChannel|null=null;
 private microphone:MediaStream|null=null;
 private transcript:LiveFragment[]=[];
 private count=0;
 private finished=false;
 private closeTimer:ReturnType<typeof setTimeout>|null=null;
 private probe:ReturnType<typeof setInterval>|null=null;
 private context:AudioContext|null=null;
 private loud=false;
 constructor(private readonly handlers:LiveHandlers) { this.audio=new Audio(); this.audio.autoplay=true; }

 private send(event:Record<string,unknown>) {
  if(this.events?.readyState!=='open') return false;
  this.events.send(JSON.stringify(event)); return true;
 }
 private id(kind:string) { this.count+=1; return `${kind}_${this.count}`; }

 /** Opens the microphone, offers the session through gtmworks, and connects to the answer. */
 async start(open:LiveOpen,microphone:MediaStream):Promise<'opened'|string> {
  const peer=new RTCPeerConnection(); this.peer=peer; this.microphone=microphone;
  peer.addEventListener('track',event=>{ const stream=new MediaStream([event.track]); this.audio.srcObject=stream; void this.audio.play().catch(()=>{}); this.listen(stream); });
  peer.addEventListener('connectionstatechange',()=>{ if(peer.connectionState==='failed'||peer.connectionState==='disconnected') this.finish('connection_lost'); });
  for(const track of microphone.getAudioTracks()) peer.addTrack(track,microphone);
  // The data channel is made before the offer, so it is in it.
  const events=peer.createDataChannel('oai-events'); this.events=events;
  events.addEventListener('message',({data})=>this.handle(String(data)));
  events.addEventListener('close',()=>this.finish('connection_lost'));
  await peer.setLocalDescription(await peer.createOffer());
  await gathered(peer);
  const sdp=peer.localDescription?.sdp; if(!sdp) { this.finish('failed'); return 'failed'; }
  const answer=await open({sdp});
  if('refused' in answer) { this.finish(answer.refused); return answer.refused; }
  await peer.setRemoteDescription({type:'answer',sdp:answer.sdp});
  return 'opened';
 }
 // Whether the voice's own audio plays: its level, read ten times a second.
 private listen(stream:MediaStream) {
  try {
   const context=new AudioContext(); this.context=context;
   const analyser=context.createAnalyser(); analyser.fftSize=512; context.createMediaStreamSource(stream).connect(analyser);
   const buffer=new Uint8Array(analyser.frequencyBinCount); let quiet=0;
   this.probe=setInterval(()=>{
    analyser.getByteTimeDomainData(buffer);
    let peak=0; for(const sample of buffer) peak=Math.max(peak,Math.abs(sample-128));
    quiet=peak>6?0:quiet+1;
    const loud=peak>6||quiet<4;
    if(loud!==this.loud) { this.loud=loud; this.handlers.speaking(loud); }
   },100);
  } catch { /* With no analyser the panel shows no speaking state; the conversation still works. */ }
 }
 private handle(raw:string) {
  let event:ServerEvent; try { event=JSON.parse(raw) as ServerEvent; } catch { return; }
  if(event.type==='session.input_transcript.delta'||event.type==='session.output_transcript.delta') {
   const fragment:LiveFragment={speaker:event.type==='session.input_transcript.delta'?'user':'assistant',text:event.delta??''};
   this.transcript.push(fragment); if(this.transcript.length>2000) this.transcript.splice(0,500);
   this.handlers.heard(fragment); return;
  }
  if(event.type==='session.delegation.created'&&event.delegation?.id) { this.handlers.delegated(event.delegation.id,lastSaid(this.transcript)); return; }
  if(event.type==='session.closed') this.finish(event.reason??'closed');
 }
 /** The Agent's reply, for the voice to say. */
 speak(delegation:string,content:string) {
  for(const part of commentaryParts(content)) this.send({type:'session.commentary.append',content:part,delegation_id:delegation,event_id:this.id('say')});
 }
 mute(muted:boolean) {
  for(const track of this.microphone?.getAudioTracks()??[]) track.enabled=!muted;
  this.send({type:muted?'session.input_audio.mute':'session.input_audio.unmute',event_id:this.id(muted?'mute':'unmute')});
 }
 /** Lets go of a session that could not be opened. */
 fail() { this.finish('failed'); }
 /** Stops the microphone, asks the session to close, and lets go of it once it has, or after a while. */
 close() {
  if(this.finished) return;
  // The microphone stops at once: nothing more is heard once the person ends it, whatever the close waits for.
  for(const track of this.microphone?.getTracks()??[]) track.stop();
  if(!this.send({type:'session.close'})) { this.finish('closed'); return; }
  this.closeTimer=setTimeout(()=>this.finish('closed'),CLOSE_TIMEOUT_MS);
 }
 private finish(reason:string) {
  if(this.finished) return;
  this.finished=true;
  if(this.closeTimer) clearTimeout(this.closeTimer);
  if(this.probe) clearInterval(this.probe);
  void this.context?.close().catch(()=>{});
  for(const track of this.microphone?.getTracks()??[]) track.stop();
  this.events?.close(); this.peer?.close();
  this.audio.srcObject=null; this.audio.pause();
  this.handlers.closed(reason);
 }
}

// The offer goes once the browser has its candidates, or after a while with those it has.
function gathered(peer:RTCPeerConnection) {
 if(peer.iceGatheringState==='complete') return Promise.resolve();
 return new Promise<void>(resolve=>{
  const timer=setTimeout(done,ICE_TIMEOUT_MS);
  function done() { clearTimeout(timer); peer.removeEventListener('icegatheringstatechange',changed); resolve(); }
  function changed() { if(peer.iceGatheringState==='complete') done(); }
  peer.addEventListener('icegatheringstatechange',changed);
 });
}
