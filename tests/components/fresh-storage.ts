import { beforeEach } from 'vitest';
import { forgetVisitState } from '@/app/visit-state';

// Vitest runs the component test files one after another in one browser tab, so they share its session and local
// storage. A page keeps what it read there (a Conversation's last read, under its Company and id), and two files that
// name their Conversations alike then open on each other's reads (#1001). Each test starts with both empty, and with
// nothing kept open from the test before (app/visit-state.ts). What a
// module keeps in memory still lasts for its file, whose tests keep their ids apart.
beforeEach(() => { sessionStorage.clear(); localStorage.clear(); forgetVisitState(); });
