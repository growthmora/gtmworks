import { keepOwnFrame, midway } from './at-rest';
import { test, expect } from './offline-browser';

// #4772: a measure waits until what it measures is at rest, with nothing in the spec asking for it (tests/at-rest.ts). Each
// page here is the test's own, so what moves, and for how long, is the test's to say.
const page_ = (style: string, body: string) => `<!doctype html><style>*{margin:0}${style}</style>${body}`;

test('a box is measured once what moves it has ended, on the element and on what holds it, and an endless motion is none', async ({ page }) => {
  await page.setContent(page_(`
    @keyframes rise { from { transform: translateY(80px) scale(.9) } to { transform: none } }
    @keyframes breathe { 50% { opacity: .4 } }
    #menu { position:absolute; left:10px; top:20px; width:200px; height:100px; animation: rise .4s linear }
    #item { width:100%; height:40px; animation: breathe 1s infinite }`, '<div id="menu"><button id="item">Open</button></div>'));
  expect(await page.locator('#item').boundingBox()).toEqual({ x: 10, y: 20, width: 200, height: 40 });
  await page.locator('#menu').evaluate(menu => { menu.style.animation = 'none'; menu.getAnimations(); menu.animate([{ width: '100px' }, { width: '200px' }], 300); });
  expect(await page.locator('#item').evaluate(item => item.getBoundingClientRect().width)).toBe(200);
});

test('an element drawn anew between finding it and measuring it is found again', async ({ page }) => {
  await page.setContent(page_('.card{position:absolute;top:30px;width:120px;height:44px}', '<div id="board"><div class="card" style="left:300px">Launch</div></div>'));
  // Its place moves for a while, and then the board draws another card in its stead, as a live change does.
  await page.evaluate(() => {
    const board = document.getElementById('board')!; let left = 300;
    const said: string[] = []; Object.assign(window, { said }); addEventListener('error', event => said.push(event.message));
    const slide = () => { const card = board.querySelector<HTMLElement>('.card')!; left -= 20; if (left > 100) { card.style.left = `${left}px`; requestAnimationFrame(slide); return; } const next = card.cloneNode(true) as HTMLElement; next.style.left = '100px'; card.replaceWith(next); };
    slide();
  });
  expect(await page.locator('.card').boundingBox()).toEqual({ x: 100, y: 30, width: 120, height: 44 });
  expect(await page.evaluate(() => (window as unknown as { said: string[] }).said), 'the wait itself is no error of the page').toEqual([]);
});

test('an element drawn anew after it came to rest, before the page reads its place, is found again', async ({ page }) => {
  await page.setContent(page_('.card{position:absolute;top:30px;left:100px;width:120px;height:44px}', '<div id="board"><div class="card">Launch</div></div>'));
  // The wait reads the card's place twice, a moment apart: the board draws another card in its stead right after the second.
  await page.evaluate(() => {
    const card = document.querySelector('.card')!; let reads = 0;
    card.getBoundingClientRect = function () {
      if (++reads === 2) queueMicrotask(() => card.replaceWith(card.cloneNode(true)));
      return Element.prototype.getBoundingClientRect.call(this);
    };
  });
  expect(await page.locator('.card').evaluate(card => { const { x, y, width, height } = card.getBoundingClientRect(); return { x, y, width, height }; })).toEqual({ x: 100, y: 30, width: 120, height: 44 });
});

test('a size is given to a hundredth of a pixel, in the page and in a frame of it that slides in', async ({ page }) => {
  await page.setContent(page_('@keyframes in { from { transform: translateX(200px) } } iframe{border:0;position:absolute;left:50px;top:0;width:300px;height:200px;animation:in .3s linear}',
    `<iframe srcdoc="<style>*{margin:0}</style><button style='position:absolute;left:5px;top:6px;width:80px;height:44px;border:0;transform:scaleY(.9999996)'>Save</button>"></iframe>`));
  const box = (await page.frameLocator('iframe').getByRole('button').boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect({ x: box.x, y: box.y }).toEqual({ x: 55, y: 6 });
});

test('the frame a measure waits on is kept once, though its set-up runs again in the same window', async ({ page }) => {
  await page.setContent(page_('#menu{position:absolute;left:10px;top:20px;width:200px;height:100px}', '<div id="menu"></div>'));
  await page.evaluate(() => { window.requestAnimationFrame = () => { throw new Error('the page\'s own frame was asked'); }; });
  await page.evaluate(keepOwnFrame);
  expect(await page.locator('#menu').boundingBox()).toEqual({ x: 10, y: 20, width: 200, height: 100 });
});

test('a hidden element has no box, and one that never rests fails the measure, saying what moves it', async ({ page }) => {
  test.setTimeout(30_000);
  await page.setContent(page_('#shut{display:none} #ball{position:absolute;width:10px;height:10px}', '<div id="shut"></div><div id="ball"></div>'));
  expect(await page.locator('#shut').boundingBox()).toBeNull();
  await page.evaluate(() => { const ball = document.getElementById('ball')!; let left = 0; const roll = () => { ball.style.left = `${left++ % 500}px`; requestAnimationFrame(roll); }; roll(); });
  await expect(page.locator('#ball').boundingBox()).rejects.toThrow(/#ball.* never came to rest to be measured: "its place" still moved it/);
});

test('a measure under a clock the test holds still reads the page\'s own frames', async ({ page }) => {
  await page.clock.install(); await page.clock.pauseAt(new Date(Date.now() + 60_000));
  await page.setContent(page_('#box{position:absolute;left:7px;top:8px;width:90px;height:44px;transition:left .2s}', '<div id="box"></div>'));
  await page.locator('#box').evaluate(box => { box.getBoundingClientRect(); box.style.left = '107px'; });
  expect(await page.locator('#box').boundingBox()).toEqual({ x: 107, y: 8, width: 90, height: 44 });
});

test('one step that follows what moves measures it at once, and the next measure waits again', async ({ page }) => {
  await page.setContent(page_('#box{position:absolute;left:0;top:0;width:90px;height:44px}', '<div id="box"></div>'));
  const box = page.locator('#box');
  await box.evaluate(node => { const slide = node.animate([{ transform: 'none' }, { transform: 'translateX(1000px)' }], { duration: 2000, fill: 'forwards' }); slide.id = 'slide'; });
  expect((await midway(() => box.boundingBox()))!.x).toBeLessThan(1000);
  expect((await box.boundingBox())!.x).toBe(1000);
});

test.describe('a spec whose subject is the motion', () => {
  test.use({ measureInMotion: true });
  test('measures at once, mid-way', async ({ page }) => {
    await page.setContent(page_('#box{position:absolute;left:0;top:0;width:90px;height:44px}', '<div id="box"></div>'));
    await page.locator('#box').evaluate(box => { const slide = box.animate([{ transform: 'none' }, { transform: 'translateX(1000px)' }], 10_000); slide.pause(); slide.currentTime = 5000; slide.play(); });
    const { x } = (await page.locator('#box').boundingBox())!;
    expect(x).toBeGreaterThanOrEqual(500);
    expect(x).toBeLessThan(990);
  });
});

test('a press at a place the test measured goes to what it measured, though the page drew something in its old place meanwhile', async ({ page }) => {
  await page.setContent(page_('#board{padding:20px}.card{width:200px;height:40px}', '<div id="board"><div class="card" id="second">Second</div></div>'));
  await page.evaluate(() => { const said: string[] = []; Object.assign(window, { said }); addEventListener('mousedown', event => said.push(`${(event.target as Element).id} ${event.offsetX},${event.offsetY}`)); });
  const drawnBefore = () => page.evaluate(() => { const first = document.createElement('div'); first.className = 'card'; first.id = `new${document.querySelectorAll('.card').length}`; document.getElementById('board')!.prepend(first); });
  const said = () => page.evaluate(() => (window as unknown as { said: string[] }).said);
  const [card] = [(await page.locator('#second').boundingBox())!, await page.locator('#board').boundingBox()];
  await drawnBefore();
  await page.mouse.move(card.x + 30, card.y + 10); await page.mouse.down(); await page.mouse.up();
  expect(await said(), 'the card measured, not the one drawn in its place').toEqual(['second 30,10']);
  const again = (await page.locator('#second').boundingBox())!;
  await drawnBefore();
  await page.mouse.click(again.x + 5, again.y + 5);
  expect((await said()).at(-1)).toBe('second 5,5');
  // Let go, what was measured before says nothing of the next press.
  await page.mouse.click(again.x + 5, again.y + 5);
  expect((await said()).at(-1)).toBe('new1 5,5');
});

test('a press at a place the test measured scrolls to what it measured when its list cuts it off there, and only then', async ({ page }) => {
  await page.setContent(page_('#list{width:200px;height:100px;overflow:auto}#list div{height:40px}#over{position:absolute;left:0;top:0;width:200px;height:60px}', '<div id="list"><div id="a"></div><div id="b"></div><div id="c"></div><div id="d"></div></div>'));
  await page.evaluate(() => { const said: string[] = []; Object.assign(window, { said }); addEventListener('mousedown', event => said.push(`${(event.target as Element).id} ${event.offsetX},${event.offsetY}`)); });
  const said = () => page.evaluate(() => (window as unknown as { said: string[] }).said);
  // The third row is in sight as far as its first 20 pixels: a place 30 pixels down it is under the list's edge.
  const row = (await page.locator('#c').boundingBox())!;
  await page.mouse.move(row.x + 10, row.y + 30); await page.mouse.down(); await page.mouse.up();
  expect(await said()).toEqual(['c 10,30']);
  // What lies over it is pressed, as a person would press it: only what is cut off is scrolled to.
  await page.locator('#list').evaluate(list => { list.scrollTop = 0; list.insertAdjacentHTML('afterend', '<div id="over"></div>'); });
  const covered = (await page.locator('#a').boundingBox())!;
  await page.mouse.click(covered.x + 10, covered.y + 5);
  expect((await said()).at(-1)).toBe('over 10,5');
});

test('a press scrolls to what the test measured though the page draws it anew meanwhile', async ({ page }) => {
  await page.setContent(page_('#list{width:200px;height:100px;overflow:auto}#list div{height:40px;position:relative}', '<div id="list"><div id="a"></div><div id="b"></div><div id="c"></div><div id="d"></div></div>'));
  const row = (await page.locator('#c').boundingBox())!;
  // As the press asks whether its list cuts the row off, the row moves for a few frames, and then another is drawn in its stead.
  await page.evaluate(() => {
    const said: string[] = []; Object.assign(window, { said }); addEventListener('mousedown', event => said.push(`${(event.target as Element).id} ${event.offsetX},${event.offsetY}`));
    const old = document.getElementById('c')!, anew = old.cloneNode(true) as HTMLElement; let frames = 0;
    const slide = () => { if (++frames > 10) { old.replaceWith(anew); said.push('drawn anew'); return; } old.style.left = `${frames * 3}px`; requestAnimationFrame(slide); };
    old.contains = function (other) { if (!frames) slide(); return Node.prototype.contains.call(this, other); };
  });
  await page.mouse.move(row.x + 10, row.y + 30); await page.mouse.down(); await page.mouse.up();
  expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).toEqual(['drawn anew', 'c 10,30']);
});
