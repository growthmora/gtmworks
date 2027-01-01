import assert from 'node:assert/strict';

/** The repository's `area:` labels on 2026-12-12 (Omar's decision 0178), with what each covers. */
export const AREA_LABELS = [
  ['area:account', 'Sign-in, Members and the install\'s ownership'],
  ['area:activity-log', 'The Activity log'],
  ['area:agents', 'An Agent\'s page and details, and the ready-made gallery'],
  ['area:apps', 'Settings › Apps, Connect apps, own tools (MCP) and Token Apps'],
  ['area:ci', 'Workflows, check, CI scripts, flaky tooling, build and release pipeline'],
  ['area:conversation', 'A Conversation, All conversations and the sidebar'],
  ['area:docs', 'ROADMAP and the docs'],
  ['area:install', 'The install, updates, images and the release to a live copy'],
  ['area:kanban-board', 'The Kanban board: Tasks and their Runs'],
  ['area:outside-assistant', 'The outside assistant'],
  ['area:plan-board', 'The Plan board Add-on'],
  ['area:providers', 'Settings › Providers: keys and models'],
  ['area:settings', 'Every other Settings section'],
  ['area:team-chat', 'The Team chat'],
  ['area:tests', 'Test helpers and specs'],
].map(([name, description]) => ({ name, description }));

// A stand-in `gh` for scripts/finding.mjs (#2903, #3130): it answers the REST calls the script makes over a map of issues,
// the labels of the repository `o/r` and its open pull requests (`pulls`, each `{ body }`), fails any other call and any
// GraphQL (a cloud session's `gh issue` fails), and records each call with what it was given on stdin. A list filtered by
// `labels=a,b` holds the issues that carry every one, as GitHub's does.
// `main` maps each path on `main` to its text, read raw through the contents API; a path it lacks answers 404, as GitHub
// does. Left out, every path is on `main`, empty. A pull request's `files` are the paths it changes (a path, or
// `{ filename, status }`; a path alone is `added`), and its `head`, a map of paths to text, what its head commit holds (#3775); an `Error` in it is
// thrown when that path is read, as a 502 would be.
// An issue's database id is its number and 10000; `blockedBy` holds the numbers its native blocked-by edges name, and an
// issue with `pull: true` is a pull request, read through the issues API as GitHub gives one, as each of `pulls` is (#5903).
export const fakeGithub = (issues = {}, { labels = [...AREA_LABELS, { name: 'needs-triage', description: '' }, { name: 'bug', description: '' }], pulls = [], main } = {}) => {
  const calls = [];
  // Issues GitHub's labels list does not show yet: it shows a new issue only a couple of seconds after it is opened.
  const lagging = new Set();
  let next = Math.max(100, ...Object.keys(issues).map(Number)) + 1;
  const page = (items, number) => JSON.stringify(items.slice((number - 1) * 100, number * 100));
  const gh = (args, input) => {
    calls.push({ args, input });
    assert.equal(args[0], 'api', 'every call is a REST call');
    assert.ok(!args.includes('graphql'), 'no GraphQL');
    const line = args.join(' ');
    const labelList = line.match(/^api repos\/o\/r\/labels\?per_page=100&page=(\d+)$/);
    if (labelList) return page(labels, Number(labelList[1]));
    const pullList = line.match(/^api repos\/o\/r\/pulls\?state=open&per_page=100&page=(\d+)$/);
    if (pullList) return page(pulls.map((pull, n) => ({ number: 900 + n, html_url: `https://example.test/pull/${900 + n}`, ...pull, head: { sha: `head-${900 + n}` } })), Number(pullList[1]));
    const pullFiles = line.match(/^api repos\/o\/r\/pulls\/(\d+)\/files\?per_page=100&page=(\d+)$/);
    if (pullFiles) return page((pulls[Number(pullFiles[1]) - 900]?.files ?? []).map(file => (typeof file === 'string' ? { filename: file, status: 'added' } : file)), Number(pullFiles[2]));
    const content = line.match(/^api -H Accept: application\/vnd\.github\.raw repos\/o\/r\/contents\/(\S+)\?ref=(\S+)$/);
    if (content) {
      const path = content[1].split('/').map(decodeURIComponent).join('/');
      const ref = decodeURIComponent(content[2]);
      const tree = ref === 'main' ? main : pulls[Number(ref.replace(/^head-/, '')) - 900]?.head ?? {};
      if (tree === undefined) return '';
      if (!Object.hasOwn(tree, path)) throw Object.assign(new Error('gh: Not Found (HTTP 404)'), { stderr: 'gh: Not Found (HTTP 404)' });
      if (tree[path] instanceof Error) throw tree[path];
      return tree[path];
    }
    const list = line.match(/^api repos\/o\/r\/issues\?state=open&labels=([^&]+)&per_page=100&page=(\d+)$/);
    if (list) {
      const wanted = list[1].split(',').map(decodeURIComponent);
      const open = Object.entries(issues).filter(([number, issue]) => !lagging.has(Number(number)) && issue.state === 'open' && wanted.every(name => issue.labels.includes(name)))
        .map(([number, issue]) => ({ number: Number(number), title: issue.title, body: issue.body, labels: issue.labels.map(name => ({ name })), html_url: `https://example.test/${number}` }));
      return page(open, Number(list[2]));
    }
    const read = line.match(/^api repos\/o\/r\/issues\/(\d+)$/);
    if (read) {
      const number = Number(read[1]);
      if (pulls[number - 900]) return JSON.stringify({ number, id: number + 10000, state: 'open', title: '', body: pulls[number - 900].body, labels: [], comments: 0, html_url: `https://example.test/pull/${number}`, pull_request: {} });
      const issue = issues[number];
      if (!issue) throw Object.assign(new Error('gh: Not Found (HTTP 404)'), { stderr: 'gh: Not Found (HTTP 404)' });
      return JSON.stringify({ number, id: number + 10000, ...(issue.pull ? { pull_request: {} } : {}), state: issue.state, title: issue.title, body: issue.body, labels: issue.labels.map(name => ({ name })), comments: issue.comments.length, html_url: `https://example.test/${read[1]}` });
    }
    const edges = line.match(/^api repos\/o\/r\/issues\/(\d+)\/dependencies\/blocked_by\?per_page=100&page=(\d+)$/);
    if (edges) return page((issues[edges[1]].blockedBy ?? []).map(number => ({ number, id: number + 10000 })), Number(edges[2]));
    const data = input === undefined ? undefined : JSON.parse(input);
    const edge = line.match(/^api --method POST repos\/o\/r\/issues\/(\d+)\/dependencies\/blocked_by --input -$/);
    if (edge) {
      assert.equal(typeof data.issue_id, 'number', 'an edge names its blocker by its database id');
      (issues[edge[1]].blockedBy ??= []).push(data.issue_id - 10000);
      return '{}';
    }
    if (line === 'api --method POST repos/o/r/issues --input -') {
      const number = next++;
      issues[number] = { title: data.title, body: data.body, labels: data.labels, state: 'open', comments: [] };
      return JSON.stringify({ number, html_url: `https://example.test/${number}` });
    }
    const close = line.match(/^api --method PATCH repos\/o\/r\/issues\/(\d+) --input -$/);
    if (close && data.state) { issues[close[1]].state = data.state; issues[close[1]].state_reason = data.state_reason; return '{}'; }
    const edit = line.match(/^api --method PATCH repos\/o\/r\/issues\/(\d+) --input -$/);
    if (edit) { issues[edit[1]].body = data.body; return '{}'; }
    const labelled = line.match(/^api --method POST repos\/o\/r\/issues\/(\d+)\/labels --input -$/);
    if (labelled) { issues[labelled[1]].labels.push(...data.labels.filter(name => !issues[labelled[1]].labels.includes(name))); return '[]'; }
    const comment = line.match(/^api --method POST repos\/o\/r\/issues\/(\d+)\/comments --input -$/);
    if (comment) { issues[comment[1]].comments.push(data.body); return JSON.stringify({ html_url: `https://example.test/${comment[1]}#c` }); }
    throw new Error(`unexpected call: ${line}`);
  };
  // This stand-in shows every issue at once unless told to lag, so a filing need not wait for it.
  gh.settle = () => {};
  return { gh, calls, issues, lagging, pulls };
};
