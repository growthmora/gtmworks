import { expect, test } from 'vitest';

// Every component test starts with the browser's storage empty (#1001, tests/components/fresh-storage.ts): the test
// files share one tab, and a page keeps what it read in it (a Conversation's last read under its Company and id), so
// what one test left must never be what the next test's page opens on.
test('a test leaves something in the tab\'s session and local storage', () => {
 sessionStorage.setItem('gw-conversation:co-1:cv-2-1', JSON.stringify({ messages: [], nextOffset: 0, hasMore: false }));
 localStorage.setItem('gw-left-behind', 'yes');
 expect([sessionStorage.length, localStorage.length]).toEqual([1, 1]);
});

test('the next test finds both empty', () => {
 expect([sessionStorage.length, localStorage.length]).toEqual([0, 0]);
});
