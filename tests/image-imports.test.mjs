import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { basename, posix } from 'node:path';
import ts from 'typescript';

// #4903: lib/company-alert-push.mjs began to import a file of the Plan board Add-on that the Dockerfile, which copies the
// Add-on's files one by one, did not name. Every check of the pull request ran from the checkout, where the file is, so
// only the merge queue's `boot` job saw the worker die at start. This reads the Dockerfile instead of building the image.

/** The files the app image holds from the checkout: its path in the image (under /app) to its path here. */
function imageFiles(dockerfile) {
  const runner = dockerfile.slice(dockerfile.search(/^FROM \S+ AS runner$/m));
  const files = new Map();
  for (const [, words] of runner.matchAll(/^COPY --from=build (?:--\S+ )*(.+)$/gm)) {
    const paths = words.trim().split(/\s+/);
    const target = paths.pop();
    for (const path of paths) {
      const source = path.replace(/^\/app\//, '');
      // What `npm run build` writes is not in a checkout; the files it traces are not counted on here.
      if (source.startsWith('.next/')) continue;
      const found = globSync(source);
      assert.ok(found.length, `the Dockerfile copies ${source}, which is not in the checkout`);
      for (const one of found) {
        // As COPY does: a folder's contents go into the target, a file under a target that ends in / or to that very name.
        if (!statSync(one).isDirectory()) files.set(posix.join(target, target.endsWith('/') ? basename(one) : ''), one);
        else for (const file of globSync(`${one}/**/*`)) if (!statSync(file).isDirectory()) files.set(posix.join(target, posix.relative(one, file)), file);
      }
    }
  }
  return files;
}

/** The relative files a module imports, re-exports, imports as it runs or requires, by the names it writes them with. */
function relativeImports(file) {
  const names = [];
  const visit = node => {
    const name = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
      : ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText() === 'require') ? node.arguments[0]
      : undefined;
    if (name && ts.isStringLiteralLike(name) && /^\.\.?\//.test(name.text)) names.push(name.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS));
  return names;
}

const isModule = path => /\.(?:mjs|cjs|js)$/.test(path);
// What the image runs: the worker, the web server and the other scripts, with lib/ whole, and the script that writes a main
// build's install files. Of the installer's copy of lib/ it runs these two (scripts/get.sh, scripts/install.sh).
const isRun = path => isModule(path) && (/^(?:worker|lib|scripts|release-source\/scripts)\//.test(path)
  || ['install/lib/install-env.mjs', 'install/lib/engine/plugin-package-write.mjs'].includes(path));

/** Each import, followed from what the image runs, whose file the image does not hold. */
function missingImports(dockerfile) {
  const files = imageFiles(dockerfile);
  const reached = new Set([...files.keys()].filter(isRun));
  const missing = [];
  for (const path of reached) {
    if (!isModule(path)) continue;
    for (const name of relativeImports(files.get(path))) {
      const wanted = posix.join(posix.dirname(path), name);
      if (files.has(wanted)) reached.add(wanted);
      else missing.push(`/app/${path} imports /app/${wanted}`);
    }
  }
  return { missing, reached };
}

const dockerfile = readFileSync('Dockerfile', 'utf8');

test('the app image holds every file the worker, the web server and its other scripts import', () => {
  const { missing, reached } = missingImports(dockerfile);
  for (const path of ['worker/index.mjs', 'scripts/web-server.mjs', 'release-source/scripts/release-assets.mjs', 'install/lib/install-env.mjs', 'install/lib/engine/plugin-package-write.mjs'])
    assert.ok(reached.has(path), `${path} is read`);
  assert.deepEqual(missing, [], 'copy each into the image, in the Dockerfile');
});

test('a file left out of the Dockerfile is named with the file that imports it, however far down the imports it is', () => {
  const without = path => {
    assert.ok(existsSync(path) && dockerfile.includes(`/app/${path} `), `the Dockerfile copies ${path}`);
    return missingImports(dockerfile.replaceAll(`/app/${path} `, '')).missing;
  };
  assert.ok(without('addons/plan-board/public/page/note-words.js').includes('/app/lib/company-alert-push.mjs imports /app/addons/plan-board/public/page/note-words.js'));
  assert.ok(without('addons/plan-board/public/markdown.js').includes('/app/addons/plan-board/comments.mjs imports /app/addons/plan-board/public/markdown.js'));
  // One the web server imports as it runs, inside a function.
  assert.ok(without('scripts/web-requests.mjs').includes('/app/scripts/web-server.mjs imports /app/scripts/web-requests.mjs'));
});
