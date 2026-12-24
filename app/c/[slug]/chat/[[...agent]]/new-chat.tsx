'use client';
import type { ComponentProps } from 'react';
import { foundRead, partUrl, useSettingsPart } from '@/app/settings-part-read';
import type { ProviderLimits } from '@/lib/provider-limit';
import AgentChat from './agent-chat';

// An Agent's new chat with what only the Engine can say, read by the browser once the page is drawn (#4909, ADR 0030): the
// provider's limit (#3997) and that the Company has no model at all (#422), above the composer and in the gallery. Each is a
// read of its own, and its line appears when its answer lands; one that fails or is slow draws no line. The chat stays the
// same component meanwhile, so what the person is typing and the focus stay. `readAt` is when the page was drawn.
export default function NewChat({owner,readAt,first,...chat}:Omit<ComponentProps<typeof AgentChat>,'noModel'|'providerLimit'>&{owner:boolean,readAt:number}) {
 const reads=chat.writer&&!!chat.agent;
 const limit=useSettingsPart<{state:string,limits?:ProviderLimits}>(reads?partUrl(chat.company,'providerLimits'):null,readAt,foundRead);
 const model=useSettingsPart<{state:string,has?:boolean}>(reads?partUrl(chat.company,'hasModel'):null,readAt,foundRead);
 // "No model" is said only from this page's own read, never from one kept before: a model connected a moment ago is not denied.
 const noModel=model.state==='read'&&model.data?.has===false;
 // First run is not told that all is set before it is known whether there is a model (app/first-run-toast.tsx).
 return <AgentChat {...chat} first={reads&&model.state==='reading'?undefined:first} noModel={noModel?{owner}:null} providerLimit={limit.data?.limits?{limits:limit.data.limits,owner}:null}/>;
}
