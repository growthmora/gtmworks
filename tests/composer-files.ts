import { expect, type Locator } from '@playwright/test';

// The one step that gives a composer a file (#3924, spec #2749): by its picker, a paste or a drop. The composer ignores a
// file while the message before it is still on its way (its box holds `aria-busy="true"`, app/conversation-composer.tsx),
// so the step waits for the box to be free first, then gives the file, then waits for the file's tile, drawn on the next
// render, so the words sent next never race it (#3883). A test gives a file through this step, never by its own events.
export type Carried = { name: string, type: string, body: string | Buffer };

export async function giveFile(composer: Locator, how: 'pick' | 'paste' | 'drop', file: Carried) {
  const box = composer.locator('textarea');
  await expect(box, 'the composer is free before it is given a file').toHaveAttribute('aria-busy', 'false');
  if (how === 'pick') await composer.locator('input[type=file]').setInputFiles([{ name: file.name, mimeType: file.type, buffer: Buffer.from(file.body as string) }]);
  else await box.evaluate((field, [type, given]) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(given.bytes)], given.name, { type: given.type }));
    const event = type === 'paste' ? new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }) : new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true });
    field.dispatchEvent(event);
  }, [how, { name: file.name, type: file.type, bytes: [...Buffer.from(file.body as string)] }] as const);
  await expect(composer.locator('.att').filter({ hasText: file.name }), `${file.name}'s tile in the composer`).toHaveCount(1);
}
