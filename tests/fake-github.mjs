// A stand-in `gh` for the flaky-test tooling's node tests (#2902): GitHub's issues, comments and labels kept in one JSON file,
// so a script that opens an issue and then lists the issues finds it, as on GitHub. `fakeGitHub(t, state)` puts an executable
// `gh` on a PATH of its own and returns the env to run a script with, the state as it is now, and every call made.
// Run as a program, this file is that `gh`: `gh api [--method M | -X M] <path> [-f key=value]... [--paginate] [--jq expr]`,
// with `--jq` run by the real `jq`, a page at a time as gh does. Each call holds a lock on the file, so two scripts run at once
// see each other's writes and lose none. `FAKE_GH_FAIL` (a regular expression) fails each call whose arguments match it.
import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const self = fileURLToPath(import.meta.url);

/** A stand-in GitHub for one test, with `state` as its start: `{ issues: [{ number, title, body, state, state_reason,
 * closed_at, labels: [name], comments: [{ body, created_at, user }] }], runs: { <id>: <created_at> } }`; a comment's `user`
 * (its author's login) is the workflow's bot unless it says another, and a run not in `runs` is not found. */
export function fakeGitHub(t, state = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'gtmworks-fake-github-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, 'bin'));
  const file = join(folder, 'state.json');
  const calls = join(folder, 'calls.jsonl');
  const issues = (state.issues ?? []).map(issue => ({
    body: '', state: 'open', state_reason: null, closed_at: null, labels: [], created_at: new Date().toISOString(), ...issue,
    comments: (issue.comments ?? []).map((comment, index) => ({ id: issue.number * 1000 + index, created_at: new Date().toISOString(), ...comment })),
  }));
  for (const issue of issues) issue.updated_at ??= [issue.created_at, ...issue.comments.map(comment => comment.created_at)].sort().at(-1);
  writeFileSync(file, JSON.stringify({ issues, runs: state.runs ?? {}, labels: state.labels ?? ['flaky', 'ready-for-agent'], nextId: 1 }));
  writeFileSync(calls, '');
  writeFileSync(join(folder, 'bin', 'gh'), `#!/bin/sh\nexec "${process.execPath}" "${self}" "$@"\n`);
  chmodSync(join(folder, 'bin', 'gh'), 0o755);
  return {
    env: { PATH: `${join(folder, 'bin')}:${process.env.PATH}`, FAKE_GH_STATE: file, FAKE_GH_CALLS: calls, REPO: 'o/r', GH_TOKEN: 'x' },
    state: () => JSON.parse(readFileSync(file, 'utf8')),
    issue: number => JSON.parse(readFileSync(file, 'utf8')).issues.find(issue => issue.number === number),
    calls: () => readFileSync(calls, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)),
  };
}

// ---- the program ----

const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function locked(file, work) {
  const lock = `${file}.lock`;
  for (let tries = 0; ; tries += 1) {
    try { mkdirSync(lock); break; } catch (error) {
      if (error.code !== 'EEXIST' || tries > 2000) throw error;
      sleep(5);
    }
  }
  try { return work(); } finally { rmdirSync(lock); }
}

const shown = issue => ({
  number: issue.number, title: issue.title, body: issue.body, state: issue.state, state_reason: issue.state_reason,
  closed_at: issue.closed_at, created_at: issue.created_at, updated_at: issue.updated_at, comments: issue.comments.length,
  labels: issue.labels.map(name => ({ name })), html_url: `https://github.com/o/r/issues/${issue.number}`,
});
const shownComment = (issue, comment) => ({ id: comment.id, user: { login: comment.user ?? 'github-actions[bot]' }, body: comment.body, created_at: comment.created_at, updated_at: comment.created_at, html_url: `https://github.com/o/r/issues/${issue.number}#issuecomment-${comment.id}` });

function parse(args) {
  const out = { method: undefined, path: undefined, fields: {}, paginate: false, jq: undefined };
  for (let i = 1; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--method' || arg === '-X') out.method = args[++i];
    else if (arg === '-f' || arg === '-F' || arg === '--raw-field' || arg === '--field') {
      const raw = args[++i];
      const at = raw.indexOf('=');
      const [key, value] = [raw.slice(0, at), raw.slice(at + 1)];
      if (key.endsWith('[]')) (out.fields[key.slice(0, -2)] ??= []).push(value);
      else out.fields[key] = value;
    } else if (arg === '--paginate') out.paginate = true;
    else if (arg === '--jq' || arg === '-q') out.jq = args[++i];
    else if (!out.path) out.path = arg;
  }
  const [path, query] = out.path.split('?');
  out.path = path;
  for (const [key, value] of new URLSearchParams(query ?? '')) out.fields[key] = value;
  out.method ??= Object.keys(out.fields).length > 0 ? 'POST' : 'GET';
  return out;
}

class HttpError extends Error {}

/** One request against the state: returns the pages of its answer (one page unless it is a list). */
function answer(data, { method, path, fields, paginate }) {
  const now = new Date().toISOString();
  const find = number => data.issues.find(issue => issue.number === Number(number)) ?? (() => { throw new HttpError('HTTP 404: Not Found'); })();
  const pages = list => {
    const size = Number(fields.per_page ?? 30);
    const first = Number(fields.page ?? 1);
    const out = [];
    for (let page = first; ; page += 1) {
      const items = list.slice((page - 1) * size, page * size);
      out.push(items);
      if (!paginate || items.length < size) break;
    }
    return out;
  };
  let match;
  if ((match = path.match(/^repos\/[^/]+\/[^/]+\/labels$/)) && method === 'POST') {
    if (data.labels.includes(fields.name)) throw new HttpError('HTTP 422: Validation Failed (already_exists)');
    data.labels.push(fields.name);
    return [{ name: fields.name }];
  }
  if ((match = path.match(/^repos\/[^/]+\/[^/]+\/issues$/))) {
    if (method === 'POST') {
      const number = Math.max(0, ...data.issues.map(issue => issue.number)) + 1;
      const labels = fields.labels ?? [];
      for (const label of labels) if (!data.labels.includes(label)) data.labels.push(label);
      const issue = { number, title: fields.title, body: fields.body ?? '', state: 'open', state_reason: null, closed_at: null, labels, comments: [], created_at: now, updated_at: now };
      data.issues.push(issue);
      return [shown(issue)];
    }
    const wanted = fields.labels ? fields.labels.split(',') : [];
    const state = fields.state ?? 'open';
    const list = data.issues
      .filter(issue => state === 'all' || issue.state === state)
      .filter(issue => wanted.every(label => issue.labels.includes(label)))
      .filter(issue => !fields.since || issue.updated_at >= fields.since)
      .sort((a, b) => b.number - a.number)
      .map(shown);
    return pages(list);
  }
  if ((match = path.match(/^repos\/[^/]+\/[^/]+\/issues\/(\d+)\/comments$/))) {
    const issue = find(match[1]);
    if (method === 'POST') {
      const comment = { id: data.nextId++ + 900000, body: fields.body, created_at: now };
      issue.comments.push(comment);
      issue.updated_at = now;
      return [shownComment(issue, comment)];
    }
    return pages(issue.comments.filter(comment => !fields.since || comment.created_at >= fields.since).map(comment => shownComment(issue, comment)));
  }
  if ((match = path.match(/^repos\/[^/]+\/[^/]+\/issues\/(\d+)$/))) {
    const issue = find(match[1]);
    if (method === 'PATCH') {
      if (fields.title !== undefined) issue.title = fields.title;
      if (fields.body !== undefined) issue.body = fields.body;
      if (fields.labels !== undefined) issue.labels = [...new Set(fields.labels)];
      if (fields.state === 'closed' && issue.state !== 'closed') Object.assign(issue, { state: 'closed', closed_at: now });
      if (fields.state === 'closed') issue.state_reason = fields.state_reason ?? 'completed';
      if (fields.state === 'open' && issue.state !== 'open') Object.assign(issue, { state: 'open', state_reason: 'reopened', closed_at: null });
      issue.updated_at = now;
    }
    return [shown(issue)];
  }
  if ((match = path.match(/^repos\/[^/]+\/[^/]+\/actions\/runs\/(\d+)$/)) && method === 'GET') {
    const created = data.runs?.[match[1]];
    if (!created) throw new HttpError('HTTP 404: Not Found');
    return [{ id: Number(match[1]), created_at: created }];
  }
  throw new HttpError(`HTTP 404: no stand-in for ${method} ${path}`);
}

function main(args) {
  appendFileSync(process.env.FAKE_GH_CALLS, `${JSON.stringify(args)}\n`);
  if (process.env.FAKE_GH_FAIL && new RegExp(process.env.FAKE_GH_FAIL).test(args.join(' '))) {
    process.stderr.write('HTTP 502: refused by the stand-in\n');
    return 1;
  }
  if (args[0] !== 'api') { process.stderr.write(`the stand-in answers only gh api, not: ${args.join(' ')}\n`); return 1; }
  const request = parse(args);
  let pages;
  try {
    pages = locked(process.env.FAKE_GH_STATE, () => {
      const data = JSON.parse(readFileSync(process.env.FAKE_GH_STATE, 'utf8'));
      const out = answer(data, request);
      if (request.method !== 'GET') writeFileSync(process.env.FAKE_GH_STATE, JSON.stringify(data));
      return out;
    });
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    process.stderr.write(`${error.message}\n`);
    return 1;
  }
  for (const page of pages) {
    if (!request.jq) { process.stdout.write(`${JSON.stringify(page)}\n`); continue; }
    const jq = spawnSync('jq', ['-r', '-c', request.jq], { input: JSON.stringify(page), encoding: 'utf8' });
    if (jq.status !== 0) { process.stderr.write(jq.stderr); return 1; }
    process.stdout.write(jq.stdout);
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
