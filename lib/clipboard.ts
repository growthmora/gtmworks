// Copies text when a person presses a Copy button (#33; the reference copies with navigator.clipboard). A browser
// without the async clipboard, such as an install opened over plain HTTP, gets the selection fallback. True when the
// text reached the clipboard, so a button never says "Copied" for a copy the browser refused. `html`: the same words with
// their headings, lists and tables, for a place that takes them, an email or a document (#5307); a browser that keeps
// no HTML beside the text keeps the text.
export async function writeClipboard(text:string,html='') {
 if(html) try {
  await navigator.clipboard.write([new ClipboardItem({'text/plain':new Blob([text],{type:'text/plain'}),'text/html':new Blob([html],{type:'text/html'})})]);
  return true;
 } catch { /* the text alone */ }
 try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through to selection */ }
 const area=document.createElement('textarea');
 if(html) area.addEventListener('copy',event=>{ event.clipboardData?.setData('text/plain',text); event.clipboardData?.setData('text/html',html); event.preventDefault(); });
 area.value=text; area.setAttribute('readonly',''); area.style.position='fixed'; area.style.opacity='0';
 document.body.append(area); area.select();
 try { return document.execCommand('copy'); } catch { return false; } finally { area.remove(); }
}
