import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { kanbanWake } from './fake-hermes.mjs';

// #3028 (played-user round 2026-12-12): Karim's question failed on the provider's weekly usage limit, then the Engine's own
// Kanban wake failed too, and the Conversation read "Lead was stopped before replying" though nobody stopped anything,
// with no word of the limit. The session's read draws the person's Turn a rate limit ended with its limit line and reset
// under the message, and a failed-turn boundary that names no error in a Turn the Engine started itself as a Turn that did
// not finish, never as a stop.
// The session reader imports its neighbours without `.ts`, as Next resolves them, and `server-only` is Next's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {pageMessages}=await import('../lib/conversation-messages.ts');

const read=session=>pageMessages(session,[],[],'Lead',{profile:'co-test',socket:true},true);
const notProcessed='Your request was not processed. Send it again if you still want me to carry it out.';
const resets=1765584000; // a reset the provider named, epoch seconds
// The rows of Lead's state.db in the played-user case, as the pinned Engine wrote them.
const question={id:2564,role:'user',content:'Is the file updated with the new line yet?',display_kind:'internal_notification',timestamp:1765517400};
const limited={id:2569,role:'assistant',content:notProcessed,display_kind:'failed_turn',timestamp:1765518600,
 display_metadata:{error:'HTTP 429: OpenCode Go usage limit reached (weekly …)',error_surface:{layer:'provider',code:'rate_limit',retryable:true,provider:'opencode-go',model:'glm-5',resets_at:resets}}};
const wake={id:2589,role:'user',content:kanbanWake({id:'t_45be8db8',title:'Facebook post: the Excel course certificate',assignee:'ads'},'gave_up'),display_kind:'internal_notification',timestamp:1765532460};
const wakeFailed={id:2590,role:'assistant',content:notProcessed,display_kind:'failed_turn',timestamp:1765532640};
const drawn=shown=>shown.map(message=>({author:message.author,kind:message.kind??null,...(message.stopped?{stopped:true}:{}),...(message.cut?{cut:true}:{}),...(message.resets?{resets:message.resets}:{})}));

test('a usage limit is drawn under the person\'s question with its reset, and the wake that failed after it is no stop', () => {
 const shown=read([question,limited,wake,wakeFailed]);
 assert.deepEqual(drawn(shown),[
  {author:'person',kind:null},
  {author:'engine',kind:'limit',resets:new Date(resets*1000).toISOString()},
  {author:'engine',kind:'notice'},
  {author:'agent',kind:null,cut:true},
 ]);
 // The limit is the question's own Turn's; the wake's end is the wake's.
 assert.equal(shown[1].turn,shown[0].turn);
 assert.equal(shown[3].turn,shown[2].turn);
 assert.ok(!shown.some(message=>message.stopped),'nobody pressed Stop');
});

test('a limit with no reset named is still drawn, and a failure of another kind is not a limit', () => {
 const noReset={...limited,display_metadata:{error:'429',error_surface:{code:'upstream_rate_limit'}}};
 assert.deepEqual(drawn(read([question,noReset])),[{author:'person',kind:null},{author:'engine',kind:'limit'}]);
 const credit={...limited,display_metadata:{error:'402 credit',error_surface:{code:'billing'}}};
 assert.deepEqual(drawn(read([question,credit])),[{author:'person',kind:null}]);
});

// #3194: the same bare boundary closes a person's Turn the Engine could not finish (a restart under a rate limit's
// backoff), so it reads as a Turn that did not finish there too; only the boundary marked by the person's Stop is theirs.
test('the person\'s own Turn closed with the bare boundary did not finish, and one marked by their Stop is their stop (#3194)', () => {
 assert.deepEqual(drawn(read([question,{...wakeFailed,id:2570}])),[{author:'person',kind:null},{author:'agent',kind:null,cut:true}]);
 assert.deepEqual(drawn(read([question,{...wakeFailed,id:2570,display_metadata:{interrupted:true}}])),[{author:'person',kind:null},{author:'agent',kind:null,stopped:true}]);
});

// #3028 review: a Turn that made calls before the limit keeps them: its Steps are drawn as a Turn that did not finish,
// with the limit under them, each its own message.
test('a limit after the Turn made calls keeps its Steps beside the limit', () => {
 const call={id:2565,role:'assistant',content:'',tool_calls:[{id:'call_1',type:'function',function:{name:'web_search',arguments:'{"query":"certificate"}'}}],finish_reason:'tool_calls',timestamp:1765517460};
 const result={id:2566,role:'tool',tool_call_id:'call_1',tool_name:'web_search',content:'{"results":[]}',timestamp:1765517470};
 const shown=read([question,call,result,limited]);
 assert.deepEqual(drawn(shown),[{author:'person',kind:null},{author:'agent',kind:null,cut:true},{author:'engine',kind:'limit',resets:new Date(resets*1000).toISOString()}]);
 assert.equal(shown[1].steps.list.length,1);
 assert.equal(new Set(shown.map(message=>message.id)).size,shown.length,'each message has its own id');
});

test('a reset too far to be a date is a limit with no reset, and the read still draws', () => {
 const far={...limited,display_metadata:{error:'429',error_surface:{code:'rate_limit',resets_at:1e20}}};
 assert.deepEqual(drawn(read([question,far])),[{author:'person',kind:null},{author:'engine',kind:'limit'}]);
});
