// Copies text when a person presses a Copy button (#33; the reference copies with navigator.clipboard). A browser
// without the async clipboard, such as an install opened over plain HTTP, gets the selection fallback. True when the
// text reached the clipboard, so a button never says "Copied" for a copy the browser refused.
export async function writeClipboard(text:string) {
 try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through to selection */ }
 const area=document.createElement('textarea');
 area.value=text; area.setAttribute('readonly',''); area.style.position='fixed'; area.style.opacity='0';
 document.body.append(area); area.select();
 try { return document.execCommand('copy'); } catch { return false; } finally { area.remove(); }
}
