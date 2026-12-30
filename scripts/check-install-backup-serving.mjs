// CI runs this in /app of the installed app's image, on the install machine's host network, while `install.sh backup`
// runs (#3079, ADR 0057): a Member coming back during a backup still opens a populated Conversation and reads its
// messages. It signs in as first run's Owner through the install's public address, as the browser's own sign-in leaves
// the session (the @supabase/ssr cookie), and until the area writes /tmp/backup-serving.stop it asks that address, as the
// browser does, again and again for three things: the app's health,
// the Conversation's page, and the Conversation's messages, which the app reads from the Company's Engine (an
// Engine-dependent read). Each ask waits for its answer; nothing is retried. It prints one JSON line: for each thing,
// how often it was asked and answered, the longest time from one answer to the next (the disruption a person would
// meet), and every answer the gateway itself made (a raw 502, 503 or 504 page, which a person would see in place of
// gtmworks). It fails on any gateway answer, on a read that does not hold the Conversation's reply, and on an ask that
// was never answered by the end.
// Environment: SERVING_ORIGIN (the public address, the app's own NEXT_PUBLIC_SUPABASE_URL too), BACKUP_SERVING (the JSON
// line check-install-conversation.mjs printed: company and conversation), SERVING_REPLY (words of the reply the read
// must hold), and the app's NEXT_PUBLIC_SUPABASE_ANON_KEY and GTMWORKS_SELF_HOSTED, which name its session cookie.
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';

const {createChunks,stringToBase64URL}=await import('@supabase/ssr');
const {supabaseSettings}=await import(`${process.cwd()}/lib/supabase-settings.mjs`);
const {company,conversation}=JSON.parse(process.env.BACKUP_SERVING||'{}');
assert.ok(company&&conversation,'the Conversation to read is named');
const reply=process.env.SERVING_REPLY||'Łódź calling, a reply from the test model';
const settings=supabaseSettings();
const gateway=process.env.SERVING_ORIGIN||'http://gateway:8080';
const signedIn=await fetch(`${settings.url}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:settings.anonKey,'Content-Type':'application/json'},
 body:JSON.stringify({email:'proxy-owner@example.com',password:'proxy-owner-password'})});
assert.equal(signedIn.status,200,'the auth server signs the Owner in');
const session=await signedIn.json();
const cookieName=settings.cookieOptions?.name??`sb-${new URL(settings.url).hostname.split('.')[0]}-auth-token`;
const stored={...session,...(session.expires_at?{}:{expires_at:Math.floor(Date.now()/1000)+Number(session.expires_in??3600)})};
const cookie=createChunks(cookieName,`base64-${stringToBase64URL(JSON.stringify(stored))}`).map(chunk=>`${chunk.name}=${chunk.value}`).join('; ');
const slugRead=await fetch(`${settings.url}/rest/v1/companies?select=slug&id=eq.${company}`,{headers:{apikey:settings.anonKey,Authorization:`Bearer ${session.access_token}`}});
const [{slug}={}]=await slugRead.json();
assert.ok(slug,'the Owner reads the Company');

// Each thing asked, with what makes its answer good. The page and the read are the Owner's; health is anyone's.
const asks={
 health:{path:'/api/health',good:async response=>response.status===200},
 page:{path:`/c/${slug}/conversations/${conversation}`,good:async response=>response.status===200&&(await response.text()).length>0},
 messages:{path:`/api/conversations?company=${company}&conversation=${conversation}&intent=read`,
  good:async response=>response.status===200&&(await response.text()).includes(reply)},
};
// An answer the gateway made itself: nginx's own error page, never the app's JSON or page.
const fromGateway=(response,body)=>[502,503,504].includes(response.status)&&/nginx|Bad Gateway|Gateway Time-out|Service Temporarily Unavailable/i.test(body);
const watch=async (name,{path,good})=>{
 const seen={asked:0,answered:0,longestMs:0,gateway:[],other:{}};
 let last=Date.now(),ok=false;
 const stop=()=>existsSync('/tmp/backup-serving.stop');
 // Once more after the stop, so the last word on each thing is an answer of the install as it is after the backup.
 for(let final=false;;) {
  if(stop()) final=true;
  seen.asked++;
  let answer;
  try {
   const response=await fetch(`${gateway}${path}`,{redirect:'manual',headers:{cookie},signal:AbortSignal.timeout(60000)});
   const copy=response.clone();
   if(await good(response)) answer='ok';
   else {
    const body=await copy.text().catch(()=>'');
    if(fromGateway(copy,body)) { answer='gateway'; seen.gateway.push(`${copy.status} at ${new Date().toISOString()}`); }
    else answer=String(copy.status);
   }
  } catch(error) { answer=error?.name==='TimeoutError'?'timeout':'unreachable'; }
  const now=Date.now();
  ok=answer==='ok';
  if(ok) { seen.answered++; seen.longestMs=Math.max(seen.longestMs,now-last); last=now; }
  else if(answer!=='gateway') seen.other[answer]=(seen.other[answer]??0)+1;
  if(final) break;
  await new Promise(resolve=>setTimeout(resolve,250));
 }
 // A disruption still open at the end counts to the end.
 seen.longestMs=Math.max(seen.longestMs,Date.now()-last);
 seen.lastOk=ok;
 return [name,seen];
};
writeFileSync('/tmp/backup-serving.watching','');
console.log('watching');
const seen=Object.fromEntries(await Promise.all(Object.entries(asks).map(([name,ask])=>watch(name,ask))));
console.log(JSON.stringify(seen));
for(const [name,found] of Object.entries(seen)) {
 assert.deepEqual(found.gateway,[],`the gateway answered ${name} with its own error page`);
 // Every other answer is one a Member would see as a failure too: an error, a sign-in page, no answer in a minute.
 assert.deepEqual(found.other,{},`${name} was not always answered: ${JSON.stringify(found)}`);
 assert.ok(found.lastOk,`${name} is answered once the backup ended: ${JSON.stringify(found)}`);
 assert.ok(found.answered>0,`${name} was answered`);
}
process.exit(0);
