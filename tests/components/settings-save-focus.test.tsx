import { afterEach, expect, test, vi } from 'vitest';
import { useState, type ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent, type Locator } from 'vitest/browser';
import { i18n } from '@/lib/i18n.mjs';
import { ToastHost } from '@/app/toast';
import { PlanBoardChoices, LeaveAccount } from '@/app/settings-account-parts';
import { AssistantsWithAccess } from '@/app/settings-assistants';
import { PasswordLinkButton } from '@/app/password-link-section';
import { RoutineRow } from '@/app/settings-routines';
import { AddonsSection } from '@/app/settings-addons';
import { BusinessLines } from '@/app/settings-business-lines';
import { LeaveCompany } from '@/app/settings-leave-company';
import { AgentSafety } from '@/app/agent-safety';
import { AgentWebhooks } from '@/app/agent-webhooks';
import { AgentLearning } from '@/app/agent-learning';
import { AgentQuickCommands } from '@/app/agent-quick-commands';
import { PartsReader } from '@/app/settings-part-read';
import { CompanyName } from '@/app/settings-company-name';
import { CompanyProfile } from '@/app/settings-company-profile';
import { DeleteAgent } from '@/app/settings-delete-agent';
import { YourProfile } from '@/app/settings-profile';
import { AgentAbout, AgentSaveBar } from '@/app/settings-agent-form';
import { ToolKeys } from '@/app/settings-tool-keys';
import { SpeechToText, DefaultEffort, FallbackModel, type AgentModels } from '@/app/settings-models';
import { CompanyArchive } from '@/app/settings-company-archive';
import { InviteLinkSection } from '@/app/invite-link-section';
import { CompanyProviders } from '@/app/settings-providers';
import { AgentsStatus } from '@/app/settings-providers-status';
import { agentsAnswering } from '@/lib/agents-answering.mjs';
import MemberNote from '@/app/member-note';
import SetPasswordForm from '@/app/set-password-form';
import type { Routine } from '@/lib/engine.mjs';
import { useVisitState } from '@/app/visit-state';
import { openRows } from './open-rows';
import { ChatOptions } from '@/app/conversation/chat-options';
import { ConversationLabelsDialog, ConversationLabelsProvider } from '@/app/conversation-labels';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/switch.css';
import '@/app/settings.css';
// SetPasswordForm loads the sign-in client on its first save (app/set-password-form.tsx). It is loaded here, before any
// press: on a busy runner that first load alone can outlast the second a send is waited for below.
import '@/lib/browser-supabase';

// #3518: in every Settings section, the control a person presses to save keeps the keyboard focus while its save runs,
// as the Members table's do since #3485: the disabled attribute would hand the focus to the page, and the next Tab would
// start again at the top. Each test focuses the control, presses it with the keyboard while the save is held open, sees
// it wait (aria-disabled) with the focus on it, presses it again for nothing, and sees where the focus is once it ends.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/settings', useParams: () => ({ slug: 'pq-learning' }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
const actions = vi.hoisted(() => ({ saveMemberNote: vi.fn(), updateUser: vi.fn(), revokeOutsideAssistant: vi.fn(), revokeCompanyOutsideAssistant: vi.fn(), installAddon: vi.fn(), editBusinessLine: vi.fn(), makeBusinessLine: vi.fn(), countBusinessLineCards: vi.fn(), removeBusinessLine: vi.fn() }));
vi.mock('@/app/outside-assistant-actions', () => ({ revokeOutsideAssistant: actions.revokeOutsideAssistant, revokeCompanyOutsideAssistant: actions.revokeCompanyOutsideAssistant }));
vi.mock('@/app/addons-actions', () => ({ installAddon: actions.installAddon, updateAddon: vi.fn(), removeAddon: vi.fn(), deleteAddonData: vi.fn() }));
vi.mock('@/app/business-lines-actions', () => ({ editBusinessLine: actions.editBusinessLine, makeBusinessLine: actions.makeBusinessLine, countBusinessLineCards: actions.countBusinessLineCards, removeBusinessLine: actions.removeBusinessLine }));
vi.mock('@/app/member-actions', () => ({ leaveCompany: vi.fn() }));
vi.mock('@/app/board-read', () => ({ rereadBoard: vi.fn() }));
vi.mock('@/app/member-note-actions', () => ({ saveMemberNote: actions.saveMemberNote }));
vi.mock('@/lib/browser-supabase', () => ({ browserSupabase: () => ({ auth: { getSession: async () => ({ data: { session: null } }), mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: null }) }, updateUser: actions.updateUser } }) }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); Object.values(actions).forEach(action => action.mockReset()); });

const company = '10000000-0000-0000-0000-000000000001';
const held = <T,>() => { let finish!: (answer: T) => void; const saving = new Promise<T>(resolve => { finish = resolve; }); return { saving, finish }; };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const en = (node: React.ReactNode) => <><ToastHost/><div className="gw"><div className="sov">{node}</div></div></>;
/** The fetch the page makes: `save` answers the one held open (a write), `read` every other request. */
function server(save: (url: string, init: RequestInit) => boolean, read: (url: string) => unknown = () => ({})) {
 const open = held<Response>();
 const saves = vi.fn();
 vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
  const url = String(input);
  if (save(url, init)) { saves(url); return open.saving; }
  return Promise.resolve(json(read(url)));
 }));
 return { saves, finish: open.finish };
}
/** Focuses the control, presses it with `key`, and checks that it waits with the focus on it and that a second press sends nothing. */
async function pressedWhileSaving(control: Locator, key: string, sent: () => number) {
 (control.element() as HTMLElement).focus();
 await userEvent.keyboard(key);
 await expect.element(control).toHaveAttribute('aria-disabled', 'true');
 expect(control.element().hasAttribute('disabled')).toBe(false);
 expect(document.activeElement).toBe(control.element());
 // The control waits from the press on; a send that comes after some steps of its own (the session) is waited for, so the
 // second press is made of one that is out.
 await expect.poll(sent).toBe(1);
 await userEvent.keyboard(key);
 expect(sent()).toBe(1);
}

test('Your account: a Plan board switch keeps the focus while its choice is saved and after', async () => {
 const board = { colourBlind: false, shortcuts: true, aiActs: false, aiAgent: null };
 const page = server((url, init) => init.method === 'PUT', url => url.endsWith('me/settings') ? board : url.endsWith('email') ? { sending: true, frequency: 'instantly', events: [] } : []);
 const screen = await render(en(<PlanBoardChoices slug="pq-learning" person="p-1"/>));
 const toggle = screen.getByRole('switch', { name: 'Colour-blind friendly mode' });
 await expect.element(toggle).toBeVisible();
 await pressedWhileSaving(toggle, ' ', () => page.saves.mock.calls.length);
 page.finish(json({ ...board, colourBlind: true }));
 await expect.element(toggle).not.toHaveAttribute('aria-disabled');
 await expect.element(toggle).toHaveAttribute('aria-checked', 'true');
 expect(document.activeElement).toBe(toggle.element());
});

test('Your account: Log out of all keeps the focus while it is sent, and after a failure', async () => {
 const page = server(url => url.includes('/api/account/sign-out'));
 const screen = await render(en(<LeaveAccount/>));
 const button = screen.getByRole('button', { name: 'Log out of all' });
 await pressedWhileSaving(button, '{Enter}', () => page.saves.mock.calls.length);
 page.finish(json({}, 500));
 await expect.element(screen.getByRole('alert')).toBeVisible();
 await expect.element(button).not.toHaveAttribute('aria-disabled');
 expect(document.activeElement).toBe(button.element());
});

// #3994: Log out on this device sits beside Log out of all devices, sends {all:false}, and keeps the focus while sent.
test('Your account: Log out on this device keeps the focus while it is sent, and after a failure', async () => {
 const page = server(url => url.includes('/api/account/sign-out'));
 const screen = await render(en(<LeaveAccount/>));
 const button = screen.getByRole('button', { name: 'Log out' });
 await expect.element(screen.getByText('Log out on this device')).toBeVisible();
 await expect.element(screen.getByText('Log out of all devices')).toBeVisible();
 await pressedWhileSaving(button, '{Enter}', () => page.saves.mock.calls.length);
 const sent = (globalThis.fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0];
 expect(sent[0]).toBe('/api/account/sign-out');
 expect(JSON.parse(String(sent[1].body))).toEqual({ all: false });
 page.finish(json({}, 500));
 await expect.element(screen.getByRole('alert')).toBeVisible();
 await expect.element(button).not.toHaveAttribute('aria-disabled');
 expect(document.activeElement).toBe(button.element());
});

test('Outside assistants: Revoke keeps the focus while it is sent, and after a refusal', async () => {
 const open = held<string>();
 actions.revokeOutsideAssistant.mockImplementation(() => open.saving);
 const screen = await render(en(<AssistantsWithAccess assistants={[{ id: 'cl-1', name: 'Claude', granted_at: '2026-12-01T10:00:00Z', last_used_at: null }]}/>));
 const revoke = screen.getByRole('button', { name: 'Revoke Claude' });
 await pressedWhileSaving(revoke, '{Enter}', () => actions.revokeOutsideAssistant.mock.calls.length);
 open.finish('settingsAssistantFailed');
 await expect.element(screen.getByRole('alert')).toBeVisible();
 await expect.element(revoke).not.toHaveAttribute('aria-disabled');
 expect(document.activeElement).toBe(revoke.element());
});

// #3995: a Viewer sees no outside-assistant set-up when they hold no grant, while a grant they hold stays revocable.
test('Outside assistants: a Viewer is shown no set-up line and still revokes a grant they hold', async () => {
 const screen = await render(en(<><div id="no-grant"><AssistantsWithAccess assistants={[]} canSetUp={false}/></div><div id="held-grant"><AssistantsWithAccess assistants={[{ id: 'cl-1', name: 'Claude', granted_at: '2026-12-01T10:00:00Z', last_used_at: null }]} canSetUp={false}/></div></>));
 const empty = document.querySelector('#no-grant')!;
 expect(empty.textContent).not.toContain('Assistants with access');
 expect(empty.textContent).not.toContain('/mcp');
 const holding = document.querySelector('#held-grant')!;
 expect(holding.textContent).toContain('Assistants with access');
 await expect.element(screen.getByRole('button', { name: 'Revoke Claude' })).toBeVisible();
});

test('Members: Password link keeps the focus while the link is made, and after a refusal', async () => {
 const open = held<{ link?: string, error?: string }>();
 const make = vi.fn(() => open.saving);
 const screen = await render(en(<PasswordLinkButton person="p-1" name="Nour" make={make} made={vi.fn()}/>));
 const button = screen.getByRole('button', { name: 'Make a password link for Nour' });
 await pressedWhileSaving(button, '{Enter}', () => make.mock.calls.length);
 open.finish({ error: 'passwordLinkFailed' });
 await expect.element(screen.getByRole('alert')).toBeVisible();
 expect(document.activeElement).toBe(button.element());
});

const routine: Routine = { id: 'aa000000a1', name: 'Weekly report', prompt: 'Write the weekly report.', schedule: { kind: 'cron', expr: '0 9 * * 1', minutes: null, display: '0 9 * * 1' }, timezone: null, on: true,
 state: 'scheduled', nextRunAt: null, lastRunAt: null, lastStatus: null, lastCause: null, toTeamChat: false, model: null, skills: [], options:{repeat:{times:null,completed:0},graceMinutes:null,catchUp:null,effort:null,toolsets:null,alsoTo:[],failuresTo:null,watchUrl:null,after:[],onEngineDisk:false} };
const routineRow = (onChanged = vi.fn()) => en(<ul><RoutineRow t={i18n().t} company={company} agent="ag-1" agentName="Meta Ads" routine={routine} canManage now={new Date().toISOString()} onChanged={onChanged}/></ul>);

test('Routines: the team chat switch keeps the focus while it is saved and after', async () => {
 const page = server(url => url.includes('/api/agent-routines'));
 const changed = vi.fn();
 const screen = await render(routineRow(changed));
 await openRows();
 const toggle = screen.getByRole('switch', { name: 'Send the result of “Weekly report” to the team chat' });
 await pressedWhileSaving(toggle, ' ', () => page.saves.mock.calls.length);
 page.finish(json({ logged: true }));
 await expect.poll(() => changed.mock.calls.length).toBe(1);
 await expect.element(toggle).not.toHaveAttribute('aria-disabled');
 expect(document.activeElement).toBe(toggle.element());
});

test('Routines: a schedule\'s Save keeps the focus while it is saved, then gives it to the row\'s Change', async () => {
 const page = server(url => url.includes('/api/agent-routines'));
 const screen = await render(routineRow());
 await openRows();
 const change = screen.getByRole('button', { name: 'Change when “Weekly report” runs' });
 await change.click();
 // The cursor goes to the form's first field, and back to "Change time" on Cancel as on Save (#5475).
 await expect.element(screen.getByRole('combobox', { name: 'When' })).toHaveFocus();
 await screen.getByRole('button', { name: 'Cancel', exact: true }).click();
 await expect.element(change).toHaveFocus();
 await change.click();
 await expect.element(screen.getByRole('combobox', { name: 'When' })).toHaveFocus();
 const save = screen.getByRole('button', { name: 'Save', exact: true });
 await pressedWhileSaving(save, '{Enter}', () => page.saves.mock.calls.length);
 page.finish(json({ logged: true }));
 await expect.element(save).not.toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: 'Change when “Weekly report” runs' })).toHaveFocus();
});

test('Routines: "Change time" low in the window brings its whole form into sight, its Save too', async () => {
 server(() => false);
 const screen = await render(<><div style={{ height: '100vh' }}/>{routineRow()}<div style={{ height: '100vh' }}/></>);
 window.scrollTo(0, window.innerHeight);
 await openRows();
 const change = screen.getByRole('button', { name: 'Change when “Weekly report” runs' });
 // The button near the lower edge: the form's first field is then in the window and its Save under it.
 window.scrollBy(0, change.element().getBoundingClientRect().bottom - (window.innerHeight - 140));
 await change.click();
 const when = screen.getByRole('combobox', { name: 'When' });
 await expect.element(when).toHaveFocus();
 await expect.poll(() => screen.getByRole('button', { name: 'Save', exact: true }).element().getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
 expect(when.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
});

test('Routines: Run now, which Running takes the place of, gives the focus to the row\'s opener', async () => {
 const page = server(url => url.includes('/api/agent-routines'));
 const screen = await render(routineRow());
 const run = screen.getByRole('button', { name: 'Run “Weekly report” now' });
 (run.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(run).not.toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: 'Weekly report', exact: true })).toHaveFocus();
 expect(page.saves).toHaveBeenCalledOnce();
 // An action left open would keep every later transition pending with it.
 page.finish(json({ error: 'routineFailed' }, 500));
 await expect.element(screen.getByRole('alert')).toBeVisible();
});

test('Add-ons: Install keeps the focus while it is sent, then gives it to the row\'s Remove', async () => {
 const open = held<unknown>();
 actions.installAddon.mockImplementation(() => open.saving);
 const screen = await render(en(<AddonsSection company={company} companyName="PQ Learning" initial={[]} available/>));
 const install = screen.getByRole('button', { name: 'Install' });
 await pressedWhileSaving(install, '{Enter}', () => actions.installAddon.mock.calls.length);
 open.finish({ rows: [{ addon: 'plan-board', on: true, removed: false, erasing: false, version: null, state: 'requested', changedAt: null }] });
 await expect.element(install).not.toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: 'Remove' })).toHaveFocus();
});

const line = { slug: 'pq-learning', name: 'PQ Learning', description: 'The online platform.', instance: '5f0c2b1e-0000-4000-8000-000000000001' };
const lines = () => {
 vi.stubGlobal('fetch', () => Promise.resolve(json({ data: { state: 'found', lines: [line] }, readAt: Date.now() })));
 return render(en(<><PartsReader person={`p-${Math.random()}`}/><BusinessLines company={company} owner asked={Date.now()}/></>));
};

test('Business lines: an edit\'s Save keeps the focus while it is saved, then gives it to the line\'s Edit', async () => {
 const open = held<unknown>();
 actions.editBusinessLine.mockImplementation(() => open.saving);
 const screen = await lines();
 await screen.getByRole('button', { name: 'Edit PQ Learning' }).click();
 await screen.getByRole('listitem').getByLabelText('Name').fill('PQ Courses');
 const save = screen.getByRole('listitem').getByRole('button', { name: 'Save' });
 await pressedWhileSaving(save, '{Enter}', () => actions.editBusinessLine.mock.calls.length);
 open.finish({ outcome: 'businessLineEdited' });
 await expect.element(save).not.toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: 'Edit PQ Learning' })).toHaveFocus();
});

test('Business lines: Add a line keeps the focus while it is saved and after', async () => {
 const open = held<unknown>();
 actions.makeBusinessLine.mockImplementation(() => open.saving);
 const screen = await lines();
 await screen.getByLabelText('Name').fill('PQ Kids');
 const add = screen.getByRole('button', { name: 'Add a line' });
 await pressedWhileSaving(add, '{Enter}', () => actions.makeBusinessLine.mock.calls.length);
 open.finish({ outcome: 'businessLineMade', slug: 'pq-kids' });
 await expect.element(screen.getByLabelText('Name')).toHaveValue('');
 await expect.element(add).not.toHaveAttribute('aria-disabled');
 expect(document.activeElement).toBe(add.element());
});

test('Company: the name\'s Save keeps the focus while it is saved, then gives it to the name', async () => {
 const page = server(url => url.includes('/api/company-name'));
 const screen = await render(en(<CompanyName company={company} name="PQ Learning"/>));
 const field = screen.getByRole('textbox');
 await field.fill('PQ Academy');
 const save = screen.getByRole('button', { name: 'Save' });
 await pressedWhileSaving(save, '{Enter}', () => page.saves.mock.calls.length);
 page.finish(json({ name: 'PQ Academy' }));
 await expect.element(field).toHaveFocus();
});

test('Company: the details\' Save keeps the focus while it is saved, then gives it to the short name', async () => {
 const page = server(url => url.includes('/api/company-profile'));
 const screen = await render(en(<CompanyProfile company={company} companyName="PQ Learning" details={{ shortName: '', website: '', description: '', logo: null, ai: false }} owner/>));
 await screen.getByRole('textbox', { name: 'Description' }).fill('Courses.');
 const save = screen.getByRole('button', { name: 'Save details' });
 await pressedWhileSaving(save, '{Enter}', () => page.saves.mock.calls.length);
 page.finish(json({ shortName: '', website: '', description: 'Courses.' }));
 await expect.element(screen.getByRole('textbox', { name: 'Short name' })).toHaveFocus();
});

test('Company: Remove logo keeps the focus while it is sent, then gives it to Upload', async () => {
 const page = server(url => url.includes('/api/company-logo'));
 const screen = await render(en(<CompanyProfile company={company} companyName="PQ Learning" details={{ shortName: '', website: '', description: '', logo: 'data:image/png;base64,', ai: false }} owner/>));
 await pressedWhileSaving(screen.getByRole('button', { name: 'Remove', exact: true }), '{Enter}', () => page.saves.mock.calls.length);
 page.finish(json({}));
 await expect.element(screen.getByRole('button', { name: 'Upload logo' })).toHaveFocus();
});

test('Agents: Delete for good keeps the focus while it is sent, and after a refusal', async () => {
 const page = server(url => url.includes('/api/hermes-agents'));
 const screen = await render(en(<ul><DeleteAgent company={company} slug="pq-learning" agent={{ id: 'ag-1', name: 'Writer', is_default: false }}/></ul>));
 await screen.getByRole('button', { name: 'Delete' }).first().click();
 await screen.getByLabelText('Type Writer to confirm').fill('Writer');
 const go = screen.getByRole('button', { name: 'Delete for good' });
 await pressedWhileSaving(go, '{Enter}', () => page.saves.mock.calls.length);
 page.finish(json({ error: 'hermesAgentFailed' }, 502));
 await expect.element(screen.getByRole('alert')).toBeVisible();
 await expect.element(go).not.toHaveAttribute('aria-disabled');
 expect(document.activeElement).toBe(go.element());
});

test('Your profile: Save profile keeps the focus while it is saved, then gives it to the name', async () => {
 const page = server(url => url.includes('/api/profile'));
 const screen = await render(en(<YourProfile profile={{ person: 'p-1', name: 'Nour', username: null, bio: null, photo: null }}/>));
 const name = screen.getByLabelText('Name', { exact: true });
 await name.fill('Nour Adel');
 const save = screen.getByRole('button', { name: 'Save profile' });
 await pressedWhileSaving(save, '{Enter}', () => page.saves.mock.calls.length);
 page.finish(json({ name: 'Nour Adel' }));
 await expect.element(name).toHaveFocus();
 await expect.element(save).toBeDisabled();
});

test('An Agent\'s settings: the bar\'s Save keeps the focus while it is saved, then gives it to the first field', async () => {
 const page = server(url => url.includes('/api/agent-page'));
 const agent = `ag-focus-${Math.random()}`;
 const screen = await render(en(<><AgentAbout agent={agent} name="Lead" description="Runs the Meta ads."/><AgentSaveBar company={company} agent={agent} name="Lead"/></>));
 const about = screen.getByRole('textbox', { name: 'What Lead does' });
 await about.fill('Writes the Friday recap.');
 const save = screen.getByRole('button', { name: 'Save', exact: true });
 await pressedWhileSaving(save, '{Enter}', () => page.saves.mock.calls.length);
 page.finish(json({ saved: { about: 'Writes the Friday recap.' } }));
 await expect.poll(() => document.getElementById('dp-savebar')?.hidden).toBe(true);
 await expect.element(about).toHaveFocus();
});

test('Tools\' keys: Save key keeps the focus while it is sent, then gives it to the row\'s Give a key', async () => {
 const fal = { name: 'FAL_KEY', description: 'FAL API key', url: null, tools: ['image_generate'], set: false, waiting: [], leftover: [] };
 const page = server((url, init) => init.method === 'POST', () => ({ data: { keys: [fal], unknown: [] }, readAt: Date.now() }));
 const screen = await render(en(<><PartsReader person={`p-${Math.random()}`}/><ToolKeys company={company} asked={Date.now()}/></>));
 await screen.getByRole('button', { name: 'Give a key · FAL' }).click();
 await screen.getByLabelText('Paste the key').fill('fal-1234567890');
 const save = screen.getByRole('button', { name: 'Save key' });
 await pressedWhileSaving(save, '{Enter}', () => page.saves.mock.calls.length);
 page.finish(json({ name: 'FAL_KEY', agents: [] }));
 await expect.element(save).not.toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: 'Give a key · FAL' })).toHaveFocus();
});

test('Providers, speech to text: a press that takes its control away leaves the focus on the row, never on the page', async () => {
 const page = server((url, init) => init.method === 'POST', () => ({}));
 const screen = await render(en(<SpeechToText readAt={Date.now()} company={company} owner data={{ provider: 'groq', keys: ['groq', 'elevenlabs'], missing: [] }}/>));
 document.querySelector<HTMLButtonElement>('.md-row__head')!.click();
 const row = (id: string) => document.querySelector<HTMLElement>(`#mdl-stt-row-${id} .link-btn`)!;
 // A new key: the form closes as it is sent.
 await expect.poll(() => row('deepgram')).not.toBeNull();
 row('deepgram').click();
 await screen.getByLabelText('Paste the key').fill('deepgram-1234567890');
 (screen.getByRole('button', { name: 'Save key' }).element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => document.activeElement).toBe(row('deepgram'));
 // Enter in the field sends the key once: the same press must not go on to the button that takes the focus, which would
 // open the form again.
 await expect.poll(() => row('deepgram').textContent).toBe('Replace key');
 row('deepgram').click();
 await screen.getByLabelText('Paste the key').fill('deepgram-0987654321');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => document.activeElement).toBe(row('deepgram'));
 expect(row('deepgram').getAttribute('aria-expanded')).toBe('false');
 // A held key put in use, then turned off or removed: each button leaves at its own press.
 for (const [button, id] of [['Use ElevenLabs with its saved key', 'elevenlabs'], ['Remove the ElevenLabs key', 'elevenlabs']] as const) {
  (screen.getByRole('button', { name: button }).element() as HTMLElement).focus();
  await userEvent.keyboard('{Enter}');
  await expect.element(screen.getByRole('button', { name: button })).not.toBeInTheDocument();
  await expect.poll(() => document.activeElement).toBe(row(id));
 }
 page.finish(json({ provider: null, keys: ['groq'], missing: [], failed: [] }));
 // The saves go one after the other, so the three behind the first leave now: waited for here, or one is counted as the next test's.
 await expect.poll(() => page.saves.mock.calls.length).toBe(4);
});

const providers = () => render(en(<CompanyProviders company={company} companyName="PQ Learning" owner
 keys={{ keys: [{ provider: 'anthropic', label: 'Anthropic', set: true }], waiting: null, leftover: null, unknown: null }}
 subscriptions={{ available: true, signIns: { 'openai-codex': { state: 'connected', flow: 'device_code' }, anthropic: { state: 'notConnected', flow: 'external' } }, accounts: [{ provider: 'openai-codex', account: '86c091', exhausted: false }], keysOut: [], noEngine: false }}/>));

test('Providers: a changed key, a saved name and a removed account keep the focus, then give it to what is drawn in their place', async () => {
 let page = server((url, init) => init.method === 'POST');
 const screen = await providers();
 const change = screen.getByRole('button', { name: 'Change the key of Anthropic' });
 await change.click();
 await screen.getByLabelText('Paste the key').fill('sk-1234567890');
 const save = screen.getByRole('button', { name: 'Save key' });
 await pressedWhileSaving(save, '{Enter}', () => page.saves.mock.calls.length);
 page.finish(json({}));
 await expect.element(save).not.toBeInTheDocument();
 await expect.element(change).toHaveFocus();

 page = server((url, init) => init.method === 'POST');
 const field = screen.getByRole('textbox', { name: 'Display name' }).first();
 await field.fill('Work');
 (field.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => page.saves.mock.calls.length).toBe(1);
 expect(document.activeElement).toBe(field.element());
 page.finish(json({ name: 'Work' }));
 await expect.element(field).not.toHaveAttribute('readonly');
 expect(document.activeElement).toBe(field.element());

 page = server((url, init) => init.method === 'POST');
 const remove = screen.getByRole('button', { name: 'Remove Anthropic' });
 (remove.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 const confirm = screen.getByRole('dialog', { name: 'Remove Anthropic?' }).getByRole('button', { name: 'Remove the account' });
 (confirm.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => page.saves.mock.calls.length).toBe(1);
 await expect.poll(() => document.activeElement).toBe(remove.element());
 page.finish(json({}));
 await expect.poll(() => document.activeElement?.id).toBe('pv-row-add');
});

test('Providers: an account added from the dialog has the focus once the dialog is gone, its state kept above the list', async () => {
 // As Settings draws it (#4465): the dialog's state is the page's, so it closes a draw after the new account is listed.
 let listed!: () => void;
 function Held() {
  const [set, setSet] = useState(false);
  const [adding, setAdding] = useVisitState<string | null | false>('pv-adding:993', false);
  listed = () => setSet(true);
  return <CompanyProviders company="10000000-0000-0000-0000-000000000993" companyName="PQ Learning" owner adding={adding} onAdding={setAdding}
   keys={{ keys: [{ provider: 'openrouter', label: 'OpenRouter', set }], waiting: null, leftover: null, unknown: null }}
   subscriptions={{ available: true, signIns: { 'openai-codex': { state: 'notConnected', flow: 'device_code' }, anthropic: { state: 'notConnected', flow: 'external' } }, accounts: [], keysOut: [], noEngine: false }}/>;
 }
 const page = server((url, init) => init.method === 'POST');
 const screen = await render(en(<Held/>));
 await screen.getByRole('button', { name: 'Add an account' }).click();
 await screen.getByRole('dialog').getByRole('button', { name: /OpenRouter/ }).click();
 await screen.getByLabelText('Paste the key').fill('sk-or-1234567890');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => page.saves.mock.calls.length).toBe(1);
 page.finish(json({}));
 await expect.element(screen.getByLabelText('Paste the key')).toHaveValue('');
 listed();
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
 await expect.poll(() => !!document.activeElement?.closest('#pv-d-key-openrouter')).toBe(true);
});

test('Providers: Check now gives the focus back once the card has its button again', async () => {
 const agents = [{ id: 'a1', name: 'Lead', model: 'anthropic/claude-opus-4-6', fallback: null }];
 const answering = (out: boolean | null) => agentsAnswering({ agents, accounts: [{ provider: 'anthropic', on: true, out }], known: ['anthropic'], limits: {}, options: [] });
 const card = (state: ReturnType<typeof answering> | null) => en(<AgentsStatus company={company} owner answering={state} unread={false} agents={[]} readAt={Date.now()} providerName={() => 'Claude'}
  keyed={() => false} checkedAt={Date.now()} check={() => {}} openAccount={() => {}} addAccount={null}/>);
 const screen = await render(card(answering(false)));
 const check = () => screen.getByRole('button', { name: 'Check now' });
 (check().element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await screen.rerender(card(null));
 await expect.element(check()).not.toBeInTheDocument();
 await screen.rerender(card(answering(false)));
 await expect.element(check()).toHaveFocus();
});

const agent = (id: string): AgentModels => ({ id, name: 'Lead', own: true, choosable: true, model: 'openrouter/a', effort: 'medium', settings: [],
 options: [{ provider: 'openrouter', providerName: 'OpenRouter', model: 'a' }, { provider: 'openrouter', providerName: 'OpenRouter', model: 'b' }] });
const openHead = () => document.querySelector<HTMLButtonElement>('.md-row__head')!.click();

test('Providers: a model and a thinking level keep the focus while applied, and answering the offer leaves it on the level', async () => {
 let page = server((url, init) => init.method === 'POST');
 const fallback = await render(en(<FallbackModel company={company} owner agents={[agent('a1')]} options={agent('a1').options??null} readAt={Date.now()}/>));
 openHead();
 const model = fallback.getByRole('radio', { name: /^b/ });
 await expect.element(model).toBeVisible();
 (model.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(model).toHaveAttribute('aria-disabled', 'true');
 await expect.element(model).toHaveFocus();
 // An arrow while it is applied chooses nothing and leaves the focus on the chosen row.
 await userEvent.keyboard('{ArrowUp}');
 expect(document.activeElement).toBe(model.element());
 page.finish(json({ agents: [] }));
 await fallback.unmount();

 page = server((url, init) => init.method === 'POST');
 const effort = await render(en(<DefaultEffort company={company} owner effort="medium" agents={[agent('a1')]} readAt={Date.now()}/>));
 openHead();
 const high = effort.getByRole('radio', { name: /^High/ });
 await expect.element(high).toBeVisible();
 (high.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(high).toHaveAttribute('aria-disabled', 'true');
 await expect.element(high).toHaveFocus();
 await userEvent.keyboard('{ArrowUp}');
 expect(document.activeElement).toBe(high.element());
 page.finish(json({ effort: 'high' }));
 const dismiss = () => document.querySelectorAll<HTMLButtonElement>('#md-effort-apply .panel-form__row button')[0];
 await expect.poll(dismiss).toBeTruthy();
 dismiss().focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(high).toHaveFocus();
});

test('Company: the archive choice keeps the focus while it is applied', async () => {
 const page = server((url, init) => init.method === 'POST', url => url.includes('kept=1') ? { kept: false } : { data: { state: 'found', agents: [{ agent: 'a1', name: 'Lead', value: 'off' }] }, readAt: Date.now() });
 const screen = await render(en(<CompanyArchive company="10000000-0000-0000-0000-000000000991" owner asked={1}/>));
 const select = screen.getByRole('combobox');
 await expect.poll(() => (select.element() as HTMLSelectElement).value).toBe('off');
 (select.element() as HTMLElement).focus();
 await select.selectOptions('0.5');
 await expect.element(select).toHaveAttribute('aria-disabled', 'true');
 await expect.element(select).toHaveFocus();
 page.finish(json({ value: '0.5', savedAt: Date.now(), agents: [] }));
});

test('Members: making an invite link keeps the focus on its button while it is made', async () => {
 let finish!: (answer: { link: string }) => void;
 const make = vi.fn(() => new Promise<{ link: string }>(resolve => { finish = resolve; }));
 const screen = await render(en(<InviteLinkSection company={company} agents={[]} make={make}/>));
 await screen.getByRole('button').first().click();
 await screen.getByRole('textbox').fill('Sara');
 const go = document.querySelector<HTMLButtonElement>('.inv-go')!;
 go.focus();
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => make.mock.calls.length).toBe(1);
 expect(go.getAttribute('aria-disabled')).toBe('true');
 expect(document.activeElement).toBe(go);
 await userEvent.keyboard('{Enter}');
 expect(make).toHaveBeenCalledTimes(1);
 finish({ link: 'http://127.0.0.1:3000/join#code=x' });
});

test('Your account: Save note keeps the focus while it is sent, then gives it to the note', async () => {
 const { saving, finish } = held<string>();
 actions.saveMemberNote.mockReturnValue(saving);
 const screen = await render(en(<MemberNote company={company} note=""/>));
 const note = screen.getByRole('textbox', { name: 'Your note for the agents' }), save = screen.getByRole('button', { name: 'Save note' });
 await note.fill('Answer briefly.');
 await pressedWhileSaving(save, '{Enter}', () => actions.saveMemberNote.mock.calls.length);
 finish('memberNoteSaved');
 await expect.element(save).toBeDisabled();
 await expect.element(note).toHaveFocus();
});

test('Your account: Save password keeps the focus while it is sent, and after a failure', async () => {
 const { saving, finish } = held<{ error: { code: string } }>();
 actions.updateUser.mockReturnValue(saving);
 const screen = await render(en(<SetPasswordForm/>));
 await screen.getByLabelText('New password').fill('a-long-password');
 await screen.getByLabelText('Confirm password').fill('a-long-password');
 const save = screen.getByRole('button', { name: 'Save password' });
 await pressedWhileSaving(save, '{Enter}', () => actions.updateUser.mock.calls.length);
 finish({ error: { code: 'unexpected_failure' } });
 await expect.element(screen.getByRole('alert')).toBeVisible();
 await expect.element(save).not.toHaveAttribute('aria-disabled');
 await expect.element(save).toHaveFocus();
 // A second send would come as late as the first: none has.
 expect(actions.updateUser).toHaveBeenCalledTimes(1);
});

/** Presses `name` with the keyboard, in the element given or the page. */
async function enter(control: Locator) {
 await expect.element(control).toBeVisible();
 (control.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
}

test('Removals: Cancel on the question gives the focus back to what asked it', async () => {
 server(() => false);
 const account = await render(en(<LeaveAccount/>));
 const remove = account.getByRole('button', { name: 'Delete account' });
 await enter(remove);
 await enter(account.getByRole('button', { name: 'Cancel' }));
 await expect.element(remove).toHaveFocus();
 await account.unmount();

 const agent = await render(en(<ul><DeleteAgent company={company} slug="pq-learning" agent={{ id: 'ag-1', name: 'Writer', is_default: false }}/></ul>));
 const trigger = agent.getByRole('button', { name: 'Delete' }).first();
 await enter(trigger);
 await enter(agent.getByRole('button', { name: 'Cancel' }));
 await expect.element(trigger).toHaveFocus();
 await agent.unmount();

 const addons = await render(en(<AddonsSection company={company} companyName="PQ Learning" initial={[{ addon: 'plan-board', on: false, removed: true, erasing: false, version: null, state: 'done', changedAt: null }]} available/>));
 const erase = addons.getByRole('button', { name: /^Delete/ }).first();
 await enter(erase);
 await enter(addons.getByRole('button', { name: 'Cancel' }));
 await expect.element(erase).toHaveFocus();
 await addons.unmount();

 const leave = await render(en(<LeaveCompany company={company} companyName="PQ Learning" lastAdministrator={false}/>));
 await enter(leave.getByRole('button', { name: /Leave PQ Learning/ }));
 await expect.element(leave.getByRole('button', { name: 'Cancel' })).toHaveFocus();
 await userEvent.keyboard('{Enter}');
 await expect.element(leave.getByRole('button', { name: /Leave PQ Learning/ })).toHaveFocus();
});

test('Business lines: a removal cancelled gives the focus back to Remove, and one confirmed leaves it on the list', async () => {
 actions.countBusinessLineCards.mockResolvedValue({ outcome: 'businessLineCards', open: 0, archived: 0 });
 const open = held<unknown>();
 actions.removeBusinessLine.mockImplementation(() => open.saving);
 const screen = await lines();
 const remove = screen.getByRole('button', { name: 'Remove PQ Learning' });
 await enter(remove);
 await enter(screen.getByRole('button', { name: 'Cancel' }));
 await expect.element(remove).toHaveFocus();
 await enter(remove);
 await enter(screen.getByRole('button', { name: 'Remove the line' }));
 open.finish({ outcome: 'businessLineRemoved' });
 await expect.poll(() => document.activeElement?.id).toBe('bl-lines');
});

test('An Agent\'s webhooks: deleting one keeps the keyboard\'s place, cancelled or confirmed', async () => {
 const hook = { name: 'new-lead', description: '', events: [], deliver: 'log', prompt: 'Add it', url: 'https://engine.test/webhooks/new-lead', enabled: true, secretSet: true };
 let items = [hook];
 const page = server((url, init) => init.method === 'POST', () => ({ enabled: true, items }));
 const screen = await render(en(<AgentWebhooks company={company} agent="ag-1" owner/>));
 const remove = screen.getByRole('button', { name: 'Delete', exact: true });
 await enter(remove);
 await enter(screen.getByRole('button', { name: 'Cancel' }));
 await expect.element(remove).toHaveFocus();
 await enter(remove);
 const go = screen.getByRole('button', { name: 'Delete webhook' });
 await pressedWhileSaving(go, '{Enter}', () => page.saves.mock.calls.length);
 items = [];
 page.finish(json({ ok: true }));
 await expect.element(go).not.toBeInTheDocument();
 await expect.poll(() => document.activeElement?.id).toBe('ag-webhooks');
});

test('An Agent\'s safety: cancelling the question about never asking gives the focus back to the mode it keeps', async () => {
 server(() => false, () => ({ agents: [{ id: 'ag-1', name: 'Lead', own: true, settings: [{ key: 'approvals.mode', value: 'manual' }] }], readAt: Date.now() }));
 const screen = await render(en(<AgentSafety company={company} agent="ag-1" name="Lead" owner/>));
 await expect.poll(() => document.querySelector('#sa-mode-manual')?.getAttribute('aria-checked')).toBe('true');
 document.querySelector<HTMLButtonElement>('#sa-mode-off')!.click();
 await enter(screen.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }));
 await expect.poll(() => document.activeElement?.id).toBe('sa-mode-manual');
});

test('Outside assistants: a revoked grant leaves the focus on the next one\'s Revoke, and the last on the section', async () => {
 actions.revokeOutsideAssistant.mockResolvedValue('');
 const grant = (name: string) => ({ id: name, name, granted_at: '2026-12-01T10:00:00Z', last_used_at: null });
 const screen = await render(en(<AssistantsWithAccess assistants={[grant('Claude'), grant('Cursor')]}/>));
 await enter(screen.getByRole('button', { name: 'Revoke Claude' }));
 await expect.element(screen.getByRole('button', { name: 'Revoke Cursor' })).toHaveFocus();
 await screen.unmount();
 const last = await render(en(<AssistantsWithAccess assistants={[grant('Claude')]}/>));
 await enter(last.getByRole('button', { name: 'Revoke Claude' }));
 await expect.poll(() => document.activeElement?.getAttribute('aria-labelledby')).toBe('sov-assistants');
});

test('Your profile: a photo\'s Remove leaves the focus on the button that uploads one', async () => {
 server(() => false);
 const screen = await render(en(<YourProfile profile={{ person: 'p-1', name: 'Nour', username: null, bio: null, photo: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' }}/>));
 await enter(screen.getByRole('button', { name: 'Remove photo' }));
 await expect.element(screen.getByRole('button', { name: 'Upload photo' })).toHaveFocus();
});

test('An Agent\'s webhooks: the form takes the focus as it opens and gives it back to Add, after Cancel, a make and Done', async () => {
 const made = { name: 'new-lead', description: '', events: [], deliver: 'log', prompt: 'Add it', url: 'https://engine.test/webhooks/new-lead', enabled: true, secretSet: true };
 let items: typeof made[] = [];
 const page = server((url, init) => init.method === 'POST', () => ({ enabled: true, items }));
 const screen = await render(en(<AgentWebhooks company={company} agent="ag-1" owner/>));
 const add = screen.getByRole('button', { name: 'Add a webhook' });
 const name = screen.getByRole('textbox', { name: 'Name' });
 await enter(add);
 await expect.element(name).toHaveFocus();
 await enter(screen.getByRole('button', { name: 'Cancel' }));
 await expect.element(add).toHaveFocus();
 await enter(add);
 await name.fill('new-lead');
 await screen.getByRole('textbox', { name: 'What to do with the event' }).fill('Add it');
 await enter(screen.getByRole('button', { name: 'Make the webhook' }));
 items = [made];
 page.finish(json({ item: made, secret: 'made-up' }));
 await expect.poll(() => document.activeElement?.id).toBe('ag-wh-made');
 await enter(screen.getByRole('button', { name: 'Done' }));
 await expect.element(add).toHaveFocus();
});

test('An Agent\'s quick commands: a removed one leaves the focus on the next one\'s Remove, and the last on the name', async () => {
 let commands = [{ name: 'recap', target: '/plan recap' }, { name: 'weekly', target: '/plan week' }];
 vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init: RequestInit = {}) => {
  if (init.method === 'POST') commands = commands.filter(one => one.name !== JSON.parse(String(init.body)).name);
  return json({ commands });
 }));
 const screen = await render(en(<AgentQuickCommands company={company} agent="ag-1" owner/>));
 await enter(screen.getByRole('button', { name: 'Remove /recap' }));
 await expect.element(screen.getByRole('button', { name: 'Remove /weekly' })).toHaveFocus();
 await enter(screen.getByRole('button', { name: 'Remove /weekly' }));
 await expect.poll(() => document.activeElement?.id).toBe('quick-name');
});

test('An Agent\'s curator: Pause, Resume and Run now keep the focus while the act runs and once its button says the next one', async () => {
 let curator = { enabled: true, paused: false, intervalHours: 24, lastRunAt: null, staleAfterDays: 30, archiveAfterDays: 90 };
 let page = server((url, init) => init.method === 'POST', () => ({ state: 'found', own: true, journey: [], curator }));
 const screen = await render(en(<AgentLearning company={company} agent="ag-1" name="Lead" chatHref="/c/pq-learning/chat/ag-1" lastChatHref={null} writer={false} manager>{null}</AgentLearning>));
 for (const [press, next, paused] of [['Pause', 'Resume', true], ['Resume', 'Pause', false], ['Run now', 'Run now', false]] as const) {
  const button = screen.getByRole('button', { name: press });
  await expect.element(button).toBeVisible();
  const element = button.element();
  await pressedWhileSaving(button, '{Enter}', () => page.saves.mock.calls.length);
  curator = { ...curator, paused };
  page.finish(json({ ok: true }));
  await expect.element(screen.getByRole('button', { name: next })).toHaveFocus();
  await expect.poll(() => element.getAttribute('aria-disabled')).toBeNull();
  expect(document.activeElement).toBe(element);
  page = server((url, init) => init.method === 'POST', () => ({ state: 'found', own: true, journey: [], curator }));
 }
});

test('An Agent\'s webhooks: Turn off and Turn on keep the focus on the button that says the next one', async () => {
 let items = [{ name: 'new-lead', description: '', events: [], deliver: 'log', prompt: 'Add it', url: 'https://engine.test/webhooks/new-lead', enabled: true, secretSet: true }];
 let page = server((url, init) => init.method === 'POST', () => ({ enabled: true, items }));
 const screen = await render(en(<AgentWebhooks company={company} agent="ag-1" owner/>));
 for (const [press, next] of [['Turn off', 'Turn on'], ['Turn on', 'Turn off']] as const) {
  const button = screen.getByRole('button', { name: press });
  await expect.element(button).toBeVisible();
  await pressedWhileSaving(button, '{Enter}', () => page.saves.mock.calls.length);
  items = [{ ...items[0], enabled: !items[0].enabled }];
  page.finish(json({ ok: true }));
  await expect.element(screen.getByRole('button', { name: next })).toHaveFocus();
  page = server((url, init) => init.method === 'POST', () => ({ enabled: true, items }));
 }
});

test('An Agent\'s quick commands: adding one by Enter leaves the keyboard in the field it was typed in', async () => {
 const page = server((url, init) => init.method === 'POST', () => ({ commands: [] }));
 const screen = await render(en(<AgentQuickCommands company={company} agent="ag-1" owner/>));
 const name = screen.getByRole('textbox').first(), target = screen.getByRole('textbox').nth(1);
 await name.fill('weekly');
 await target.fill('/plan week');
 (target.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByRole('button', { name: 'Add' })).toHaveAttribute('aria-disabled', 'true');
 await expect.element(target).toHaveFocus();
 await userEvent.keyboard('{Enter}');
 page.finish(json({ commands: [{ name: 'weekly', target: '/plan week' }] }));
 await expect.element(screen.getByRole('button', { name: 'Remove /weekly' })).toBeVisible();
 await expect.element(target).toHaveFocus();
 expect(page.saves).toHaveBeenCalledTimes(1);
});

test('A chat\'s options: the model and the thinking level keep the focus while applied', async () => {
 const options = { model: 'm-1', provider: 'p-1', reasoningEffort: 'medium', fast: false, showReasoning: false };
 const found = { state: 'found', options, usage: {}, models: [{ provider: 'p-1', providerName: 'P', model: 'm-1' }, { provider: 'p-1', providerName: 'P', model: 'm-2' }] };
 let page = server((url, init) => init.method === 'POST', () => found);
 const screen = await render(en(<ChatOptions company={company} conversation="c-keyboard" writer refresh="1"/>));
 await screen.getByRole('button', { name: 'This chat’s options' }).click();
 for (const [at, value] of [[0, 'p-1/m-2'], [1, 'high']] as const) {
  const select = screen.getByRole('combobox').nth(at);
  await expect.element(select).toBeVisible();
  const element = select.element() as HTMLSelectElement;
  await expect.poll(() => element.options.length).toBeGreaterThan(1);
  element.focus();
  await select.selectOptions(element.options[[...element.options].findIndex(one => one.value !== element.value)].value);
  await expect.element(select).toHaveAttribute('aria-disabled', 'true');
  expect(element.hasAttribute('disabled')).toBe(false);
  await expect.element(select).toHaveFocus();
  page.finish(json({ state: 'saved', options: { ...options, reasoningEffort: at ? value : 'medium' } }));
  await expect.poll(() => element.getAttribute('aria-disabled')).toBeNull();
  await expect.element(select).toHaveFocus();
  page = server((url, init) => init.method === 'POST', () => found);
 }
});

test('A chat\'s labels: making, marking, renaming and deleting leave the keyboard in the window', async () => {
 let labels = [{ id: 'l1', name: 'Client', color: 'jade' }];
 let marks: Record<string, string[]> = {};
 vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init: RequestInit = {}) => {
  if (init.method === 'POST') {
   const body = JSON.parse(String(init.body)) as { act: string; id?: string; name?: string };
   if (body.act === 'make') labels = [...labels, { id: `l${labels.length + 1}`, name: body.name!, color: 'jade' }];
   if (body.act === 'mark') marks = { one: [body.id!] };
   if (body.act === 'delete') labels = labels.filter(label => label.id !== body.id);
   // Answered a moment later, so the control is drawn waiting before its act is done.
   await new Promise(resolve => setTimeout(resolve, 30));
  }
  return json({ labels, marks });
 }));
 const screen = await render(en(<ConversationLabelsProvider company={company} person="p-1"><ConversationLabelsDialog chat={{ id: 'one', title: 'First plan' }} close={() => {}}/></ConversationLabelsProvider>));
 const mark = screen.getByRole('checkbox', { name: 'Client' });
 await expect.element(mark).toBeVisible();
 (mark.element() as HTMLElement).focus();
 await userEvent.keyboard(' ');
 await expect.element(mark).toBeChecked();
 await expect.element(mark).not.toHaveAttribute('aria-disabled');
 await expect.element(mark).toHaveFocus();

 const name = screen.getByRole('textbox', { name: 'New label' });
 await name.fill('Later');
 (name.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByRole('checkbox', { name: 'Later' })).toBeVisible();
 await expect.element(name).toHaveValue('');
 await expect.element(name).toHaveFocus();
 await name.fill('Soon');
 await enter(screen.getByRole('button', { name: 'Make label' }));
 await expect.element(name).toHaveFocus();

 const pen = screen.getByRole('button', { name: 'Rename Client' });
 await enter(pen);
 await userEvent.keyboard('{Enter}');
 await expect.element(pen).toHaveFocus();

 const bin = screen.getByRole('button', { name: 'Delete Client' });
 await enter(bin);
 await expect.element(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
 await userEvent.keyboard('{Enter}');
 await expect.element(bin).toHaveFocus();
 await enter(bin);
 await enter(screen.getByRole('button', { name: 'Delete label' }));
 await expect.element(screen.getByRole('checkbox', { name: 'Later' })).toHaveFocus();
});

test('Your account: a password already in use is said so, not "try again"', async () => {
 actions.updateUser.mockResolvedValue({ error: { code: 'same_password' } });
 const screen = await render(en(<SetPasswordForm/>));
 await screen.getByLabelText('New password').fill('a-long-password');
 await screen.getByLabelText('Confirm password').fill('a-long-password');
 await enter(screen.getByRole('button', { name: 'Save password' }));
 await expect.element(screen.getByRole('alert')).toHaveTextContent('That is already your password. Choose another one.');
});

