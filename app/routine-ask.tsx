'use client';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { askComposerFocus } from '@/lib/composer-focus';

// From what a Routine's run wrote to a chat about it (#5155): a new private Conversation with its Agent opens with the result
// quoted in its box, under a line that names the Routine and the run's time, for the person to write what they want after it.
// Nothing is sent for them. Drawn under a Routine's last result and on its run's page, for a person who can write.
/** @param when the run's time in full: "Today" said in a message is another day's when it is read again. */
export function RoutineAsk({slug,agent,routine,when,text}:{slug:string,agent:string,routine:string,when:string|null,text:string}) {
 const {t}=useI18n();
 const href=`/c/${slug}/chat/${agent}`;
 const quoted=text.trim().split('\n').map(line=>`> ${line}`.trimEnd()).join('\n');
 const paste=`${when?t('routineAskFromAt',routine,when):t('routineAskFrom',routine)}\n\n${quoted}\n\n`;
 // The main Agent's chat may send the person on to its opening Conversation, as the search box's "Ask" does.
 return <Link className="link-btn rt-result__open" href={href} onClick={event=>{ if(!event.metaKey&&!event.ctrlKey&&!event.shiftKey) askComposerFocus(href,'',`/c/${slug}/conversations/`,paste); }}>{t('routineAsk')}</Link>;
}
