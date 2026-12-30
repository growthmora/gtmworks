import { afterEach, expect, test, vi } from 'vitest';
import { act, Component, type ReactNode } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { Arriving, later } from '@/lib/later';

// #5210: a part whose code is fetched when a press opens it is drawn as its code arrives. React holds what replaces a Suspense
// boundary's fallback until 300 ms after it, by a timer: here no timer runs, so a part held for one would never come.
const roots: Root[] = [];
const host = () => { const place = document.body.appendChild(document.createElement('div')); const root = createRoot(place); roots.push(root); return { place, root }; };
const settle = async () => { for (let turn = 0; turn < 20; turn++) await new Promise<void>(done => { const line = new MessageChannel(); line.port1.onmessage = () => { line.port1.close(); done(); }; line.port2.postMessage(null); }); };
afterEach(() => { vi.useRealTimers(); for (const root of roots.splice(0)) act(() => root.unmount()); document.body.replaceChildren(); });

test('it is drawn as soon as its code is here, with what stands for it until then, and at once the next time', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout'] });
 let come: (file: { default: (props: { name: string }) => ReactNode }) => void = () => {};
 const load = vi.fn(() => new Promise<{ default: (props: { name: string }) => ReactNode }>(done => { come = done; }));
 const Part = later(load, file => file.default);
 expect(load).not.toHaveBeenCalled();
 const { place, root } = host();
 root.render(<Part name="New task" meanwhile={<i>Reading</i>}/>);
 await settle();
 expect(place.textContent).toBe('Reading');
 expect(load).toHaveBeenCalledTimes(1);
 come({ default: ({ name }) => <b>{name}</b> });
 await settle();
 expect(place.innerHTML).toBe('<b>New task</b>');
 // Opened again, its code is here: it is there from the first drawing, and nothing is fetched.
 root.render(null);
 await settle();
 const again = host();
 act(() => again.root.render(<Part name="Again"/>));
 expect(again.place.innerHTML).toBe('<b>Again</b>');
 expect(load).toHaveBeenCalledTimes(1);
});

test('code that did not come is said by the page around it, and asked for again the next time it is opened', async () => {
 vi.spyOn(console, 'error').mockImplementation(() => {});
 class Around extends Component<{ children: ReactNode }, { said: string }> {
  state = { said: '' };
  static getDerivedStateFromError(error: Error) { return { said: error.message }; }
  render() { return this.state.said || this.props.children; }
 }
 const load = vi.fn(async (): Promise<{ default: (props: object) => ReactNode }> => ({ default: () => <b>Here</b> }));
 load.mockRejectedValueOnce(new Error('no such file'));
 const Part = later(load, file => file.default);
 const first = host();
 first.root.render(<Around><Part/></Around>);
 await expect.poll(() => first.place.textContent).toBe('no such file');
 const second = host();
 second.root.render(<Around><Part/></Around>);
 await expect.poll(() => second.place.innerHTML).toBe('<b>Here</b>');
 expect(load).toHaveBeenCalledTimes(2);
});

// The figures of Numbers: the server finishes them after the page, and the page is given the promise of them.
test('what the server finishes after its page is drawn as it arrives, and stays until the next one does', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout'] });
 const { place, root } = host();
 const first = Promise.withResolvers<ReactNode>(), next = Promise.withResolvers<ReactNode>();
 root.render(<Arriving part={first.promise} meanwhile={<i>Reading</i>}/>);
 await settle();
 expect(place.innerHTML).toBe('<i>Reading</i>');
 first.resolve(<b>12 tasks</b>);
 await settle();
 expect(place.innerHTML).toBe('<b>12 tasks</b>');
 root.render(<Arriving part={next.promise} meanwhile={<i>Reading</i>}/>);
 await settle();
 expect(place.innerHTML).toBe('<b>12 tasks</b>');
 next.resolve(<b>13 tasks</b>);
 await settle();
 expect(place.innerHTML).toBe('<b>13 tasks</b>');
});

test('on a page the server sends whole it is taken over as the server drew it, and one that failed is said by the page around it', async () => {
 vi.spyOn(console, 'error').mockImplementation(() => {});
 const mismatches: unknown[] = [];
 const place = document.body.appendChild(document.createElement('div'));
 const never = new Promise<ReactNode>(() => {});
 place.innerHTML = renderToString(<Arriving part={never} meanwhile={<i>Reading</i>}/>);
 expect(place.textContent).toBe('Reading');
 const part = Promise.withResolvers<ReactNode>();
 roots.push(await act(async () => hydrateRoot(place, <Arriving part={part.promise} meanwhile={<i>Reading</i>}/>, { onRecoverableError: error => mismatches.push(error) })));
 await act(async () => { part.resolve(<b>12 tasks</b>); await part.promise; });
 await expect.poll(() => place.querySelector('b')?.textContent).toBe('12 tasks');
 expect(mismatches.map(String).filter(said => /didn.t match/.test(said))).toEqual([]);

 class Around extends Component<{ children: ReactNode }, { said: string }> {
  state = { said: '' };
  static getDerivedStateFromError(error: Error) { return { said: error.message }; }
  render() { return this.state.said || this.props.children; }
 }
 const lost = host(), unread = Promise.withResolvers<ReactNode>();
 lost.root.render(<Around><Arriving part={unread.promise} meanwhile={<i>Reading</i>}/></Around>);
 await expect.poll(() => lost.place.textContent).toBe('Reading');
 unread.reject(new Error('not read'));
 await expect.poll(() => lost.place.textContent).toBe('not read');
});
