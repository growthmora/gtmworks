// What Chromium drew for the line of Arabic on a page (#392), asked over DevTools: the platform font it used, the width of
// the drawn line, whether the letters were joined, and a screenshot of the page. It meets a browser that is already
// starting, so tests/work-sandbox-arabic.test.mjs can put a stand-in in its place.

import { readFileSync, writeFileSync } from 'node:fs';

const text = 'مرحبا بالعالم';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** The DevTools address of the page in the browser that runs on this profile. */
async function devtools(profile) {
  for (let attempt = 0; attempt < 200; attempt++) {
    try {
      const [port] = readFileSync(`${profile}/DevToolsActivePort`, 'utf8').split('\n');
      const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const target = pages.find(candidate => candidate.type === 'page' && candidate.url.startsWith('file:'));
      if (target) return target.webSocketDebuggerUrl;
    } catch {}
    await sleep(100);
  }
  throw new Error('chromium answered no page over devtools');
}

/** Measures the page of the browser on `profile` and writes its screenshot to `shot`. */
export async function measureArabic(profile, shot) {
  const url = await devtools(profile);
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('chromium refused devtools')); });
  let next = 0;
  const waiting = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    const pending = waiting.get(message.id);
    if (!pending) return;
    waiting.delete(message.id);
    if (message.error) pending.reject(new Error(message.error.message));
    else pending.resolve(message.result);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++next;
    waiting.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });

  /** What an expression gives in the page; an error thrown there is this check's own failure. */
  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  // DevTools lists the page's address while its navigation is still pending and the document is the first, empty one. A
  // node id lasts as long as its document, and the parser's end renews them, so nothing is read before the page has loaded.
  async function loaded() {
    for (let attempt = 0; attempt < 200; attempt++) {
      // A navigation that commits during the call can end it with an error: the next attempt asks the new document.
      if (await evaluate(`location.protocol === 'file:' && document.readyState === 'complete'`).catch(() => false)) return;
      await sleep(100);
    }
    throw new Error('chromium did not load the page');
  }

  await send('DOM.enable');
  await send('CSS.enable');
  await send('Page.enable');
  await loaded();
  const drawn = await evaluate(`(async () => {
    await document.fonts.ready;
    const canvas = document.getElementById('canvas');
    const context = canvas.getContext('2d');
    context.font = '48px "Noto Naskh Arabic"';
    context.fillStyle = '#000';
    const text = ${JSON.stringify(text)};
    const width = context.measureText(text).width;
    // The same line with its letters kept apart: joined Arabic is narrower than its letters drawn one by one.
    const unjoined = [...text].reduce((sum, letter) => sum + context.measureText(letter).width, 0);
    context.fillText(text, 24, 96);
    const line = document.getElementById('line');
    return { width, unjoined, drawn: line.getBoundingClientRect().width, loaded: document.fonts.check('48px "Noto Naskh Arabic"', text) };
  })()`);
  const documentNode = await send('DOM.getDocument', { depth: 1 });
  const lineNode = await send('DOM.querySelector', { nodeId: documentNode.root.nodeId, selector: '#line' });
  const platforms = await send('CSS.getPlatformFontsForNode', { nodeId: lineNode.nodeId });
  const screenshot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(shot, Buffer.from(screenshot.data, 'base64'));
  socket.close();
  return { text, ...drawn, fonts: platforms.fonts };
}
