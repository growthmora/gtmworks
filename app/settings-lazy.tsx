'use client';
import { lazy, Suspense, type ComponentProps } from 'react';
import type { ModelsParts as Parts } from './settings-models-parts';
import type Knowledge from './company-knowledge-client';
import type { AgentModel as Model, AgentFallbackModel as AgentFallback } from './settings-models';

// Parts of the settings overlay that only one of its sections shows, loaded on demand so they stay out of the page chunk
// every company route loads (page weight, #55): the Company's Providers (#617), the member's
// note (Your account), the Company knowledge's editor and edit time, and an Agent's About, instructions, voice, model and
// save bar (#161, #162, #176, #179, #29), which later settings fields join. The server still draws them, and React
// replays a click made before their code arrives; the note form stays read-only until it is hydrated (member-note.tsx).
const LazyProviders=lazy(()=>import('./settings-providers').then(module=>({default:module.CompanyProviders})));
// Settings → Models is one lazy unit with no boundary of its own (#2564). A boundary around a lazy part makes the server send
// the part late: the shell goes out with a pending boundary and the part follows in a hidden segment that a script moves
// into place. Until it does, any change of context above the boundary makes React draw the part itself, and the server's
// copy arriving after holds every id of the section twice for a moment (`section#md-jobs` on #2504's run). With none, the
// server holds the shell back the few milliseconds the part's code takes, and sends it in the page. The parts inside it are
// drawn directly, so each read lands in state below this one lazy.
const LazyModelsParts=lazy(()=>import('./settings-models-parts').then(module=>({default:module.ModelsParts})));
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
export function ModelsParts(props:ComponentProps<typeof Parts>) { return <LazyModelsParts {...props}/>; }
export function MemberNote(props:{company:string,note:string}) { return <Suspense fallback={null}><LazyNote {...props}/></Suspense>; }
export function KnowledgeEditor(props:ComponentProps<typeof Knowledge>) { return <Suspense fallback={null}><LazyKnowledge {...props}/></Suspense>; }
export function KnowledgeEditedAt(props:{at:string}) { return <Suspense fallback={null}><LazyEditedAt {...props}/></Suspense>; }
/** @param {{agent:string,name:string,description:string}} props */
export function AgentAbout(props:{agent:string,name:string,description:string}) { return <Suspense fallback={null}><LazyAbout {...props}/></Suspense>; }
/** @param {{agent:string,name:string,slug:string,learning:boolean,skills:import('./settings-agent-form').AgentSkillRow[]|null,editable:boolean}} props */
export function AgentSkills(props:{agent:string,name:string,slug:string,learning:boolean,skills:import('./settings-agent-form').AgentSkillRow[]|null,editable:boolean}) { return <Suspense fallback={null}><LazySkills {...props}/></Suspense>; }
/** @param {{agent:string,name:string,instructions:string,sectionChars:number,limit:number}} props */
export function AgentInstructions(props:{agent:string,name:string,instructions:string,sectionChars:number,limit:number}) { return <Suspense fallback={null}><LazyInstructions {...props}/></Suspense>; }
/** @param {{instructions:string,empty:string}} props */
export function AgentInstructionsReadOnly(props:{instructions:string,empty:string}) { return <Suspense fallback={null}><LazyInstructionsRead {...props}/></Suspense>; }
/** @param {{agent:string,name:string}} props */
export function AgentName(props:{agent:string,name:string}) { return <Suspense fallback={null}><LazyName {...props}/></Suspense>; }
/** @param {{company:string,agent:string,name:string}} props */
export function AgentSaveBar(props:{company:string,agent:string,name:string}) { return <Suspense fallback={null}><LazySaveBar {...props}/></Suspense>; }
/** @param {{company:string,agent:string,personName:string,voice:import('@/lib/agent-voice.mjs').AgentVoice}} props */
export function AgentVoice(props:{company:string,agent:string,personName:string,voice:import('@/lib/agent-voice.mjs').AgentVoice}) { return <Suspense fallback={null}><LazyVoice {...props}/></Suspense>; }
/** @param {{agent:string,speed:number|null,editable:boolean}} props */
export function AgentVoiceSpeed(props:{agent:string,speed:number|null,editable:boolean}) { return <Suspense fallback={null}><LazyVoiceSpeed {...props}/></Suspense>; }
/** @param {{agent:string,effort:string|null,editable:boolean}} props */
export function AgentEffort(props:{agent:string,effort:string|null,editable:boolean}) { return <Suspense fallback={null}><LazyEffort {...props}/></Suspense>; }
/** @param {{agent:string,on:boolean,days:number}} props */
export function AgentArchive(props:{agent:string,on:boolean,days:number}) { return <Suspense fallback={null}><LazyArchive {...props}/></Suspense>; }
export function AgentFallbackModel(props:ComponentProps<typeof AgentFallback>) { return <Suspense fallback={null}><LazyAgentFallback {...props}/></Suspense>; }
export function AgentModel(props:ComponentProps<typeof Model>) { return <Suspense fallback={null}><LazyModel {...props}/></Suspense>; }
export function VoiceSettings(props:{company:string,slug:string,owner:boolean}) { return <Suspense fallback={null}><LazyVoiceSettings {...props}/></Suspense>; }
export function ToolKeys(props:{company:string,asked:number}) { return <Suspense fallback={null}><LazyToolKeys {...props}/></Suspense>; }
