// Two of the page's rendering updates (#793): long enough for a component's first effects to run, for the browser to
// drop the focus from a button that can no longer take it, and for a toast's clock (and what its Undo can undo) to
// start, which happens on the first frame after the toast is drawn. fakeClock (fake-clock.ts) leaves these frames real.
export const twoFrames = () => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
