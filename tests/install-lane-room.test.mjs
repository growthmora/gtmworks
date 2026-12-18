import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { judge, marginGb, parseSamples, wholeRunAreas, wholeRunReleases } from '../scripts/install-lane-room.mjs';

// #3681: the install lane's floor for a whole run (scripts/install-lane-machine.sh whole_floor_gb) is the free space one
// complete default run of `./ci.sh install` takes, plus a stated margin. Only such a run's sample certifies it: the #3644
// sample stopped at agents, before the release areas, and was still taken for a whole-proof floor.

const gib=1024*1024;
const areas=wholeRunAreas();
const store='driver-type=io.containerd.snapshotter.v1';

/** A sample as the lane writes one: the run, its releases, the room reading, the store, then a reading every 5 s with
 * each area's start, the free space falling by `drops[area]` GiB in that area, and the end. */
function sample({run='all',releases=wholeRunReleases(),ran=areas,end=true,room=30,drops={first_install:10,agents:3,update:4}}={}) {
 let at=1000, free=room*gib;
 const lines=[`${at} run 0123abc ${run}`,...releases.map(area=>`${at} release ${area} c0ffee`),`${at} room ${free}`,`${at} store ${store}`];
 for(const area of ran) {
  lines.push(`${at} area ${area}`);
  for(let step=1;step<=4;step++) { at+=5; free-=Math.round((drops[area]??0)*gib/4); lines.push(`${at} free ${free}`); }
  // The area's space is given back before the next one starts: each area makes its own install.
  free=room*gib-Math.round(2*gib);
 }
 if(end) lines.push(`${at+5} free ${free}`,`${at+5} end`);
 return lines.join('\n');
}

test('a complete default run certifies the floor: its largest drop and where, plus the margin', () => {
 const verdict=judge(parseSamples(sample()));
 assert.equal(verdict.certified,true,JSON.stringify(verdict));
 assert.equal(verdict.roomGb,30);
 assert.equal(verdict.lowestGb,20);
 assert.equal(verdict.lowestIn,'first_install');
 assert.equal(verdict.dropGb,10);
 assert.equal(verdict.floorGb,Math.ceil(10+marginGb));
 assert.deepEqual(verdict.areas,areas);
 assert.equal(verdict.lowestByArea.update,24);
});

test('a run cut after agents, a run that built no release of an area, one area alone or another store certifies nothing', () => {
 const cut=judge(parseSamples(sample({ran:areas.slice(0,areas.indexOf('agents')+1),end:false})));
 assert.equal(cut.certified,false);
 assert.match(cut.refused.join('; '),/it stopped after agents: agents_sandbox, .*update.*sandbox_update.* never ran/);
 assert.match(cut.refused.join('; '),/did not reach the proof's end/);
 const noRelease=judge(parseSamples(sample({releases:['update']})));
 assert.deepEqual(noRelease.refused,['it built no fixed release for sandbox-update']);
 const withoutArea=judge(parseSamples(sample({ran:areas.filter(area=>area!=='sandbox_update')})));
 assert.deepEqual(withoutArea.refused,[`it stopped after measure: sandbox_update never ran`]);
 const oneArea=judge(parseSamples(sample({run:'agents',ran:['agents'],releases:[]})));
 assert.match(oneArea.refused.join('; '),/a run of one area \(agents\), not the whole proof/);
 const classic=judge(parseSamples(sample().replace(store,'driver-type=overlay2')));
 assert.match(classic.refused.join('; '),/another image store/);
});

test('a sample whose readings stop, or one a reading of which was not read, certifies nothing', () => {
 const text=sample();
 const lines=text.split('\n');
 // Every reading of the update area and after it taken out, as a sampler killed there would leave the file.
 const from=lines.findIndex(line=>line.endsWith(' area update'));
 const silent=lines.filter((line,index)=>index<=from||!/ free /.test(line)||line.includes(' end')).join('\n');
 assert.match(judge(parseSamples(silent)).refused.join('; '),/its readings stop for \d+ s, more than 30 s/);
 assert.match(judge(parseSamples(text.replace(/ free \d+/,' free unread'))).refused.join('; '),/a reading of the free space was not read/);
});

test('the dispatch and the lane give the judge the areas and the releases a whole run makes', () => {
 assert.equal(areas[0],'first_install');
 assert.equal(areas.at(-1),'measure');
 assert.ok(areas.includes('update')&&areas.includes('sandbox_update')&&areas.includes('release_update'));
 assert.deepEqual(wholeRunReleases(),['update','sandbox-update']);
 assert.ok(!areas.includes('pair_handoff'),'the pair handoff proof is no part of a whole run');
 assert.match(readFileSync('scripts/ci-install-check.sh','utf8'),/^ all\) mark_area first_install; \(first_install\);/m);
});

// #3681: the whole run's floor in scripts/install-lane-machine.sh is the one its committed sample certifies: one complete
// default `./ci.sh install`, sampled on a runner by the `install-lane` job (`install_room`), kept here as it was written.
// A floor typed by hand, or a sample cut short or missing a release area, fails here; an area added to the proof makes
// the sample incomplete too, so the floor is measured again with it.
const measured=readFileSync('tests/fixtures/install-room.samples','utf8');
test('the whole run\'s floor is the one its committed complete sample certifies', () => {
 const verdict=judge(parseSamples(measured));
 assert.equal(verdict.certified,true,`measure the floor again (the install-lane job with install_room): ${verdict.refused?.join('; ')}`);
 const wholeFloor=Number(readFileSync('scripts/install-lane-machine.sh','utf8').match(/^whole_floor_gb=(\d+)$/m)?.[1]);
 assert.equal(wholeFloor,verdict.floorGb,`whole_floor_gb is ${wholeFloor}; the committed sample certifies ${verdict.floorGb}`);
});

test('the committed sample cut after agents, or without a release area, certifies nothing', () => {
 const lines=measured.split('\n');
 const cut=lines.slice(0,lines.findIndex(line=>/ area agents_sandbox$/.test(line))).join('\n');
 const cutVerdict=judge(parseSamples(cut));
 assert.equal(cutVerdict.certified,false);
 assert.match(cutVerdict.refused.join('; '),/it stopped after agents: agents_sandbox, .* never ran/);
 const noRelease=judge(parseSamples(lines.filter(line=>!/ release sandbox-update /.test(line)).join('\n')));
 assert.deepEqual(noRelease.refused,['it built no fixed release for sandbox-update']);
});
