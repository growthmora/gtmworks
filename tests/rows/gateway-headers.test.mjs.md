file: `gateway-headers.test.mjs`
promise: The install's own gateway image, given the file it serves (`scripts/install-nginx.conf`), passes a page whose answer head is past nginx's default buffer (8 KB) whole, through the plain location, an unbuffered stream, an upgradable one and the Auth, REST and Storage locations, never a 502 "upstream sent too big header" (#3788).
promise: The `Link` header React writes on a page is held to 1000 bytes, not Next's 6000 (#3788).
runtime: 1.3 s
also guarded by: pair-gateway.test.mjs
decision: new
