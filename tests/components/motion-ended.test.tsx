import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { motionEnded } from '../settled';

// #3924 (spec #2749): a test measures an element only once its motion has ended, through the one shared wait,
// `motionEnded` (tests/settled.ts), never a copy of its own. It waits for every finite animation, ignores an endless one,
// leaves out the ones a test names, has a time limit, and fails naming the element and what still moves.
const box = async () => (await render(<div><section id="box"><i id="part"/></section></div>)).container.querySelector<HTMLElement>('#box')!;

test('it waits until the element\'s finite animations have ended, and one that began meanwhile too', async () => {
 const element = await box();
 const rise = element.animate([{ translate: '0 4px' }, { translate: 'none' }], { duration: 150, id: 'rise' });
 let later: Animation | undefined;
 void rise.finished.then(() => { later = element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, id: 'fade' }); });
 await motionEnded(element, 'the box');
 expect(rise.playState).toBe('finished');
 expect(later?.playState).toBe('finished');
});

test('it ignores an endless animation, and with `subtree` waits for the parts inside too', async () => {
 const element = await box();
 const breath = element.animate([{ scale: 1 }, { scale: 1.02 }], { duration: 100, iterations: Infinity, id: 'breath' });
 const part = element.querySelector('#part')!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, id: 'part' });
 await motionEnded(element, 'the box', { subtree: true, timeout: 3000 });
 expect(part.playState).toBe('finished');
 expect(breath.playState).toBe('running');
});

test('it leaves out an animation the test names as not its subject', async () => {
 const element = await box();
 const blink = element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 60000, id: 'blink' });
 await motionEnded(element, 'the box', { leaveOut: { scripts: '#box' }, timeout: 500 });
 expect(blink.playState).toBe('running');
});

test('it fails at its time limit, naming the element and what still moves', async () => {
 const element = await box();
 element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 60000, id: 'slow rise' });
 const started = performance.now();
 await expect(motionEnded(element, 'the floating box', { timeout: 200 })).rejects.toThrow('the floating box never stopped moving: "slow rise" still ran after 200 ms');
 expect(performance.now() - started).toBeLessThan(2000);
});

// A stand-in for a Playwright locator runs the helper's own in-page wait, as Playwright does.
test('it takes a locator, and a cancelled animation counts as ended', async () => {
 const element = await box();
 const locator = { evaluate: <R, A>(run: (found: Element, arg: A) => R | Promise<R>, arg: A) => Promise.resolve(run(element, arg)) };
 const dropped = element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 60000, id: 'dropped' });
 const waiting = motionEnded(locator as unknown as Parameters<typeof motionEnded>[0], 'the box', { timeout: 3000 });
 dropped.cancel();
 await waiting;
});
