import { i18n } from '@/lib/i18n.mjs';
import { catalogueAddon } from '@/lib/addons.mjs';
import { pageAlert } from '@/lib/page-alert.mjs';
import Page from '@/app/page-frame';
import { InboxHead, InboxMarkAll, InboxNotes, InboxDone } from '@/app/inbox-page';
import Waiting from './waiting';
import type { InboxScreen } from './inbox-read';

/** The Inbox (#3706, #3997) drawn from its read, by its page and by the Device app (device/screens.tsx): its head says what is there;
 * Mentions and Board updates are the person's Plan board notifications, and Done is the items they decided, read from existing
 * waiting_items rows. `message` is the address's own, one of the product's (lib/page-alert.mjs). */
export function InboxView({slug,person,data:{company,writer,plan,view,waiting,done},message}:{slug:string,person:string,data:InboxScreen,message?:string}) {
 const {t}=i18n();
 return <Page title={t('inbox')} heading={<InboxHead slug={slug} company={company} plan={plan} drawn={waiting.items.length} doneDrawn={{count:done.count,more:done.more}}/>} actions={<InboxMarkAll slug={slug} plan={plan}/>}><main className="content" data-kanban={view?undefined:true}>
  {view==='done'?<InboxDone items={done.items} failed={done.unread}/>:view?<InboxNotes slug={slug} plan={catalogueAddon('plan-board')?.path??'plan'} view={view}/>:<Waiting key={`${company}:waiting`} company={company} slug={slug} writer={writer} me={person} items={waiting.items} questions={waiting.questions} unread={waiting.unread} message={pageAlert(message,t)}
   people={{slug}}/>}</main></Page>;
}
