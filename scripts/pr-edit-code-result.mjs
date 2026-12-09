// A step of the required `check` (.github/workflows/ci.yml, #2407): a title or body edited alone runs no suite, so its
// green must rest on the commit's code result, not hide it. Every check run on the commit is read (the checks API,
// filter=all); this run's own are left out, an edit run's suite jobs are skipped and count as nothing, and for every
// judged job the newest remaining result must be completed and successful, at least one of them. A failed, cancelled or
// still-running suite fails here, so a title can never turn a code failure green. The code run's own title and body
// steps are not evidence either way: re-reading them is what this edit does.
import { readFileSync } from 'node:fs';

const runId = process.env.RUN_ID;
// The jobs `check` judges (scripts/ci-verdict.mjs), by their names in ci.yml: the integration matrix's legs and the
// install proof's one job per area carry the matrix value. The jobs that only warm a cache or judge nothing are not here.
const judged = name => /^(changes|fast|database|image|chat-open|cloud-verify|specs|integration( \([^)]*\))?)$/.test(name)
  || (name.startsWith('install-') && name !== 'install-measure');
const latest = new Map();
for (const line of readFileSync(0, 'utf8').split('\n').filter(Boolean)) {
  const check = JSON.parse(line);
  if (!judged(check.name) || check.conclusion === 'skipped') continue;
  if (runId && check.details_url?.includes(`/runs/${runId}/`)) continue;
  // A check run's id grows with every run or attempt of the job, so the newest result answers, not the list's order.
  if (!latest.has(check.name) || check.id > latest.get(check.name).id) latest.set(check.name, check);
}
const waiting = [...latest.values()].filter(check => check.status !== 'completed' || check.conclusion !== 'success');
if (latest.size === 0) {
  console.error("The commit has no finished code result for an edit to rest on: its suites ran nowhere, or none has finished.");
} else {
  for (const check of waiting) console.error(`The commit's newest ${check.name} result is ${check.status === 'completed' ? check.conclusion : check.status}, not a green suite; an edit alone cannot pass over it.`);
}
if (latest.size === 0 || waiting.length > 0) process.exit(1);
console.log(`The commit's suites are green: ${[...latest.keys()].sort().join(', ')}.`);
