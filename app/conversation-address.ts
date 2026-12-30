'use client';
import { useI18n } from '@/lib/i18n-client';
import { writeClipboard } from '@/lib/clipboard';
import { toast } from './toast';
import type { MoreMenuItem } from './more-menu';

// A Conversation has its own address (/c/<company>/conversations/<id>), so the ⋯ menu of its row says what the browser's
// own menu on a link says: "Open in a new tab" and "Copy link" (#2532). The right-click menu replaces the browser's on
// a link, and is the same menu (app/more-menu.tsx), so it loses nothing. Both items are one line apart, before the
// row's last act.
export function useConversationAddress(slug:string) {
 const items=useAddressItems();
 return (chat:{id:string})=>items(`/c/${slug}/conversations/${chat.id}`);
}
/** The two items for any page's address: a chat's tab has them too (#5035), where "tab" alone would name its own strip. */
export function useAddressItems(newTab='conversationOpenNewTab') {
 const {t}=useI18n();
 return (path:string):MoreMenuItem[]=>{
  return [
   {key:'new-tab',icon:'external',label:t(newTab),apart:true,run:()=>{ window.open(path,'_blank','noopener'); }},
   {key:'copy-link',icon:'link',label:t('conversationCopyLink'),run:()=>void writeClipboard(new URL(path,window.location.origin).href).then(done=>toast(t(done?'conversationLinkCopied':'conversationLinkNotCopied'),{icon:done?'check':'x'}))},
  ];
 };
}
