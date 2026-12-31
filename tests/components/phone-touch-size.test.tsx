import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';
import '@/app/settings-list.css';

// DESIGN.md: every interactive target is at least 44px on a phone. Four controls stood at 36 to 38px: a Settings list's
// sort and filter, the buttons of Providers' status, the search of an Agent's memory, and the button of the error and
// "not found" pages. The markup is theirs, as their components draw it.
test('on a phone these controls are a finger\u2019s 44px high', async () => {
 await page.viewport(390, 844);
 try {
  await render(<>
   <div className="gw">
    <div className="sov"><div className="sl-bar"><div className="sl-pick"><button type="button" className="sl-btn" id="sort">Sort: Name</button></div></div>
     <div className="pvs-actions"><button type="button" className="btn btn--primary" id="providers">Add an account</button></div></div>
    <div className="ag-panel"><div className="mem-search"><input id="memory" type="search"/></div></div>
   </div>
   <main className="panel login"><h1>Could not load this page</h1><button id="error">Try again</button></main>
   <main className="panel login"><h1>Page not found</h1><a className="button" id="missing" href="#home">Home</a></main>
  </>);
  for (const id of ['sort', 'providers', 'memory', 'error', 'missing']) expect(document.getElementById(id)!.getBoundingClientRect().height, id).toBeGreaterThanOrEqual(44);
 } finally { await page.viewport(1280, 720); }
});

// A failed reply's line holds a link with a finger's band above and below it, and then Try again: the band lay over the
// button, so a finger on the button opened the link.
test('on a phone a finger on a failed line’s own button presses the button, not the link above it', async () => {
 await page.viewport(390, 844);
 try {
  await render(<div className="gw"><p className="note convo-status" role="alert" style={{ width: 300, marginTop: 40 }}>
   Lead could not reply: the model refused the key it was given. <a className="note__link" href="#providers">Check it in Providers</a> <button type="button" className="link-btn" id="again">Try again</button>
  </p></div>);
  const again = document.getElementById('again')!;
  const box = again.getBoundingClientRect();
  expect(box.height).toBeGreaterThanOrEqual(44);
  for (const y of [box.top + 2, box.top + box.height / 2, box.bottom - 2]) expect(document.elementFromPoint(box.left + box.width / 2, y)).toBe(again);
 } finally { await page.viewport(1280, 720); }
});
