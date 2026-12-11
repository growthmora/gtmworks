'use client';
import { useState, type FormEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { AgentFace } from '@/components/agent-face';
import { AgentMissingLine } from '@/app/agent-missing';
import { useAgentAbouts } from '@/app/agent-abouts';

type Agent={id:string,connection_id:string,name:string,is_default:boolean};
// The Company's Agents on its own Engine (#342: no Agent is attached by hand): the main Agent is the Company's own and
// cannot be removed; an Owner removes another one, for good, once confirmed. Pressing an Agent's row opens its Team chat
// (ADR 0041 item 1, #2080).
export default function CompanyHermesAgents({company,slug,owner,initial}:{company:string,slug:string,owner:boolean,initial:Agent[]}) {
 const {t}=useI18n(); const abouts=useAgentAbouts(); const [agents,setAgents]=useState(initial); const [error,setError]=useState(''); const [pending,setPending]=useState(false);
 async function submit(event:FormEvent<HTMLFormElement>) {
  event.preventDefault(); const form=event.currentTarget; const fields=Object.fromEntries([...new FormData(form)].filter(([,value])=>value!==''));
  // A removal deletes the Agent for good (#1099): its profile in the Engine and every Conversation with it.
  const named=agents.find(agent=>agent.id===fields.agent)?.name??'';
  if(!window.confirm(t('hermesRemoveAgentConfirm',named))) return;
  setPending(true); setError('');
  try {
   const response=await fetch('/api/hermes-agents',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...fields,company})});
   const result=await response.json();
   if(!response.ok) { setError(result.error); return; }
   setAgents(result.agents); form.reset();
  } catch { setError('hermesAgentFailed'); } finally { setPending(false); }
 }
 return <section className="panel agents-panel company-hermes-agents" aria-label={t('hermesCompanyAgents')}>
  <h2>{t('hermesCompanyAgents')}</h2><p>{t('hermesDefaultHelp')}</p>
  {error&&<p role="alert">{t(error)}</p>}
  <div className="detail-rows">{agents.length===0?<p className="empty">{t('noAgentsYet')}</p>:agents.map(agent=><div className="detail-row flex-wrap" key={agent.id}>
   <div className="flex flex-1 items-center gap-3"><AgentFace agent={agent.id} size={24}/><div className="agent-row-main"><strong dir="auto" className="break-words"><Link className="agent-row-link" href={`/c/${slug}/team/${agent.id}`} title={t('teamChatWith',agent.name)}>{agent.name}</Link></strong><p dir="auto">{abouts[agent.id]}</p>
    <AgentMissingLine company={company} agent={agent.id} asked={0}>{agent.is_default?<p>{t('hermesDefaultAgent')}</p>:null}</AgentMissingLine></div></div>
   {owner&&<div className="stack w-full sm:w-auto">{agent.is_default?<p>{t('hermesMainCannotRemove')}</p>
    :<form onSubmit={submit} className="agent-webhook-form"><input type="hidden" name="agent" value={agent.id}/>
     <button className="button" disabled={pending} aria-label={t('hermesRemoveAgentNamed',agent.name)}>{t('hermesRemoveAgent')}</button>
    </form>}</div>}
  </div>)}</div>
 </section>;
}
