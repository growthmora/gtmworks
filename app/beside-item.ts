'use client';
import { useI18n } from '@/lib/i18n-client';
import { askOpenBeside } from './beside-carry';
import { useMac } from './command-search';
import { useNarrow } from './frame';
import type { MoreMenuItem } from './more-menu';

/** "Open beside" (#5172) in the menu of a chat's or a board's row and tab, by its page below the Company's address; a phone has one page and no such item. */
export function useBesideItem():(page:string)=>MoreMenuItem[] {
 const {t}=useI18n(); const narrow=useNarrow(), mac=useMac();
 return page=>narrow?[]:[{key:'beside',icon:'beside',keys:mac?'⌃ ⌘ ↵':'Alt ↵',label:t('besideOpen'),run:()=>askOpenBeside(page)}];
}
