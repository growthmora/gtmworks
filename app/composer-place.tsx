'use client';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { shownName, useAgentRenames } from '@/app/agent-renames';
import type { AgentFaceState } from '@/lib/agent-face-states';

// What the Shell hands every composer below it. It is apart from the composer (app/conversation-composer.tsx) because the
// Shell is on every page: importing it from there gave every page the composer's code, on pages with no composer (#4325).
export type CallableAgent={id:string,connection_id:string,name:string,status?:AgentFaceState};
const CallableAgents=createContext<CallableAgent[]>([]);
// Hands down the Agents as the layout drew them: a value made anew with each draw or rename would make React draw every part
// still streaming in under it a second time, beside the server's hidden copy (#4025, #172).
export function CallableAgentsProvider({agents,children}:{agents:CallableAgent[],children:ReactNode}) {
 return <CallableAgents value={agents}>{children}</CallableAgents>;
}
// A name saved at Settings' own address shows in the "+" menu and the "@" list at once (#3173); a read of the layout
// replaces these Agents when the next draw lands.
export function useCallableAgents():CallableAgent[] {
 const agents=useContext(CallableAgents); const renamed=useAgentRenames();
 return useMemo(()=>agents.map(agent=>({...agent,name:shownName(renamed,agent.id,agent.name)})),[agents,renamed]);
}
// Where the composer is: the Company, whether the reader is its Owner, and who they are (whose unsent message the box
// keeps, #1478); and `conversations`, the Shell's read of all the reader's own current Conversations by name, newest first,
// for a box that offers them (the sidebar holds only the newest).
export type ComposerPlace={company:string,owner:boolean,person?:string,conversations?:(company:string)=>Promise<{id:string,title:string,agent:string}[]|null>};
const Place=createContext<ComposerPlace|null>(null);
// Read by a made Agent's card too (#2517): its Apps are read for the Company, and taken away only by its Owner.
export const useComposerPlace=()=>useContext(Place);
export function ComposerPlaceProvider({place,children}:{place:ComposerPlace|null,children:ReactNode}) {
 return <Place value={place}>{children}</Place>;
}
