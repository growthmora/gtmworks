import { LooksProvider } from '@/lib/agent-looks-client';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { changeAgentLook, resetAgentLook } from '@/app/agent-look-actions';
import SettingsPage from '@/app/settings-page';
import type { OpenedSection, SettingsFrameData } from './screen-read';

/** Settings drawn from their frame's read and the open section's, by their page and by the Device app (device/screens.tsx). */
export function SettingsView({slug,person,frame,opened}:{slug:string,person:string,frame:SettingsFrameData,opened:OpenedSection}) {
 // The Shell the Company's layout draws holds the faces' outlines (#2554).
 return <LooksProvider looks={frame.looks} outlines={false} change={roleAtLeast(frame.role,'owner')?{company:frame.company.id,slug,save:changeAgentLook,reset:resetAgentLook}:null}><SettingsPage slug={slug} person={person} frame={frame} opened={opened}/></LooksProvider>;
}
