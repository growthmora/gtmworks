import { usePathname, useSearchParams } from 'next/navigation';
import { boardComes, tabKey } from '@/lib/chat-tabs.mjs';
import { usePlanBoardShown } from '@/lib/plan-board-open';

/** The tab of the page this window shows (#5035, #5171), by its address, or by what the Plan board's page inside says it shows; null for a
 * page that is neither a chat nor a board. `comes`: a board whose address does not name it yet. */
export function useOwnTab(slug:string,lead?:string):{own:string|null,comes:boolean} {
 const path=usePathname(), search=useSearchParams(); const planBoard=usePlanBoardShown();
 const onPlan=path===`/c/${slug}/plan`||path.startsWith(`/c/${slug}/plan/`), said=onPlan&&planBoard!==undefined;
 const own=said?planBoard&&`plan/b/${planBoard}`:tabKey(path,search,lead);
 return {own,comes:!own&&!said&&boardComes(path,search)};
}
