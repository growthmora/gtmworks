import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';
import '@/app/skills-page.css';
import '@/app/command-search.css';
import '@/app/plan-run.css';
import '@/app/first-run-choice.css';
import '@/app/agent-look.css';

// DESIGN.md: every interactive target is at least 44px on a phone. These stood at 18 to 40px on a walk of every screen.
// The markup is theirs, as their components draw it; what is measured is where a finger presses, its own ring included.
const takes = (id: string) => {
 const element = document.getElementById(id)!; element.scrollIntoView({ block: 'center' });
 const box = element.getBoundingClientRect(), x = box.left + box.width / 2, middle = box.top + box.height / 2;
 // 21.5px over and under its middle is a 44px hit, whether the control or its own ring takes it.
 return [middle - 21.5, middle + 21.5].every(y => { const at = document.elementFromPoint(x, y); return !!at && element.contains(at); });
};

const ids = ['chip', 'choices', 'folder', 'back', 'copy', 'field', 'file-field', 'setup-field', 'setup-add', 'setup-copy', 'run-back', 'run-ask', 'forgot', 'consent', 'leave', 'ask', 'sheet', 'look', 'used', 'recent', 'group', 'tab'];

test('on a phone each of these takes a finger\u2019s 44px', async () => {
 await page.viewport(390, 844);
 try {
  await render(<div style={{ display: 'grid', gap: 40, padding: '40px 12px', justifyItems: 'start' }}>
   <div className="gw"><a className="file-chip" id="chip" href="#f">a.csv</a></div>
   <div className="gw"><div className="ag-page"><div className="adv-choices"><details><summary id="choices">Choices 8</summary></details></div></div></div>
   <div className="gw"><div className="ag-page"><button type="button" className="circle-btn" id="folder" aria-label="Delete">x</button></div></div>
   <div className="gw"><a className="sk-back" id="back" href="#s">Back to skills</a></div>
   <div className="gw"><div className="mdblock" style={{ width: 300 }}><div className="mdblock__h"><span>Code</span><button type="button" className="copy" id="copy">Copy</button></div><pre><code>a,b</code></pre></div></div>
   <div className="gw"><input className="set-input" id="field" aria-label="Name"/></div>
   <div className="gw"><div className="sk-adding"><input className="field" id="file-field" type="file" aria-label="File"/></div></div>
   <div className="gw"><div className="fr"><input className="set-input" id="setup-field" aria-label="Person"/></div></div>
   <div className="gw"><div className="fr"><button type="button" className="link-btn fr-add" id="setup-add">Add member</button></div></div>
   <div className="gw"><div className="fr"><button type="button" className="btn btn--secondary" id="setup-copy">Copy link</button></div></div>
   <div className="gw"><main className="plan-run"><a className="btn btn--secondary" id="run-back" href="#r">Back to Routines</a></main></div>
   <div className="gw"><main className="plan-run"><a className="link-btn rt-result__open" id="run-ask" href="#a">Ask about it</a></main></div>
   <p className="text-sm"><a className="link" id="forgot" href="#p">Forgot password?</a></p>
   <form className="consent-act flex gap-2"><button type="button" className="btn btn--primary" id="consent">Approve</button></form>
   <div className="gw"><div className="sov sov-inline"><p className="no-company-act"><a className="link-btn" id="leave" href="#h">Home</a></p></div></div>
   <div className="gw pal" style={{ position: 'static' }}><button type="button" className="pal__ask" id="ask">Ask Lead</button></div>
   <div className="gw"><button type="button" className="link-btn rx-sheet__close" id="sheet">Close</button></div>
   <div className="gw"><div className="ag-page"><div className="lk-head"><button type="button" className="circle-btn lk-x" id="look" aria-label="Close">x</button></div></div></div>
   <div className="gw"><div className="sov"><table><tbody><tr><td className="usage-agent"><a id="used" href="#u">Lead</a></td></tr></tbody></table></div></div>
   <div className="detail-row"><a className="link" id="recent" href="#t">A task</a></div>
   <div className="gw"><div style={{ width: 340 }}><div className="dp-id"><div><a id="over-tabs" href="#m">Made by Lead</a></div></div>
    <div className="segmented dp-tabs" role="tablist"><button type="button" role="tab" id="tab">Log</button></div><button type="button" id="under-tabs" style={{ display: 'block', width: '100%' }}>Add</button></div></div>
   <div className="gw"><div className="bell-group__head" style={{ width: 300 }}><a className="bell-group__t" id="group" href="#n">A card</a></div></div>
  </div>);
  const small = () => ids.filter(id => !takes(id));
  await expect.poll(small).toEqual([]);
  // The tabs' 44px reaches into the room round their bar, never onto what stands over or under it.
  document.getElementById('tab')!.scrollIntoView({ block: 'center' });
  for (const [id, edge] of [['over-tabs', 'bottom'], ['under-tabs', 'top']] as const) {
   const element = document.getElementById(id)!, box = element.getBoundingClientRect();
   expect(document.elementFromPoint(box.left + box.width / 2, edge === 'top' ? box.top + 0.5 : box.bottom - 0.5)).toBe(element);
  }
  expect(document.getElementById('sheet')!.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
  // An Agent's name is a short word: as a link in the usage table it is as wide as a finger too.
  expect(document.getElementById('used')!.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
  // The run page's way back is drawn as a button, not as a line of text.
  expect(getComputedStyle(document.getElementById('run-back')!).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
 } finally { await page.viewport(1280, 720); }
});
