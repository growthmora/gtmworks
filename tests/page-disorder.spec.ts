import { test, expect } from './offline-browser';
import { disorderPages } from './page-disorder';

// #4455: under a disorder run's seed, of two reads of one address that are out together the newer is answered first, and every
// answer comes whole. The page here is the test's own, with a list drawn as each read lands and one that orders its reads, so
// the old fault shows on the first run and its cure does not.
const list = `<!doctype html><p id="lands"></p><p id="ordered"></p><script>
let asked=0, drawn=0;
function read() { const mine=++asked;
 return fetch('/api/list?company=1').then(answer=>answer.json()).then(({ n })=>{
  document.getElementById('lands').textContent=n;
  if(mine>=drawn) { drawn=mine; document.getElementById('ordered').textContent=n; } }); }
</script>`;

test('of two reads out together the newer is answered first, on every seed: a screen that draws each as it lands goes back in time', async ({ browser }) => {
  for (const seed of [1, 2, 3]) {
    const opened = await browser.newContext();
    await disorderPages(opened, seed);
    const shown = await opened.newPage(); let n = 0;
    await shown.route('**/*', route => new URL(route.request().url()).pathname === '/api/list' ? route.fulfill({ json: { n: ++n } }) : route.fulfill({ contentType: 'text/html', body: list }));
    await shown.goto('http://127.0.0.1/');
    await shown.evaluate(() => { const { read } = window as unknown as { read: () => Promise<void> }; return Promise.all([read(), read()]); });
    await expect(shown.locator('#lands')).toHaveText('1');
    await expect(shown.locator('#ordered')).toHaveText('2');
    await opened.close();
  }
});
