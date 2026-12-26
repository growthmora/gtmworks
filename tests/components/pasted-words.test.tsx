import { expect, onTestFinished, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { pasteWords, pastedWords, pictureOfWords } from '@/addons/plan-board/public/pasted-words.mjs';

// What a paste brings in (#5311).
const clip=(html:string,text='as plain text',files:File[]=[])=>{ const data=new DataTransfer(); data.setData('text/plain',text); if(html) data.setData('text/html',html); files.forEach(file=>data.items.add(file)); return data; };
const words=(html:string)=>pastedWords(clip(html),'words'), markdown=(html:string)=>pastedWords(clip(html));

// As an online document writes it: all of it in a bold that is not bold, a list in a list beside its item.
const brief=`<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><h1 dir="ltr"><span style="font-weight:400;">Autumn brief</span></h1>
<p dir="ltr" style="line-height:1.38;"><span style="white-space:pre-wrap;">Start from </span><a href="https://example.com/brief" style="text-decoration:none;"><span style="text-decoration:underline;">the brief</span></a><span style="font-weight:700;">, by </span><span style="font-weight:700;">Friday</span><span>.</span></p><br>
<ul><li dir="ltr" aria-level="1"><p dir="ltr" role="presentation"><span>One post</span></p></li><ul><li dir="ltr" aria-level="2"><p dir="ltr"><span style="font-style:italic;">in Arabic</span></p></li></ul><li dir="ltr"><p><span>One story</span></p></li></ul></b>`;

test('a document pasted keeps its headings, links, bold and lists as Markdown, and in a chat its addresses and its lists alone',()=>{
 expect(markdown(brief)).toBe('# Autumn brief\n\nStart from [the brief](https://example.com/brief)**, by Friday**.\n\n- One post\n  - _in Arabic_\n- One story');
 expect(words(brief)).toBe('Autumn brief\n\nStart from the brief (https://example.com/brief), by Friday.\n\n- One post\n  - in Arabic\n- One story');
});

test('a word processor writes a list as paragraphs with a mark of their own',()=>{
 const item=(level:number,mark:string,said:string)=>`<p class=MsoListParagraph style='margin-left:.5in;mso-list:l0 level${level} lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>${mark}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;</span></span></span><![endif]>${said}<o:p></o:p></p>`;
 const html=`<html xmlns:o="urn:x"><head><style>p{margin:0}</style></head><body><!--StartFragment--><p class=MsoNormal><b>The plan</b><o:p></o:p></p>${item(1,'·','First\n post')}${item(2,'o','calm')}${item(1,'2.','Second')}<!--EndFragment--></body></html>`;
 expect(markdown(html)).toBe('**The plan**\n\n- First post\n  - calm\n2. Second');
 expect(words(html)).toBe('The plan\n\n- First post\n  - calm\n2. Second');
});

test('a table is a table, a sheet\'s cells stay as they are in a chat, and a table that only lays a page out is its lines',()=>{
 const sheet='<table><tr><td>Post</td><td>Day</td></tr><tr><td>Teaser | one</td><td>Monday</td></tr></table>';
 expect(markdown(sheet)).toBe('| Post | Day |\n| --- | --- |\n| Teaser \\| one | Monday |');
 expect(pastedWords(clip(sheet,'Post\tDay\nTeaser | one\tMonday'),'words')).toBe('Post\tDay\nTeaser | one\tMonday');
 expect(words(`<ul><li>One</li></ul>${sheet}`)).toBe('- One\n\nPost\tDay\nTeaser | one\tMonday');
 expect(markdown('<table><tr><td>One</td></tr><tr><td>Two</td></tr></table>')).toBe('as plain text');
 expect(markdown('<table><tr><td><h2>Hello</h2><table><tr><td>a</td></tr></table></td><td>b</td></tr></table>')).toBe('## Hello\n\na\n\nb');
});

test('to-dos keep their state, a quote its mark, code its lines, a numbered list its start and a paragraph its lines',()=>{
 expect(markdown('<ul><li role="checkbox" aria-checked="true"><p>Done</p></li><li><input type="checkbox"> Open</li><li>☑ Sent</li></ul>')).toBe('- [x] Done\n- [ ] Open\n- [x] Sent');
 expect(markdown('<blockquote><p>One</p><p>Two</p></blockquote><ol start="3"><li>Three<br>more</li></ol><hr><p>a<br>b <s>c</s> <code>d_e</code></p>'))
  .toBe('> One\n>\n> Two\n\n3. Three\n  more\n\n---\n\na\nb ~~c~~ `d_e`');
 expect(markdown('<p>See</p><pre><code>if (a) {\n  b\n\n\n}</code></pre><h3>After</h3>')).toBe('See\n\n```\nif (a) {\n  b\n\n\n}\n```\n\n### After');
});

test('words with nothing to keep, code from an editor and words that are Markdown already come as they are',()=>{
 expect(markdown('<div>One <span style="color:red">line</span></div>')).toBe('as plain text');
 expect(markdown('<div style="font-family:Menlo;white-space: pre;"><div><span style="font-weight:bold">const</span> a = 1;</div></div>')).toBe('as plain text');
 expect(markdown('')).toBe('as plain text');
 expect(pastedWords(clip('<h2>The plan</h2>','## The plan\n\n* a'))).toBe('## The plan\n\n* a');
 expect(words('<p><b>Bold</b> <i>only</i></p><h2>Title</h2>')).toBe('as plain text');
});

test('only an address of the web or of an email is kept, once, and nothing of the page runs or loads',()=>{
 let ran=false; (window as unknown as {ran:()=>void}).ran=()=>{ ran=true; };
 expect(markdown('<p><a href="javascript:ran()">Go</a> <a href="/settings">there</a> <a href="https://example.com/a_(b)">a [b]</a> <a href="https://example.com/">example.com</a> <a href="mailto:hi@example.com?subject=x">Write</a> word<sup><a href="https://example.com/#n1">[1]</a></sup></p><img src="x" onerror="ran()"><script>ran()</script>'))
  .toBe('Go there [a \\[b\\]](https://example.com/a_%28b%29) example.com [Write](mailto:hi@example.com?subject=x) word[1]');
 expect(words('<a href="mailto:hi@example.com?subject=x">Write</a> <a href="mailto:hi@example.com">hi@example.com</a>')).toBe('Write (hi@example.com) hi@example.com');
 expect(ran).toBe(false);
});

test('a picture that came with its words is not the paste, and a picture alone is',()=>{
 const picture=new File(['x'],'image.png',{type:'image/png'});
 expect(pictureOfWords(clip('<table><tr><td>1</td><td>2</td></tr></table>','1\t2',[picture]))).toBe(true);
 expect(pictureOfWords(clip('<img src="https://example.com/a.png" alt="A">','',[picture]))).toBe(false);
 expect(pictureOfWords(clip('','name.png',[picture]))).toBe(false);
});

test('a box says how it keeps words: Markdown, several lines alone, or words, and one with no room or none said is the browser\'s',async()=>{
 const off=new AbortController(); onTestFinished(()=>off.abort()); document.addEventListener('paste',pasteWords,{signal:off.signal});
 const heard:string[]=[];
 await render(<>{(['markdown','lines','words','small',undefined] as const).map((how,at)=><textarea key={at} aria-label={how??'none'} data-pasted={how==='small'?'markdown':how} maxLength={how==='small'?12:200} defaultValue="Now: " onInput={event=>heard.push(event.currentTarget.value)}/>)}</>);
 const into=(name:string,data:DataTransfer)=>{ const box=page.getByLabelText(name,{exact:true}).element() as HTMLTextAreaElement; box.focus(); box.setSelectionRange(5,5);
  const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}); box.dispatchEvent(event); return [event.defaultPrevented,box.value]; };
 const list='<ul><li>One</li><li>Two</li></ul>', link='<a href="https://example.com/b">Brief</a>';
 expect(into('markdown',clip(link,'Brief'))).toEqual([true,'Now: [Brief](https://example.com/b)']);
 expect(heard).toEqual(['Now: [Brief](https://example.com/b)']);
 document.execCommand('undo'); await expect.element(page.getByLabelText('markdown',{exact:true})).toHaveValue('Now: ');
 expect(into('words',clip(link,'Brief'))).toEqual([true,'Now: Brief (https://example.com/b)']);
 expect(into('lines',clip(link,'Brief'))).toEqual([false,'Now: ']);
 expect(into('lines',clip(list,'One\nTwo'))).toEqual([true,'Now: - One\n- Two']);
 expect(into('small',clip(link,'Brief'))).toEqual([false,'Now: ']);
 expect(into('none',clip(link,'Brief'))).toEqual([false,'Now: ']);
});
