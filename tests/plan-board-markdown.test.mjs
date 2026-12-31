import { test } from 'node:test';
import assert from 'node:assert/strict';

// A Plan card's description (#1373, spec #1365 story 42) is kept as the Markdown a person typed, and the page reads it
// into blocks it draws as elements, never as HTML (addons/plan-board/public/markdown.js). These are the readings the page
// draws: what a person writes with the editor's slash commands, a mention, an emoji and an image reads back as that.
await import('../addons/plan-board/public/markdown.js');
const { read } = /** @type {any} */(globalThis).planBoardMarkdown;
const text=value=>({kind:'text',text:value});
const paragraph=(...inline)=>({kind:'paragraph',inline});

test('each slash command\'s Markdown reads as its block: headings, lists, a quote, a code block and a divider (#1373)',()=>{
 assert.deepEqual(read('# One\n## Two\n### Three'),[
  {kind:'heading',level:1,inline:[text('One')]},{kind:'heading',level:2,inline:[text('Two')]},{kind:'heading',level:3,inline:[text('Three')]}]);
 assert.deepEqual(read('- a\n- b\n  - b1\n* c'),[{kind:'list',ordered:false,start:1,items:[
  [paragraph(text('a'))],[paragraph(text('b')),{kind:'list',ordered:false,start:1,items:[[paragraph(text('b1'))]]}],[paragraph(text('c'))]]}]);
 assert.deepEqual(read('3. three\n4. four'),[{kind:'list',ordered:true,start:3,items:[[paragraph(text('three'))],[paragraph(text('four'))]]}]);
 assert.deepEqual(read('> said\n> twice'),[{kind:'quote',blocks:[paragraph(text('said'),{kind:'break'},text('twice'))]}]);
 assert.deepEqual(read('```js\nconst a = 1 < 2;\n\n# not a heading\n```'),[{kind:'code',language:'js',text:'const a = 1 < 2;\n\n# not a heading'}]);
 assert.deepEqual(read('before\n\n---\n\nafter'),[paragraph(text('before')),{kind:'rule'},paragraph(text('after'))]);
 // An unclosed code block runs to the end.
 assert.deepEqual(read('```\nopen'),[{kind:'code',language:'',text:'open'}]);
});

test('inline Markdown reads as bold, italic, struck, code and links, and a link goes only where it is safe to (#1373)',()=>{
 assert.deepEqual(read('**bold** and _it_ and *it* and ~~gone~~ and `a*b*`'),[paragraph(
  {kind:'strong',inline:[text('bold')]},text(' and '),{kind:'em',inline:[text('it')]},text(' and '),{kind:'em',inline:[text('it')]},
  text(' and '),{kind:'del',inline:[text('gone')]},text(' and '),{kind:'code',text:'a*b*'})]);
 assert.deepEqual(read('[site](https://example.com/a?b=1) <https://example.com>'),[paragraph(
  {kind:'link',href:'https://example.com/a?b=1',inline:[text('site')]},text(' '),{kind:'link',href:'https://example.com',inline:[text('https://example.com')]})]);
 // A bare address is a link too; a script, data or any other scheme is kept as the text it was.
 assert.deepEqual(read('see https://example.com/x.'),[paragraph(text('see '),{kind:'link',href:'https://example.com/x',inline:[text('https://example.com/x')]},text('.'))]);
 assert.deepEqual(read('[x](javascript:alert(1)) [y](data:text/html,hi)'),[paragraph(text('[x](javascript:alert(1)) [y](data:text/html,hi)'))]);
 assert.deepEqual(read('[mail](mailto:a@example.com)'),[paragraph({kind:'link',href:'mailto:a@example.com',inline:[text('mail')]})]);
 // A backslash keeps a mark as itself, and HTML is only text.
 assert.deepEqual(read('\\*not\\* <b>x</b>'),[paragraph(text('*not* <b>x</b>'))]);
});

test('a mention, an emoji and an image read back as what the editor wrote (#1373)',()=>{
 const person='20000000-0000-0000-0000-000000000002', file='71000000-0000-4000-8000-000000000001';
 assert.deepEqual(read(`Ask [@Marta](mention:${person}) 🎉`),[paragraph(text('Ask '),{kind:'mention',person,name:'Marta'},text(' 🎉'))]);
 // An image the card holds is under the Add-on's own address.
 assert.deepEqual(read(`![cover.png](files/${file})`),[paragraph({kind:'image',src:`files/${file}`,alt:'cover.png'})]);
 // One on the web is not loaded (its host would learn who reads the board, and when): it is the text it was.
 assert.deepEqual(read('![a](https://example.com/a.png)'),[paragraph(text('![a](https://example.com/a.png)'))]);
 // A mention that names no person, or an image from elsewhere, is the text it was.
 assert.deepEqual(read('[@x](mention:nobody) ![a](javascript:x) ![b](files/../x)'),[paragraph(text('[@x](mention:nobody) ![a](javascript:x) ![b](files/../x)'))]);
});

test('paragraphs keep their lines, and nothing a person typed is lost or read as anything but text (#1373)',()=>{
 assert.deepEqual(read(''),[]);
 assert.deepEqual(read('one\ntwo\n\n\nthree'),[paragraph(text('one'),{kind:'break'},text('two')),paragraph(text('three'))]);
 assert.deepEqual(read('a **b'),[paragraph(text('a **b'))]);
 assert.deepEqual(read('#hashtag'),[paragraph(text('#hashtag'))]);
 assert.deepEqual(read('\r\n# Title\r\n'),[{kind:'heading',level:1,inline:[text('Title')]}]);
});

test('a mention of a Plan card or a board reads as its id, is kept with no title, and a comment box writes it by name (#2455)',async()=>{
 const { linksIn, neutralLinks } = await import('../addons/plan-board/comments.mjs');
 const card='72000000-0000-4000-8000-000000000001', board='70000000-0000-4000-8000-000000000001';
 assert.deepEqual(read(`See [@Launch](card:${card}) on [@board](BOARD:${board.toUpperCase()})`),[paragraph(text('See '),{kind:'card',card},text(' on '),{kind:'board',board})]);
 // One with no @, no id, or in code is not one.
 assert.deepEqual(read(`[Launch](card:${card}) [@x](card:nope) \`[@x](card:${card})\``),[paragraph(text(`[Launch](card:${card}) [@x](card:nope) `),{kind:'code',text:`[@x](card:${card})`})]);
 // Kept, its title is never in the text.
 assert.equal(neutralLinks(`[@Secret plan](card:${card.toUpperCase()}) and [@Q4](board:${board})`),`[@card](card:${card}) and [@board](board:${board})`);
 assert.deepEqual(linksIn(`[@card](card:${card}) [@card](card:${card}) [@board](board:${board}) \`[@card](card:${board})\``),{cards:[card],boards:[board]});
 // The comment box writes it as @ and its name while typed, and keeps it by its id.
 const names={[`card:${card}`]:'Launch',[`board:${board}`]:'Plans'};
 const box=globalThis.planBoardMarkdown.mentions(key=>names[key]);
 assert.equal(box.written(`Read [@card](card:${card}) in [@board](board:${board})`),'Read @Launch in @Plans');
 assert.equal(box.kept('Read @Launch in @Plans'),`Read [@Launch](card:${card}) in [@Plans](board:${board})`);
 const picked=globalThis.planBoardMarkdown.mentions(key=>names[key]);
 assert.equal(picked.handle({kind:'card',id:card,name:'Launch'}),'Launch');
 assert.equal(picked.kept('@Launch now'),`[@Launch](card:${card}) now`);
});

test('a line between bars with a row of dashes under it reads as a table, its cells as inline Markdown (#5314)',async()=>{
 const table=(head,...rows)=>({kind:'table',head,rows});
 assert.deepEqual(read('Prices\n| Item | Price |\n| --- | :---: |\n| **Cup** | 45 |\n| Bag | |\nafter'),[paragraph(text('Prices')),
  table([[text('Item')],[text('Price')]],[[{kind:'strong',inline:[text('Cup')]}],[text('45')]],[[text('Bag')],[]]),paragraph(text('after'))]);
 // A bar kept in a cell, in its words or its code.
 assert.deepEqual(read('| a \\| b | `c\\|d` |\n|---|---|'),[table([[text('a | b')],[{kind:'code',text:'c|d'}]])]);
 // A row longer than the head keeps its words, and a table stands in a quote and a list's item too.
 assert.deepEqual(read('| a |\n| -- |\n| b | c |'),[table([[text('a')]],[[text('b')],[text('c')]])]);
 assert.deepEqual(read('> | a |\n> | -- |'),[{kind:'quote',blocks:[table([[text('a')]])]}]);
 assert.deepEqual(read('- one\n  | a |\n  | -- |'),[{kind:'list',ordered:false,start:1,items:[[paragraph(text('one')),table([[text('a')]])]]}]);
 // One dash is no row of dashes, as on a Task.
 assert.deepEqual(read('| a |\n| - |')[0].kind,'paragraph');
 // A wide head over thousands of short rows is only the cells written.
 const [big]=read(`${'|'.repeat(8000)}\n|--|\n${'||\n'.repeat(2700)}`);
 assert.equal(big.rows.flat().length,2700);
 // Bars with no dashes under them are words, and so is a line of bars over a divider.
 assert.deepEqual(read('| a | b |\n| c | d |'),[paragraph(text('| a | b |'),{kind:'break'},text('| c | d |'))]);
 assert.deepEqual(read('| a |\n---'),[paragraph(text('| a |')),{kind:'rule'}]);
 const { linksIn, agentMentionsIn } = await import('../addons/plan-board/comments.mjs');
 const card='72000000-0000-4000-8000-000000000001', agent='73000000-0000-4000-8000-000000000001';
 const mentioning=`| Who | Card |\n| --- | --- |\n| [@Rami](agent:${agent}) | [@card](card:${card}) |`;
 assert.deepEqual([agentMentionsIn(mentioning),linksIn(mentioning).cards],[[agent],[card]]);
 const { direction }=globalThis.planBoardMarkdown;
 assert.deepEqual(['| البند |\n| -- |\n| Cup |','| 1 |\n| -- |\n| كوب |','| Item |\n| -- |\n| كوب |'].map(one=>direction(read(one)[0])),['rtl','rtl','ltr']);
});

test('a list and a quote stand on the side of their own first letter, so an Arabic one has its marks beside its words',()=>{
 const { direction }=globalThis.planBoardMarkdown;
 const side=markdown=>direction(read(markdown)[0]);
 assert.equal(side('- كابشن قصير\n- صورة 1080x1350'),'rtl');
 assert.equal(side('1. 5:30 **مساءً**'),'rtl');
 assert.equal(side('- 1\n\n  - نقطة جوه نقطة'),'rtl');
 assert.equal(side('> ملاحظة: السعر 450 EGP'),'rtl');
 assert.equal(side('- Reel بالعامية\n- صورة'),'ltr');
 assert.equal(side('- 1080x1350'),'ltr');
 assert.equal(side('- 🎉'),'ltr');
});
