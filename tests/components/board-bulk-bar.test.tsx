import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { BulkBar } from '@/app/board-bulk';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/board.css';
import '@/app/kanban-look.css';

// The Kanban's selection bar holds more than a phone's width and is carried sideways there. The way out of a choice stands
// beside its count, so it is on screen without that; pressed, it clears.
test('on a phone, Clear is on screen beside the count before the bar is carried sideways', async () => {
 const clear = vi.fn(), none = () => undefined;
 vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ agents: [] }))));
 const screen = await render(<div className="gw" style={{ width: 390 }}><div className="board-view board-view--head" style={{ position: 'relative', height: 300 }}>
  <BulkBar company="co-1" count={2} moves={[]} columnName={name => name} busy={false} onMove={none} onComplete={none} onArchive={none} onPriority={none} onAssign={none} onAll={none} onClear={clear}/>
 </div></div>);
 const button = screen.getByRole('button', { name: 'Clear' });
 const bar = screen.getByRole('region').element().getBoundingClientRect(), place = button.element().getBoundingClientRect();
 expect(place.left).toBeGreaterThanOrEqual(bar.left);
 expect(place.right).toBeLessThanOrEqual(bar.right);
 await button.click();
 expect(clear).toHaveBeenCalledOnce();
 vi.unstubAllGlobals();
});

test('cancelling the summary of a bulk Complete gives the keyboard back to Complete', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ agents: [] }))));
 const none = () => undefined;
 const screen = await render(<div className="gw" style={{ width: 800 }}><div className="board-view board-view--head" style={{ position: 'relative', height: 300 }}>
  <BulkBar company="co-1" count={2} moves={[{ to: 'done', act: 'complete' }]} columnName={name => name} busy={false} onMove={none} onComplete={none} onArchive={none} onPriority={none} onAssign={none} onAll={none} onClear={none}/>
 </div></div>);
 const complete = screen.getByRole('button', { name: 'Complete', exact: true });
 await complete.click();
 (screen.getByRole('button', { name: 'Cancel' }).element() as HTMLElement).focus(); await userEvent.keyboard('{Enter}');
 await expect.element(complete).toHaveFocus();
 vi.unstubAllGlobals();
});
