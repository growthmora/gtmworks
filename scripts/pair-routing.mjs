// The gateway's routing of the isolated pair handoff proof (#3502, #3526, scripts/check-install-pair-handoff.mjs): the
// nginx file each switch, failure case and broken fixture writes into the install's gateway, made from the served one
// (scripts/install-nginx.conf). Kept apart from the proof so tests/pair-gateway.test.mjs drives the gateway's own image
// with the very file a run writes (#3651).

// Every routing of the run, the served one included while the run lasts, writes the gateway's own log of each request:
// when, from which address, the method and path (never the query but the run's own `pair` marker and a build's
// identity), which container answered and how. It names the owner of each synthetic identifier the run makes, and every
// request a candidate makes through the gateway (#3523). Nothing secret is in it. Each request's own id, nginx's
// `$request_id`, is logged and answered to the browser (`X-Pair-Request`), so a browser's request is matched with its own
// line and destination, never with a neighbour's by its time (#3532). The id goes on to the process the request reaches
// (`X-Pair-Request`), which sends it on the owner read its render makes (`x-gtmworks-render`, lib/open-turns-read.mjs), and
// that read's line logs it, so a render is matched with its own owner read (#3591).
export const pairLogFile='/var/log/nginx/pair-proof.log';
// The bytes sent to each destination nginx tried (`$upstream_bytes_sent`, in the order of `$upstream_addr`) tell a write
// tried on a dead candidate it never reached from one sent to it and then sent again (#3526). A line is written when its
// request ends; `$request_time` (seconds, ms precision) gives when it began, so a request is placed by its start.
// Each destination's own times (#3672), in the order of `$upstream_addr`: when its connection was made, when its answer's
// head came and when its answer ended, from when nginx began trying it, so a page's wait is split into the time a failed
// candidate held it and the time A then took to draw it.
const logFormat=`log_format pair_proof '$msec|$remote_addr|$request_method|$uri|$arg_pair|$upstream_addr|$status|$http_x_deployment_id|$arg_dpl|$http_next_action|$http_upgrade|$request_id|$upstream_bytes_sent|$request_time|$http_x_gtmworks_render|$upstream_connect_time|$upstream_header_time|$upstream_response_time';\n`;
// A request the run marks `slow-<bytes>-` is answered at that many bytes a second, so its reply is still arriving when the
// routing changes (a delayed reply, #3525); every other request at the gateway's own pace. A page part so marked goes
// through its own internal location that buffers it (routedConf), since a page's answer asks for none
// (`X-Accel-Buffering: no`, next.config.mjs) and nginx paces only what it buffers; the served routing gets the same
// location for the run (slowServed).
const slowReplies='map $arg_pair $pair_rate { ~^slow-(?<pair_slow>[0-9]+)- $pair_slow; default 0; }\n';
export const logged=(/** @type {string} */ conf)=>`${logFormat}${slowReplies}${conf.replace('    listen 8080;\n',`    listen 8080;\n    access_log ${pairLogFile} pair_proof;\n    limit_rate $pair_rate;\n    add_header X-Pair-Request $request_id always;\n    proxy_set_header X-Pair-Request $request_id;\n`)}`;
/** The gateway's file for a pair (#3523, #3525). The owner, A's web container, keeps every API route, stream and socket
 * (`/api/`, `/mcp`, the Screen's and boards' sockets, the Conversation's live read, the Hermes dashboard and the Plan
 * board Add-on's gate): a page process takes none. A page part (a document, its RSC reads and Server Actions, its files)
 * goes to the build its document names (`x-deployment-id`, or `?dpl=` on a file), a request naming none to `page`, and
 * one naming a build no generation serves is refused, 421, never answered by another build.
 * A candidate that fails never leaves a page part unanswered (#3526): whenever page parts go to a candidate, they go to
 * it with A as the backup of one upstream, so a request the candidate cannot take is taken by A, request by request,
 * until the install is routed back. A connection is given 100 ms on the install's own bridge (a killed container's
 * address drops every packet), and a request goes on to A only when nginx may send it again: a read, or a write it never
 * sent (`proxy_next_upstream`'s default keeps a write it sent to the candidate there, so a write is never sent twice).
 * A request naming a build has no backup: no other build answers it. `page` is the address the gate validated, so a
 * name another container takes later is never what serves.
 * A request the run marks `stream-` goes through a location that streams its body to the page process as it arrives
 * (`proxy_request_buffering off`), so a write can be in flight on the candidate when it fails (#3526); every other
 * request is read whole by the gateway first, as nginx does by default.
 * Options for the adverse cases and broken fixtures: `failover` false (no backup: a dead candidate's pages go
 * unanswered), `resend` (a write sent to the candidate sent again to A: a blind resend), `byIdentity` false (every page
 * part to `page`, whatever build drew it), `failClosed` false (an unknown identity to `page`), `apiTo` (the API to
 * another container), `staticTo` (every file to one container: a mixed pair) and `deadAddon` (the Add-on's gate routed
 * nowhere).
 * @param {string} servedConf the served routing, scripts/install-nginx.conf
 * @param {{page:string,builds?:Record<string,string>,failover?:boolean,resend?:boolean,byIdentity?:boolean,failClosed?:boolean,apiTo?:string|null,staticTo?:string|null,deadAddon?:boolean}} routing */
export function routedConf(/** @type {string} */ servedConf,{page,builds={},failover=page!=='web',resend=false,byIdentity=true,failClosed=true,apiTo=null,staticTo=null,deadAddon=false}) {
 const current=failover?'pair_page':`${page}:3000`;
 const known=byIdentity?Object.entries(builds).filter(([id])=>id).map(([id,host])=>`    "${id}" ${host}:3000;\n`).join(''):'';
 const maps=`map $http_x_deployment_id $pair_identity { "" $arg_dpl; default $http_x_deployment_id; }\n`
  +`map $pair_identity $pair_page {\n    "" ${current};\n${known}    default ${byIdentity&&failClosed?'refused':current};\n}\n`;
 let conf=`${failover?`upstream pair_page { server ${page}:3000 max_fails=1 fail_timeout=10s; server web:3000 backup; }\n`:''}${maps}${servedConf}`;
 const pageParts=`proxy_connect_timeout 100ms; proxy_http_version 1.1; proxy_next_upstream error timeout http_502 http_503 http_504${resend?' non_idempotent':''};`;
 conf=conf.replace('location / { set $web web:3000; proxy_pass http://$web; }',
  `location /api/ { set $web ${apiTo??'web'}:3000; proxy_pass http://$web; }\n    location /mcp { set $web web:3000; proxy_pass http://$web; }\n    location ^~ /pair-slow/ { internal; ${pageParts} rewrite ^/pair-slow(.*)$ $1 break; proxy_ignore_headers X-Accel-Buffering; proxy_pass http://$pair_page; }\n    location ^~ /pair-stream/ { internal; ${pageParts} proxy_request_buffering off; rewrite ^/pair-stream(.*)$ $1 break; proxy_pass http://$pair_page; }\n    location / { ${pageParts} if ($pair_page = refused) { return 421; } if ($arg_pair ~ ^slow-) { rewrite ^(.*)$ /pair-slow$1 last; } if ($arg_pair ~ ^stream-) { rewrite ^(.*)$ /pair-stream$1 last; } proxy_pass http://$pair_page; }`);
 if(deadAddon) conf=conf.replace(/location ~ \^\/c\/\[a-z0-9-\]\+\/\(hermes\|plan\/addon\)\(\/\|\$\) \{\n        set \$web web:3000;/,
  'location ~ ^/c/[a-z0-9-]+/(hermes|plan/addon)(/|$) {\n        set $web 127.0.0.1:9;');
 if(staticTo) conf=conf.replace('    location / {',`    location /_next/static/ { set $web ${staticTo}:3000; proxy_pass http://$web; }\n    location / {`);
 return logged(conf);
}
/** The served routing with the run's slow location: what it serves is unchanged but for a `slow-` marked request. */
export const slowServed=(/** @type {string} */ conf)=>conf.replace('location / { set $web web:3000; proxy_pass http://$web; }',
 'location ^~ /pair-slow/ { internal; set $web web:3000; rewrite ^/pair-slow(.*)$ $1 break; proxy_ignore_headers X-Accel-Buffering; proxy_pass http://$web; }\n    location / { if ($arg_pair ~ ^slow-) { rewrite ^(.*)$ /pair-slow$1 last; } set $web web:3000; proxy_pass http://$web; }');
