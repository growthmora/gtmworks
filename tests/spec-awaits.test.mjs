import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';

// A web-first assertion (a locator's or a page's `toBeVisible`, `toHaveText`, …) waits and retries, so it is a promise: one
// not awaited checks nothing and its failure is lost. first-run.spec.ts's "Invite link for" check was one (#2956, #2939).
// Every such assertion that starts a statement is awaited.
const webFirst = ['toBeVisible', 'toBeHidden', 'toHaveText', 'toContainText', 'toHaveCount', 'toHaveAttribute', 'toBeFocused',
 'toBeEnabled', 'toBeDisabled', 'toBeChecked', 'toHaveValue', 'toHaveValues', 'toHaveURL', 'toHaveTitle', 'toHaveClass', 'toHaveCSS',
 'toBeEditable', 'toBeEmpty', 'toBeAttached', 'toBeInViewport', 'toHaveScreenshot', 'toHaveId', 'toHaveJSProperty', 'toHaveRole',
 'toHaveAccessibleName', 'toHaveAccessibleDescription'];
// A statement that is only the assertion, read whole by the TypeScript parser so one written over several lines is read too.
// An assertion awaited, returned or handed to an awaited `Promise.all` is no statement of its own, so it passes.
const expectCall = node => ts.isCallExpression(node) && (ts.isIdentifier(node.expression) ? node.expression.text === 'expect'
 : ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression)
  && node.expression.expression.text === 'expect' && node.expression.name.text === 'soft');
const webFirstCall = node => {
 if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || !webFirst.includes(node.expression.name.text)) return false;
 let target = node.expression.expression;
 if (ts.isPropertyAccessExpression(target) && target.name.text === 'not') target = target.expression;
 return expectCall(target);
};
const unawaited = (path, text) => {
 const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
 const found = [];
 const visit = node => {
  if (ts.isExpressionStatement(node) && webFirstCall(node.expression))
   found.push(`${path}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${node.getText().replace(/\s+/g, ' ').slice(0, 160)}`);
  ts.forEachChild(node, visit);
 };
 visit(file);
 return found;
};
const specs = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
 entry.isDirectory() ? specs(`${dir}/${entry.name}`) : entry.name.endsWith('.spec.ts') ? [`${dir}/${entry.name}`] : []);

test('every web-first assertion a spec starts a statement with is awaited', () => {
 assert.deepEqual(specs('tests').flatMap(path => unawaited(path, readFileSync(path, 'utf8'))), []);
});

test('the check finds an assertion that is not awaited, over one line or several, and passes one that is', () => {
 const found = body => unawaited('probe.spec.ts', `test('probe', async () => {\n${body}\n});`).length;
 assert.equal(found(' expect(dialog.getByLabel(`Invite link for ${labelOne}`)).toBeVisible();'), 1);
 assert.equal(found(' expect(\n  dialog.getByLabel(`Invite link`)\n ).toBeVisible();'), 1);
 assert.equal(found(' expect.soft(page.locator(`p`)).not.toHaveText(`x`);'), 1);
 assert.equal(found(' await expect(dialog.getByLabel(`Invite link for ${labelOne}`)).toBeVisible();'), 0);
 assert.equal(found(' await expect(\n  dialog.getByLabel(`Invite link`)\n ).toBeVisible();'), 0);
 assert.equal(found(' await Promise.all([expect(a).toBeVisible(), expect(b).toBeHidden()]);'), 0);
 assert.equal(found(' const shown = () => { return expect(a).toBeVisible(); };'), 0);
 assert.equal(found(' expect(first).toMatch(/code/);'), 0);
});
