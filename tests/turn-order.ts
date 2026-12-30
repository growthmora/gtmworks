import type { Page } from '@playwright/test';

// #5523: what the newest Turn shows from top to bottom, as a person reads it: each piece of thinking (`thinking`), each group of calls
// by its line without its time, and the reply's words (`words`).
export const turnOrder=(page:Page)=>page.locator('ol.turns > li[data-live], ol.turns > li[data-author=agent]').last().evaluate(turn=>
 [...turn.querySelectorAll('.think, .steps > .steps__toggle, .bubble--agent')].filter(each=>each.getClientRects().length>0&&(each.matches('.think')||!each.closest('.think')))
  .map(each=>each.matches('.think')?'thinking':each.matches('.bubble--agent')?'words':String(each.textContent).replace(/ · .*$/,'')));
