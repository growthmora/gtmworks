import { expect, test } from 'vitest';
import { withRelay } from '@/app/turn-cards';
import type { SubagentCard } from '@/lib/conversations';

// A sub-agent's card as the page draws it (#1488): the session's state, with what the live relay of the socket says of
// that sub-agent.
type View=Parameters<typeof withRelay>[1] extends ReadonlyMap<string,infer V>?V:never;
const card=(state:SubagentCard['state'],seconds?:number):SubagentCard=>({id:'sa-0-a',goal:'Draft ideas',state,...(seconds===undefined?{}:{seconds})});
const relay=(state:View['state']):ReadonlyMap<string,View>=>new Map([['sa-0-a',{id:'sa-0-a',goal:'Draft ideas',state,lines:[{tool:'web_search',preview:'reels'}],count:1}]]);

test('the relay says how a sub-agent the session still has working is now, and the session\'s own end is kept over a relay that lost it',()=>{
 expect(withRelay(card('working'),relay('working')).state).toBe('working');
 expect(withRelay(card('working'),relay('done')).state).toBe('done');
 expect(withRelay(card('done',20),relay('working'))).toMatchObject({state:'done',seconds:20,lines:[{tool:'web_search',preview:'reels'}]});
 expect(withRelay(card('failed',3),relay('done')).state).toBe('failed');
 expect(withRelay(card('working'),new Map())).toEqual(card('working'));
});

test('in a batch the session says only ended of, each sub-agent shows how the relay saw it end, never a failed one as ended well',()=>{
 expect(withRelay(card('ended',12),relay('failed')).state).toBe('failed');
 expect(withRelay(card('ended',12),relay('stopped')).state).toBe('stopped');
 expect(withRelay(card('ended',12),relay('done'))).toMatchObject({state:'done',seconds:12});
 expect(withRelay(card('ended',12),relay('working')).state).toBe('ended');
});

test('an older page\'s card whose result was not read takes the relay\'s state, working included',()=>{
 const unread:SubagentCard={...card('ended'),unread:true};
 expect(withRelay(unread,relay('working')).state).toBe('working');
 expect(withRelay(unread,relay('failed')).state).toBe('failed');
 expect(withRelay(unread,new Map()).state).toBe('ended');
});
