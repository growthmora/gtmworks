// A Vitest reporter (#3690): it keeps $LEDGER/components-unfinished.json, the component test files that have started and
// not ended, rewritten as each starts and ends. Vitest writes its JSON report only when its run ends, so a `components`
// step stopped at its limit (scripts/ci-fast.mjs) had nothing that named what hung; this list, read by `Full suite after
// merge` (scripts/full-suite-tickets.mjs), names each such file as a failing test. The file is what is named, not a test:
// the browser sends its tests' events in batches, so a test that blocks the page is never reported started, and the test
// reported last (kept beside the file, with the suites it sits in and its line) may be one that had passed before it.
// The fast step names it beside its other reporters: vitest run --reporter=./scripts/vitest-unfinished.mjs ...

import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const FILE = 'components-unfinished.json';

/** The names of the suites a test sits in, outermost first, then its own. */
const names = test => {
  const out = [test.name];
  for (let node = test.parent; node && node.type === 'suite'; node = node.parent) out.unshift(node.name);
  return out;
};

export default class Unfinished {
  // The ledger folder is $LEDGER, which scripts/ci-fast.mjs sets; a test names its own.
  constructor({ ledger = process.env.LEDGER } = {}) {
    this.file = ledger ? join(ledger, FILE) : undefined;
    // By file, in the order they started: the file, and the last of its tests reported started.
    this.running = new Map();
  }

  // Written before any file runs, so a step stopped while Vitest starts leaves a list too (an empty one).
  onInit() { this.write(); }

  // In browser mode a file is reported queued by the page that loads it (the tester's onCollectStart), so a file still
  // waiting for a page is never listed: only one that started.
  onTestModuleQueued(module) { this.running.set(module.moduleId, { file: module.relativeModuleId }); this.write(); }

  onTestCaseReady(test) {
    const entry = this.running.get(test.module.moduleId);
    if (!entry) return;
    const line = test.location?.line;
    entry.last = { names: names(test), ...(line ? { line } : {}) };
    this.write();
  }

  onTestModuleEnd(module) { this.running.delete(module.moduleId); this.write(); }

  /** The files still running, in the order they started. */
  list() { return [...this.running.values()]; }

  // Whole or not at all: the step is killed at its limit, maybe while this writes, so a new list replaces the old at once.
  write() {
    if (!this.file) return;
    writeFileSync(`${this.file}.next`, `${JSON.stringify(this.list())}\n`);
    renameSync(`${this.file}.next`, this.file);
  }
}
