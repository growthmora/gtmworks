import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { workDate, yearSaid } from '../lib/work-date.mjs';

// A Company of a year holds two of every "Nov 12". A chat, a Task or a log's day of last year was written as this year's,
// thirteen months ago as six weeks ago.
test('a day of another year says its year, in the zone it is written in, and one of this year does not',()=>{
 const now=new Date('2027-01-01T01:00:00Z');
 const june=new Date('2027-06-15T12:00:00Z');
 assert.deepEqual(yearSaid('2026-11-12T10:00:00Z',undefined,june),{year:'numeric'});
 assert.deepEqual(yearSaid('2027-03-12T10:00:00Z',undefined,june),{});
 assert.deepEqual(yearSaid('2026-12-31T23:00:00Z','UTC',now),{year:'numeric'});
 assert.deepEqual(yearSaid('2026-12-31T23:00:00Z','Africa/Cairo',now),{});
 assert.deepEqual(yearSaid('not a day'),{});
 const at=new Date(); at.setUTCFullYear(at.getUTCFullYear()-1,5,12);
 assert.equal(workDate(at.toISOString(),{month:'short'}),`Jun 12, ${at.getUTCFullYear()}`);
 at.setUTCFullYear(at.getUTCFullYear()+1);
 assert.equal(workDate(at.toISOString(),{month:'short'}),'Jun 12');
});

// The whole kind: a day and month written without the year is refused, unless it can only be a near one, which says why here.
const near=new Map(Object.entries({
 'app/model-line.tsx':'when a limit ends, days ahead','app/settings-accounts.ts':'when a limit ends, days ahead','app/provider-limit.tsx':'when a limit ends, days ahead',
 'app/ready-made.tsx':'when a limit ends, days ahead','app/conversation/notes.tsx':'when a limit ends, days ahead','app/team-table.tsx':'when an Invite link ends, days ahead',
 'app/usage-tables.tsx':'the days of a period of at most 90','app/c/[slug]/numbers/charts.tsx':'the days of a period of at most 30','app/c/[slug]/numbers/tile.tsx':'the days of a period of at most 30',
 'app/c/[slug]/log/log-client.tsx':'written by workDate, which says the year',
 'addons/plan-board/public/page/automation.js':'a rule\'s day of every year',
}));
test('every day written as its day and month says its year when it is another one, or can only be a near one',()=>{
 const files=execFileSync('git',['ls-files','app','lib','components','addons/plan-board'],{encoding:'utf8'}).split('\n').filter(file=>/\.(ts|tsx|mjs|js)$/.test(file));
 const bare=files.filter(file=>[...readFileSync(file,'utf8').matchAll(/\{(?=[^{}]*day: ?'numeric')(?=[^{}]*month: ?'(?:short|long)')[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g)].some(([format])=>!/year/i.test(format)));
 assert.deepEqual(bare.sort(),[...near.keys()].sort());
});
