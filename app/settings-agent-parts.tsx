'use client';
import { useEffect, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { AgentAbout as AboutRead } from '@/lib/agent-about.mjs';
import type { AgentVoice as VoiceRead } from '@/lib/agent-voice.mjs';
import type { AgentArchive as ArchiveRead } from '@/lib/agent-archive.mjs';
import type { StandingPermission } from '@/lib/standing-permissions.mjs';
import type { AgentSkillRow } from './settings-agent-form';
import { StandingPermissions } from './standing-permissions';
import { useBoardPermissions } from './whiteboard-permissions';
import { AgentName, AgentAbout, AgentInstructions, AgentInstructionsReadOnly, AgentSkills, AgentVoice, AgentEffort, AgentVoiceSpeed, AgentModel, AgentFallbackModel, AgentArchive, bringAgentCode } from './settings-lazy';
import { goodInShape, waitingInShape } from '@/lib/settings-part-good.mjs';
import { partUrl, useSettingsPart, foundRead as found, firstReading as reading, PartReading, type Asking } from './settings-part-read';
import { TryAgain } from './try-again';

// The parts of an Agent's page in Settings that its own Engine profile keeps (#161, #162, #166, #176, #179, #180, #182,
// #29), each read by the browser on its own after the page is drawn from what gtmworks stores (#898, ADR 0030): the page
// never waits for the Engine, and a slow part holds up no other. A part still on its first read says so; one whose read
// fails keeps its last good read, and with none is drawn as an Engine that could not be read always was: no editor, and
// the read-only value's empty mark. Who may change each part is as it was: only the read moved.
type How={state:string,own:boolean,instructions:string,sectionChars:number,limit:number}|null;
type Skills={state:string,own:boolean,skills:AgentSkillRow[]|null}|null;
type Permissions={state:string,permissions:StandingPermission[]|null};
export type AgentModelRead={models:{agents:{model:string|null,own:boolean,choosable:boolean,effort:string|null,fallback?:{model:string|null}|null,options:{provider:string,providerName:string,model:string}[]|null}[]}|null};
const useAgentPart=<T,>(company:string,agent:string,part:string,asked:number,good:(data:T)=>boolean=found as (data:T)=>boolean,waiting?:(data:T)=>boolean):Asking<T>=>{
 useEffect(()=>{ bringAgentCode(part); },[part]);
 return useSettingsPart<T>(partUrl(company,part,{agent}),asked,good,waiting);
};
// One empty list for every draw: StandingPermissions treats a new list as the server's list drawn again.
const none:StandingPermission[]=[];

function Line({children}:{children:ReactNode}) { return <div className="panel-card"><p className="panel-empty">{children}</p></div>; }

// The Agent's name (#1569): the Owner and the Managers rename it on its own profile, as About, once the About read says
// it is its own (one read, shared with About's); every other Role, and an Agent still on the Company's shared profile,
// whose rename the server always refuses, reads the row, which gtmworks's own name draws at once.
export function NamePart({company,agent,name,handle,canManage,asked}:{company:string,agent:string,name:string,handle:string,canManage:boolean,asked:number}) {
 const {t}=useI18n();
 const read=useAgentPart<AboutRead|null>(company,agent,'about',asked);
 if(canManage&&read.data?.state==='found'&&read.data.own) return <AgentName agent={agent} name={name}/>;
 return <li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('settingsName')}</span><span className="panel-row__d ro-val" id="set-name-val"><bdi>{name}</bdi> · <bdi dir="ltr">{handle}</bdi></span></span></li>;
}

// About is the Agent's profile description (#161): editable by the Owner and Managers on its own profile, once read.
export function AboutPart({company,agent,name,canManage,asked}:{company:string,agent:string,name:string,canManage:boolean,asked:number}) {
 const read=useAgentPart<AboutRead|null>(company,agent,'about',asked);
 if(reading(read)) return <PartReading/>;
 const about=read.data;
 return canManage&&about?.state==='found'&&about.own?<AgentAbout agent={agent} name={name} description={about.description??''}/>
  :<div className="panel-card"><p className="ro-text" id="set-about">{about?.description||'—'}</p></div>;
}

// How it works (#176): the Owner edits it on the Agent's own profile, every other Role reads it with its line breaks.
export function HowPart({company,agent,name,owner,asked}:{company:string,agent:string,name:string,owner:boolean,asked:number}) {
 const {t}=useI18n();
 const read=useAgentPart<How>(company,agent,'how',asked);
 if(reading(read)) return <PartReading/>;
 const how=read.data;
 return owner&&how?.state==='found'&&how.own?<AgentInstructions agent={agent} name={name} instructions={how.instructions??''} sectionChars={how.sectionChars??0} limit={how.limit??20000}/>
  :<AgentInstructionsReadOnly instructions={how?.state==='found'?how.instructions:''} empty={how?.state==='found'?t('settingsHowEmpty'):'—'}/>;
}


// Thinking: the Agent's own model (#29), then its thinking level (#179), the Owner's alone on its own profile once read,
// then the Fallback model (#937) its profile holds, a fact for every Role. Every Agent learns by itself (#1483), so no
// learning mode is drawn.
export function ThinkingPart({company,agent,name,owner,asked}:{company:string,agent:string,name:string,owner:boolean,asked:number}) {
 const {t}=useI18n();
 // Good in the shape the web process keeps it in (lib/settings-part-good.mjs, #2997): choices unread are said by the picker,
 // and asked again while the tab is open (#3109).
 const read=useAgentPart<AgentModelRead>(company,agent,'agentModel',asked,data=>goodInShape('agentModel',data),data=>waitingInShape('agentModel',data));
 if(reading(read)) return <PartReading/>;
 const mine=read.data?.models?.agents[0];
 if(!mine) return <Line><span>{t('settingsModelsUnread')}</span> <TryAgain again={read.again} asking={read.asking}/></Line>;
 return <>
  <AgentModel key={agent} company={company} agent={agent} name={name} model={mine.model} options={mine.options} choosable={mine.choosable} owner={owner} readAt={read.readAt}/>
  <AgentEffort agent={agent} effort={mine.effort} editable={owner&&mine.own===true&&mine.effort!==null}/>
  <AgentFallbackModel company={company} agent={agent} fallback={mine.fallback??null} readAt={read.readAt}/>
 </>;
}

// The Agent's voice (#162): editable on its own profile by the Owner and Managers, read-only for everyone else. Its speed
// is in Advanced and shares this read.
export function VoicePart({company,agent,personName,canManage,asked}:{company:string,agent:string,personName:string,canManage:boolean,asked:number}) {
 const {t}=useI18n();
 const read=useAgentPart<VoiceRead|null>(company,agent,'voice',asked);
 if(reading(read)) return <PartReading/>;
 const voice=read.data;
 return canManage&&voice?.state==='found'&&voice.own?<AgentVoice company={company} agent={agent} personName={personName} voice={voice}/>
  :<ul className="panel-card"><li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('settingsVoice')}</span>
   <span className="panel-row__d ro-val" id="set-voice-val">{voice?.state==='found'?voice.voiceName??'—':'—'}</span></span></li></ul>;
}
export function VoiceSpeedPart({company,agent,canManage,asked}:{company:string,agent:string,canManage:boolean,asked:number}) {
 const read=useAgentPart<VoiceRead|null>(company,agent,'voice',asked);
 const voice=read.data;
 return <AgentVoiceSpeed agent={agent} speed={voice?.state==='found'?voice.speed:null} editable={canManage&&voice?.state==='found'&&voice.own}/>;
}

// Archiving the Agent's idle Conversations (#1470): the Engine's own sweep, read and drawn for a Manager and up alone (the
// Settings page draws no part for anyone else, and the read refuses them). An Agent on another Agent's profile, or an Engine
// that cannot be read, shows the line that says so instead of the switch.
export function ArchivePart({company,agent,asked}:{company:string,agent:string,asked:number}) {
 const {t}=useI18n();
 const read=useAgentPart<ArchiveRead|null>(company,agent,'archive',asked);
 if(reading(read)) return <PartReading/>;
 const archive=read.data;
 if(archive?.state!=='found') return <Line><span>{t('settingsArchiveUnread')}</span> <TryAgain again={read.again} asking={read.asking}/></Line>;
 if(!archive.own) return <Line>{t('settingsArchiveShared')}</Line>;
 return <AgentArchive agent={agent} on={archive.on} days={archive.days}/>;
}

// What the Agent may do without asking again (#166): «Reading…» while its first read is on its way; an Engine that cannot
// be read draws no section, as an empty list does. The whiteboards its Routines may use (#5427) are given here, whatever the first read says.
export function PermissionsPart({company,slug,agent,name,owner,canRevoke,asked}:{company:string,slug:string,agent:string,name:string,owner:boolean,canRevoke:boolean,asked:number}) {
 const read=useAgentPart<Permissions>(company,agent,'permissions',asked);
 const boards=useBoardPermissions({company,slug,agent,name,owner,adds:true});
 if(reading(read)) return <PartReading/>;
 return <StandingPermissions key={agent} company={company} agent={agent} permissions={read.data?.permissions??none} canRevoke={canRevoke} boards={boards} heading="h5"/>;
}

// The Agent's own Skills and their switches (#180), switchable by the Owner and Managers on its own profile once listed.
export function SkillsPart({company,agent,name,slug,learning,canManage,asked}:{company:string,agent:string,name:string,slug:string,learning:boolean,canManage:boolean,asked:number}) {
 const {t}=useI18n();
 const read=useAgentPart<Skills>(company,agent,'skills',asked);
 if(reading(read)) return <section className="dp-sec" aria-labelledby="set-h-skills"><h5 className="dp-label" id="set-h-skills" tabIndex={-1}><span>{t('settingsSkills')}</span></h5><PartReading/></section>;
 const skills=read.data;
 return <AgentSkills agent={agent} name={name} slug={slug} learning={learning} skills={skills?.state==='found'?skills.skills:null} editable={canManage&&skills?.state==='found'&&skills.own} retry={<TryAgain again={read.again} asking={read.asking}/>}/>;
}
