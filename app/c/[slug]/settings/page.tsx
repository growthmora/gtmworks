import { after } from 'next/server';
import { headers } from 'next/headers';
import { settingsRenderKind } from '@/lib/diagnostics.mjs';
import { drawnFrom } from '@/lib/screen-read';
import { logSettingsOpen, markSettingsOpen, startSettingsOpen } from '@/lib/settings-open-timing';
import { LooksProvider } from '@/lib/agent-looks-client';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { changeAgentLook, resetAgentLook } from '@/app/agent-look-actions';
import SettingsPage from '@/app/settings-page';
import { settingsAsked, settingsFrame, settingsSection } from './screen-read';

// Settings, a page of the Company's frame (#3812; design-reference-layout: Settings as a page, spec #3698 story 29): the
// rail and the top bar stay in reach, no context panel is drawn beside it (app/frame.tsx), and its section list and the
// open section fill the page. Every way in (the rail's gear, the account menu, an Agent's gear, a link, a reload) opens
// this same page at its address. What it is drawn from is its frame's read and the open section's (screen-read.ts, #5786),
// asked together, which GET /api/screens/settings and GET /api/screens/settings-section answer too.
export default async function SettingsRoute({params,searchParams}:{params:Promise<{slug:string}>,searchParams:Promise<Record<string,string|string[]|undefined>>}) {
 const {slug}=await params, given=await searchParams;
 const timing=startSettingsOpen();
 const asked=settingsAsked(slug,new URLSearchParams(Object.entries(given).flatMap(([name,value])=>[value??[]].flat().map(one=>[name,one]))));
 const [frameRead,sectionRead]=await Promise.all([settingsFrame(asked).then(read=>{ markSettingsOpen('frame'); return read; }),settingsSection(asked)]);
 const {person,data:frame}=drawnFrom(frameRead), {data:opened}=drawnFrom(sectionRead);
 markSettingsOpen('reads',opened.section);
 const {company}=frame;
 // Each step's time, written once the response has gone (docs/production-logs.md: settings_opened).
 const render=settingsRenderKind(await headers(),slug,given);
 after(()=>logSettingsOpen(timing,company.id,render));
 // Nothing is left to wait for: the page's first bytes leave next.
 markSettingsOpen('firstByte');
 // The Shell the Company's layout draws holds the faces' outlines (#2554).
 return <LooksProvider looks={frame.looks} outlines={false} change={roleAtLeast(frame.role,'owner')?{company:company.id,slug,save:changeAgentLook,reset:resetAgentLook}:null}><SettingsPage slug={slug} person={person} frame={frame} query={asked.query} opened={opened}/></LooksProvider>;
}
