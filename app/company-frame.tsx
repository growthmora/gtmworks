import type { ReactNode } from 'react';
import type { FrameScreen } from '@/app/c/[slug]/frame-read';
import Shell from './shell';
import { AgentAboutsProvider } from './agent-abouts';
import { PartsReader } from './settings-part-read';
import { PeopleFacesProvider } from './person-face';
import { ReduceMotionMark } from './reduce-motion-mark';
import { LastCompany } from './landing-company';

// What stands around every page of a Company (#612, #789), drawn from the frame's read alone, so the Company's layout and the
// Device app (device/) draw the same one (#5783). Every Agent's About, from the Engine's profile list, is read once for the
// screen after it is drawn (#2104, ADR 0030): the Shell's rail and context panel and the page inside them share the read. The
// people's photos (#3418) are given to every face under them the same way.
export function CompanyFrame({person,frame,children}:{person:string,frame:FrameScreen,children:ReactNode}) {
 return <PeopleFacesProvider faces={frame.faces}><AgentAboutsProvider company={frame.company.id} person={person}><PartsReader person={person}/><ReduceMotionMark on={frame.reduceMotion}/><LastCompany slug={frame.company.slug}/><Shell frame={frame} person={person}>{children}</Shell></AgentAboutsProvider></PeopleFacesProvider>;
}
