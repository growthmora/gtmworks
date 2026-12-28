import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { cdp, userEvent } from 'vitest/browser';
import type {} from '@vitest/browser-playwright';
import { AgentFace } from '@/components/agent-face';
import { faceStateChanged, sampleFace } from '@/components/face-life';
import { setPageBeingOpened } from '@/lib/page-opening';
import { LooksProvider } from '@/lib/agent-looks-client';
import type { CompanyLooks } from '@/lib/agent-looks';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import { motionEnded } from '../settled';

const reducedMotion = (on: boolean) => cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }] });
// A link the press follows, as next/link does: the app draws the page it opens, however long that takes.
const follow = (event: React.MouseEvent<HTMLAnchorElement>) => { event.preventDefault(); history.pushState(null, '', event.currentTarget.href); };
const start = location.href;
afterEach(async () => { setPageBeingOpened(null); vi.restoreAllMocks(); await reducedMotion(false); history.replaceState(null, '', start); });

const looks: CompanyLooks = { agents: { a: { shape: 'circle', colour: 'indigo', temperament: 'calm' }, b: { shape: 'squircle', colour: 'jade', temperament: 'neat' }, c: { shape: 'circle', colour: 'rose', temperament: 'warm' } }, removed: {} };
const Company = ({ children }: { children: React.ReactNode }) => <div className="gw"><LooksProvider looks={looks}>{children}</LooksProvider></div>;
const faceIn = (selector: string) => document.querySelector<HTMLElement>(`${selector} .face`)!;
const lean = (face: Element) => { const eyes = getComputedStyle(face.querySelector('.f-eyes')!), light = getComputedStyle(face.querySelector('.f-specs')!); return [eyes.getPropertyValue('--lx'), light.getPropertyValue('--lx')]; };
const point = (x: number, y: number, pointerType = 'mouse') => window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerType, bubbles: true }));
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
// Whether a face's eyes blink in the next `ms`, watched frame by frame: an eye closes. A face's blink waits on its eyes,
// paused, between blinks (components/face-life: the rig).
async function blinksWithin(face: Element, ms: number) {
 const until = performance.now() + ms;
 while (performance.now() < until) {
  if ([...face.querySelectorAll('.f-eye')].some(eye => new DOMMatrixReadOnly(getComputedStyle(eye).transform === 'none' ? undefined : getComputedStyle(eye).transform).d < .9)) return true;
  await new Promise(resolve => requestAnimationFrame(resolve));
 }
 return false;
}
// Where a face's eyes look, in pixels across, apart from the pointer and the state: a glance moves them.
const lookX = (face: Element) => { const transform = getComputedStyle(face.querySelector('.f-look')!).transform; return transform === 'none' ? 0 : Math.round(new DOMMatrixReadOnly(transform).m41 * 100) / 100; };
const breathOf = (selector: string) => faceIn(selector).querySelector('.f-breath')!.getAnimations().map(animation => animation.playState).join();
const played = Animation.prototype.play;
const hopping = (face: Element | null) => face instanceof HTMLElement && face.dataset.moment === 'press';

// Faces at known places: the 56px one's centre at (100, 100), a 20px one below it, one far off screen.
function Faces() {
 return <Company>
  <span id="big" style={{ position: 'fixed', left: 72, top: 72 }}><AgentFace agent="a" size={56}/></span>
  <span id="small" style={{ position: 'fixed', left: 90, top: 300 }}><AgentFace agent="b" size={20}/></span>
  <span id="away" style={{ position: 'absolute', left: 0, top: 6000 }}><AgentFace agent="b" size={56}/></span>
 </Company>;
}

// #4417: thirty faces moving took a third of the time a pressed chat took to open on a slow computer.
test('while a page a person pressed for opens the faces hold still but for a pressed one\'s hop, and go on once it lands; a link to the page shown holds nothing', async () => {
 await render(<Faces/>);
 await expect.poll(() => faceIn('#big').classList.contains('is-vis')).toBe(true);
 const breath = () => breathOf('#big');
 await expect.poll(breath).toBe('running');
 setPageBeingOpened('/c/rs-learning/elsewhere');
 expect(breath()).toBe('paused');
 point(400, 100);
 faceIn('#big').click();
 expect(hopping(faceIn('#big'))).toBe(true);
 // The lean a pointer asks for is drawn a frame after 60 ms: a face that ignored the hold would lean by then.
 await wait(200);
 expect(lean(faceIn('#big'))).toEqual(['', '']);
 setPageBeingOpened(null);
 expect(breath()).toBe('running');
 await expect.poll(() => lean(faceIn('#big'))).toEqual(['1.00', '1.00']);
 setPageBeingOpened(location.pathname);
 expect(breath()).toBe('running');
 point(100, 400);
 await expect.poll(() => lean(faceIn('#big'))).toEqual(['0.00', '0.00']);
});

test('the eyes and the highlight of a face on screen lean toward the pointer and back; a touch and a face under 24px move nothing', async () => {
 await render(<Faces/>);
 await expect.poll(() => faceIn('#big').classList.contains('is-vis')).toBe(true);
 point(400, 100);
 await expect.poll(() => lean(faceIn('#big'))).toEqual(['1.00', '1.00']);
 expect(getComputedStyle(faceIn('#big').querySelector('.f-eyes')!).transform).not.toBe('none');
 expect(lean(faceIn('#small'))).toEqual(['', '']);
 document.documentElement.dispatchEvent(new PointerEvent('pointerleave'));
 await expect.poll(() => lean(faceIn('#big'))).toEqual(['', '']);
 point(100, 400, 'touch');
 await wait(200);
 expect(lean(faceIn('#big'))).toEqual(['', '']);
 point(100, 400);
 await expect.poll(() => getComputedStyle(faceIn('#big').querySelector('.f-eyes')!).getPropertyValue('--ly')).toBe('1.00');
 window.dispatchEvent(new Event('blur'));
 await expect.poll(() => lean(faceIn('#big'))).toEqual(['', '']);
});

test('a face on screen blinks and glances by itself; one off screen, one under 24px and every face in a hidden tab stay still', async () => {
 vi.spyOn(Math, 'random').mockReturnValue(0);
 await render(<Faces/>);
 await expect.poll(() => faceIn('#big').classList.contains('is-vis')).toBe(true);
 expect(faceIn('#away').classList.contains('is-vis')).toBe(false);
 // Off screen nothing of it moves, nor waits to.
 expect(faceIn('#away').getAnimations({ subtree: true })).toEqual([]);
 expect(await blinksWithin(faceIn('#big'), 1500)).toBe(true);
 // Calm looks to the side and back (design-reference-orb: steady): .55 of the eyes' reach, .065 of the 56px face.
 await expect.poll(() => lookX(faceIn('#big')), { timeout: 4000 }).toBe(-2);
 await expect.poll(() => lookX(faceIn('#big')), { timeout: 4000 }).toBe(0);
 expect(await blinksWithin(faceIn('#away'), 300)).toBe(false);
 expect(await blinksWithin(faceIn('#small'), 300)).toBe(false);
 const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
 await wait(200);
 expect(await blinksWithin(faceIn('#big'), 4500)).toBe(false);
 hidden.mockRestore();
});

// #5396: every frame the page draws styles every moving part of every face, so thirty faces are quiet but for their beat.
test('no breath wakes the page at its end, and a face takes each temperament\'s own breath, one given it later too', async () => {
 const heard = vi.fn(); document.addEventListener('animationiteration', heard);
 const as = (temperament: 'energetic' | 'neat'): CompanyLooks => ({ agents: { a: { ...looks.agents.a, temperament } }, removed: {} });
 const Shown = ({ temperament }: { temperament: 'energetic' | 'neat' }) => <div className="gw"><LooksProvider looks={as(temperament)}><AgentFace agent="a" size={56}/></LooksProvider></div>;
 const screen = await render(<Shown temperament="energetic"/>);
 const breath = () => faceIn('.gw').querySelector('.f-breath')!.getAnimations().filter(one => one.playState === 'running');
 const seconds = () => breath().map(one => one.effect!.getTiming().duration);
 try {
  await expect.poll(seconds).toEqual([2400]);
  const [own] = breath(); own.currentTime = 4700;
  await expect.poll(() => Number(own.currentTime)).toBeGreaterThan(5000);
  expect(heard).not.toHaveBeenCalled();
  expect(new DOMMatrixReadOnly(getComputedStyle(faceIn('.gw').querySelector('.f-breath')!).transform).isIdentity).toBe(false);
  await screen.rerender(<Shown temperament="neat"/>);
  await expect.poll(seconds).toEqual([3600]);
 } finally { document.removeEventListener('animationiteration', heard); }
});

test('what the faces do by themselves starts and ends together, on one beat of 400ms, each blink and glance still at a time of its own', async () => {
 const acts: { at: number; wait: number }[] = [];
 const play = vi.spyOn(Animation.prototype, 'play').mockImplementation(function(this: Animation) {
  const part = (this.effect as KeyframeEffect).target as Element;
  // How far into the still beat before its act each one starts: its act comes when that has passed.
  if (part.matches('.f-eye--l, .f-look')) acts.push({ at: performance.now(), wait: 400 - Number(this.currentTime) % 30000 });
  played.call(this);
 });
 await render(<Company>{Array.from({ length: 12 }, (_, index) => <AgentFace key={index} agent={'abc'[index % 3]} size={56}/>)}</Company>);
 await expect.poll(() => acts.length, { timeout: 12000 }).toBeGreaterThan(24);
 play.mockRestore();
 const beats = acts.map(act => act.at).filter((time, index, all) => index === 0 || time - all[index - 1] > 100);
 // Most beats, not each: a timer a busy machine runs late is nearer to the next.
 const between = beats.slice(1).map((time, index) => time - beats[index]).sort((a, b) => a - b);
 expect(between[between.length >> 1]).toBeGreaterThan(350);
 expect(acts.every(act => act.wait >= 0 && act.wait < 400)).toBe(true);
 expect(new Set(acts.map(act => Math.round(act.wait))).size).toBeGreaterThan(10);
});

test('a blink that waits for its moment does not begin once a pressed page opens', async () => {
 vi.spyOn(Math, 'random').mockReturnValue(0);
 let opened = false;
 vi.spyOn(Animation.prototype, 'play').mockImplementation(function(this: Animation) {
  played.call(this);
  if (opened || !((this.effect as KeyframeEffect).target as Element).matches('.f-eye')) return;
  opened = true; queueMicrotask(() => setPageBeingOpened('/c/rs-learning/elsewhere'));
 });
 await render(<Faces/>);
 await expect.poll(() => opened, { timeout: 5000 }).toBe(true);
 expect([...faceIn('#big').querySelectorAll('.f-eye')].flatMap(eye => eye.getAnimations()).map(one => [one.playState, one.currentTime])).toEqual([['paused', 0], ['paused', 0]]);
});

test('while the hand is at work a small idle face far from the pointer stands still where it is, with nothing of it for a frame to draw, one near by looks, and a large one or one that works lives on; at rest all go on, looking to the pointer', async () => {
 const patience = { timeout: 5000 };
 await render(<Company>
  <span id="big" style={{ position: 'fixed', left: 300, top: 300 }}><AgentFace agent="a" size={56}/></span>
  <span id="near" style={{ position: 'fixed', left: 72, top: 72 }}><AgentFace agent="a" size={24}/></span>
  <span id="far" style={{ position: 'fixed', left: 72, top: 500 }}><AgentFace agent="c" size={24}/></span>
  <span id="works" style={{ position: 'fixed', left: 200, top: 500 }}><AgentFace agent="b" size={24} state="working"/></span>
 </Company>);
 const breaths = () => ['#big', '#near', '#far', '#works'].map(breathOf);
 const stands = () => getComputedStyle(faceIn('#far').querySelector('.f-breath')!).transform;
 const heldParts = () => ['#near', '#far'].map(one => faceIn(one).querySelector('.f-breath')!.getAnimations({ subtree: true }).filter(part => !(part instanceof CSSTransition)).length);
 await expect.poll(breaths, patience).toEqual(['running', 'running', 'running', 'running']);
 const [far] = faceIn('#far').querySelector('.f-breath')!.getAnimations();
 // A hand that keeps moving, along a line through the near face's middle.
 let x = 100; point(x, 84);
 expect(breaths()).toEqual(['running', 'paused', 'paused', 'running']);
 const place = Number(far.currentTime);
 // On a busy machine the face is put away before its pause is drawn, which ends the wait too: its pose is the same.
 await far.ready.catch(() => undefined);
 const pose = stands();
 expect(pose).toContain('matrix');
 const moving = window.setInterval(() => point(++x, 84), 40);
 await expect.poll(heldParts, patience).toEqual([0, 0]);
 expect([stands(), breathOf('#big'), breathOf('#works')]).toEqual([pose, 'running', 'running']);
 await expect.poll(() => [lean(faceIn('#near'))[0] !== '', lean(faceIn('#big'))[0] !== '']).toEqual([true, true]);
 expect(lean(faceIn('#far'))).toEqual(['', '']);
 window.clearInterval(moving);
 await expect.poll(breaths, patience).toEqual(['running', 'running', 'running', 'running']);
 expect(Number(far.currentTime)).toBeGreaterThanOrEqual(place);
 await expect.poll(() => getComputedStyle(faceIn('#far').querySelector('.f-eyes')!).getPropertyValue('--ly')).toBe('-1.00');
 // A key, a press and a scroll of the hand hold them as well; a scroll of the page's own, as it follows an answer, does not.
 for (const act of [new KeyboardEvent('keydown', { key: 'a', bubbles: true }), new PointerEvent('pointerdown', { bubbles: true }), new WheelEvent('wheel', { bubbles: true }), new Event('touchmove', { bubbles: true })]) {
  document.body.dispatchEvent(act);
  expect(breathOf('#far'), act.type).toBe('paused');
  await expect.poll(() => breathOf('#far'), patience).toBe('running');
 }
 document.dispatchEvent(new Event('scroll'));
 expect(breathOf('#far')).toBe('running');
 // Held, it still answers: at work it moves at once, and pressed it hops.
 const typing = window.setInterval(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })), 40);
 await expect.poll(heldParts, patience).toEqual([0, 0]);
 window.clearInterval(typing);
 faceIn('#far').dataset.state = 'working'; faceStateChanged(faceIn('#far'), 'working', 'idle');
 expect(breathOf('#far')).toBe('running');
 await far.ready;
 expect(far.playbackRate).toBe(1.25);
});

test('under a wheel or a finger an idle large face holds still too, with nothing of it for a frame to draw, and goes on after it; one that works lives on', async () => {
 const patience = { timeout: 5000 };
 await render(<Company><span id="big"><AgentFace agent="a" size={72}/></span><span id="works"><AgentFace agent="b" size={72} state="working"/></span></Company>);
 const breaths = () => ['#big', '#works'].map(breathOf);
 const parts = () => faceIn('#big').querySelector('.f-breath')!.getAnimations({ subtree: true }).filter(part => !(part instanceof CSSTransition)).length;
 await expect.poll(breaths, patience).toEqual(['running', 'running']);
 const [breath] = faceIn('#big').querySelector('.f-breath')!.getAnimations();
 for (const act of [() => new WheelEvent('wheel', { bubbles: true }), () => new Event('touchmove', { bubbles: true })]) {
  const place = Number(breath.currentTime);
  const scrolling = window.setInterval(() => document.body.dispatchEvent(act()), 40);
  await expect.poll(parts, { ...patience, message: act().type }).toBe(0);
  expect(breathOf('#works')).toBe('running');
  window.clearInterval(scrolling);
  await expect.poll(breaths, patience).toEqual(['running', 'running']);
  expect(Number(breath.currentTime)).toBeGreaterThanOrEqual(place);
 }
});

test('a pressed face hops, and the same Agent drawn within 450ms hops once too; one drawn later does not', async () => {
 const screen = await render(<Company><button type="button"><AgentFace agent="a" size={32}/>Open</button></Company>);
 document.querySelector('button')!.click();
 expect(hopping(faceIn('button'))).toBe(true);
 expect(faceIn('button').querySelector('.f-act')!.getAnimations()).toHaveLength(1);
 await screen.rerender(<Company><button type="button"><AgentFace agent="a" size={32}/>Open</button><section><AgentFace agent="a" size={72}/></section></Company>);
 await expect.poll(() => hopping(faceIn('section'))).toBe(true);
 await wait(500);
 await screen.rerender(<Company><button type="button"><AgentFace agent="a" size={32}/>Open</button><section><AgentFace agent="a" size={72}/></section><footer><AgentFace agent="a" size={32}/></footer></Company>);
 await wait(50);
 expect(hopping(faceIn('footer'))).toBe(false);
});

test('a pressed link carries its hop to the page it opens however long that takes, and to no page after it', async () => {
 const screen = await render(<Company><a href="/next-page" onClick={follow}><AgentFace agent="a" size={56}/>Open</a></Company>);
 document.querySelector('a')!.click();
 await wait(900);
 await screen.rerender(<Company><section><AgentFace agent="a" size={72}/></section></Company>);
 await expect.poll(() => hopping(faceIn('section'))).toBe(true);
 history.pushState(null, '', '/another-page');
 await screen.rerender(<Company><aside><AgentFace agent="a" size={72}/></aside></Company>);
 await wait(50);
 expect(hopping(faceIn('aside'))).toBe(false);
});

test('a face that is done hops and sparkles once', async () => {
 const screen = await render(<Company><AgentFace agent="a" size={56} state="working"/></Company>);
 await screen.rerender(<Company><AgentFace agent="a" size={56} state="done"/></Company>);
 const face = faceIn('.gw');
 expect(face.dataset.moment).toBe('done');
 expect(face.querySelectorAll('.f-spark i')[0].getAnimations()).toHaveLength(1);
});

test('with reduced motion nothing leans, blinks or hops: a press shows its still frames instead', async () => {
 await reducedMotion(true);
 vi.spyOn(Math, 'random').mockReturnValue(0);
 await render(<Company><span style={{ position: 'fixed', left: 72, top: 72 }}><button type="button"><AgentFace agent="a" size={56}/></button></span></Company>);
 await expect.poll(() => faceIn('button').classList.contains('is-vis')).toBe(true);
 point(400, 100);
 expect(await blinksWithin(faceIn('button'), 1500)).toBe(false);
 expect(lean(faceIn('button'))).toEqual(['', '']);
 await userEvent.click(document.querySelector('button')!);
 expect(faceIn('button').classList.contains('is-squint')).toBe(true);
 expect(faceIn('button').getAnimations({ subtree: true })).toHaveLength(0);
});

test('turning reduced motion on stops a moment that plays', async () => {
 await render(<Company><button type="button"><AgentFace agent="a" size={56}/></button></Company>);
 document.querySelector('button')!.click();
 expect(hopping(faceIn('button'))).toBe(true);
 await reducedMotion(true);
 await motionEnded(faceIn('button').querySelector('.f-act')!, 'the face\'s moment');
 expect(hopping(faceIn('button'))).toBe(false);
});

test('turning reduced motion on stops a glance that plays: the eyes come back and look nowhere after', async () => {
 vi.spyOn(Math, 'random').mockReturnValue(0);
 await render(<Company><span id="neat"><AgentFace agent="b" size={56}/></span></Company>);
 const look = () => lookX(faceIn('#neat'));
 // Neat looks one way and then the other (design-reference-orb: precise): .6 of the eyes' reach, .065 of 56px.
 sampleFace(faceIn('#neat'));
 await expect.poll(look).toBe(-2.18);
 await reducedMotion(true);
 await expect.poll(look).toBe(0);
 await wait(1500);
 expect(look(), 'the glance\'s next look never comes').toBe(0);
});
