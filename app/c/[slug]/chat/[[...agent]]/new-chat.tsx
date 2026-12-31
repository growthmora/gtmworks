'use client';
import type { ComponentProps } from 'react';
import { foundRead, partUrl, useSettingsPart } from '@/app/settings-part-read';
import { useNoModel } from '@/app/no-model-hint';
import type { ProviderLimits } from '@/lib/provider-limit';
import type { RoleMarks } from '@/lib/ready-role-marks';
import AgentChat, { type ShownAgent } from './agent-chat';

// An Agent's new chat with what only the Engine can say, read by the browser once the page is drawn (#4909, ADR 0030): the
// provider's limit (#3997) and that the Company has no model at all (#422), above the composer and in the gallery. Each is a
// read of its own, and its line appears when its answer lands; one that fails or is slow draws no line. The chat stays the
// same component meanwhile, so what the person is typing and the focus stay. `readAt` is when the page was drawn. The gallery opens with no role to add until the
// roles already asked for are read (#4909), so none is asked for twice. `agents` is what the screen's read answers (screen-read.ts,
// #5784): each with no details, which are read for the opened Agent alone, and for another when it is picked (#769).
type Chat=Omit<ComponentProps<typeof AgentChat>,'noModel'|'providerLimit'|'gallery'|'agents'>&{gallery?:Omit<NonNullable<ComponentProps<typeof AgentChat>['gallery']>,'marks'>|null,agents?:Omit<ShownAgent,'details'>[]};
export default function NewChat({owner,readAt,first,gallery=null,agents=[],...chat}:Chat&{owner:boolean,readAt:number}) {
 const reads=chat.writer&&!!chat.agent;
 const limit=useSettingsPart<{state:string,limits?:ProviderLimits}>(reads?partUrl(chat.company,'providerLimits'):null,readAt,foundRead,undefined,false,true);
 const asked=useSettingsPart<{state:string,marks?:RoleMarks}>(gallery&&chat.agent?partUrl(chat.company,'roleMarks',{agent:chat.agent.id}):null,readAt,foundRead,undefined,false,true);
 const marks=asked.data?.marks??(asked.state==='failed'?{}:null);
 const {noModel,unknown}=useNoModel(reads?chat.company:null,readAt);
 // Each is said only from this page's own read, never from one kept before: a limit lifted or a model connected since is not
 // denied for as long as a slow or failing Engine takes to say so.
 const limits=limit.state==='read'?limit.data?.limits:undefined;
 // First run is not told that all is set before it is known whether there is a model, or the read asked again could not tell (app/first-run-toast.tsx).
 return <AgentChat {...chat} agents={agents.map(one=>({...one,details:one.agent.id===chat.agent?.id?chat.details:null}))} gallery={gallery&&{...gallery,marks}} first={unknown?undefined:first} noModel={noModel?{owner}:null} providerLimit={limits?{limits,owner}:null}/>;
}
