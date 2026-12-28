import { temperaments, type Temperament, type TemperamentNumbers } from '@/lib/agent-look';
import { opensHere } from '@/lib/opens-here';
import { onPageOpening, pageBeingOpened } from '@/lib/page-opening';

// The life of every Agent face of 24px or more (components/agent-face), one module for the whole page
// (design-reference-orb/agent-orb-v2.html: mount, the scheduler, lookFrame, play, MOM, birth, stillFrames). It is set up
// once, by the first face drawn, and draws nothing: one IntersectionObserver keeps the faces on screen, one timer blinks
// them and makes them glance as their temperament does, the eyes and the highlight lean toward the pointer (never for a
// touch), and a pressed face hops, as does the same Agent's face drawn again on the page the press opened (#529).
// Nothing runs in a hidden tab, for a face off screen, or with reduced motion, where a moment shows as still frames and
// the expressions still change. While a page a person pressed for is on its way (lib/page-opening) the faces hold still but
// for their moments, the pressed one's hop among them, and go on from where they were as it lands (#4417): on a page of
// thirty faces their blinks, leans and breath took a third of the time a chat took to open on a slow computer.
// The page draws for what faces do by themselves on one beat, all of them together, and while the person's hand is at
// work the small idle faces hold still (#5396): a frame drawn for any reason styles and lays out every moving part of
// every face again, and with thirty of them on a slow computer a letter took three times as long to be on the screen, and
// the pointer was followed ten times a second. All that moves a face is a Web Animation of transform and opacity, a moment under 1.2s.
// Its state lives in the module, not in a component, so it outlives the frame a press was made in.
// `limited`: the open chat's Run waits out the Engine's retry of a provider's usage limit (#3194, lib/live-runs).
export type FaceState='idle'|'listening'|'thinking'|'working'|'limited'|'done'|'waiting'|'stuck'|'asleep';
export type Moment='press'|'done'|'greet'|'perk'|'birth';

type Keyframes=Keyframe[];
type Face=HTMLElement&{_nb?:number,_ng?:number,_lx?:string,_ly?:string,_tm?:number[],_an?:Animation[],_rig?:Rig,_breath?:Breath,_away?:boolean};
const momentsOf:Record<Exclude<Moment,'birth'>,{dur:number,easing:string,act:Keyframes,shadow?:Keyframes,spark?:boolean,cls:[string,number,number][]}>={
 press:{dur:620,easing:'cubic-bezier(.3,0,.3,1)',
  act:[{transform:'none'},{transform:'translateY(6%) scale(1.14,.84)',offset:.16},{transform:'translateY(-16%) scale(.92,1.1)',offset:.46},{transform:'translateY(0) scale(1.08,.92)',offset:.7},{transform:'translateY(0) scale(.98,1.02)',offset:.86},{transform:'none'}],
  shadow:[{transform:'scale(1)',opacity:1},{transform:'scale(1.12)',opacity:1,offset:.16},{transform:'scale(.66)',opacity:.45,offset:.46},{transform:'scale(1.06)',opacity:1,offset:.7},{transform:'scale(1)',opacity:1}],
  cls:[['is-squint',0,460],['is-look',380,1700],['is-wide',460,1400]]},
 done:{dur:560,easing:'cubic-bezier(.3,0,.3,1)',
  act:[{transform:'none'},{transform:'translateY(4%) scale(1.1,.88)',offset:.16},{transform:'translateY(-13%) scale(.94,1.08)',offset:.46},{transform:'translateY(0) scale(1.06,.94)',offset:.72},{transform:'none'}],
  shadow:[{transform:'scale(1)',opacity:1},{transform:'scale(.72)',opacity:.5,offset:.46},{transform:'scale(1)',opacity:1}],
  spark:true,cls:[]},
 greet:{dur:760,easing:'ease-in-out',
  act:[{transform:'none'},{transform:'translateY(-10%) rotate(-5deg) scale(1.02,1.05)',offset:.28},{transform:'translateY(0) rotate(3deg) scale(1.04,.96)',offset:.55},{transform:'translateY(-3%) rotate(-1.5deg)',offset:.78},{transform:'none'}],
  shadow:[{transform:'scale(1)',opacity:1},{transform:'scale(.78)',opacity:.6,offset:.28},{transform:'scale(1)',opacity:1,offset:.55},{transform:'scale(.92)',opacity:.9,offset:.78},{transform:'scale(1)',opacity:1}],
  cls:[['is-look',0,1600],['is-up',0,560],['is-wide',0,1000]]},
 perk:{dur:600,easing:'cubic-bezier(.2,0,0,1)',
  act:[{transform:'none'},{transform:'translateY(-12%) scale(1.1)',offset:.3},{transform:'translateY(-2%) scale(.97,1.04)',offset:.62},{transform:'none'}],
  shadow:[{transform:'scale(1)',opacity:1},{transform:'scale(.74)',opacity:.55,offset:.3},{transform:'scale(1)',opacity:1}],
  cls:[['is-wide',0,1100],['is-look',0,1200]]},
};
// Reduced motion: the same feelings as still frames.
const stillFramesOf:Partial<Record<Moment,[string,number,number][]>>={
 press:[['is-squint',0,450],['is-look',450,1600]], birth:[['is-shut',0,600],['is-look',600,1800]],
 greet:[['is-look',0,1200],['is-up',0,600]], perk:[['is-wide',0,1000]],
};
// Each state's pace for the breath (the approved orb's second number; its colour drift is held still, #697): a change
// of rate keeps the place, so nothing jumps.
const rates:Record<FaceState,number>={idle:1,listening:1.2,thinking:1,working:1.25,limited:.75,done:1.1,waiting:1,stuck:.75,asleep:.45};
const blinks=new Set<string>(['idle','listening','thinking','working','limited','waiting','stuck']);
const rand=(from:number,to:number)=>from+Math.random()*(to-from);
const pressHop=450, pressWaits=10000;

const reducedQuery='(prefers-reduced-motion: reduce)';
const reduced=()=>window.matchMedia(reducedQuery).matches;
const numbersOf=(face:Face):TemperamentNumbers=>temperaments[(face.dataset.temperament as Temperament)]??temperaments.calm;
const isLive=(face:Element)=>face.classList.contains('face--live');

// The faces on screen, and whether the module is set up.
const visible=new Set<Face>();
let observer:IntersectionObserver|null=null;

function clearMoment(face:Face) {
 (face._tm||[]).forEach(timer=>window.clearTimeout(timer)); face._tm=[];
 face.classList.remove('is-wide','is-look','is-up','is-squint','is-shut','is-birth');
 (face._an||[]).forEach(animation=>animation.cancel()); face._an=[];
 delete face.dataset.moment;
}
function timedClass(face:Face,name:string,from:number,to:number) {
 face._tm??=[];
 face._tm.push(window.setTimeout(()=>face.classList.add(name),from),window.setTimeout(()=>face.classList.remove(name),to));
}

/** @public The hook later moments are played from (greeting, mentioned, birth: #699 to #701). */
// A moment on one face: press, done, greet, perk or birth. Under 24px nothing; with reduced motion its still
// frames. The face carries data-moment while it plays.
export function playMoment(face:HTMLElement|null|undefined,kind:Moment) {
 const target=face as Face|null|undefined;
 if(!target||!isLive(target)) return;
 // A moment looks at you, so a glance that plays ends.
 stopGlance(target,true);
 clearMoment(target);
 const frames=reduced()?(stillFramesOf[kind]||[]):null;
 let ends=0;
 if(frames) { frames.forEach(([name,from,to])=>{ timedClass(target,name,from,to); ends=Math.max(ends,to); }); }
 else {
  const animate=(element:Element|null,keyframes:Keyframes,options:KeyframeAnimationOptions)=>{ if(element) target._an!.push(element.animate(keyframes,options)); };
  if(kind==='birth') ends=birth(target,animate);
  else {
   const moment=momentsOf[kind];
   animate(target.querySelector('.f-act'),moment.act,{duration:moment.dur,easing:moment.easing});
   if(moment.shadow) animate(target.querySelector('.f-shadow'),moment.shadow,{duration:moment.dur,easing:moment.easing});
   moment.cls.forEach(([name,from,to])=>{ timedClass(target,name,from,to); ends=Math.max(ends,to); });
   if(moment.spark) target.querySelectorAll('.f-spark i').forEach((spark,index)=>animate(spark,[{transform:'scale(0) rotate(0deg)',opacity:0},{transform:'scale(1.15) rotate(45deg)',opacity:1,offset:.4},{transform:'scale(.5) rotate(90deg)',opacity:0}],{duration:640,delay:120+index*80,easing:'ease-out'}));
   ends=Math.max(ends,moment.dur);
  }
 }
 target.dataset.moment=kind;
 target._tm!.push(window.setTimeout(()=>{ if(target.dataset.moment===kind) delete target.dataset.moment; },Math.max(ends,1)));
}
// Birth: light gathers, the orb fills out, then opens its eyes for the first time and looks at you.
function birth(face:Face,animate:(element:Element|null,keyframes:Keyframes,options:KeyframeAnimationOptions)=>void) {
 const D=1150;
 face.classList.add('is-birth'); face._tm!.push(window.setTimeout(()=>face.classList.remove('is-birth'),D+50));
 animate(face.querySelector('.f-act'),[{transform:'scale(.1)',opacity:0},{transform:'scale(.14)',opacity:.9,offset:.22},{transform:'scale(.18)',opacity:1,offset:.34,easing:'cubic-bezier(.3,0,.2,1)'},{transform:'scale(1.1)',opacity:1,offset:.62,easing:'ease-in-out'},{transform:'scale(.96,1.03)',opacity:1,offset:.76},{transform:'none',opacity:1}],{duration:D});
 animate(face.querySelector('.f-gather'),[{transform:'scale(1.5)',opacity:0},{transform:'scale(1.05)',opacity:.95,offset:.24},{transform:'scale(.5)',opacity:.6,offset:.38},{transform:'scale(.42)',opacity:0,offset:.5},{transform:'scale(.42)',opacity:0}],{duration:D,easing:'ease-in'});
 animate(face.querySelector('.f-shadow'),[{transform:'scale(.2)',opacity:0},{transform:'scale(.3)',opacity:.4,offset:.34},{transform:'scale(1.06)',opacity:1,offset:.62},{transform:'scale(1)',opacity:1}],{duration:D});
 face.querySelectorAll('.f-eye').forEach(eye=>animate(eye,[{transform:'scaleY(.06)'},{transform:'scaleY(.06)',offset:.7},{transform:'scaleY(1.18)',offset:.82},{transform:'scaleY(1)'}],{duration:D,easing:'ease-out'}));
 timedClass(face,'is-look',0,2200); timedClass(face,'is-wide',820,1900);
 return 2200;
}

// The look parts live on the eyes and the highlight only, so a look never touches the body's animations.
const eyesOf=(face:Face)=>face.querySelector<HTMLElement>('.f-eyes');
const leanersOf=(face:Face)=>[eyesOf(face),face.querySelector<HTMLElement>('.f-specs')].filter(Boolean) as HTMLElement[];
// Each face keeps its blink and its glance as Web Animations that wait, paused where they change nothing, and play as the
// face blinks or glances (#697). A blink or a glance that made an animation of its own would add one and take it away
// again, and each time the browser lays out the layers of the whole page anew: sixteen faces blinking and glancing did
// that on most frames, which kept a CPU slowed four times under 50 frames a second (tests/face-frames.spec.ts).
// Each lasts a minute, so none plays twice, and each start and each end is two frames of the page: so the timer looks a
// beat ahead, starts together what falls due in it, each waiting out its own part of the beat in the still stretch its
// minute has before every act, and puts to rest together what has played out (#5396). A blink's minute holds one blink
// and, half a minute on, two; a look's a glance to each side.
type Doing={parts:Animation[],starts:number,ends:number};
type Rig={temperament:string|undefined,blink:Animation[],blinking?:Doing,look:Animation,glances:{from:number,ms:number}[],glancing?:Doing,nod?:Animation,eyeMs:number};
const rigMs=60000, beatMs=400, blinkMs=150, againMs=260, onceAt=beatMs, twiceAt=rigMs/2+beatMs;
const at=(ms:number)=>ms/rigMs;
const blinkFrames:Keyframes=[{transform:'scaleY(1)'},...[onceAt,twiceAt,twiceAt+againMs].flatMap(from=>[{transform:'scaleY(1)',offset:at(from),easing:'ease-in'},{transform:'scaleY(.08)',offset:at(from+blinkMs*.45),easing:'ease-out'},{transform:'scaleY(1)',offset:at(from+blinkMs)}]),{transform:'scaleY(1)'}];
// The caring glance's nod, which plays with it.
const nodMs=1100;
const nodFrames:Keyframes=[{transform:'none'},...[['none',0],['translateY(4%) scale(1,.98)',.25],['none',.5],['translateY(3%) scale(1,.985)',.74],['none',1]].map(([transform,share])=>({transform:transform as string,offset:at(beatMs+nodMs*(share as number)),easing:'ease-in-out'})),{transform:'none'}];
const waiting=(element:Element,keyframes:Keyframes)=>{ const animation=element.animate(keyframes,{duration:rigMs,iterations:Infinity}); animation.pause(); animation.currentTime=0; return animation; };
const rest=(animation:Animation)=>{ animation.pause(); animation.currentTime=0; };
const play=(parts:Animation[],from:number,ms:number,wait:number):Doing=>{
 const starts=performance.now()+wait;
 for(const part of parts) { part.currentTime=from-wait; part.play(); }
 return {parts,starts,ends:starts+ms};
};
const underway=(doing:Doing|undefined)=>{ const now=performance.now(); return !!doing&&doing.starts<=now&&now<doing.ends; };
const targetOf=(animation:Animation)=>(animation.effect as KeyframeEffect|null)?.target;
// The theme's ease out (app/tokens.css), read once for the page: reading a style while faces move styles the page anew.
let easeOut:string|undefined;
const easeOf=(face:Element)=>easeOut??=getComputedStyle(face).getPropertyValue('--gw-ease-out').trim()||'ease-out';
// Where each look of a temperament's glance takes the eyes and how long they hold there (agent-orb-v2's gaze).
const glanceSteps=(style:TemperamentNumbers['glance']['style'],side:number):[number,number,number][]=>({
 steady:[[side*.55,.05,1700]], dart:[[side*.8,-.15,320],[-side*.8,.1,300]], soft:[[side*.5,.3,1300]],
 up:[[side*.35,-.95,2000]], precise:[[side*.6,0,700],[-side*.6,0,700]], nod:[[0,.45,1100]],
} as Record<string,[number,number,number][]>)[style];
// A face's glances, one for each side it can start to, laid one after the other on its look's minute, as the approved
// orb's gaze goes: each look moves the eyes over the temperament's eye time and holds them there, and the last comes back
// the same way. The eyes move by a share of the face's size (agent-orb-v2: .065 across, .06 down).
function lookOf(face:Face,element:Element,numbers:TemperamentNumbers):Pick<Rig,'look'|'glances'> {
 const size=parseFloat(face.style.getPropertyValue('--s'))||face.offsetWidth, eyeMs=numbers.glance.eyeMs, ease=easeOf(face);
 const sides=numbers.glance.style==='nod'?[1]:[-1,1];
 const keyframes:Keyframes=[{transform:'none',offset:0}], glances:Rig['glances']=[];
 sides.forEach((side,index)=>{
  const start=index*rigMs/2+beatMs; let time=start, from='none';
  const move=(transform:string,hold:number)=>{ keyframes.push({transform:from,offset:at(time),easing:ease},{transform,offset:at(time+=eyeMs)}); time+=hold; from=transform; };
  for(const [x,y,hold] of glanceSteps(numbers.glance.style,side)) move(`translate(${(x*size*.065).toFixed(2)}px, ${(y*size*.06).toFixed(2)}px)`,hold);
  move('none',0); glances.push({from:start,ms:time-start});
 });
 keyframes.push({transform:'none',offset:1});
 return {look:waiting(element,keyframes),glances};
}
const partsOf=(rig:Rig|undefined)=>rig?[...rig.blink,rig.look,...(rig.nod?[rig.nod]:[])]:[];
function dropRig(face:Face) { partsOf(face._rig).forEach(part=>part.cancel()); face._rig=undefined; }

// The breath: the temperament's own loop, from the face's own place in it (components/agent-face: --d) and at its state's
// pace. Its keyframes come from the temperament's numbers (agent-orb-v2 fBreath and fBounce: lift, swell, sway) written
// out, as the compositor runs none that read custom properties, nor one whose easing is the whole loop's: each would cost
// every face a frame of the main thread (tests/face-frames.spec.ts, #697). It is no CSS animation: React listens for
// those on every page, so each breath's end woke the page (#5396).
type Breath={animation:Animation,temperament:string|undefined,at:Animation['currentTime']};
const breathFrames=({lift,swell,sway}:TemperamentNumbers['breath'],bounces:boolean):Keyframes=>{
 const up=(share:number)=>`translateY(${(-100*lift*share).toFixed(2)}%)`, turn=(degrees:number)=>sway?` rotate(${degrees}deg)`:'';
 const frames:Keyframes=bounces
  ?[{transform:`${up(0)} scale(1.025, .975)`},{transform:'none',offset:.14},{transform:`${up(1)} scale(.99, 1.02)`,offset:.46},{transform:'none',offset:.78},{transform:`${up(0)} scale(1.03, .97)`,offset:.88},{transform:`${up(0)} scale(1.025, .975)`}]
  :[{transform:`${up(0)}${turn(-sway)} scale(1)`},{transform:`${up(1)}${turn(sway)} scale(${1+swell/2}, ${1+swell})`},{transform:`${up(0)}${turn(-sway)} scale(1)`}];
 return frames.map(frame=>({...frame,easing:'ease-in-out'}));
};
const breathOn=(face:Face)=>face.querySelector<HTMLElement>('.f-breath');
function dropBreath(face:Face) { face._breath?.animation.cancel(); face._breath=undefined; }
function breathOf(face:Face):Animation|undefined {
 const element=breathOn(face), {temperament,state}=face.dataset, kept=face._breath;
 if(kept&&kept.temperament===temperament&&targetOf(kept.animation)===element) return kept.animation;
 dropBreath(face);
 if(!element) return undefined;
 const {breath}=numbersOf(face);
 const animation=element.animate(breathFrames(breath,temperament==='energetic'),{duration:breath.seconds*1000,iterations:Infinity});
 animation.pause(); animation.playbackRate=rates[state as FaceState]??1; animation.currentTime=-1000*(parseFloat(face.style.getPropertyValue('--d'))||0);
 face._breath={animation,temperament,at:null};
 return animation;
}
// A face breathes while it is on screen, but not while a pressed page opens or while it holds still for the hand at work.
function breathe(face:Face) {
 if(reduced()||!visible.has(face)) return;
 if(holdsStill(face)&&face._away) return;
 if(!holdsStill(face)) comeBack(face);
 const breath=breathOf(face);
 if(pageOpens()||holdsStill(face)) breath?.pause(); else if(breath?.playState==='paused') breath.play();
}
// Each part of a face an animation holds, played or paused, is a layer of its own, and the browser goes through every
// layer for each frame it draws: thirty faces made a hundred. So a face that holds still or is off screen puts its
// animations away, standing in the `pose` its breath had, and takes them up where they were as it moves again.
function putAway(face:Face,pose='') {
 if(face._away||(!face._rig&&!face._breath)) return;
 stopGlance(face); stopBlink(face);
 const element=breathOn(face), breath=face._breath;
 if(breath) { breath.at=breath.animation.currentTime; breath.animation.cancel(); }
 partsOf(face._rig).forEach(part=>part.cancel());
 if(element) element.style.transform=pose;
 face._away=true;
}
function comeBack(face:Face) {
 if(!face._away) return;
 face._away=false;
 partsOf(face._rig).forEach(rest);
 const element=breathOn(face), breath=face._breath;
 if(breath) { breath.animation.pause(); breath.animation.currentTime=breath.at; }
 if(element) element.style.transform='';
}
// The held faces whose blink, glance and moment have played out. Every pose is read before the first is written.
function putHeldAway() {
 const still=[...visible].filter(face=>holdsStill(face)&&!face._away&&!underway(face._rig?.blinking)&&!underway(face._rig?.glancing)&&!face.dataset.moment);
 const poses=still.map(face=>{ const element=breathOn(face); return element?getComputedStyle(element).transform:''; });
 still.forEach((face,index)=>putAway(face,poses[index]));
}
function rigOf(face:Face):Rig|null {
 comeBack(face);
 const eyes=[...face.querySelectorAll('.f-eye')], element=face.querySelector('.f-look'), kept=face._rig;
 if(kept&&kept.temperament===face.dataset.temperament&&targetOf(kept.look)===element&&kept.blink.length===eyes.length&&kept.blink.every((animation,index)=>targetOf(animation)===eyes[index])) return kept;
 dropRig(face);
 if(!element) return null;
 const numbers=numbersOf(face), act=numbers.glance.style==='nod'?face.querySelector('.f-act'):null;
 const rig:Rig={temperament:face.dataset.temperament,blink:eyes.map(eye=>waiting(eye,blinkFrames)),...lookOf(face,element,numbers),nod:act?waiting(act,nodFrames):undefined,eyeMs:numbers.glance.eyeMs};
 face._rig=rig;
 return rig;
}
function blink(face:Face,wait=0,twice=false) {
 const rig=rigOf(face); if(rig) rig.blinking=play(rig.blink,twice?twiceAt:onceAt,twice?againMs+blinkMs:blinkMs,wait);
}
function stopBlink(face:Face) { const rig=face._rig; if(rig?.blinking) { rig.blinking=undefined; rig.blink.forEach(rest); } }
const blinkGap=(numbers:TemperamentNumbers)=>numbers.glance.style==='precise'?4000:numbers.glance.style==='dart'?rand(1600,3400):numbers.glance.style==='steady'?rand(4200,7000):rand(2600,5600);
function glance(face:Face,wait=0) {
 const rig=(face.dataset.state||'idle')==='idle'?rigOf(face):null; if(!rig) return;
 const {from,ms}=rig.glances[rig.glances.length>1&&Math.random()>=.5?1:0];
 rig.glancing=play([rig.look,...(rig.nod?[rig.nod]:[])],from,Math.max(ms,rig.nod?nodMs:0),wait);
}
// A glance ends, played out or stopped (the face's state changed, a moment that looks at you, reduced motion turned
// on, the face gone): its looks to come never do. `back` brings the eyes back over the eye time from where they are.
function stopGlance(face:Face,back=false) {
 const rig=face._rig; if(!rig?.glancing) return;
 const {parts}=rig.glancing; rig.glancing=undefined;
 const element=targetOf(rig.look) as HTMLElement|null|undefined;
 const from=back&&!reduced()&&element?getComputedStyle(element).transform:'none';
 parts.forEach(rest);
 if(element&&from!=='none') element.animate([{transform:from},{transform:'none'}],{duration:rig.eyeMs,easing:easeOf(element)});
}
// Whether another page than the one shown is on its way, as the frame reads it (app/frame.tsx): a press on a link to the
// page shown opens none, and holds nothing.
const pageOpens=()=>{ const to=pageBeingOpened(); return to!==null&&to!==location.pathname; };

// The person's hand at work: a key, the pointer moving, a press, a wheel or a finger's scroll (never the page's own, which
// follows an answer as it is written). From the first of them until most of a second after the last, a small face with nothing to say holds still where it is, and follows the pointer only from near by;
// a face of 48px and more, and one that listens, thinks, works, waits or is stuck, lives on; under a wheel's or a finger's scroll
// the idle large one holds still too, as whatever moves makes a layer of all that is drawn after it, at each frame (#5441).
// As the hand rests all go on, their eyes on where the pointer is (#5396).
const restMs=700, nearPx=120;
let handAt=-Infinity, scrolledAt=-Infinity, held=false;
const small=(face:Face)=>!face.classList.contains('face--big');
const holdsStill=(face:Face)=>held&&(small(face)||performance.now()-scrolledAt<restMs)&&(face.dataset.state||'idle')==='idle';
function handAtWork({type}:Event) {
 handAt=performance.now(); if(type==='wheel'||type==='touchmove') scrolledAt=handAt;
 if(!held&&!reduced()) { held=true; visible.forEach(breathe); }
}
function handAtRest() {
 held=false;
 // What fell due meanwhile is counted again, or every face would blink at once.
 const now=performance.now();
 for(const face of visible) { if((face._nb||0)<=now) face._nb=0; if((face._ng||0)<=now) face._ng=0; breathe(face); }
 untilBeat=0; queueLook();
}

// Looked at five times a second, the hand's rest above all; what faces do by themselves starts and ends on every second
// look: an act that waits or has played out is styled with each frame the page draws, and a longer beat holds more of them.
const tickMs=200;
let untilBeat=0;
function tick() {
 for(const face of visible) if(!face.isConnected) visible.delete(face);
 if(held) { if(performance.now()-handAt>=restMs) handAtRest(); else putHeldAway(); }
 if(reduced()||document.hidden||pageOpens()) { callOff(); return; }
 if(untilBeat-->0) return;
 untilBeat=beatMs/tickMs-1;
 const now=performance.now(), due=(time:number)=>time<now+beatMs;
 for(const face of visible) {
  const numbers=numbersOf(face), state=face.dataset.state||'idle';
  breathe(face);
  if(holdsStill(face)) continue;
  // Its rig is made as it first shows, with the other faces shown with it: one change of the page's layers for them all.
  const rig=rigOf(face); if(!rig) continue;
  if(rig.blinking&&now>=rig.blinking.ends) stopBlink(face);
  if(rig.glancing&&now>=rig.glancing.ends) stopGlance(face);
  face._nb||=now+rand(600,4000);
  face._ng||=now+rand(1200,numbers.glance.seconds*1000);
  if(blinks.has(state)&&!rig.blinking&&due(face._nb)) {
   const time=Math.max(now,face._nb);
   // Warm: now and then a friendly double blink.
   blink(face,time-now,numbers.glance.style==='soft'&&Math.random()<.3); face._nb=time+blinkGap(numbers);
  }
  if(state==='idle'&&!rig.glancing&&due(face._ng)) { const time=Math.max(now,face._ng); glance(face,time-now); face._ng=time+numbers.glance.seconds*1000*rand(.7,1.4); }
 }
}
// What waits to begin does not, in a tab gone out of sight and while a pressed page opens; what has begun plays out.
function callOff() {
 for(const face of visible) {
  const rig=face._rig, now=performance.now();
  if(rig?.blinking&&rig.blinking.starts>now) stopBlink(face);
  if(rig?.glancing&&rig.glancing.starts>now) stopGlance(face);
 }
}

// The pointer: the eyes and the highlight of every face on screen lean toward it, a small one's far from it only once it
// rests. Every place is read first, then every lean written, about sixteen times a second (the eyes ease over 110 to
// 950ms anyway).
let pointer:{x:number,y:number}|null=null, looking=0;
function lookFrame() {
 looking=0;
 if(pageOpens()) return;
 const faces=[...visible];
 if(!pointer||reduced()) { for(const face of faces) { face._lx=face._ly=undefined; leanersOf(face).forEach(part=>{ part.style.removeProperty('--lx'); part.style.removeProperty('--ly'); }); } return; }
 const at=pointer, boxes=faces.map(face=>face.getBoundingClientRect());
 faces.forEach((face,index)=>{
  const box=boxes[index]; if(!box.width) return;
  const dx=at.x-(box.left+box.width/2), dy=at.y-(box.top+box.height/2), distance=Math.hypot(dx,dy)||1, k=Math.min(1,distance/240);
  if(held&&small(face)&&distance>nearPx) return;
  const lx=(dx/distance*k).toFixed(2), ly=(dy/distance*k).toFixed(2);
  if(face._lx===lx&&face._ly===ly) return;
  face._lx=lx; face._ly=ly;
  leanersOf(face).forEach(part=>{ part.style.setProperty('--lx',lx); part.style.setProperty('--ly',ly); });
 });
}
const queueLook=()=>{ if(looking) return; looking=-1; window.setTimeout(()=>{ looking=requestAnimationFrame(lookFrame); },60); };

// A press: the pressed face hops, and a face of the same Agent drawn again after it hops once too, while the press is
// fresh: within 450ms, or, when the press follows a link to another page of this tab, within 450ms of that page's first
// face of the Agent, however long the page takes (up to 10s). Faces drawn before the press, and a page after the opened
// one, take no hop.
type Hop={agent:string,pressed:number,until:number,passed:WeakSet<Element>,opening:{from:string,to:string|null,drawn:boolean}|null};
let hop:Hop|null=null, hopEnds=0;
const address=()=>location.pathname+location.search;
const facesOf=(agent:string)=>[...document.querySelectorAll<HTMLElement>('.face--live')].filter(face=>face.dataset.agent===agent);
const followsLink=(host:Element|null|undefined,event:MouseEvent)=>{
 if(!(host instanceof HTMLAnchorElement)||!host.href||!opensHere(event,host)) return false;
 const url=new URL(host.href,location.href);
 return url.origin===location.origin&&url.pathname+url.search!==address();
};
const drawn=typeof MutationObserver==='undefined'?null:new MutationObserver(()=>again());
function endHop() { hop=null; drawn?.disconnect(); }
function timeHop() {
 window.clearTimeout(hopEnds);
 const timed=hop;
 if(timed) hopEnds=window.setTimeout(()=>{ if(hop===timed&&timed.until<=Date.now()) endHop(); },Math.max(0,timed.until-Date.now()));
}
function hopOnce(face:HTMLElement) { hop?.passed.add(face); playMoment(face,'press'); }
function again() {
 if(!hop) return;
 const now=Date.now();
 if(hop.until<=now) return endHop();
 const current=hop, fresh=facesOf(current.agent).filter(face=>!current.passed.has(face)&&face.getBoundingClientRect().width);
 const opening=current.opening;
 if(opening) {
  const at=address();
  if(opening.to===null&&at===opening.from) { if(now-current.pressed>=pressHop) return; }
  else {
   opening.to??=at;
   if(at!==opening.to) return endHop();
   if(!opening.drawn) { if(!fresh.length) return; opening.drawn=true; current.until=now+pressHop; timeHop(); }
  }
 }
 fresh.forEach(hopOnce);
}
function press(event:MouseEvent) {
 const target=event.target instanceof Element?event.target:null;
 const host=target?.closest('button, a[href], [data-action]');
 const face=(target?.closest('.face--live')??host?.querySelector('.face--live')) as HTMLElement|null|undefined;
 const agent=face?.dataset.agent;
 if(!face||!agent) return;
 const now=Date.now(), opens=followsLink(host,event);
 hop={agent,pressed:now,until:now+(opens?pressWaits:pressHop),passed:new WeakSet(facesOf(agent)),opening:opens?{from:address(),to:null,drawn:false}:null};
 hopOnce(face);
 drawn?.disconnect(); drawn?.observe(document.body,{childList:true,subtree:true});
 timeHop();
}

function setUp() {
 if(observer) return observer;
 observer=new IntersectionObserver(entries=>entries.forEach(entry=>{
  const face=entry.target as Face;
  face.classList.toggle('is-vis',entry.isIntersecting);
  if(entry.isIntersecting) { visible.add(face); breathe(face); untilBeat=0; } else { visible.delete(face); putAway(face); }
 }),{rootMargin:'80px'});
 window.setInterval(tick,tickMs);
 onPageOpening(()=>{ visible.forEach(breathe); if(pageOpens()) callOff(); if(!pageOpens()) queueLook(); });
 for(const act of ['pointerdown','keydown','wheel','touchmove']) window.addEventListener(act,handAtWork,{passive:true,capture:true});
 window.addEventListener('pointermove',event=>{ if(reduced()||event.pointerType==='touch') return; if(pointer?.x===event.clientX&&pointer.y===event.clientY) return; handAtWork(event); pointer={x:event.clientX,y:event.clientY}; queueLook(); },{passive:true});
 document.documentElement.addEventListener('pointerleave',()=>{ pointer=null; queueLook(); });
 window.addEventListener('blur',()=>{ pointer=null; queueLook(); });
 window.addEventListener('scroll',()=>{ if(pointer) queueLook(); },{passive:true,capture:true});
 window.addEventListener('click',press,true);
 // Back in view, the next blink and glance are counted again; turning reduced motion on stops what plays.
 document.addEventListener('visibilitychange',()=>{ if(!document.hidden) visible.forEach(face=>{ face._nb=0; face._ng=0; }); });
 window.matchMedia(reducedQuery).addEventListener('change',query=>{ if(!query.matches) return; document.querySelectorAll<Face>('.face--live').forEach(face=>{ clearMoment(face); stopGlance(face); putAway(face); dropRig(face); dropBreath(face); }); queueLook(); });
 return observer;
}

// A face drawn: watched while it is on the page. A face drawn again after a press may take its hop.
export function watchFace(face:HTMLElement) {
 const watching=setUp();
 watching.observe(face);
 if(hop) queueMicrotask(again);
 return ()=>{ const gone=face as Face; watching.unobserve(gone); visible.delete(gone); clearMoment(gone); stopGlance(gone); dropRig(gone); dropBreath(gone); };
}

// A temperament felt before it is picked (design-reference-orb/agent-look.html: sample): the face blinks and glances as
// that temperament does, unless it is busy, still or nothing may move.
export function sampleFace(face:HTMLElement|null|undefined) {
 const target=face as Face|null|undefined;
 if(!target||!isLive(target)||reduced()||underway(target._rig?.glancing)) return;
 const numbers=numbersOf(target);
 breathe(target); blink(target); glance(target); target._ng=performance.now()+numbers.glance.seconds*1000;
}

// A face's state changed: its paces follow, its eyes come back from a glance, and a face that is done hops and sparkles.
export function faceStateChanged(face:HTMLElement,state:FaceState,from:FaceState|undefined) {
 const target=face as Face;
 breathe(target);
 const breath=target._breath?.animation, rate=rates[state]??rates.idle;
 if(breath&&breath.playbackRate!==rate) breath.updatePlaybackRate(rate);
 if(state!=='idle') stopGlance(target,true);
 if(state==='done'&&from&&from!=='done') playMoment(target,'done');
}
