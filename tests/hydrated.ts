import { expect, type Locator } from '@playwright/test';

// A press, a click or typing before React hydrated a server-drawn control does nothing, or loses the input: wait until
// every element the locator finds has its handlers. React leaves its props on an element as it hydrates it; this file
// is the one place that knows that (#1418). The locator is read again on each try, so a control a streamed segment
// swaps in is waited for too, and one not drawn yet is waited for rather than failed at once, until the test's own time
// limit, as page.waitForFunction did before.
export async function hydrated(control:Locator) {
 await expect.poll(()=>control.evaluateAll(nodes=>nodes.length>0&&nodes.every(node=>Object.getOwnPropertyNames(node).some(name=>name.startsWith('__reactProps$')))),
  {message:`${control} is hydrated`,timeout:0}).toBe(true);
}
