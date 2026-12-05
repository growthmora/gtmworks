#!/usr/bin/env node
// The version of a new migration (ADR 0047, #1629). Two pull requests built from the same `main` must never meet on one
// version, so a version is made from what only its own pull request has, with no look at any other open pull request:
//
//   YYYYMMDD TTTTT P   (14 digits, so the order names sort in is the order every runner applies them in, #694)
//
// - YYYYMMDD: the day after the newest version on `main` that is not this ticket's, so the migration sorts after every
//   migration it was written against.
// - TTTTT: the number of the ticket the pull request closes, five digits, and the first `#<n>` on the migration's first
//   line (`-- #1629: …`), or on its second in a cutover that drops tables, whose first line stays exactly
//   `-- drops tables` (scripts/install.sh backs the install up on it). One ticket has one pull request, so two pull
//   requests never share these digits. A second pull request for a ticket whose first is still open (a follow-up, a
//   replacement) is the one way two meet: it waits for the first to merge or close, then takes its version with this
//   command.
// - P: 0 for the ticket's first migration on that day, then 1, 2 … up to 9, so one pull request's migrations apply in
//   the order it wrote them.
//
// `node scripts/migration-version.mjs <ticket> <name>` prints the new file's path; with no name, the version only.
// A version made once is kept: merging a newer `main` into the branch is no reason to change it. A pull request whose
// version is older than one already on `main` still merges, and an install that applied the newer one applies it on its
// next update: `scripts/install.sh` applies every file it has not recorded by name, in the order names sort in.
//
// The one kind this cannot make safe is a migration that must run after another pull request's: it changes what that
// one changes (the same function, view, policy or column), or reads what that one makes. Two such pull requests are
// seen when the second meets the first: a conflict in `supabase/schema.sql`, or its check (`ci.sh database`, #780) red
// on the branch with `main` merged in or in the merge queue's group. The second waits for the first to merge, merges
// `main`, and takes its version again with this command, so it sorts after the first; it writes its migration over
// what the first left.
//
// A migration that changes rows (an update, a delete, an insert from a select, a backfill) is order-dependent even when
// the schema it leaves is the same, and the snapshot cannot see a difference in rows. It keeps its version only while
// it sorts after every migration on `main`: when merging `main` brings one that sorts after it, it takes its version
// again with this command, so every install, fresh or updated, applies it after the migrations it merged behind.
//
// `20270613135400_agent_visibility_log.sql` and every version up to `ruleStart` came before the rule and keep their
// versions; their last six digits are not a ticket.
import { readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// The newest version on `main` when the rule began: every later one is made by it.
export const ruleStart='20270615000000';

// The parts of a version made by the rule, or null for a version from before it.
export function versionParts(version) {
 const match=/^(\d{8})(\d{5})(\d)$/.exec(version);
 if(!match||version<=ruleStart) return null;
 return { day:match[1], ticket:Number(match[2]), place:Number(match[3]) };
}

// The version a migration's file name carries.
export const versionOf=name=>name.split('_')[0];

export function dayAfter(day) {
 const date=new Date(Date.UTC(Number(day.slice(0,4)),Number(day.slice(4,6))-1,Number(day.slice(6,8))+1));
 return date.toISOString().slice(0,10).replaceAll('-','');
}

// The version of a ticket's next migration, from the versions already in the checkout.
export function migrationVersion(versions,ticket) {
 if(!Number.isInteger(ticket)||ticket<1||ticket>99999) throw new Error(`a ticket is a number from 1 to 99999, not ${ticket}`);
 const others=versions.filter(version=>versionParts(version)?.ticket!==ticket);
 if(!others.length) throw new Error('no migration of another ticket to sort after');
 const day=dayAfter(others.reduce((newest,version)=>version>newest?version:newest).slice(0,8));
 // After the highest place taken, so a migration deleted from the middle never gives its neighbour's version again.
 const place=Math.max(-1,...versions.map(versionParts).filter(parts=>parts?.ticket===ticket&&parts.day===day).map(parts=>parts.place))+1;
 if(place>9) throw new Error(`ticket #${ticket} already has ten migrations on ${day}`);
 return `${day}${String(ticket).padStart(5,'0')}${place}`;
}

export function checkoutVersions(directory='supabase/migrations') {
 return [...new Set(readdirSync(directory).filter(name=>name.endsWith('.sql')&&!name.endsWith('.verify.sql')).map(versionOf))].sort();
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
 const [ticket,name]=process.argv.slice(2);
 if(!/^\d+$/.test(ticket??'')||(name!==undefined&&!/^[a-z0-9_]+$/.test(name))) {
  console.error('usage: node scripts/migration-version.mjs <ticket> [name_in_snake_case]');
  process.exit(2);
 }
 const version=migrationVersion(checkoutVersions(),Number(ticket));
 console.log(name?`supabase/migrations/${version}_${name}.sql`:version);
}
