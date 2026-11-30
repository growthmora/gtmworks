'use client';
import type { ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { SettingsIcon } from '@/app/settings-icons';
import { partUrl, useSettingsPart } from '@/app/settings-part-read';

// An Agent whose profile the Engine no longer holds is shown as missing (#1058), found by the read the page makes after
// it is drawn (ADR 0030: no screen waits on the Engine). The read is one part for the whole Company, shared by every row
// and the missing Agent's own page, so a list of Agents costs one Engine call. A read that fails marks nothing: a missed
// read never hides a working Agent.
type Presence={state:'found',missing:string[]}|{state:'unread',missing:string[]};
const good=(data:Presence|null|undefined)=>data?.state==='found';

/** The Agent's state line, or Missing when the read on this page finds no profile for it. */
export function AgentMissingMeta({company,agent,asked,children}:{company:string,agent:string,asked:number,children?:ReactNode}) {
 const {t}=useI18n();
 const read=useSettingsPart<Presence>(partUrl(company,'presence'),asked,good);
 if(read.data?.state==='found'&&read.data.missing.includes(agent))
  return <span className="panel-row__meta is-missing" data-missing>{t('agentMissing')}</span>;
 return <>{children}</>;
}

/** The one line under an Agent's name in the Agents list, or Missing when its profile is gone. */
export function AgentMissingLine({company,agent,asked,children}:{company:string,agent:string,asked:number,children?:ReactNode}) {
 const {t}=useI18n();
 const read=useSettingsPart<Presence>(partUrl(company,'presence'),asked,good);
 if(read.data?.state==='found'&&read.data.missing.includes(agent))
  return <p className="agent-missing" data-missing>{t('agentMissing')}</p>;
 return <>{children}</>;
}

/** The one line on an Agent's page saying what to do about a profile the Engine lost. */
export function AgentMissingNote({company,agent,asked}:{company:string,agent:string,asked:number}) {
 const {t}=useI18n();
 const read=useSettingsPart<Presence>(partUrl(company,'presence'),asked,good);
 if(read.data?.state!=='found'||!read.data.missing.includes(agent)) return null;
 return <p className="ro-note sov-warn" role="note" id="agent-profile-missing" data-missing><SettingsIcon name="shield"/><span>{t('agentProfileMissing')}</span></p>;
}
