import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { load } from 'js-yaml';

// #562: a cloud session's network re-signs every TLS connection with the session's own CA, which the host's Node trusts
// through NODE_EXTRA_CA_CERTS and an image build does not. The app image's builds go through scripts/docker-build.sh,
// which hands that CA to the build as a BuildKit secret when the file is there; the Dockerfile's npm steps trust it only
// while they run, so nothing of it is in the image, and a build without it (CI, a release) is the build it always was.
const root=process.cwd();
const read=path=>readFileSync(join(root,path),'utf8');

// The helper with a stand-in docker that writes its arguments, one per line.
function build(env) {
 const dir=mkdtempSync(join(tmpdir(),'docker-build-ca-'));
 try {
  mkdirSync(join(dir,'bin'));
  writeFileSync(join(dir,'bin/docker'),`#!/usr/bin/env bash\nprintf '%s\\n' "$@" > "${dir}/args"\n`);
  chmodSync(join(dir,'bin/docker'),0o755);
  const ca=join(dir,'ca.crt');
  writeFileSync(ca,'-----BEGIN CERTIFICATE-----\n');
  const result=spawnSync('bash',[join(root,'scripts/docker-build.sh'),'-q','-t','gtmworks:ci','.'],{encoding:'utf8',
   env:{PATH:`${join(dir,'bin')}:/usr/bin:/bin`,...env(ca,dir)}});
  assert.equal(result.status,0,result.stderr);
  return readFileSync(join(dir,'args'),'utf8').trim().split('\n').map(arg=>arg.replaceAll(dir,'<dir>'));
 } finally { rmSync(dir,{recursive:true,force:true}); }
}

test('the helper hands the CA the host trusts to the build as a secret, and only when that file is there',()=>{
 assert.deepEqual(build(ca=>({NODE_EXTRA_CA_CERTS:ca})),['build','--secret','id=build-ca,src=<dir>/ca.crt','-q','-t','gtmworks:ci','.']);
 // No CA, an empty name or a missing file: the plain build CI and a release run.
 for(const env of [()=>({}),()=>({NODE_EXTRA_CA_CERTS:''}),(_,dir)=>({NODE_EXTRA_CA_CERTS:join(dir,'missing.crt')})])
  assert.deepEqual(build(env),['build','-q','-t','gtmworks:ci','.']);
});

// #3629: a cloud session reaches HTTPS hosts only through its own proxy on the host's 127.0.0.1, which a build's own
// network cannot reach, so the app image's fonts could not be fetched. Only the HTTPS proxy goes to the build: the
// session's proxy answers plain HTTP with 405, which made apt in the sandbox image exit 100.
test('the helper builds on the host network with the HTTPS proxy and no-proxy list only when a proxy is set, and never hands over an HTTP proxy',()=>{
 const proxy='http://127.0.0.1:41131';
 const noProxy='localhost,127.0.0.1,registry.npmjs.org';
 const withProxy=['--network','host','--build-arg',`HTTPS_PROXY=${proxy}`,'--build-arg',`https_proxy=${proxy}`,'--build-arg',`NO_PROXY=${noProxy}`,'--build-arg',`no_proxy=${noProxy}`];
 // Either spelling of the variables, and an HTTP proxy beside them that the build never gets.
 for(const env of [{HTTPS_PROXY:proxy,NO_PROXY:noProxy},{https_proxy:proxy,no_proxy:noProxy},{HTTPS_PROXY:proxy,NO_PROXY:noProxy,HTTP_PROXY:proxy,http_proxy:proxy}])
  assert.deepEqual(build(()=>env),['build',...withProxy,'-q','-t','gtmworks:ci','.']);
 // With the CA too: the secret first, then the proxy.
 assert.deepEqual(build(ca=>({NODE_EXTRA_CA_CERTS:ca,HTTPS_PROXY:proxy,NO_PROXY:noProxy})),['build','--secret','id=build-ca,src=<dir>/ca.crt',...withProxy,'-q','-t','gtmworks:ci','.']);
 // This host's daemon named by its socket is this host's too.
 assert.deepEqual(build(()=>({HTTPS_PROXY:proxy,NO_PROXY:noProxy,DOCKER_HOST:'unix:///var/run/docker.sock'})),['build',...withProxy,'-q','-t','gtmworks:ci','.']);
 // No HTTPS proxy (CI, a release), an empty one, or an HTTP proxy alone: the plain build on the build's own network. So
 // is a build by the install lane's machine (#3638's review): its host network is a container's, with no proxy on its
 // 127.0.0.1, and its builds keep the network they had.
 for(const env of [{},{HTTPS_PROXY:''},{HTTP_PROXY:proxy,http_proxy:proxy,NO_PROXY:noProxy},{HTTPS_PROXY:proxy,NO_PROXY:noProxy,DOCKER_HOST:'tcp://127.0.0.1:2375'}])
  assert.deepEqual(build(()=>env),['build','-q','-t','gtmworks:ci','.']);
});

test('every npm step of the Dockerfile trusts the build CA only while it runs, and the image keeps nothing of it',()=>{
 const dockerfile=read('Dockerfile');
 const runs=dockerfile.replace(/\\\n/g,' ').split('\n').filter(line=>/^RUN\b/.test(line));
 const npm=runs.filter(line=>/\bnpm (ci|run build)\b/.test(line));
 // Both dependency installs and the build, which also fetches the Google fonts.
 assert.equal(npm.length,3,npm.join('\n'));
 for(const line of npm) {
  assert.match(line,/^RUN --mount=type=secret,id=build-ca\s/,line);
  // A build given no secret has no file there and sets nothing.
  assert.match(line,/if \[ -f \/run\/secrets\/build-ca \]; then export NODE_EXTRA_CA_CERTS=\/run\/secrets\/build-ca; fi;/,line);
 }
 // No image setting names the CA or a proxy: the secret is mounted for one step and never written to a layer.
 for(const line of dockerfile.split('\n').filter(line=>/^(ENV|ARG|COPY|ADD)\b/.test(line)))
  assert.doesNotMatch(line,/build-ca|NODE_EXTRA_CA_CERTS|proxy/i,line);
});

// #1817: the Plan board Add-on is built on the host by the install lane, so its one npm step trusts the same secret.
test('the Plan board Add-on\'s npm step trusts the build CA only while it runs, and its image keeps nothing of it',()=>{
 const dockerfile=read('addons/plan-board/Dockerfile');
 const npm=dockerfile.split('\n').filter(line=>/^RUN\b/.test(line)&&/\bnpm (ci|run build)\b/.test(line));
 assert.equal(npm.length,1,npm.join('\n'));
 for(const line of npm) {
  assert.match(line,/^RUN --mount=type=secret,id=build-ca\s/,line);
  assert.match(line,/if \[ -f \/run\/secrets\/build-ca \]; then export NODE_EXTRA_CA_CERTS=\/run\/secrets\/build-ca; fi;/,line);
 }
 for(const line of dockerfile.split('\n').filter(line=>/^(ENV|ARG|COPY|ADD)\b/.test(line)))
  assert.doesNotMatch(line,/build-ca|NODE_EXTRA_CA_CERTS|proxy/i,line);
});

test('the app image is built through the helper wherever a script builds it from a checkout',()=>{
 const scripts=['ci.sh','scripts/ci-image.sh','scripts/proxy-stack.sh','scripts/ci-install-lib.sh','scripts/ci-install-check.sh'];
 const builds=scripts.flatMap(path=>read(path).split('\n').filter(line=>/docker(-build\.sh| build)\b/.test(line)).map(line=>({path,line})));
 // The app image's builds: a context of the checkout itself or another commit's checkout.
 // The checkout here, another commit's checkout (release_image) or the install lane's throwaway checkout of HEAD.
 const checkoutContext=/ (\.|"\$source"|"\$work\/src")( |$)/;
 const app=builds.filter(({line})=>checkoutContext.test(line));
 assert.ok(app.length>=5,JSON.stringify(app));
 for(const {path,line} of app) assert.match(line,/bash scripts\/docker-build\.sh /,`${path}: ${line}`);
 // The Plan board Add-on's image, built from its own folder by the lane and by the release areas' publish (#1817).
 const addon=builds.filter(({line})=>/addons\/plan-board/.test(line));
 assert.ok(addon.length>=2,JSON.stringify(addon));
 for(const {path,line} of addon) assert.match(line,/bash scripts\/docker-build\.sh /,`${path}: ${line}`);
});

test('the local install lane builds the app image on this host and hands it to the proof as prebuilt, as CI does',()=>{
 const lane=read('ci.sh').split('\n install)')[1].split('\n  ;;')[0];
 const build=lane.indexOf('bash scripts/docker-build.sh -q -t "$web_tag" "$work/src"');
 assert.ok(build>0,'the app image is built through the helper');
 assert.ok(build<lane.indexOf('docker save $images'),'before the images are loaded into the machine');
 // The Plan board Add-on too (#1817): built on this host through the helper from the same checkout, under the compose
 // file's tag, and loaded beside the app image so the installer neither builds it nor needs the session's CA. Only the
 // areas that install it take it, so an unrelated area is not blocked by the Add-on's build.
 const addon=lane.indexOf('bash scripts/docker-build.sh -q -t "$addon_tag" "$work/src/addons/plan-board"');
 assert.ok(addon>0,'the Add-on image is built through the helper');
 assert.ok(addon<lane.indexOf('docker save $images'),'before the images are loaded into the machine');
 assert.match(lane,/addon_tag=\$\(sed -n '\/\^  plan-board:\$\/,\/\^  \[a-z\]\/s\/\^    image: \/\/p' "\$work\/src\/docker-compose.install.yml"/);
 assert.match(lane,/images="\$images \$addon_tag"/);
 assert.match(lane,/export GTMWORKS_IMAGE_PREBUILT=true/);
 // Under the tag the compose file's web service names, which the installer runs instead of building (#411).
 assert.match(lane,/web_tag=\$\(sed -n '\/\^  web:\$\/,\/\^  \[a-z\]\/s\/\^    image: \/\/p' "\$work\/src\/docker-compose.install.yml"/);
});

test('CI builds the image as before: the workflows hand no secret to the image builds',()=>{
 for(const path of ['.github/workflows/ci.yml','.github/workflows/release.yml']) {
  const steps=Object.values(load(read(path)).jobs).flatMap(job=>job.steps??[]);
  const builds=steps.filter(step=>(step.uses??'').startsWith('docker/build-push-action@'));
  assert.ok(builds.length>0,path);
  for(const step of builds) for(const key of ['secrets','secret-files','secret-envs']) assert.equal(step.with?.[key],undefined,`${path}: ${step.name} ${key}`);
 }
});

// #3640, from #3638's review: the lane's machine cannot reach a cloud session's proxy on the host's 127.0.0.1, so an image
// a release area would build inside it (the Add-on publish_plan_board pushes, the fixed release release_image tags) is
// built on this host through the helper and loaded in, for every area that uses it, read from the proof itself.
test('the local install lane builds the Add-on and the area\'s fixed release image on this host, for every area that uses them',()=>{
 const lane=read('ci.sh').split('\n install)')[1].split('\n  ;;')[0];
 const check=read('scripts/ci-install-check.sh');
 const bodies=new Map([...check.matchAll(/^(\w+)\(\) \{\n([\s\S]*?)\n\}$/gm)].map(([,name,body])=>[name,body]));
 const areas=[...check.split('\ncase "${1:-all}" in\n')[1].matchAll(/^ ([a-z-]+)\) (\w+);;$/gm)].map(([,area,name])=>({area,name}));
 // What an area runs, its helpers' too: a name where a command starts (`sh install.sh update` runs no function), and
 // never another area, which only the dispatch enters (`on conflict do update` is SQL).
 const called=name=>new RegExp(`(^\\s*|[;&|(!]\\s*|\\b(then|do|else)\\s+)${name}($|[\\s;)|&])`,'m');
 const helpers=[...bodies.keys()].filter(name=>!areas.some(area=>area.name===name));
 const uses=(name,word,seen=new Set())=>{
  if(seen.has(name)) return false; seen.add(name);
  const body=bodies.get(name)??'';
  return called(word).test(body)||helpers.some(other=>other!==name&&called(other).test(body)&&uses(other,word,seen));
 };
 assert.ok(areas.length>=20,JSON.stringify(areas));
 // The Add-on: built for the whole proof and each area that installs or publishes it, before the machine loads the images.
 const addonCase=lane.match(/case "\$\{1:-\}" in\n    ([^)]+)\)\n      addon_tag=/);
 assert.ok(addonCase,'the Add-on is built for a list of areas');
 const listed=addonCase[1].split('|').map(area=>area.trim());
 const publishing=areas.filter(({name})=>uses(name,'publish_releases')).map(({area})=>area);
 assert.ok(publishing.includes('update')&&publishing.includes('one-line'),JSON.stringify(publishing));
 for(const area of ["''",'backup','proxy','pair-handoff',...publishing]) assert.ok(listed.includes(area),`${area} takes the Add-on built on this host`);
 // The fixed release image: built on this host by keep_release_image, as CI's step before the proof builds it, under
 // gtmworks-release:<commit>, which release_image then finds on the machine.
 const keep=lane.indexOf("keep_release_image \"$1\"' _ \"$area\"");
 assert.ok(keep>0,'the fixed release image is built by keep_release_image');
 assert.ok(keep<lane.indexOf('docker save $images')&&keep<lane.indexOf('bash "$lane" start'),'on this host, before the machine starts');
 assert.match(lane,/images="\$images gtmworks-release:\$commit"/);
 // Through the session's proxy for every host: the release's Dockerfile cannot trust the CA of the direct route.
 assert.match(read('scripts/ci-install-lib.sh'),/NO_PROXY= no_proxy= bash scripts\/docker-build\.sh -q \$\{args\[@\]\+"\$\{args\[@\]\}"\} -t "gtmworks-release:\$commit" "\$source"/);
 // The area named, or for the whole proof one area of each fixed commit, so every commit is built.
 const lib=read('scripts/ci-install-lib.sh');
 const commitOf=area=>spawnSync('bash',['-c','. scripts/ci-install-lib.sh; area_release_commit "$1"','_',area],{encoding:'utf8'}).stdout;
 const whole=lane.match(/release_areas=\$\{1:-([^}]+)\}/);
 assert.ok(whole,'the areas whose fixed release is built');
 const releaseAreas=areas.map(({area})=>area).filter(area=>commitOf(area)!=='');
 assert.ok(releaseAreas.length>=6,JSON.stringify(releaseAreas));
 assert.deepEqual(new Set(whole[1].split(' ').map(commitOf)),new Set(releaseAreas.map(commitOf)),'the whole proof builds every fixed commit');
 for(const area of releaseAreas) assert.ok(uses(areas.find(item=>item.area===area).name,'release_image'),`${area} updates from its fixed release`);
 assert.ok(lib.includes('keep_release_image()'));
});

test('the cloud session doc says how the image and integration jobs run in a cloud session',()=>{
 const doc=read('docs/agents/cloud-verify.md');
 assert.match(doc,/scripts\/docker-build\.sh/);
 assert.match(doc,/\.\/ci\.sh integration/);
});

test('the proxy suite reaches its own local proxy directly, never through the machine HTTPS_PROXY',()=>{
 // A cloud session's proxy cannot reach the made-up host app.gtmworks.test and answers 502 (#562).
 const curls=read('scripts/proxy-stack.sh').split('\n').filter(line=>/^\s*curl\b/.test(line));
 assert.ok(curls.length>=2,curls.join('\n'));
 for(const line of curls) assert.match(line,/ --noproxy '\*' /,line);
});

test('the install lane machine trusts the machine extra CA beside its own roots, and only when there is one',()=>{
 const start=read('scripts/install-lane-machine.sh').split('\n start)')[1].split('\n  ;;')[0];
 assert.match(start,/if \[\[ -n \$\{NODE_EXTRA_CA_CERTS:-\} && -f \$NODE_EXTRA_CA_CERTS \]\]; then/);
 // SSL_CERT_DIR adds a folder to the default one, so the machine's own roots stay.
 assert.match(start,/-v "\$\(realpath "\$NODE_EXTRA_CA_CERTS"\):\/etc\/gtmworks-extra-ca\/extra\.crt:ro" -e SSL_CERT_DIR=\/etc\/ssl\/certs:\/etc\/gtmworks-extra-ca/);
 assert.match(start,/docker run -d --privileged [^\n]*\\\n\s+\$\{ca\[@\]\+"\$\{ca\[@\]\}"\} -v "\$work\/src:\$work\/src" docker:/);
});
