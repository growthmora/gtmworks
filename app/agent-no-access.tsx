'use client';
import { useI18n } from '@/lib/i18n-client';

// What an open chat says when its Agent is hidden from the person while it is open (#3467): the name is the Agent the
// page already showed them, never one they did not see.
export function AgentNoAccess({name}:{name:string}) {
 const {t}=useI18n();
 return <div className="chat"><div className="transcript"><div className="transcript__col">
  <p className="note" role="alert">{t('agentNoAccess',name)}</p>
  <p className="note">{t('agentNoAccessAsk')}</p>
 </div></div></div>;
}
