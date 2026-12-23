import { afterEach, expect, test, vi } from 'vitest';
import { mountScreenNotes } from '@/app/screen-notes-layer';

// A Screen note carries no secret of the screen it was left on (ADR 0077): it is kept in the database and read by every
// Administrator and their Outside assistant, so what is typed in a box, a one-time link and a key shown once stay out of
// its name, its markup and its picture, picked by itself or in a part around it.
const one = 'sk-test-not-a-key-1111', other = 'zw-9988-abc-d-xyz-2222';
let layer: ReturnType<typeof mountScreenNotes> | null = null;
afterEach(() => { layer?.unmount(); layer = null; document.body.replaceChildren(); sessionStorage.clear(); vi.unstubAllGlobals(); });

type Sent = { picked: { name: string; markup: string }; picture: string | null };
/** The note of a pick on `selector`, as it is sent to be saved. */
async function noteOn(selector: string, secret: string): Promise<Sent> {
 document.body.innerHTML = `<main style="padding:80px 16px 0;width:320px">
  <div id="provider"><input id="key" type="password" style="width:300px;height:30px"></div>
  <div id="link"><input id="lnk-link" readonly style="width:300px;height:30px"></div>
  <div id="typed"><textarea id="words" style="width:300px;height:60px"></textarea></div>
  <div class="ag-setup" id="webhook" style="height:40px">Signing secret: <code id="code">${secret}</code></div>
 </main>`;
 for (const box of document.querySelectorAll<HTMLInputElement>('input,textarea')) {
  box.value = secret;
  // React writes a controlled box's value on its attribute too.
  if (box.tagName === 'INPUT') box.setAttribute('value', secret); else box.textContent = secret;
 }
 const sent: Sent[] = [];
 const real = window.fetch;
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (!String(url).startsWith('/api/')) return real(url, init);
  if (init?.method === 'POST') sent.push(JSON.parse(String(init.body)));
  return new Response(JSON.stringify(init?.method === 'POST' ? { id: 'saved' } : { notes: [] }), { status: 200 });
 });
 layer = mountScreenNotes({ slug: 'a', company: 'c', person: 'p', admin: true, agent: null, version: 'test' });
 layer.open();
 const at = document.querySelector(selector)!.getBoundingClientRect();
 // The part itself, not one inside it: its lower right corner.
 const point = { bubbles: true, cancelable: true, clientX: at.right - 3, clientY: at.bottom - 3 };
 const target = document.elementFromPoint(point.clientX, point.clientY)!;
 target.dispatchEvent(new PointerEvent('pointerdown', point)); target.dispatchEvent(new PointerEvent('pointerup', point)); target.dispatchEvent(new MouseEvent('click', point));
 await expect.poll(() => document.querySelector('.sn-box textarea')).not.toBeNull();
 expect(document.querySelector('.sn-what')!.textContent).not.toContain(secret);
 const words = document.querySelector<HTMLTextAreaElement>('.sn-box textarea')!;
 words.value = 'This box is too small'; words.dispatchEvent(new Event('input', { bubbles: true }));
 document.querySelector<HTMLButtonElement>('.sn-box [data-sn="save"]')!.click();
 await expect.poll(() => sent.length, { timeout: 20000 }).toBe(1);
 layer.unmount(); layer = null; sessionStorage.clear();
 return sent[0];
}

for (const picked of ['#key', '#provider', '#lnk-link', '#link', '#words', '#typed', '#code', '#webhook']) {
 test(`a note on ${picked} tells nothing of the secret in it`, async () => {
  const first = await noteOn(picked, one);
  expect(JSON.stringify({ ...first, picture: null })).not.toContain(one);
  expect(first.picture).toMatch(/^data:image\/jpeg/);
  // Text a person types is on the picture as it is on the screen; another secret is drawn as the same dots.
  if (picked !== '#words' && picked !== '#typed') expect((await noteOn(picked, other)).picture).toBe(first.picture);
 }, 60000);
}
