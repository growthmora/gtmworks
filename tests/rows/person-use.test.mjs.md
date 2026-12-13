file: `person-use.test.mjs`
promise: An automatic update waits for a quiet hour, so the proxy counts only a person's own action as use (#2889): a request that writes and the browser's own navigation to a page are use; a fetch GET, a stream, a HEAD, a prefetch, a frame or an image (an open tab that only polls) are not.
runtime: 0.1 s
also guarded by: install-quiet.spec.ts (the real proxy (`proxy.ts`) and the page's own mark)
decision: new
