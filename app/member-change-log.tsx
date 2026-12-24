import { locale, type I18n } from '@/lib/i18n.mjs';
import { formatNumber } from '@/lib/numbers.mjs';
import Link from '@/lib/link';
import { ReaderDateTime } from './agent-made';
import { Label } from './settings-page-parts';
import { roleOrder } from '@/lib/member-roles.mjs';

export type MemberAudit={id:number,action:string,created_at:string,actor_id:string|null,actor_name:string|null,person_id:string,person_name:string|null,before_data:Record<string,unknown>|null,after_data:Record<string,unknown>|null};
type T=I18n['t'];

/** How many changes the log on this page shows. A list cut here says so, and the Activity log holds every one of them. */
export const changeLogShown=200;

const roles=new Set<string>(roleOrder);
const actions:Record<string,string>={INSERT:'addedAMember',DELETE:'removedAMember',GRANT_AGENT:'grantedAgentAccess',REVOKE_AGENT:'revokedAgentAccess',SHOW_AGENT:'showedAnAgent',HIDE_AGENT:'hidAnAgent'};
// A Member's Role in its own words; the legacy agent_role key (spec #695) is shown as it was stored.
function value(key:'role'|'agent_role',field:unknown,t:T) {
 if(key==='role') return roles.has(String(field))?t(String(field)):'—';
 return field?String(field):'—';
}
// What one change of a Member's row changed: their Role, or an old Agent role (spec #695).
function changed(entry:MemberAudit,t:T) {
 // Which Agent a Member was shown or had hidden (#1354); the line reads only where that Agent is shown to the reader.
 if(entry.action==='SHOW_AGENT'||entry.action==='HIDE_AGENT') return String((entry.after_data??entry.before_data)?.agent_name??'');
 if(entry.action!=='UPDATE') return '';
 return (Object.entries({role:t('role'),agent_role:t('agentRole')}) as ['role'|'agent_role',string][])
  .filter(([key])=>entry.before_data?.[key]!==entry.after_data?.[key])
  .map(([key,label])=>t('memberAuditChange',label,value(key,entry.before_data?.[key],t),value(key,entry.after_data?.[key],t))).join(' · ');
}

// The change log of a Company's Members (#1351; before it, on the old Members page): who added, removed or changed a
// Member, whom, what changed and when, newest first, each time in the reader's own zone. The members trigger writes it
// (member_audit); a Contributor, a Manager or an Administrator reads it, as row-level security allows (#3995).
export function MemberChangeLog({t,audit,count,slug,names}:{t:T,audit:MemberAudit[]|null,count:number,slug:string,names:Record<string,string>}) {
 return <section className="dp-sec" aria-labelledby="co-h-log"><Label id="co-h-log">{t('changeLog')}</Label>
  {audit===null?<p className="set-hint" role="status">{t('changeLogNotRead')}</p>:audit.length?<ul className="panel-card">{audit.map(entry=>{ const detail=changed(entry,t);
   // Who left by themselves removed nobody: the line names them once, as the Activity log does.
   const left=entry.action==='DELETE'&&!!entry.actor_id&&entry.actor_id===entry.person_id; return <li className="panel-row" key={entry.id}>
   <span className="panel-row__text"><span className="panel-row__t"><bdi>{names[entry.actor_id||'']||entry.actor_name||t('system')}</bdi>: {left?t('leftTheCompany'):<>{t(actions[entry.action]||'changedMemberPermissions')} · <bdi>{names[entry.person_id]||entry.person_name||t('member')}</bdi></>}</span>
    <span className="panel-row__d">{detail&&<>{detail} · </>}<ReaderDateTime at={entry.created_at}/></span></span>
  </li>; })}</ul>:<p className="set-hint">{t('noChangesRecordedYet')}</p>}
 {audit!==null&&count>audit.length&&<p className="set-hint">{t('changeLogNewest',formatNumber(audit.length,0,locale),formatNumber(count,0,locale))} <Link className="link-btn" href={`/c/${slug}/log?kind=members`}>{t('changeLogAll')}</Link></p>}
 </section>;
}
