// After the password is accepted, the browser's auth client writes the session cookie itself (document.cookie), and the
// browser files that write in its cookie store after the page's script has gone on: a page opened at once can be asked
// for with no cookie, answered signed out, and show the sign-in form to a person who is signed in (#2438). The next page
// opens once the server has seen the session (app/api/session/route.ts); a server that never does, a browser that keeps
// no cookies, say, opens it after the last try, as it did before.
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function sessionReachesServer({fetch=globalThis.fetch,wait=()=>pause(100),tries=30}={}) {
 for(let attempt=1;attempt<=tries;attempt++) {
  try {
   const response=await fetch('/api/session',{cache:'no-store'});
   if(response.ok && (await response.json()).signedIn===true) return true;
  } catch { /* asked again below */ }
  if(attempt<tries) await wait();
 }
 return false;
}
