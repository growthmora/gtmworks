import type { ReactNode } from 'react';
import Link from '@/lib/link';
import type { I18n } from '@/lib/i18n.mjs';
import type { DetailsTab } from '@/lib/agent-details.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { PageIcon } from '@/app/c/[slug]/log/icons';

export const Empty=({text}:{text:string})=><div className="panel-card"><p className="panel-empty">{text}</p></div>;

// The details panel's tabs around the parts drawn of what the server read (agent-details-drawn.tsx): a list left out is empty and
// shows the reference's empty line. The Agent's standing permissions (#166) close the Activity tab, as activityHTML ends
// with permsHTML. It imports no server code, so a component test draws the tabs as the server does.
export function detailsTabs({t,slug,agent,screen:live,activity,needs,usage,conversations,tools,routines,permissions,tasks,files,agentName,library,memory,log,logCount}:{t:I18n['t'],slug:string,agent:string,agentName:string,screen?:ReactNode,activity?:ReactNode,needs?:ReactNode,usage?:ReactNode,conversations?:ReactNode,tools?:ReactNode,routines?:ReactNode,permissions?:ReactNode,tasks?:ReactNode,files?:ReactNode,library?:ReactNode,memory?:ReactNode,log?:ReactNode,logCount?:number}):Record<DetailsTab,ReactNode> {
 // design-reference: screenSecHTML. The Agent's Screen (#712) is read in the browser (app/agent-screen.tsx); until a
 // page gives it, the screen is the reference's asleep frame: not a button.
 const screen=live??<section className="dp-sec" aria-labelledby="scr-h"><h3 className="dp-label"><span id="scr-h">{t('agentScreen')}</span></h3>
  <div className="scr-card"><div className="scr-thumb is-static"><div className="scr is-off">
   <span className="scr__bar" aria-hidden="true"><span className="scr__dots"><i/><i/><i/></span><span className="scr__url" dir="ltr"/></span>
   <span className="scr__body"><span className="scr__off"><ShellIcon name="moon"/><span>{t('agentScreenOff')}</span></span></span>
  </div></div></div></section>;
 return {
  activity:<>{screen}{needs}<section className="dp-sec"><h3 className="dp-label"><span>{t('agentLatestActivity')}</span></h3>{activity??<Empty text={t('agentActivityEmpty')}/>}</section>{conversations}{usage}{tools}{routines}{permissions}</>,
  tasks:tasks??<section className="dp-sec"><Empty text={t('agentTasksEmpty')}/></section>,
  // design-reference: filesTabHTML, without its Add button, which is not built: the Agent's Library (#194) above the
  // files of the Conversation it is opened from (#1331, app/agent-details-parts.tsx ConversationFilesPart). Opened
  // outside a Conversation (a new chat with no message yet) there are none.
  files:<>{library}{files??<section className="dp-sec" aria-labelledby="dp-files-h"><h3 className="dp-label" id="dp-files-h"><span>{t('agentFiles')} <span className="muted num">{0}</span></span></h3>
   <Empty text={t('agentFilesEmpty',agentName)}/></section>}</>,
  // design-reference: memoryHTML, without its Add button, which is not built: the notes, the search (#192), the edit
  // and the forget controls (#191).
  memory:memory??<section className="dp-sec"><Empty text={t('agentMemoryUnread')}/></section>,
  log:<section className="dp-sec"><h3 className="dp-label"><span>{t('chatTabLog')}{logCount!==undefined&&<> <span className="muted num">{logCount}</span></>}</span><Link className="link-btn" href={`/c/${slug}/log?who=t:${agent}`}>{t('agentOpenLog')}</Link></h3>
   {log??<Empty text={t('agentLogEmpty')}/>}
   <p className="lg-forever"><PageIcon name="lock"/><span>{t('logForever')}</span></p>
  </section>,
 };
}
