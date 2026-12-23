import { expect, test } from 'vitest';
import { placeOf, chatSections } from '@/app/shell-place';
import { switchedSection } from '@/lib/navigation';

// The Company switcher keeps the page a person is on while its address names nothing of the Company they leave; an address
// that names an Agent, a chat, a run or a board of that Company would be the missing page in the other.
const opens = (path: string) => { const place = placeOf(path.split('/')); return switchedSection({ section: place.section, chat: chatSections.has(place.section) }); };

test.each([
 ['routines/agent-1/runs/session-1', 'agents'], ['plan/b/board-1', 'work'], ['plan', 'work'], ['agents/agent-1/settings', 'agents'],
 ['chat/agent-1', 'chats'], ['team/agent-1', 'chats'], ['conversations/conversation-1', 'chats'], ['conversations', 'conversations'],
])('from %s the switcher opens %s, which names nothing of the Company left', (from, to) => { expect(opens(from)).toBe(to); });

test.each(['home', 'numbers', 'log', 'library', 'settings', 'work/kanban', 'approvals'])('from %s it opens the same page', page => { expect(opens(page)).toBe(page); });
