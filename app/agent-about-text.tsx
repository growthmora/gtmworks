'use client';
import type { ReactNode } from 'react';
import { useAgentAbout } from './agent-abouts';

// An Agent's About in a server-drawn part of Settings, filled by the screen's one Engine read (#2104, ADR 0030).
export function AgentAboutLine({agent}:{agent:string}) {
 const about=useAgentAbout(agent);
 return about?<span className="panel-row__d"><bdi>{about}</bdi></span>:null;
}

export function AgentAboutText({agent}:{agent:string}) {
 const about=useAgentAbout(agent);
 return about?<bdi>{about}</bdi>:null;
}

// An Agent's About with its state after it: the dot goes with the state, so neither ends a line alone.
export function AgentAboutState({agent,state}:{agent:string,state:string}) {
 const about=useAgentAbout(agent);
 return <>{about&&<><bdi>{about}</bdi>{' '}</>}<span className="dp-id__state">{about&&'·\u00a0'}{state}</span></>;
}

export function AgentAboutValue({agent,empty='—'}:{agent:string,empty?:ReactNode}) {
 const about=useAgentAbout(agent);
 return about?<bdi>{about}</bdi>:<>{empty}</>;
}
