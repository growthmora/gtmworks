import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { useMembersLive, type LiveJoin, type LiveLink, type LiveMember } from '@/app/members-live';

// #3993: while the Members page is open, its poll draws the table again when a Member or pending link changes, and tells
// the Administrator who made a link that its Person joined, once.
const mocks=vi.hoisted(()=>({refresh:vi.fn(),toast:vi.fn(),read:vi.fn()}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: mocks.refresh, replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/' }));
vi.mock('@/app/toast', () => ({ toast: mocks.toast }));
const visibility=(state:'visible'|'hidden')=>Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>state});
afterEach(() => { visibility('visible'); vi.useRealTimers(); mocks.refresh.mockReset(); mocks.toast.mockReset(); mocks.read.mockReset(); vi.unstubAllGlobals(); });
// Asked as a read, never a server action, which would count as a person at work (lib/person-use.mjs).
beforeEach(() => { vi.stubGlobal('fetch', async (url:string,init?:RequestInit) => { expect([url,init?.method??'GET']).toEqual(['/api/members-live?company=co-1','GET']); const said=await mocks.read(); return {ok:true,json:async()=>said}; }); });

function Live({members,links,joined}:{members?:LiveMember[],links:LiveLink[],joined:LiveJoin[]}) {
 useMembersLive({company:'co-1',members,links,joined});
 return null;
}

test('a Person who joins while the Members page is open draws the table again and tells the link\'s maker once', async () => {
 vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
 const members:LiveMember[]=[{person_id:'p-1',role:'viewer',people:{name:'Nour'}}];
 const links:LiveLink[]=[{id:'l-1'}];
 mocks.read.mockResolvedValue({
  members:[...members,{person_id:'p-2',role:'viewer',people:{name:'New Person'}}],
  links:[],
  joins:[{link:'l-1',label:'New Person',role:'viewer',person_name:'New Person',used_at:'2026-12-21T10:00:00+00:00'}],
 });
 await render(<Live members={members} links={links} joined={[]}/>);
 expect(mocks.read).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(5000);
 expect(mocks.read).toHaveBeenCalledTimes(1);
 expect(mocks.toast).toHaveBeenCalledWith('New Person joined as Viewer.', { icon: 'team' });
 expect(mocks.refresh).toHaveBeenCalledTimes(1);
 await vi.advanceTimersByTimeAsync(5000);
 expect(mocks.read).toHaveBeenCalledTimes(2);
 expect(mocks.toast).toHaveBeenCalledTimes(1);
 expect(mocks.refresh).toHaveBeenCalledTimes(1);
});

test('a pending link that disappears draws the Members page again without telling anyone a Person joined', async () => {
 vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
 const members:LiveMember[]=[{person_id:'p-1',role:'viewer',people:{name:'Nour'}}];
 mocks.read.mockResolvedValue({members,links:[],joins:[]});
 await render(<Live members={members} links={[{id:'l-1'}]} joined={[]}/>);
 await vi.advanceTimersByTimeAsync(5000);
 expect(mocks.refresh).toHaveBeenCalledTimes(1);
 expect(mocks.toast).not.toHaveBeenCalled();
});

test('a Member removed in another tab has the open page drawn again within 5 seconds of its tab being visible, and a hidden tab asks nothing', async () => {
 vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
 const members:LiveMember[]=[{person_id:'p-1',role:'owner',people:{name:'Nour'}},{person_id:'p-2',role:'viewer',people:{name:'Gone Person'}}];
 mocks.read.mockResolvedValue({members:[members[0]],links:[],joins:[]});
 visibility('hidden');
 await render(<Live members={members} links={[]} joined={[]}/>);
 await vi.advanceTimersByTimeAsync(15000);
 expect(mocks.read).not.toHaveBeenCalled();
 expect(mocks.refresh).not.toHaveBeenCalled();
 visibility('visible');
 await vi.advanceTimersByTimeAsync(5000);
 expect(mocks.read).toHaveBeenCalledTimes(1);
 expect(mocks.refresh).toHaveBeenCalledTimes(1);
});
