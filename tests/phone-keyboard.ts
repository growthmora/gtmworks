import type { CDPSession, Page } from '@playwright/test';

// A phone's keyboard writes a word as one composition: it grows letter by letter in the field and is committed whole at its
// end. Playwright's own typing presses a key a letter and never composes, so what a page does to a word half written (the
// field drawn anew under it) is seen only here. Chromium's own debugging protocol sends what an Android keyboard sends.
/** Writes `text` in the field that has the focus, as a phone does; `half` runs with the last word half written. */
export async function compose(page:Page,cdp:CDPSession,text:string,half?:()=>Promise<void>) {
 const words=text.split(' ');
 for(const [place,word] of words.entries()) {
  if(place) await page.keyboard.insertText(' ');
  for(let end=1;end<=word.length;end+=1) {
   await cdp.send('Input.imeSetComposition',{text:word.slice(0,end),selectionStart:end,selectionEnd:end});
   if(place===words.length-1&&end===Math.ceil(word.length/2)) await half?.();
  }
  await cdp.send('Input.insertText',{text:word});
 }
}
