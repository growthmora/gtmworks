'use client';
import { lazy, Suspense, useState } from 'react';
import { useHydrated } from '@/lib/hydrated';
import { later } from '@/lib/later';
import { useSidebarPauses } from './sidebar-live';

// What a page says of a Pause (#5938, ADR 0105). Most days there is none, so every page loads only the look at whether one stands, and
// the line itself (app/agent-pause.tsx) when it does: with the page the server draws, and by itself where the browser opens it.
const standing=()=>import('./agent-pause').then(file=>file.Standing);
const Streamed=lazy(()=>standing().then(part=>({default:part}))), Opened=later(standing,part=>part);

/** The line every screen shows while a Pause stands. `may`: the reader's Role lifts it. */
export function PauseLine({company,may}:{company:string,may:boolean}) {
 const pauses=useSidebarPauses(); const hydrated=useHydrated(); const [streamed]=useState(!hydrated&&!!pauses?.length);
 if(!pauses?.length) return null;
 const line={pauses,company,may};
 return streamed?<Suspense fallback={null}><Streamed {...line}/></Suspense>:<Opened {...line}/>;
}

const Waits=later(()=>import('./agent-pause'),file=>file.TaskWaits);
/** On a Task that is not done, why it waits while its Agent is held (app/card-window.tsx). */
export function PausedTask({agent}:{agent:{id:string,name:string}}) {
 const pauses=useSidebarPauses();
 return pauses?.length?<Waits pauses={pauses} agent={agent}/>:null;
}
