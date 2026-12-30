/** Words a page says to the server that nothing waits on, sent whole also as the page goes: one that cannot be sent is dropped.
 * It never breaks the page. */
export function tellServer(path:string,words:object) {
 try {
  const body=JSON.stringify(words);
  if(navigator.sendBeacon?.(path,new Blob([body],{type:'application/json'}))) return;
  void fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true}).catch(()=>{});
 } catch { /* A word must never break the page. */ }
}
