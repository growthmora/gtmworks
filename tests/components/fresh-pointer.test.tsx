import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';

// Every component test starts with the pointer on no part of the page (#2713, tests/components/fresh-pointer.ts): the
// test files share one tab, and the browser points again at whatever a later test draws where an earlier one left the
// pointer, so a link drawn there was prepared as if the person had pointed at it.
const spot = { position: 'fixed', top: 40, left: 40, width: 200, height: 40 } as const;

test('a test leaves the pointer on something it drew', async () => {
 const view = await render(<button style={spot}>left here</button>);
 await view.getByRole('button').hover();
 expect(view.getByRole('button').element().matches(':hover')).toBe(true);
});

test('the next test draws something in the same place, and nothing points at it', async () => {
 const entered: string[] = [];
 const view = await render(<button style={spot} onPointerEnter={() => entered.push('pointerenter')} onMouseEnter={() => entered.push('mouseenter')}>drawn here</button>);
 // The browser points again at what is under a pointer that stayed put once it has drawn a frame: give it a few.
 for (let frame = 0; frame < 5; frame++) await new Promise(requestAnimationFrame);
 expect({ hovered: view.getByRole('button').element().matches(':hover'), entered }).toEqual({ hovered: false, entered: [] });
});
