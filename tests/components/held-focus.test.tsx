import { afterEach, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { holdFocus } from '@/lib/held-focus';

// #5214: a control that sends something is off while its request is on the way, or leaves with what it was for, and the
// browser then drops the keyboard on the page. A box that holds it keeps its own keys working.
let release = () => {};
afterEach(() => { release(); document.body.replaceChildren(); });
const draw = () => {
 document.body.innerHTML = '<div id="box"><h2 id="home" tabindex="-1">Title</h2><button id="send">Send</button><button id="other">Other</button></div><button id="outside">Outside</button><p id="page">Page</p>';
 const at = (id: string) => document.getElementById(id) as HTMLButtonElement;
 release = holdFocus(at('box'), () => at('home'));
 return at;
};
const on = () => document.activeElement?.id;
// The box's look at where the keyboard is has been taken: it was asked for as the change was made, and this turn after it.
const looked = async () => { await null; await new Promise(done => requestAnimationFrame(() => setTimeout(done))); };

test('a control switched off gives the keyboard to the box\'s own place, and has it back once it is on', async () => {
 const at = draw(); at('send').focus();
 at('send').disabled = true;
 await expect.poll(on).toBe('home');
 at('send').disabled = false;
 await expect.poll(on).toBe('send');
});

test('a control that leaves gives the keyboard to the box\'s own place', async () => {
 const at = draw(); at('send').focus();
 at('send').remove();
 await expect.poll(on).toBe('home');
});

test('what the person has begun to write in the box\'s own place keeps the keyboard when the control is on again', async () => {
 const at = draw(); at('home').outerHTML = '<textarea id="home"></textarea>'; at('send').focus();
 at('send').disabled = true;
 await expect.poll(on).toBe('home');
 await userEvent.keyboard('next');
 at('send').disabled = false; await looked();
 expect(on()).toBe('home');
 at('home').remove(); await looked();
 expect(document.activeElement).toBe(document.body);
});

// A chat's box holds back what is typed while Stop is on its way, and puts it in afterwards (#5263).
test('a letter the box\'s own place takes without writing it yet counts as begun, and a key that writes nothing does not', async () => {
 const at = draw(); at('home').outerHTML = '<textarea id="home"></textarea>'; at('home').addEventListener('keydown', event => event.preventDefault()); at('send').focus();
 for (const [key, keeps] of [['{ArrowUp}', 'send'], ['{Control>}c{/Control}', 'send'], ['n', 'home']] as const) {
  at('send').disabled = true;
  await expect.poll(on).toBe('home');
  await userEvent.keyboard(key);
  at('send').disabled = false; await looked();
  expect(on(), key).toBe(keeps);
 }
});

test('who moved on is not brought back, and a press or a Tab out of the box is let go', async () => {
 const at = draw(); at('send').focus();
 at('send').disabled = true;
 await expect.poll(on).toBe('home');
 at('other').focus(); at('send').disabled = false; await looked();
 expect(on()).toBe('other');
 at('outside').focus(); at('other').remove(); await looked();
 expect(on()).toBe('outside');
 at('send').focus(); await userEvent.click(at('page')); at('send').remove(); await looked();
 expect(document.activeElement).toBe(document.body);
});

test('what the act does with the keyboard itself goes first', async () => {
 const at = draw(); at('send').focus();
 at('send').remove(); setTimeout(() => { if (document.activeElement === document.body) at('other').focus(); });
 await looked();
 expect(on()).toBe('other');
});
