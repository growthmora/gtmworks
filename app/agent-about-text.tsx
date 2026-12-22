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

export function AgentAboutPrefix({agent}:{agent:string}) {
 const about=useAgentAbout(agent);
 return about?<><bdi>{about}</bdi>{' · '}</>:null;
}

export function AgentAboutValue({agent,empty='—'}:{agent:string,empty?:ReactNode}) {
 const about=useAgentAbout(agent);
 return about?<bdi>{about}</bdi>:<>{empty}</>;
}
