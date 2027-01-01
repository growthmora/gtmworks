import { test } from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { exportedNames, serverActions } from '../scripts/exported-names.mjs';
import { actionPermissions, besideRole, beyondRole, outsideCompany, permission, permitted, requiredFor, roleOrder, routePermissions } from '../lib/route-permissions.mjs';
import * as areas from '../lib/route-permissions/areas.mjs';

// Rule b of 2026-11-13: every server route and server action is in one table (lib/route-permissions.mjs), anything
// missing needs Owner, and the role is read from the database on every request.
const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const sourceFiles = directory => globSync(`${directory}/**/*.{ts,tsx,mjs}`).map(path => path.replaceAll('\\', '/')).filter(path => !path.endsWith('.d.mts')).sort();
const routeFiles = () => globSync('app/**/route.{ts,tsx,js,mjs}').map(path => path.replaceAll('\\', '/')).sort();
// Every file that defines server actions: its first statement is the 'use server' directive (anywhere in the code, not
// only files named *actions.ts).
const actionFiles = () => ['app', 'lib', 'components'].flatMap(sourceFiles).filter(file => serverActions(read(file)).length);
const exportedMethods = source => exportedNames(source).filter(name => methods.includes(name));

// What the tree has that the table lacks: route files, methods of a listed file, and actions.
export function uncovered(files, read, table = routePermissions, actions = actionPermissions) {
  const missing = [];
  for (const file of files) {
    const source = read(file);
    if (/\/route\.(ts|tsx|js|mjs)$/.test(file)) {
      if (!Object.hasOwn(table, file)) { missing.push(file); continue; }
      for (const method of exportedMethods(source)) if (!Object.hasOwn(table[file], method)) missing.push(`${file} ${method}`);
    } else for (const action of serverActions(source)) if (!Object.hasOwn(actions, action)) missing.push(`${file} ${action}`);
  }
  return missing;
}
// Routes and actions that do not check their own entry where they run.
export function unguarded(files, read) {
  const problems = [];
  for (const file of files) {
    const source = read(file);
    if (/\/route\.(ts|tsx|js|mjs)$/.test(file)) {
      const levels = new Set(Object.values(routePermissions[file] || { any: 'owner' }));
      if (levels.has('setupCode')) { if (!/setupCodeMatches\(/.test(source)) problems.push(file); }
      else if (levels.has('ownerLink')) { if (!/ownerSecretHash\(/.test(source)) problems.push(file); }
      else if (levels.has('inviteLink') || levels.has('passwordLink')) { if (!/linkSecretHash\(/.test(source)) problems.push(file); }
      // A Plan card Run's grant (#1384) is read by its hash, through lib/plan-board-agent.mjs, and answers nothing else.
      else if (levels.has('runGrant')) { if (!/planBoardAgentAnswer\(/.test(source)) problems.push(file); }
      // A Company's Engine key with an Agent's profile is checked by lib/plan-board-member-agent.mjs (#3421) or, for a report's
      // words, lib/agent-reports.mjs (#4561), or what may be recalled, lib/agent-recall.mjs (ADR 0072), or a whiteboard, lib/whiteboards/agent.mjs (ADR 0092), or a question left for a person, lib/agent-questions/agent.mjs (ADR 0103), or the figures, lib/agent-figures.mjs (#5940), through lib/engine-caller.mjs in each.
      else if (levels.has('companyKey')) { if (!/(?:planBoardMemberAnswer|agentReportAnswer|agentRecallAnswer|agentWhiteboardAnswer|agentQuestionAnswer|agentFiguresAnswer)\(/.test(source)) problems.push(file); }
      // A screen's read decides itself who may have it (#5781): its route is a GET alone, answered through lib/screen-answer.ts.
      else if (file.startsWith('app/api/screens/')) { if (!/\bscreenAnswer\(/.test(source) || exportedMethods(source).some(method => method !== 'GET')) problems.push(file); }
      // A route may pass the entry's level to a gate in lib (requiredFor with the table and its own file) that reads it.
      else if (![...levels].every(level => level === 'public') && !((/\b(routeAllowed|routePermission)\(/.test(source) || /requiredFor\(routePermissions\s*,/.test(source)) && source.includes(`'${file}'`))) problems.push(file);
    } else for (const action of serverActions(source)) if (requiredFor(actionPermissions, action) !== 'public' && !source.includes(`actionAllowed(db,'${action}'`) && !source.includes(`actionPermission(db,'${action}'`)) problems.push(`${file} ${action}`);
  }
  return problems;
}
const read = file => readFileSync(file, 'utf8');

test('every route file, method and server action is in the permission table', () => {
  const files = [...routeFiles(), ...actionFiles()];
  assert.ok(routeFiles().length >= 14 && actionFiles().length >= 8, 'the route and action files were found');
  assert.deepEqual(uncovered(files, read), []);
});

// The keys more than one of the areas' files name, each with those areas: joined, one would silently win over the other.
export function namedTwice(files) {
  const named = {};
  for (const [area, parts] of Object.entries(files)) for (const key of Object.values(parts).flatMap(Object.keys)) (named[key] ??= []).push(area);
  return Object.entries(named).filter(([, by]) => by.length > 1).map(([key, by]) => `${key}: ${by.join(', ')}`);
}

test('the table is joined from one file for each area, and a key is named in one of them alone (#5848)', async () => {
  const files = globSync('lib/route-permissions/*.mjs').map(path => basename(path, '.mjs')).filter(name => name !== 'areas').sort();
  const listed = {};
  for (const name of files) {
    const own = await import(`../lib/route-permissions/${name}.mjs`);
    assert.deepEqual(Object.keys(own), [name.replace(/-(\w)/g, (_, letter) => letter.toUpperCase())], `${name}.mjs exports its area alone, by its name`);
    Object.assign(listed, own);
  }
  assert.deepEqual({ ...areas }, listed, 'every file beside areas.mjs has its line there');
  for (const [area, parts] of Object.entries(areas)) assert.deepEqual(Object.keys(parts).filter(part => !['routes', 'actions'].includes(part)), [], `${area} holds routes and actions alone`);
  assert.deepEqual(namedTwice(areas), []);
  assert.deepEqual(namedTwice({ one: { routes: { 'app/a/route.ts': { GET: 'owner' } }, actions: { act: 'owner' } }, two: { routes: { 'app/a/route.ts': { GET: 'public' } } }, three: { actions: { act: 'viewer' } } }), ['app/a/route.ts: one, two', 'act: one, three']);
});

test('a route or action added without a table entry is reported, and needs Owner', () => {
  const sources = {
    'app/api/new-thing/route.ts': 'export async function POST() {}',
    'app/c/[slug]/new-actions.ts': "'use server';\nexport const doNewThing=withActionLog('doNewThing',async()=>{});",
    'app/api/config/route.ts': 'export function GET() {}\nconst handler=async()=>{};\nexport { handler as DELETE };',
    'lib/sneaky.ts': "'use server';\nexport async function sneaky(form) {}\nconst other=async()=>{};\nexport { other as renamedAction };",
    'lib/not-server.ts': 'export async function helper() {}',
  };
  assert.deepEqual(uncovered(Object.keys(sources), file => sources[file]), ['app/api/new-thing/route.ts', 'app/c/[slug]/new-actions.ts doNewThing', 'app/api/config/route.ts DELETE', 'lib/sneaky.ts sneaky', 'lib/sneaky.ts renamedAction']);
  assert.deepEqual(unguarded(['app/c/[slug]/new-actions.ts', 'lib/sneaky.ts', 'app/api/new-thing/route.ts'], file => sources[file]), ['app/c/[slug]/new-actions.ts doNewThing', 'lib/sneaky.ts sneaky', 'lib/sneaky.ts renamedAction', 'app/api/new-thing/route.ts']);
  assert.equal(requiredFor(routePermissions, 'app/api/new-thing/route.ts', 'POST'), 'owner');
  assert.equal(requiredFor(routePermissions, 'app/api/config/route.ts', 'DELETE'), 'owner');
  assert.equal(requiredFor(actionPermissions, 'doNewThing'), 'owner');
  // A misspelled level is never weaker than Owner.
  assert.equal(requiredFor({ 'app/x/route.ts': { GET: 'viewr' } }, 'app/x/route.ts', 'GET'), 'owner');
  // A first-Owner link is reached without a Member, and its route must read the link by the secret's hash (#383).
  assert.equal(requiredFor(routePermissions, 'app/first-owner/submit/route.ts', 'POST'), 'ownerLink');
  assert.deepEqual(unguarded(['app/first-owner/submit/route.ts'], () => 'export async function POST() {}'), ['app/first-owner/submit/route.ts']);
  // An Invite link the same way (#950).
  assert.equal(requiredFor(routePermissions, 'app/join/submit/route.ts', 'POST'), 'inviteLink');
  assert.deepEqual(unguarded(['app/join/submit/route.ts'], () => 'export async function POST() {}'), ['app/join/submit/route.ts']);
  // And a password link (#954).
  assert.equal(requiredFor(routePermissions, 'app/password/submit/route.ts', 'POST'), 'passwordLink');
  assert.deepEqual(unguarded(['app/password/submit/route.ts'], () => 'export async function POST() {}'), ['app/password/submit/route.ts']);
  // A screen's route is one GET answered through its read (#5781).
  const screen = 'app/api/screens/conversations/route.ts', get = 'export const GET=()=>screenAnswer(read);';
  assert.deepEqual([get, 'export const GET=()=>read();', `${get} export const POST=()=>write();`].map(source => unguarded([screen], () => source).length), [0, 1, 1]);
  // An action whose kinds each need their own level is read by its kind, and an unnamed kind by its default.
  const kinds = { someAction: { default: 'contributor', settings: 'manager' } };
  assert.equal(requiredFor(kinds, 'someAction', 'settings'), 'manager');
  assert.equal(requiredFor(kinds, 'someAction', 'comment'), 'contributor');
});

test('every table entry names a known level, and no route or action in it is gone from the tree', () => {
  const known = new Set([...roleOrder, ...outsideCompany, ...beyondRole, ...besideRole]);
  for (const entry of [...Object.values(routePermissions).flatMap(Object.values), ...Object.values(actionPermissions).flatMap(value => typeof value === 'string' ? [value] : Object.values(value))]) assert.ok(known.has(entry), entry);
  assert.deepEqual(Object.keys(routePermissions).filter(file => !routeFiles().includes(file)), []);
  const actions = actionFiles().flatMap(file => serverActions(read(file)));
  assert.deepEqual(Object.keys(actionPermissions).filter(name => !actions.includes(name)), []);
});

test('each route and action checks its own entry where it runs', () => {
  assert.deepEqual(unguarded([...routeFiles(), ...actionFiles()], read), []);
});

// #2162: a Company's boards are read by every Member and changed by an Administrator or a Manager alone; the route
// table is what the server reads before anything reaches the Engine.
test('a board act is an Administrator\'s or a Manager\'s alone, and every Member lists the boards', async () => {
 const boards='app/api/board/boards/route.ts';
 assert.equal(requiredFor(routePermissions, boards, 'GET'), 'viewer');
 for (const method of ['POST', 'PATCH', 'DELETE']) assert.equal(requiredFor(routePermissions, boards, method), 'manager', method);
 assert.equal(requiredFor(routePermissions, 'app/api/board/boards/export/route.ts', 'POST'), 'manager');
 assert.equal(requiredFor(routePermissions, 'app/api/board/boards/import/route.ts', 'POST'), 'manager');
 const company = '10000000-0000-0000-0000-000000000001';
 assert.equal(await permitted(members(['viewer']).db, 'viewer', company), true);
 for (const role of ['contributor', 'viewer']) for (const method of ['POST', 'PATCH', 'DELETE']) {
  assert.equal(await permitted(members([role]).db, requiredFor(routePermissions, boards, method), company), false, `${role} ${method}`);
 }
 for (const role of ['manager', 'owner']) for (const method of ['POST', 'PATCH', 'DELETE']) {
  assert.equal(await permitted(members([role]).db, requiredFor(routePermissions, boards, method), company), true, `${role} ${method}`);
 }
});

// #2134 (ADR 0051): /mcp is an Outside assistant's door. Its level needs a signed-in caller, and the route itself proves
// the token is an OAuth client's live session; the tools then ask the Company's Role with the browser's own levels.
test('the /mcp route is an Outside assistant\'s: a signed-in caller reaches it and nobody else', async () => {
 const level = requiredFor(routePermissions, 'app/mcp/route.ts', 'POST');
 assert.equal(level, 'outsideAssistant');
 for (const method of ['GET', 'POST', 'DELETE']) assert.equal(requiredFor(routePermissions, 'app/mcp/route.ts', method), 'outsideAssistant', method);
 assert.equal(await permitted(members(['viewer']).db, level), true);
 assert.equal(await permitted({ auth: { getUser: async () => ({ data: { user: null } }) } }, level), false);
 // The metadata is anyone's, as a client reads it before it has a token.
 assert.equal(requiredFor(routePermissions, 'app/well-known/oauth-protected-resource/[[...path]]/route.ts', 'GET'), 'public');
});

// A database stand-in that answers the members query with whatever role the member holds at that moment.
function members(roles) {
  let reads = 0;
  const query = { select: () => query, eq: () => query, is: () => query, maybeSingle: async () => ({ data: roles[reads++] ? { role: roles[reads - 1] } : null, error: null }) };
  return { db: { from: table => { assert.equal(table, 'members'); return query; }, auth: { getUser: async () => ({ data: { user: { id: 'person' } } }) } }, reads: () => reads };
}

test('the role is read again on every request: a role lowered between two requests refuses the second', async () => {
  const company = '10000000-0000-0000-0000-000000000001';
  const fake = members(['contributor', 'viewer']);
  assert.equal(await permitted(fake.db, 'contributor', company), true);
  assert.equal(await permitted(fake.db, 'contributor', company), false);
  assert.equal(fake.reads(), 2);
  // No place in the company, no company, or no session: refused; public and key-checked routes need no member row.
  assert.equal(await permitted(members([]).db, 'viewer', company), false);
  assert.equal(await permitted(members(['owner']).db, 'viewer', 'not-a-company'), false);
  assert.equal(await permitted({ auth: { getUser: async () => ({ data: { user: null } }) } }, 'signedIn'), false);
  assert.equal(await permitted({}, 'public'), true);
});

// #203: "Connect" on an Agent's connect card is #30's own route, so its POST lets the Owner through and refuses every
// other Role before anything is asked; "Later" goes through the conversation route, where the database refuses anyone but
// the Owner (supabase/tests/connect_cards.sql).
test('the connect card\'s Connect is the Owner\'s alone: a Manager, a Contributor and a Viewer are refused by the route', async () => {
  const company = '10000000-0000-0000-0000-000000000001';
  const level = requiredFor(routePermissions, 'app/api/company-apps/route.ts', 'POST');
  const outcomes = [];
  for (const role of ['owner', 'manager', 'contributor', 'viewer']) outcomes.push([role, await permitted(members([role]).db, level, company)]);
  assert.deepEqual(outcomes, [['owner', true], ['manager', false], ['contributor', false], ['viewer', false]]);
});

// #458: adding, testing or removing the Owner's own MCP server is the Owner's alone, before the Engine is asked.
test('the own-server route refuses a Manager, a Contributor and a Viewer', async () => {
 const company = '10000000-0000-0000-0000-000000000001';
 const level = requiredFor(routePermissions, 'app/api/company-servers/route.ts', 'POST');
 const outcomes = [];
 for (const role of ['owner', 'manager', 'contributor', 'viewer']) outcomes.push([role, await permitted(members([role]).db, level, company)]);
 assert.deepEqual(outcomes, [['owner', true], ['manager', false], ['contributor', false], ['viewer', false]]);
});

// #1258: changing a Routine's text, model or Skills, and reading what it may be given, are a Manager's at least, as every
// other Routine change: a Contributor and a Viewer are refused by both routes before the Engine is asked.
test('a Routine\'s text, model and Skills are changed and offered to the Owner and Managers only', async () => {
 const company = '10000000-0000-0000-0000-000000000001';
 for (const [file, method] of [['app/api/agent-routines/route.ts', 'POST'], ['app/api/agent-routines/choices/route.ts', 'GET']]) {
  const level = requiredFor(routePermissions, file, method);
  const outcomes = [];
  for (const role of ['owner', 'manager', 'contributor', 'viewer']) outcomes.push([role, await permitted(members([role]).db, level, company)]);
  assert.deepEqual(outcomes, [['owner', true], ['manager', true], ['contributor', false], ['viewer', false]], file);
 }
});

// #915 (decision 0081): the Company's Hermes dashboard, its code files and its sockets are the install owner's alone,
// and only in a Company they are an Administrator of. An Administrator who is not the install owner gets the missing page.
test('the Engine dashboard is for an Administrator of the Company who is the install owner', async () => {
 const company = '10000000-0000-0000-0000-000000000001';
 const asked = (role, installOwner) => {
  const fake = members([role]);
  return { ...fake.db, rpc: async name => { assert.equal(name, 'is_install_owner'); return { data: installOwner, error: null }; } };
 };
 for (const [file, method] of [['app/c/[slug]/hermes/[[...path]]/route.ts', 'GET'], ['app/c/[slug]/hermes/[[...path]]/route.ts', 'POST'], ['app/assets/[...path]/route.ts', 'GET']]) {
  const level = requiredFor(routePermissions, file, method);
  const outcomes = [];
  for (const [role, installOwner] of [['owner', true], ['owner', false], ['manager', true], ['viewer', true]]) outcomes.push(await permitted(asked(role, installOwner), level, company));
  assert.deepEqual(outcomes, [true, false, false, false], `${file} ${method}`);
 }
 // No place in the Company refuses the install owner too, and a failed read of the flag is a failure, never a yes.
 assert.equal(await permitted({ ...members([]).db, rpc: async () => ({ data: true, error: null }) }, 'installOwner', company), false);
 assert.equal(await permission({ ...members(['owner']).db, rpc: async () => ({ data: null, error: { message: 'down' } }) }, 'installOwner', company), 'failed');
});

// #917 (decision 0156): Update now, the update it reads and Update ready are the install owner's alone. Each is
// install-wide, so its route names no Company and asks only the flag; an Administrator of a Company who is not the
// install owner is refused, and a failed read of the flag is a failure.
test('Update now, its state and Update ready answer the install owner alone', async () => {
 const flag = value => async name => { assert.equal(name, 'is_install_owner'); return { data: value, error: null }; };
 for (const [file, method] of [['app/api/install-update/route.ts', 'GET'], ['app/api/install-update/route.ts', 'POST'], ['app/api/update/route.ts', 'GET']]) {
  const level = requiredFor(routePermissions, file, method);
  assert.equal(level, 'installOwner', `${file} ${method}`);
  assert.equal(await permitted({ ...members([]).db, rpc: flag(true) }, level), true);
  assert.equal(await permitted({ ...members([]).db, rpc: flag(false) }, level), false);
 }
 assert.equal(await permitted({ auth: { getUser: async () => ({ data: { user: null } }) } }, 'installOwner'), false, 'nobody signed in is refused');
 // In a Company the level still means an Administrator of it who is the install owner (#915): that is the dashboard's rule.
 const company = '10000000-0000-0000-0000-000000000001';
 const asked = (roles, installOwner) => ({ ...members(roles).db, rpc: flag(installOwner) });
 assert.equal(await permitted(asked(['owner'], true), 'installOwner', company), true);
 assert.equal(await permitted(asked(['owner'], false), 'installOwner', company), false);
 assert.equal(await permitted(asked(['manager'], true), 'installOwner', company), false);
 // A failed read of the flag is a failure, never a yes.
 assert.equal(await permission({ ...members([]).db, rpc: async () => ({ data: null, error: { message: 'down' } }) }, 'installOwner'), 'failed');
});

// #1371: the Plan board Add-on is a Guest's of the Company as well as every Member's; a Guest reaches nothing else, and a
// failed read of their standing is a failure, never a yes.
test('a Guest of the Company reaches the Plan board alone, and every Member reaches it too', async () => {
 const company = '10000000-0000-0000-0000-000000000001';
 const addon = requiredFor(routePermissions, 'app/c/[slug]/plan/addon/[[...path]]/route.ts', 'POST');
 assert.equal(addon, 'guest');
 const guest = standing => ({ ...members([]).db, rpc: async (name, args) => { assert.equal(name, 'is_company_guest'); assert.deepEqual(args, { c: company }); return standing; } });
 assert.equal(await permission(guest({ data: true, error: null }), addon, company), 'allowed');
 assert.equal(await permission(guest({ data: false, error: null }), addon, company), 'refused');
 assert.equal(await permission(guest({ data: null, error: { message: 'down' } }), addon, company), 'failed');
 for (const role of roleOrder) assert.equal(await permission(members([role]).db, addon, company), 'allowed', role);
 // Every other route of the Company stays a Member's: a Guest is never asked about, and refused.
 const never = { ...members([]).db, rpc: async () => assert.fail('a Guest is asked about for the Plan board alone') };
 for (const file of Object.keys(routePermissions).filter(file => file.startsWith('app/c/') && !file.includes('/plan/addon/'))) {
  for (const method of Object.keys(routePermissions[file])) assert.notEqual(await permission(never, requiredFor(routePermissions, file, method), company), 'allowed', `${file} ${method}`);
 }
 assert.deepEqual(Object.entries(routePermissions).filter(([, entry]) => Object.values(entry).includes('guest')).map(([file]) => file), ['app/c/[slug]/plan/addon/[[...path]]/route.ts']);
});

// #2160: the bulk bar writes several Tasks at once, so its route is a Member's who may write: the Owner, a Manager and a
// Contributor are let through and a Viewer is refused before the Engine is asked.
test('the board\'s bulk route lets the Owner, a Manager and a Contributor write and refuses a Viewer', async () => {
 const company = '10000000-0000-0000-0000-000000000001';
 const level = requiredFor(routePermissions, 'app/api/board/bulk/route.ts', 'POST');
 const outcomes = [];
 for (const role of ['owner', 'manager', 'contributor', 'viewer']) outcomes.push([role, await permitted(members([role]).db, level, company)]);
 assert.deepEqual(outcomes, [['owner', true], ['manager', true], ['contributor', true], ['viewer', false]]);
});

// #3678 (ADR 0050 item 6): any Member who may write decides a Review, so the review route lets the Owner, a Manager and
// a Contributor pass or send back a Task and refuses a Viewer before the Engine is asked.
test('the review route lets the Owner, a Manager and a Contributor decide a Review and refuses a Viewer', async () => {
 const company = '10000000-0000-0000-0000-000000000001';
 const level = requiredFor(routePermissions, 'app/api/board/card/review/route.ts', 'POST');
 assert.equal(level, 'contributor');
 const outcomes = [];
 for (const role of ['owner', 'manager', 'contributor', 'viewer']) outcomes.push([role, await permitted(members([role]).db, level, company)]);
 assert.deepEqual(outcomes, [['owner', true], ['manager', true], ['contributor', true], ['viewer', false]]);
});

// #2161: a Task deleted for good has no way back, so the route is the Owner's and a Manager's alone: a Contributor and a Viewer are
// refused before the Engine is asked, whatever the browser sends.
test('the board\'s delete route lets the Owner and a Manager delete and refuses a Contributor and a Viewer', async () => {
 const company = '10000000-0000-0000-0000-000000000001';
 const level = requiredFor(routePermissions, 'app/api/board/delete/route.ts', 'DELETE');
 const outcomes = [];
 for (const role of ['owner', 'manager', 'contributor', 'viewer']) outcomes.push([role, await permitted(members([role]).db, level, company)]);
 assert.deepEqual(outcomes, [['owner', true], ['manager', true], ['contributor', false], ['viewer', false]]);
});

// #3707 closing slice: the Engine operations page is the install owner Administrator's alone; an Agent's webhooks and
// quick commands are an Administrator's to change and every Member's to read; a Conversation's options are every Member's
// to read and a writer's to change; and the sub-agent routing list is every Member's to read.
test('the closing slice\'s surfaces ask their own Role: install owner, Administrator, writer and reader', async () => {
 const company = '10000000-0000-0000-0000-000000000001';
 const outcomes = async (file, method) => {
  const level = requiredFor(routePermissions, file, method);
  const found = [];
  for (const role of ['owner', 'manager', 'contributor', 'viewer']) found.push([role, await permitted(members([role]).db, level, company)]);
  return [level, found];
 };
 const flag = value => async name => { assert.equal(name, 'is_install_owner'); return { data: value, error: null }; };
 const asked = (role, installOwner) => ({ ...members([role]).db, rpc: flag(installOwner) });
 for (const method of ['GET', 'POST']) {
  const level = requiredFor(routePermissions, 'app/api/engine-ops/route.ts', method);
  assert.equal(level, 'installOwner', method);
  const found = [];
  for (const [role, installOwner] of [['owner', true], ['owner', false], ['manager', true], ['contributor', true], ['viewer', true]]) found.push(await permitted(asked(role, installOwner), level, company));
  assert.deepEqual(found, [true, false, false, false, false], method);
 }
 for (const file of ['app/api/agent-webhooks/route.ts', 'app/api/agent-quick-commands/route.ts']) {
  assert.deepEqual(await outcomes(file, 'GET'), ['viewer', [['owner', true], ['manager', true], ['contributor', true], ['viewer', true]]], file);
  assert.deepEqual(await outcomes(file, 'POST'), ['owner', [['owner', true], ['manager', false], ['contributor', false], ['viewer', false]]], file);
 }
 assert.deepEqual(await outcomes('app/api/conversation-options/route.ts', 'GET'), ['viewer', [['owner', true], ['manager', true], ['contributor', true], ['viewer', true]]]);
 assert.deepEqual(await outcomes('app/api/conversation-options/route.ts', 'POST'), ['contributor', [['owner', true], ['manager', true], ['contributor', true], ['viewer', false]]]);
 assert.deepEqual(await outcomes('app/api/subagent-routing/route.ts', 'GET'), ['viewer', [['owner', true], ['manager', true], ['contributor', true], ['viewer', true]]]);
});
