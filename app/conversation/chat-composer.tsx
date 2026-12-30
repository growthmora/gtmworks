'use client';
import { useSyncExternalStore, type Ref } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { MessageBoxHandle } from '@/app/conversation-composer';
import { ConversationComposer, type Chooses } from '@/app/conversation/composer';
import type { ThreadConversation } from '@/app/conversation/record';
import type { PressNow } from '@/app/conversation/page-press';
import { ReadAloudBar, ReadAloudNotSetUp } from '@/app/read-aloud';
import { useLiveHeld } from '@/app/live-voice';
import { ShellIcon } from '@/components/shell-icon';
import { toast } from '@/app/toast';
import { FloatingBox } from '@/app/floating-box';
import { NoModelHint } from '@/app/no-model-hint';
import { useRouter } from 'next/navigation';
import { useView } from '@/app/conversation/chat-view';

// The composer, told the record when it is there and given the send made before it as the transcript asks for its reply
// once loaded (#297). Over it, while the Conversation is archived, the line that says so (design-reference-card:
// renderChat's arc-line); a message sent then has brought it back (restore_written_conversation), which a toast says.
export function ChatComposer({company,conversation,writer,chooses,person,box,press,archived,restored,noModel=false}:{company:string,conversation:ThreadConversation,writer:boolean,chooses?:Chooses,person:string,box:Ref<MessageBoxHandle>,press?:Ref<PressNow|null>,archived:boolean,restored:()=>void,noModel?:boolean}) {
 const {live:store,slug}=useView(); const {t}=useI18n(); const router=useRouter();
 const live=useSyncExternalStore(store.subscribe,store.get,()=>undefined);
 const sent=()=>{ if(!archived) return; restored(); router.refresh(); toast(t('conversationBack'),{icon:'restore'}); };
 // While a reply is read aloud, the bar above the box keeps it in reach; with no voice engine, the quiet line under the
 // box says who sets one up (#1482).
 // A live voice conversation's panel takes the box's place (#1496); on a phone it covers the chat.
 // The box of a person who writes here floats out of its dock and back (#1507, app/floating-box.tsx).
 const held=useLiveHeld(conversation.id);
 const className=`composer-area${held?' is-live':''}`;
 const inside=<>{archived&&<p className="arc-line"><ShellIcon name="archive"/><span>{t(writer?'conversationArchivedLine':'conversationArchivedLineRead')}</span></p>}
  {/* Until something is written: a message its Agent cannot answer is then followed by the same words in the chat. */}
  {noModel&&writer&&!live?.record?.messages.length&&<NoModelHint owner slug={slug}/>}
  <ReadAloudBar/>
  <ConversationComposer company={company} conversation={conversation} record={live?.record??null} writer={writer} chooses={chooses} asked={live?.asked??store.earlier} sending={live?.sending??store.sendEarly} newest={live?.newest} box={box} press={press} usage sent={sent} steer={live?.steer} turn={live?.turn&&person?{...live.turn,person}:undefined}/>
  <ReadAloudNotSetUp/></>;
 return writer&&person?<FloatingBox person={person} className={className}>{inside}</FloatingBox>:<div className={className}>{inside}</div>;
}
