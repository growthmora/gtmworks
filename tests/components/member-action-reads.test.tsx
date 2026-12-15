import { beforeEach, expect, test, vi } from 'vitest';

// #3465, #3481 review: a Member action whose read of the caller's Role, or of the Member, fails answers "try again", never
// "your Role no longer allows this" or "is no longer in the team"; a Role read and found short is the one refusal told so.
// The three server actions run as they are, over a stand-in for the person's own Supabase client.

type Read = { data: unknown, error: { code: string, message: string } | null };
let reads: Read[] = [];
let rpc: ReturnType<typeof vi.fn<(...args: unknown[]) => Promise<Read>>>;
const query = () => {
 const chain: Record<string, unknown> = {};
 for (const step of ['select', 'eq', 'is', 'update']) chain[step] = () => chain;
 chain.maybeSingle = async () => reads.shift() ?? { data: null, error: null };
 chain.single = chain.maybeSingle;
 return chain;
};
const db = { auth: { getUser: async () => ({ data: { user: { id: '20000000-0000-0000-0000-000000000001' } } }) }, from: () => query(), rpc: (...args: unknown[]) => rpc(...args) };

vi.mock('@/lib/supabase', () => ({ supabase: async () => db }));
vi.mock('@/lib/diagnostics.mjs', () => ({ withActionLog: (_name: string, action: unknown) => action, logActionFailure: vi.fn() }));
vi.mock('@/lib/owner-marks.mjs', () => ({ forgetOwnerMarks: vi.fn(async () => ({})) }));
vi.mock('@/lib/company-link.mjs', () => ({ generateLinkSecret: () => 'a'.repeat(64), linkSecretHash: () => 'b'.repeat(64), passwordLink: (origin: string) => `${origin}/password#code=x` }));
vi.mock('@/lib/app-origin.mjs', () => ({ appUrl: () => new URL('http://gtm.test/') }));

const { changeMember } = await import('@/app/member-actions');
const { makePasswordLink } = await import('@/app/password-link-actions');
const { setAgentVisible } = await import('@/app/agent-visibility-actions');

const company = '10000000-0000-0000-0000-000000000001', person = '20000000-0000-0000-0000-000000000002', agent = '30000000-0000-0000-0000-000000000003';
const failed = { data: null, error: { code: '08006', message: 'connection lost' } };
const manager = { data: { role: 'manager' }, error: null }, viewer = { data: { role: 'viewer' }, error: null };

beforeEach(() => { reads = []; rpc = vi.fn(async () => ({ data: null, error: null })); });

test('a Role that could not be read is "try again" in each action, and nothing is written', async () => {
 reads = [failed];
 expect(await changeMember(company, person, { op: 'update', role: 'viewer', from: 'contributor' })).toBe('memberChangeFailed');
 reads = [failed];
 expect(await makePasswordLink(company, person)).toEqual({ error: 'passwordLinkFailed' });
 reads = [failed];
 expect(await setAgentVisible(company, person, agent, true)).toBe('agentVisibilityFailed');
 expect(rpc).not.toHaveBeenCalled();
});

test('a Role read and found short is the one answer that says the Role no longer allows it', async () => {
 reads = [viewer];
 expect(await changeMember(company, person, { op: 'remove' })).toBe('memberNotAllowedNow');
 reads = [viewer];
 expect(await makePasswordLink(company, person)).toEqual({ error: 'memberNotAllowedNow' });
 reads = [viewer];
 expect(await setAgentVisible(company, person, agent, true)).toBe('memberNotAllowedNow');
 expect(rpc).not.toHaveBeenCalled();
});

test('a Member that could not be read is "try again", and one read and not found is gone', async () => {
 reads = [manager, failed];
 expect(await changeMember(company, person, { op: 'update', role: 'viewer', from: 'contributor' })).toBe('memberChangeFailed');
 reads = [manager, { data: null, error: null }];
 expect(await changeMember(company, person, { op: 'update', role: 'viewer', from: 'contributor' })).toBe('memberGone');
 expect(rpc).not.toHaveBeenCalled();
});
