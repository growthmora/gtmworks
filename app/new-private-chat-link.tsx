'use client';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';

// The pen that opens a new private Conversation with an Agent (#2080, ADR 0041 item 2): on the Agent's face in the sidebar
// and in its Team chat's header. `className` says where it sits; both draw the same circle button, the same name and icon.
export default function NewPrivateChatLink({slug,agent,name,className,shown}:{slug:string,agent:string,name:string,className:string,shown?:string}) {
 const {t}=useI18n();
 return <Link className={`circle-btn ${className}`} href={`/c/${slug}/chat/${agent}`} aria-label={t('newPrivateChatWith',name)} title={t('newPrivateChatWith',name)}><ShellIcon name="compose"/>{shown&&<span>{shown}</span>}</Link>;
}
