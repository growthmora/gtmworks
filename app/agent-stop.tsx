'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import type { AgentFaceState } from '@/lib/agent-face-states';
import { useAgentState, useSidebarAsks, useSidebarRefresh } from './sidebar-live';
import { toast } from './toast';

// An Agent's page Stop (#3997): a Manager stops what the Agent runs now while its face says working, or says its Team
// chat waits while a Turn of it is open. The page names the
// Agent alone; the route finds its open Turns and names no Conversation. The live state comes from the sidebar's poll, as
// the face does, so Stop appears as soon as the Agent starts work and leaves when it ends.
export function AgentStop({company,agent,name,state}:{company:string,agent:string,name:string,state:AgentFaceState}) {
 const {t}=useI18n();
 const live=useAgentState(agent,state);
 const asks=useSidebarAsks();
 const refresh=useSidebarRefresh();
 const [busy,setBusy]=useState(false);
 if(live!=='working'&&!asks?.[agent]) return null;
 const stop=async()=>{
  if(busy) return;
  setBusy(true);
  try {
   const response=await fetch('/api/agent-stop',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent}),cache:'no-store'});
   if(response.ok) {
    const answer=await response.json().catch(()=>({})) as {stopped?:boolean,held?:boolean};
    if(answer.stopped) toast(t(answer.held?'agentsPlaceStoppedTask':'agentsPlaceStopped',name),{icon:'stop'});
    else toast(t('agentsPlaceNotRunning'));
   } else toast(t('agentsPlaceStopFailed'),{icon:'x'});
  } catch { toast(t('agentsPlaceStopFailed'),{icon:'x'}); }
  finally { setBusy(false); refresh?.(); }
 };
 return <button type="button" className="ag-head-btn" id="ag-stop" title={t('agentsPlaceStopHint')} disabled={busy} onClick={()=>void stop()}>
  <ShellIcon name="stop"/><span className="ag-head-btn__t">{t('agentsPlaceStop')}</span>
 </button>;
}
