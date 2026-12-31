// The gateway's file while two versions of the pages run (#4495, ADR 0088), made from the one the install serves with
// (scripts/install-nginx.conf), which names the web process by the install's own name for it, `web`. Compose gives both
// versions that name, so each file made here names a container instead:
//
//   one version    `pagesRoute(base,{serving})`: every request goes to that container. While a new version is checked in
//                  private, this is what keeps every visitor from it.
//   two versions   `pagesRoute(base,{serving,kept,keptBuild})`: every request goes to `serving`, the one that holds
//                  (lib/holding.mjs), but what an open page of the other build asks its own build for: its files
//                  (`?dpl=`), its reads of a page and Server Actions (`x-deployment-id`) and its one socket
//                  (lib/page-open.mjs). Each is the other's backup: a request that finds nothing listening goes there,
//                  and one that was sent is never sent again unless it only reads (nginx's own rule for a write).
//
// A build neither of them is (a page open since an earlier release, on a computer that slept) is answered by the serving one,
// as after every update: Next loads that page again as the person goes on.

/**
 * An open page's one socket (lib/page-open.mjs) goes to the build it names, and every other socket to `rest`: the rule of
 * an install and of the isolated pair handoff proof (scripts/pair-routing.mjs), as nginx's map into `variable`.
 * @param {string} variable @param {string} rest @param {[build: string, to: string][]} builds
 */
export const pageSocketMap = (variable, rest, builds) =>
  `map "$uri $arg_dpl" ${variable} { default ${rest};${builds.map(([build, to]) => ` "/api/page-open ${build}" ${to};`).join('')} }\n`;

const web = 'set $web web:3000;';
const pageLocation = `location / { ${web} proxy_pass http://$web; }`;
const boardLocation = 'location ~ ^/c/[a-z0-9-]+/(hermes|plan/addon)(/|$) {';
const container = /** @param {unknown} name */ name => typeof name === 'string' && /^[a-z0-9][a-z0-9_.-]{0,127}$/i.test(name) && name !== 'web';

/**
 * @param {string} base the gateway's file as the release has it
 * @param {{serving:string,kept?:string|null,keptBuild?:string|null}} route container names, and the kept one's build (lib/build-identity.mjs)
 */
export function pagesRoute(base, { serving, kept = null, keptBuild = null }) {
  if (!base.includes(pageLocation) || !base.includes(boardLocation)) throw new Error("the gateway's file does not have the locations the pages are served by");
  if (!container(serving)) throw new Error('the serving container is not named');
  if (!kept) return base.replaceAll(web, `set $web ${serving}:3000;`);
  if (!container(kept) || kept === serving) throw new Error('the kept container is not named, or is the serving one');
  if (!keptBuild || !/^[A-Za-z0-9_-]{4,128}$/.test(keptBuild)) throw new Error('the build of the kept pages is not known');
  // Both names are asked again while nginx runs, so a gateway that starts while one of them is stopped still serves, and a
  // container that came back at another address is found. 30 seconds, not less: nginx gives up a request, backup and all, when
  // the addresses change under it, as they do the moment a container stops.
  const upstream = (/** @type {string} */ name, /** @type {string} */ first, /** @type {string} */ backup) =>
    `upstream ${name} { zone ${name} 64k; server ${first}:3000 resolve max_fails=1 fail_timeout=2s; server ${backup}:3000 resolve backup; }\n`;
  const head = 'resolver 127.0.0.11 valid=30s;\nproxy_connect_timeout 1s;\n'
    + upstream('pages_serving', serving, kept) + upstream('pages_kept', kept, serving)
    + 'map $http_x_deployment_id $pages_build { "" $arg_dpl; default $http_x_deployment_id; }\n'
    + `map $pages_build $pages_page { default pages_serving; "${keptBuild}" pages_kept; }\n`
    + pageSocketMap('$pages_socket', 'pages_serving', [[keptBuild, 'pages_kept']]);
  // The Plan board's files are named by the Add-on's version and the Device app's by what they hold (#5783), and each version
  // has its own alone: one the serving version does not have is asked of the kept one.
  const ownFiles = 'location ~ ^/(c/[a-z0-9-]+/plan/addon/assets|_next/static/device)/ { set $web pages_serving; proxy_next_upstream error timeout http_404; proxy_pass http://$web; }\n    ';
  return head + base
    .replace(pageLocation, 'location / { set $web $pages_page; proxy_pass http://$web; }')
    .replace(boardLocation, `${ownFiles}${boardLocation}`)
    .replaceAll(web, 'set $web $pages_socket;');
}
