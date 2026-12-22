'use client';
import { useSyncExternalStore } from 'react';

// The names this tab saved for its Agents while the layout that draws them could not be read again (#3139). Settings
// reached at their own address re-read only their page after a save (app/settings-redraw.ts, #3035): the sidebar, drawn by
// the Company's layout, would keep the old name until Settings are left. A saved name is put here, by Agent, and a part the
// layout draws shows it until the layout is read again. A read made after the save holds that name or a newer one (even
// the old name, given back by someone since), so each new read lets go of every rename it reaches: it is told apart by
// being a new read, never by the name it carries.
// With none saved the browser holds the server's own value, so a page's hydration draws no reader again (#4025).
const none:Readonly<Record<string,string>>={};
let renames=none;
const listeners=new Set<()=>void>();
const subscribe=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };
const emit=()=>{ for(const listener of listeners) listener(); };

/** Says the save kept `name` for the Agent. */
export function agentRenamed(agent:string,name:string) {
 if(renames[agent]===name) return;
 renames={...renames,[agent]:name};
 emit();
}

/** The layout was read again and lists these Agents: their renames are in what it read, and are let go. */
export function agentsRead(agents:readonly string[]) {
 const kept=Object.fromEntries(Object.entries(renames).filter(([agent])=>!agents.includes(agent)));
 if(Object.keys(kept).length===Object.keys(renames).length) return;
 renames=Object.keys(kept).length?kept:none;
 emit();
}

/** The name to show for an Agent the layout drew as `drawn`: the one this tab saved since that read, or `drawn`. */
export const shownName=(renamed:Readonly<Record<string,string>>,agent:string,drawn:string)=>renamed[agent]??drawn;

/** Every rename this tab saved since the layout was last read, by Agent; none on the server, which draws what it read. */
export function useAgentRenames() { return useSyncExternalStore(subscribe,()=>renames,()=>none); }
