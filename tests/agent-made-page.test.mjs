import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageDocument } from '../lib/agent-made-page.mjs';

// #1489, #4565: the document an Agent's page is drawn in. What it lets out, and what it does not, is proved in a browser:
// components/agent-made-page.test.tsx.
const inner=document=>{ const [before,after]=JSON.parse(/const \[before,after\]=(\[".*"\]),key=/s.exec(document)[1]); return before+'"k"'+after; };

test("an Agent's page is written inside a frame of its own, both under one policy that asks for nothing", () => {
 const page = pageDocument('<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src *"></head></html>', {title:'A "plan" </title><script>x</script>'});
 const policy = /^<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none';[^"]*connect-src 'none'; frame-src 'none';[^"]*form-action 'none'/;
 assert.match(page, policy);
 assert.match(page, /frame\.setAttribute\('sandbox','allow-scripts'\)/);
 const written = inner(page);
 assert.match(written, policy);
 assert.equal(written.match(/<!doctype/gi).length, 1);
 // The page comes last, after the policy and gtmworks's own lines.
 assert.ok(written.indexOf('document.currentScript.remove()') < written.indexOf('content="default-src *"'));
});

test("nothing an Agent writes ends the script that holds its page, nor a colour the style", () => {
 const wrote = '<p>$& $1 </script><script>parent.x=1</script><!-- <script> \u2028 "\\';
 const page = pageDocument(wrote, {title:'x',look:{'--card':'red}</style><b>','--accent':'#2CC3AE'},font:'Inter, "Plex"'});
 assert.equal(page.match(/<\/script>/g).length, 1);
 assert.ok(inner(page).endsWith(wrote));
 assert.match(inner(page), /color-scheme:dark;--accent:#2CC3AE\}/);
 assert.match(inner(page), /font-family:Inter, "Plex"/);
});
