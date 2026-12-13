import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// A web-first assertion (a locator's or a page's `toBeVisible`, `toHaveText`, …) waits and retries, so it is a promise: one
// not awaited checks nothing and its failure is lost. first-run.spec.ts's "Invite link for" check was one (#2956, #2939).
// Every such assertion that starts a statement is awaited.
const webFirst = ['toBeVisible', 'toBeHidden', 'toHaveText', 'toContainText', 'toHaveCount', 'toHaveAttribute', 'toBeFocused',
 'toBeEnabled', 'toBeDisabled', 'toBeChecked', 'toHaveValue', 'toHaveValues', 'toHaveURL', 'toHaveTitle', 'toHaveClass', 'toHaveCSS',
 'toBeEditable', 'toBeEmpty', 'toBeAttached', 'toBeInViewport', 'toHaveScreenshot', 'toHaveId', 'toHaveJSProperty', 'toHaveRole',
 'toHaveAccessibleName', 'toHaveAccessibleDescription'];
const unawaited = new RegExp(`^\\s*expect(?:\\.soft)?\\(.*\\)\\.(?:not\\.)?(?:${webFirst.join('|')})\\(`);
const specs = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
 entry.isDirectory() ? specs(`${dir}/${entry.name}`) : entry.name.endsWith('.spec.ts') ? [`${dir}/${entry.name}`] : []);

test('every web-first assertion a spec starts a statement with is awaited', () => {
 const found = specs('tests').flatMap(path => readFileSync(path, 'utf8').split('\n')
  .flatMap((line, at) => unawaited.test(line) ? [`${path}:${at + 1}: ${line.trim()}`] : []));
 assert.deepEqual(found, []);
});

test('the check finds an assertion that is not awaited, and passes one that is', () => {
 assert.ok(unawaited.test(' expect(dialog.getByLabel(`Invite link for ${labelOne}`)).toBeVisible();'));
 assert.ok(!unawaited.test(' await expect(dialog.getByLabel(`Invite link for ${labelOne}`)).toBeVisible();'));
 assert.ok(!unawaited.test(' expect(first).toMatch(/code/);'));
});
