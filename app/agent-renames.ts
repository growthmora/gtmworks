'use client';
import { useSyncExternalStore } from 'react';

// The names this tab saved for its Agents while the layout that draws them could not be read again (#3139). Settings
// reached at their own address re-read only their page after a save (app/settings-redraw.ts, #3035): the sidebar, drawn by
// the Company's layout, would keep the old name until Settings are left. A saved name is put here, by Agent, with the name
// the layout drew before it, and a part the layout draws shows it while the layout still draws that old name. Once the
// layout is read again it draws the saved name, or another one someone saved since, and the rename is let go.
export type AgentRename={from:string,to:string};
let renames:Readonly<Record<string,AgentRename>>={};
const none:Readonly<Record<string,AgentRename>>={};
const listeners=new Set<()=>void>();
const subscribe=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };

/** Says the Agent was renamed from `from` (the name it had before this save) to `to` (the name the save kept). */
export function agentRenamed(agent:string,from:string,to:string) {
 const was=renames[agent];
 // A second rename before the layout was read again: the layout still draws the first one's old name.
 const drawn=was&&was.to===from?was.from:from;
 if(was?.from===drawn&&was.to===to) return;
 renames={...renames,[agent]:{from:drawn,to}};
 for(const listener of listeners) listener();
}

/** The layout drew the Agent as `drawn`: a rename it no longer draws the old name of is over, and is let go, so a later
 * return to that old name, by anyone, is drawn as the layout reads it. */
export function agentDrawn(agent:string,drawn:string) {
 const rename=renames[agent];
 if(!rename||rename.from===drawn) return;
 renames=Object.fromEntries(Object.entries(renames).filter(([id])=>id!==agent));
 for(const listener of listeners) listener();
}

/** The name to show for an Agent the layout drew as `drawn`: the one this tab saved since, or `drawn`. */
export function shownName(renamed:Readonly<Record<string,AgentRename>>,agent:string,drawn:string) {
 const rename=renamed[agent];
 return rename&&rename.from===drawn?rename.to:drawn;
}

/** Every rename this tab saved, by Agent; none on the server, which draws what it read. */
export function useAgentRenames() { return useSyncExternalStore(subscribe,()=>renames,()=>none); }
