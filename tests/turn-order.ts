import type { Page } from '@playwright/test';

// #5523, #5660: what the newest Turn did from top to bottom, as a person reads it once they open its card: each piece of thinking
// (`thinking`), each call by what its row says, and the reply's words (`words`).
export const turnOrder=async(page:Page)=>{
 const turn=page.locator('ol.turns > li[data-live], ol.turns > li[data-author=agent]').last(); const line=turn.locator('.steps__toggle');
 if(await line.getAttribute('aria-expanded',{timeout:5000})!=='true') await line.click({timeout:5000});
 return turn.evaluate(all=>[...all.querySelectorAll('.steps__list > li, .bubble--agent')].filter(each=>each.getClientRects().length>0)
  .map(each=>each.matches('.think')?'thinking':each.matches('.bubble--agent')?'words':String(each.querySelector('.step__open, .step__line')?.textContent)));
};
