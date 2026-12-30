'use client';
// A message sent here whose answer was lost and whose Turn never began (#1940): the Engine's chat socket carries no key,
// so the Engine may or may not have it, and the session holds no row of it. So is one that waited in the Engine's queue
// when the Engine restarted (lib/engine/turns/resume.mjs). It is drawn as not sent, with "Send again",
// which sends its words, and what this tab still holds of its files, as a new message; nothing is sent on its own. The
// line says it shows twice if the Agent did get it. Where each part of the Conversation lives: docs/conversation-code.md.
import { useI18n } from '@/lib/i18n-client';

// `again`: absent for someone who may not write here, or when nothing of the message is left to send (a reload let go of
// files sent with no words). `busy` while a press of it is on its way.
export function UnsentLine({agent,again,busy=false}:{agent:string,again?:()=>void,busy?:boolean}) {
 const {t}=useI18n();
 return <p className="note" role="status" data-outcome="unsent">{t('conversationUnsent',agent)}{again&&<> <button type="button" className="link-btn" disabled={busy} onClick={again}>{t('conversationResend')}</button></>}</p>;
}
