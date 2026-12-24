import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';

// The quiet line at the top of a person's direct chat with an Agent in a team (#25; design-reference: privLineHTML): it is a
// private chat, not the Team chat. It never says that nobody else reads it: an Administrator may (ADR 0072, #4650).
// `narrow`: in a Conversation, whose head says "Private" where it has the room, the line is a phone's.
export function PrivateLine({agent,narrow=false}:{agent:string,narrow?:boolean}) {
 const {t}=useI18n(); const [before,after]=t('conversationPrivate','\u0000').split('\u0000');
 return <p className={`priv-line${narrow?' priv-line--narrow':''}`}><ShellIcon name="lock"/><span>{before}<bdi>{agent}</bdi>{after}</span></p>;
}
