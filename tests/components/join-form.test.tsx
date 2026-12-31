import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import JoinForm from '@/app/join/form';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

vi.mock('next/navigation',()=>({useRouter:()=>({push:()=>{}}),usePathname:()=>'/join'}));

// #950, #952: the link's page offers making an account and, for a Person who has one, signing in. A failed signed-in join
// comes back in sign-in mode, so its error sits under the sign-in form and never under the new-account one.
const secret='a'.repeat(64);
const open=(fields:Record<string,unknown>={})=>vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ company: 'PQ Learning', role: 'viewer', member: false, ...fields }) })));
afterEach(() => { window.location.hash=''; vi.unstubAllGlobals(); });
const show = (props: { invalid?: 'couldNotSignIn', signIn?: boolean } = {}) =>
 render(<><JoinForm {...props}/></>);

test('a failed signed-in join comes back on the sign-in form, with its error and no new-account form', async () => {
 open();
 window.location.hash=`#code=${secret}`;
 const screen=await show({invalid:'couldNotSignIn',signIn:true});
 await expect.element(screen.getByText('You’re joining PQ Learning as Viewer.')).toBeVisible();
 await expect.element(screen.getByText('Could not sign in.')).toBeVisible();
 await expect.element(screen.getByRole('button',{name:'Sign in and join'})).toBeVisible();
 await expect.element(screen.getByLabelText('Your name')).not.toBeInTheDocument();
});

test('the page opens on making an account, and choosing the account you have swaps to sign-in and back', async () => {
 open();
 window.location.hash=`#code=${secret}`;
 const screen=await show();
 await expect.element(screen.getByText('You’re joining PQ Learning as Viewer.')).toBeVisible();
 await expect.element(screen.getByLabelText('Your name')).toBeVisible();
 await expect.element(screen.getByRole('button',{name:'Sign in and join'})).not.toBeInTheDocument();
 await screen.getByRole('button',{name:'I already have an account'}).click();
 await expect.element(screen.getByRole('button',{name:'Sign in and join'})).toBeVisible();
 await expect.element(screen.getByLabelText('Your name')).not.toBeInTheDocument();
 // Each way across takes the keyboard to the first field of the form it draws: its button left with the other one.
 await expect.element(screen.getByLabelText('Email')).toHaveFocus();
 await userEvent.click(screen.getByRole('button',{name:'Make a new account'}));
 await expect.element(screen.getByLabelText('Your name')).toBeVisible();
 await expect.element(screen.getByLabelText('Your name')).toHaveFocus();
});

test('neither form takes over the other\u2019s fields: a typed password never shows as the name, nor the name as a password', async () => {
 open({label:'Nour Salah'});
 window.location.hash=`#code=${secret}`;
 const screen=await show();
 await expect.element(screen.getByLabelText('Your name')).toHaveValue('Nour Salah');
 await screen.getByRole('button',{name:'I already have an account'}).click();
 await expect.element(screen.getByLabelText('Password')).toHaveValue('');
 await screen.getByLabelText('Password').fill('made-up-secret-1');
 await screen.getByRole('button',{name:'Make a new account'}).click();
 await expect.element(screen.getByLabelText('Your name')).toHaveValue('Nour Salah');
});

// #3993: the join page names who invited the Person and what the link gives, fills the name typed in the invite, and the
// Person can edit it. Both the new-account and sign-in forms show it, after the link is known open.
test('the join page names the inviter, the Role and the Agents, and fills the name from the invite, editable', async () => {
 open({ inviter: 'Omar', agents: ['Meta Ads', 'SEO'], label: 'Nour Salah' });
 window.location.hash=`#code=${secret}`;
 const screen=await show();
 await expect.element(screen.getByText('Omar invited you.')).toBeVisible();
 await expect.element(screen.getByText('You’re joining PQ Learning as Viewer.')).toBeVisible();
 await expect.element(screen.getByText('Agents you’ll see: Meta Ads, SEO.')).toBeVisible();
 const name=screen.getByLabelText('Your name');
 await expect.element(name).toHaveValue('Nour Salah');
 await name.fill('Nour Adel');
 await expect.element(name).toHaveValue('Nour Adel');
 await screen.getByRole('button',{name:'I already have an account'}).click();
 await expect.element(screen.getByText('Omar invited you.')).toBeVisible();
 await expect.element(screen.getByText('Agents you’ll see: Meta Ads, SEO.')).toBeVisible();
 await expect.element(screen.getByRole('button',{name:'Sign in and join'})).toBeVisible();
});

// #3466: a name the Person typed before a refusal still stands over the name the invite was labelled with.
test('the typed name after a refusal stands over the invite’s label', async () => {
 open({ inviter: 'Omar', agents: ['SEO'], label: 'Nour Salah' });
 window.location.hash=`#code=${secret}&name=Nour%20Adel`;
 const screen=await show();
 await expect.element(screen.getByLabelText('Your name')).toHaveValue('Nour Adel');
});

// #3993: a used, cancelled, ended or unknown link names no inviter, Role or Agents.
test('a refused link names no inviter, Role or Agents', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 410, json: async () => ({}) })));
 window.location.hash=`#code=${secret}`;
 const screen=await show();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('This link no longer works. If you joined with it, sign in. If not, ask your Administrator for a new one.');
 // The page is no dead end for someone who already has an account (#4086).
 await expect.element(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/sign-in');
 await expect.element(screen.getByText(/invited you/)).not.toBeInTheDocument();
 await expect.element(screen.getByText(/Agents you’ll see/)).not.toBeInTheDocument();
});

// A dropped connection says nothing of the link: its holder was told that it could not be used any more, and asked their
// Administrator for another while it was still open.
for(const [why,answer] of [['the connection dropped',()=>Promise.reject(new TypeError('Failed to fetch'))],['the server could not answer',async()=>({ok:false,status:500})]] as const)
 test(`a link that could not be checked because ${why} is never called used, and is asked again`, async () => {
  vi.stubGlobal('fetch',vi.fn(answer));
  window.location.hash=`#code=${secret}`;
  const screen=await show();
  await expect.element(screen.getByRole('alert')).toHaveTextContent('Couldn’t check this link. Check your connection and try again.');
  open();
  await screen.getByRole('button',{name:'Try again'}).click();
  await expect.element(screen.getByText('You’re joining PQ Learning as Viewer.')).toBeVisible();
 });

test('a refused link is still called used, with the way back to sign in', async () => {
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:false,status:410})));
 window.location.hash=`#code=${secret}`;
 const screen=await show();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('This link no longer works. If you joined with it, sign in. If not, ask your Administrator for a new one.');
 await expect.element(screen.getByRole('link',{name:'Back to sign in'})).toBeVisible();
});

test('one already a Member has their Company to open, and a way out for another Person whose link it is', async () => {
 open({member:true});
 window.location.hash=`#code=${secret}`;
 const screen=await show();
 await expect.element(screen.getByRole('status')).toHaveTextContent('You’re already a Member of this Company. Your Role and Agents stay as they are.');
 await expect.element(screen.getByRole('link',{name:'Home'})).toHaveAttribute('href','/');
 await expect.element(screen.getByRole('button',{name:'Log out'})).toBeVisible();
});

// The message the link came in stays on the phone, and is tapped again the next day.
test('the person who joined with a link is told so when they open it again, with their Company to open', async () => {
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,status:200,json:async()=>({joined:true})})));
 window.location.hash=`#code=${secret}`;
 const screen=await show();
 await expect.element(screen.getByRole('status')).toHaveTextContent('You already joined with this link.');
 await expect.element(screen.getByRole('link',{name:'Home'})).toHaveAttribute('href','/');
 await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
});
