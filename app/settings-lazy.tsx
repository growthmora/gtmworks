'use client';
import { lazy, Suspense, useLayoutEffect, useMemo, useState, type ComponentProps, type ComponentType } from 'react';
import type { CompanyProviders as Providers } from './settings-providers';
import type Knowledge from './company-knowledge-client';
import type { SpeechToText as Speech, DefaultModel as Default, FallbackModel as Fallback, ImagesMadeWith as Images, SideJobs as Jobs, EachAgent as Each, AgentModel as Model, AgentFallbackModel as AgentFallback } from './settings-models';

// Parts of the settings overlay that only one of its sections shows, loaded on demand so they stay out of the page chunk
// every company route loads (page weight, #55): the Company's Providers (#617), the member's
// note (Your account), the Company knowledge's editor and edit time, and an Agent's About, instructions, voice, model and
// save bar (#161, #162, #176, #179, #29), which later settings fields join. The server still draws them, and React
// replays a click made before their code arrives; the note form stays read-only until it is hydrated (member-note.tsx).
const LazyProviders=lazy(()=>import('./settings-providers').then(module=>({default:module.CompanyProviders})));
const LazyNote=lazy(()=>import('./member-note'));
const LazyVoiceSettings=lazy(()=>import('./settings-voice').then(module=>({default:module.VoiceSettings})));
const LazyToolKeys=lazy(()=>import('./settings-tool-keys').then(module=>({default:module.ToolKeys})));
const LazyKnowledge=lazy(()=>import('./company-knowledge-client'));
const LazyEditedAt=lazy(()=>import('./company-knowledge-client').then(module=>({default:module.KnowledgeEditedAt})));
const LazyAbout=lazy(()=>import('./settings-agent-form').then(module=>({default:module.AgentAbout})));
const LazySkills=lazy(()=>import('./settings-agent-form').then(module=>({default:module.AgentSkills})));
const LazyInstructions=lazy(()=>import('./settings-agent-form').then(module=>({default:module.AgentInstructions})));
const LazyInstructionsRead=lazy(()=>import('./settings-agent-form').then(module=>({default:module.AgentInstructionsReadOnly})));
const LazyName=lazy(()=>import('./settings-agent-form').then(module=>({default:module.AgentName})));
const LazySaveBar=lazy(()=>import('./settings-agent-form').then(module=>({default:module.AgentSaveBar})));
const LazyVoice=lazy(()=>import('./settings-agent-voice').then(module=>({default:module.AgentVoice})));
const LazyVoiceSpeed=lazy(()=>import('./settings-agent-voice').then(module=>({default:module.AgentVoiceSpeed})));
const LazyEffort=lazy(()=>import('./settings-agent-effort').then(module=>({default:module.AgentEffort})));
const LazyArchive=lazy(()=>import('./settings-agent-archive').then(module=>({default:module.AgentArchive})));
const LazySpeech=lazy(()=>import('./settings-models').then(module=>({default:module.SpeechToText})));
const LazyDefault=lazy(()=>import('./settings-models').then(module=>({default:module.DefaultModel})));
const LazyFallback=lazy(()=>import('./settings-models').then(module=>({default:module.FallbackModel})));
const LazyImages=lazy(()=>import('./settings-models').then(module=>({default:module.ImagesMadeWith})));
const LazyJobs=lazy(()=>import('./settings-models').then(module=>({default:module.SideJobs})));
const LazyAgentFallback=lazy(()=>import('./settings-models').then(module=>({default:module.AgentFallbackModel})));
const LazyEach=lazy(()=>import('./settings-models').then(module=>({default:module.EachAgent})));
const LazyModel=lazy(()=>import('./settings-models').then(module=>({default:module.AgentModel})));
const LazyDefaultEffort=lazy(()=>import('./settings-models').then(module=>({default:module.DefaultEffort})));
// A part drawn on the server can reach the browser in a segment of its own that React reveals a moment later (#2564):
// React's server puts a finished part of more than 500 bytes after the page's first bytes, and the browser batches the
// reveals, up to 300 ms apart. A part given new props before its boundary has hydrated is drawn again by the browser while
// the server's copy still waits, hidden, in that segment: two of each of its sections and ids at one moment (Settings →
// Models drew every section twice when its reads landed first). So a part keeps the props it was drawn with until its own
// boundary has hydrated, then takes the ones it is given; meanwhile it is the same element, which React leaves to hydrate.
const noProps={};
function Held<P extends object>({part:Part,props}:{part:ComponentType<P>,props:P}) {
 const [first]=useState(props);
 const [live,setLive]=useState(false);
 const shown=live?props:first;
 // The element's identity is what React compares (a new one is an update), so it is kept by hand, not left to the compiler.
 return useMemo(()=><Suspense fallback={null}><Part {...shown}/><Hydrated done={()=>setLive(true)}/></Suspense>,[Part,shown]);
}
// Inside the part's boundary: its layout effect runs once the boundary has hydrated (or mounted), before the browser paints.
function Hydrated({done}:{done:()=>void}) { useLayoutEffect(()=>{ done(); },[done]); return null; }
export function CompanyProviders(props:ComponentProps<typeof Providers>) { return <Held part={LazyProviders} props={props}/>; }
export function MemberNote(props:{company:string,note:string}) { return <Held part={LazyNote} props={props}/>; }
export function KnowledgeEditor(props:ComponentProps<typeof Knowledge>) { return <Held part={LazyKnowledge} props={props}/>; }
export function KnowledgeEditedAt(props:{at:string}) { return <Held part={LazyEditedAt} props={props}/>; }
/** @param {{agent:string,name:string,description:string}} props */
export function AgentAbout(props:{agent:string,name:string,description:string}) { return <Held part={LazyAbout} props={props}/>; }
/** @param {{agent:string,name:string,slug:string,learning:boolean,skills:import('./settings-agent-form').AgentSkillRow[]|null,editable:boolean}} props */
export function AgentSkills(props:{agent:string,name:string,slug:string,learning:boolean,skills:import('./settings-agent-form').AgentSkillRow[]|null,editable:boolean}) { return <Held part={LazySkills} props={props}/>; }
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
export function SpeechToText(props:ComponentProps<typeof Speech>) { return <Held part={LazySpeech} props={props}/>; }
export function DefaultModel(props:ComponentProps<typeof Default>) { return <Held part={LazyDefault} props={props}/>; }
export function FallbackModel(props:ComponentProps<typeof Fallback>) { return <Held part={LazyFallback} props={props}/>; }
export function ImagesMadeWith(props:ComponentProps<typeof Images>) { return <Held part={LazyImages} props={props}/>; }
export function SideJobs(props:ComponentProps<typeof Jobs>) { return <Held part={LazyJobs} props={props}/>; }
export function AgentFallbackModel(props:ComponentProps<typeof AgentFallback>) { return <Held part={LazyAgentFallback} props={props}/>; }
export function EachAgent(props:ComponentProps<typeof Each>) { return <Held part={LazyEach} props={props}/>; }
export function AgentModel(props:ComponentProps<typeof Model>) { return <Held part={LazyModel} props={props}/>; }
export function DefaultEffort() { return <Held part={LazyDefaultEffort} props={noProps}/>; }
export function VoiceSettings(props:{company:string,slug:string,owner:boolean}) { return <Held part={LazyVoiceSettings} props={props}/>; }
export function ToolKeys(props:{company:string,asked:number}) { return <Held part={LazyToolKeys} props={props}/>; }
