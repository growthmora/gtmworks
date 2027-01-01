'use client';
import { lazy, Suspense, useLayoutEffect, useMemo, useState, type ComponentProps, type ComponentType, type ReactNode } from 'react';
import { useHydrated } from '@/lib/hydrated';
import { later } from '@/lib/later';
import { HeldLooks, useCompanyLooks } from '@/lib/agent-looks-client';
import { DrawnParts, useDrawnParts } from './settings-part-read';
import type { ModelsParts as Parts } from './settings-models-parts';
import type Knowledge from './company-knowledge-client';
import type { AgentModel as Model, AgentFallbackModel as AgentFallback } from './settings-models';

// Parts of the Settings page that only one of its sections shows, loaded on demand so they stay out of the page chunk
// every company route loads (page weight, #55): the Company's Providers (#617), the member's
// note (Your account), the list of everything the Engine can do, the Company knowledge's editor and edit time, and an Agent's About, instructions, voice, model and
// save bar (#161, #162, #176, #179, #29), which later settings fields join. The server still draws them, and React
// replays a click made before their code arrives; the note form stays read-only until it is hydrated (member-note.tsx).
// Settings → Models is one lazy unit with no boundary of its own (#2564). A boundary around a lazy part makes the server send
// the part late: the shell goes out with a pending boundary and the part follows in a hidden segment that a script moves
// into place. Until it does, any change of context above the boundary makes React draw the part itself, and the server's
// copy arriving after holds every id of the section twice for a moment (`section#md-jobs` on #2504's run). With none, the
// server holds the shell back the few milliseconds the part's code takes, and sends it in the page. The parts inside it are
// drawn directly, so each read lands in state below this one lazy.
// A part drawn by the server is `streamed`, in a boundary of its own; one first drawn in the browser is `opened`, as its code
// arrives: a boundary would hold it until 300 ms after its empty fallback (lib/later.tsx).
type OnDemand<P extends object>={streamed:ComponentType<P>,opened:ComponentType<P>};
function onDemand<Part extends (props:never)=>ReactNode>(code:()=>Promise<Part>):OnDemand<Parameters<Part>[0]>&{bring:()=>void} {
 const load=code as ()=>Promise<(props:Parameters<Part>[0])=>ReactNode>;
 return {streamed:lazy(()=>load().then(part=>({default:part}))),opened:later(load,part=>part),bring:()=>{ load().catch(()=>{ /* Asked for again when the part is drawn. */ }); }};
}
const LazyModelsParts=lazy(()=>import('./settings-models-parts').then(module=>({default:module.ModelsParts})));
const LazyNote=onDemand(()=>import('./member-note').then(module=>module.default));
const LazyCapabilities=onDemand(()=>import('./settings-capabilities').then(module=>module.default));
const LazyEngine=onDemand(()=>import('./settings-engine').then(module=>module.default));
const LazyVoiceSettings=onDemand(()=>import('./settings-voice').then(module=>module.VoiceSettings));
const LazySignIns=onDemand(()=>import('./settings-sign-ins').then(module=>module.SavedSignIns));
const LazyToolKeys=onDemand(()=>import('./settings-tool-keys').then(module=>module.ToolKeys));
const LazyKnowledge=onDemand(()=>import('./company-knowledge-client').then(module=>module.default));
const LazyEditedAt=onDemand(()=>import('./company-knowledge-client').then(module=>module.KnowledgeEditedAt));
const LazyAbout=onDemand(()=>import('./settings-agent-form').then(module=>module.AgentAbout));
const LazySkills=onDemand(()=>import('./settings-agent-form').then(module=>module.AgentSkills));
const LazyInstructions=onDemand(()=>import('./settings-agent-form').then(module=>module.AgentInstructions));
const LazyInstructionsRead=onDemand(()=>import('./settings-agent-form').then(module=>module.AgentInstructionsReadOnly));
const LazyName=onDemand(()=>import('./settings-agent-form').then(module=>module.AgentName));
const LazySaveBar=onDemand(()=>import('./settings-agent-form').then(module=>module.AgentSaveBar));
const LazyVoice=onDemand(()=>import('./settings-agent-voice').then(module=>module.AgentVoice));
const LazyVoiceSpeed=onDemand(()=>import('./settings-agent-voice').then(module=>module.AgentVoiceSpeed));
const LazyEffort=onDemand(()=>import('./settings-agent-effort').then(module=>module.AgentEffort));
const LazyArchive=onDemand(()=>import('./settings-agent-archive').then(module=>module.AgentArchive));
const LazyAgentFallback=onDemand(()=>import('./settings-models').then(module=>module.AgentFallbackModel));
const LazyModel=onDemand(()=>import('./settings-models').then(module=>module.AgentModel));
// The code of each part of an Agent's page, by its read: brought beside the read, so it is here when the part is drawn.
const agentCode:Record<string,{bring:()=>void}[]|undefined>={about:[LazyAbout],how:[LazyInstructions],skills:[LazySkills],voice:[LazyVoice],agentModel:[LazyModel,LazyEffort],archive:[LazyArchive]};
export function bringAgentCode(part:string) { agentCode[part]?.forEach(code=>code.bring()); }
// A part drawn on the server can reach the browser in a segment of its own that React reveals a moment later (#2818):
// React's server puts a finished part of more than 500 bytes after the page's first bytes, and the browser batches the
// reveals, up to 300 ms apart. A part given new props before its boundary has hydrated is drawn again by the browser while
// the server's copy still waits, hidden, in that segment: two of each of its sections and ids at one moment (#2564). So a
// part keeps the props it was first drawn with until its own boundary has hydrated, then takes the ones it is given;
// meanwhile it is the same element, which React leaves to hydrate.
// Every context a part reads is held the same way: the Agents' looks and the parts' kept reads (#3035). The page drawn
// again from the server meanwhile (a look changed, a part read), is a change of context React does not carry into a boundary still waiting to
// hydrate, so the part would hydrate with the new value over the server's copy drawn with the old one and report the page as
// a mismatch (React #418). The kept reads reach only the parts read at /api/settings-parts, and the looks only a face a
// part draws. A context a part comes to read later is held here the same way.
// True while React hydrates (it reads the server's value then), false for a part first drawn in the browser.
// Only a part hydrating what the server drew is held: one mounted in the browser (a client navigation) takes its props as
// they are, so a part whose code arrives after its props changed never starts from the older ones.
export function Held<P extends object>({part:{streamed:Streamed,opened:Opened},props}:{part:OnDemand<P>,props:P}) {
 const looks=useCompanyLooks(); const drawn=useDrawnParts();
 const hydrating=!useHydrated();
 const [held]=useState(()=>hydrating?{props,looks,drawn}:null);
 const [live,setLive]=useState(false);
 const shown=live||!held?{props,looks,drawn}:held;
 const shownProps=shown.props, shownLooks=shown.looks, shownDrawn=shown.drawn;
 // The element's identity is what React compares (a new one is an update), so it is kept by hand, not left to the compiler.
 return useMemo(()=>held?<Suspense fallback={null}><HeldLooks looks={shownLooks}><DrawnParts kept={shownDrawn}><Streamed {...shownProps}/></DrawnParts></HeldLooks><Hydrated done={()=>setLive(true)}/></Suspense>
  :<Opened {...shownProps}/>,[held,Streamed,Opened,shownProps,shownLooks,shownDrawn]);
}
// Inside the part's boundary: its layout effect runs once the boundary has hydrated (or mounted), before the browser paints.
function Hydrated({done}:{done:()=>void}) { useLayoutEffect(()=>{ done(); },[done]); return null; }
// Settings → Models needs no hold (#3035): with no boundary of its own the whole page waits for its code before any of it is
// hydrated, so nothing on the page (a save, the sidebar's poll that draws the page again) can change a context it reads
// before it hydrates (tests/settings-held-redraw.spec.ts).
export function ModelsParts(props:ComponentProps<typeof Parts>) { return <LazyModelsParts {...props}/>; }
export function MemberNote(props:{company:string,person:string,note:string|null}) { return <Held part={LazyNote} props={props}/>; }
// Settings › Everything the Engine can do (#3707), with its hundred-odd rows and their words.
export function EngineCapabilities(props:{slug:string,role:string,installOwner:boolean,main:{id:string,name:string}|null}) { return <Held part={LazyCapabilities} props={props}/>; }
// Settings › Engine logs and system (#3707): the install owner's Engine logs, health actions, stats and hooks.
export function EngineOps(props:{slug:string,company:string}) { return <Held part={LazyEngine} props={props}/>; }
export function KnowledgeEditor(props:ComponentProps<typeof Knowledge>) { return <Held part={LazyKnowledge} props={props}/>; }
export function KnowledgeEditedAt(props:{at:string}) { return <Held part={LazyEditedAt} props={props}/>; }
/** @param {{agent:string,name:string,description:string}} props */
export function AgentAbout(props:{agent:string,name:string,description:string}) { return <Held part={LazyAbout} props={props}/>; }
/** @param {{agent:string,name:string,slug:string,learning:boolean,skills:import('./settings-agent-form').AgentSkillRow[]|null,editable:boolean,retry?:import('react').ReactNode}} props */
export function AgentSkills(props:{agent:string,name:string,slug:string,learning:boolean,skills:import('./settings-agent-form').AgentSkillRow[]|null,editable:boolean,retry?:import('react').ReactNode}) { return <Held part={LazySkills} props={props}/>; }
/** @param {{agent:string,name:string,instructions:string,sectionChars:number,limit:number}} props */
export function AgentInstructions(props:{agent:string,name:string,instructions:string,sectionChars:number,limit:number}) { return <Held part={LazyInstructions} props={props}/>; }
/** @param {{instructions:string,empty:string}} props */
export function AgentInstructionsReadOnly(props:{instructions:string,empty:string}) { return <Held part={LazyInstructionsRead} props={props}/>; }
/** @param {{agent:string,name:string}} props */
export function AgentName(props:{agent:string,name:string}) { return <Held part={LazyName} props={props}/>; }
/** @param {{company:string,agent:string,name:string}} props */
export function AgentSaveBar(props:{company:string,agent:string,name:string}) { return <Held part={LazySaveBar} props={props}/>; }
/** @param {{company:string,agent:string,personName:string,voice:import('@/lib/agent-voice.mjs').AgentVoice}} props */
export function AgentVoice(props:{company:string,agent:string,personName:string,voice:import('@/lib/agent-voice.mjs').AgentVoice}) { return <Held part={LazyVoice} props={props}/>; }
/** @param {{agent:string,speed:number|null,editable:boolean}} props */
export function AgentVoiceSpeed(props:{agent:string,speed:number|null,editable:boolean}) { return <Held part={LazyVoiceSpeed} props={props}/>; }
/** @param {{agent:string,effort:string|null,editable:boolean}} props */
export function AgentEffort(props:{agent:string,effort:string|null,editable:boolean}) { return <Held part={LazyEffort} props={props}/>; }
/** @param {{agent:string,on:boolean,days:number}} props */
export function AgentArchive(props:{agent:string,on:boolean,days:number}) { return <Held part={LazyArchive} props={props}/>; }
export function AgentFallbackModel(props:ComponentProps<typeof AgentFallback>) { return <Held part={LazyAgentFallback} props={props}/>; }
export function AgentModel(props:ComponentProps<typeof Model>) { return <Held part={LazyModel} props={props}/>; }
export function VoiceSettings(props:{company:string,slug:string,owner:boolean}) { return <Held part={LazyVoiceSettings} props={props}/>; }
export function SavedSignIns(props:{company:string,asked:number}) { return <Held part={LazySignIns} props={props}/>; }
export function ToolKeys(props:{company:string,asked:number}) { return <Held part={LazyToolKeys} props={props}/>; }
