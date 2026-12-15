'use client';
import { createContext, useContext, type ReactNode } from 'react';
import type { AgentSeers } from '@/lib/agent-seers.mjs';
import type { SaveSwitch } from './agent-switch';

// Who sees an Agent, for the card the main Agent's reply carries (#1548): the Company, the reader's own person id (whose
// row a Manager may not change, #3478) and the server's read and save (app/agent-visibility-actions), given by Shell, so
// the card imports no server code and a test gives its own. A card drawn under no provider has no row.
export type AgentSeersPlace={company:string,reader:string,read:(company:string,agent:string)=>Promise<AgentSeers|null>,save:SaveSwitch};
const Place=createContext<AgentSeersPlace|null>(null);

export function AgentSeersProvider({place,children}:{place:AgentSeersPlace|null,children:ReactNode}) {
 return <Place value={place}>{children}</Place>;
}

export const useAgentSeersPlace=()=>useContext(Place);
