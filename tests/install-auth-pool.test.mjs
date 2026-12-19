import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';

// #3755: the install's auth server (GoTrue) keeps its database connections and uses them again. Unset, it kept almost none
// idle, so each check of who is signed in opened about five new database sessions (2002 for 400 checks, against 3 with
// the pool kept), which at the pair proof's 20 checks a second cost the database a whole CPU and starved the owner.
const compose = /** @type {any} */ (load(readFileSync('docker-compose.install.yml', 'utf8')));

test('the install\'s auth server keeps a pool of database connections, every one of them kept idle for the next check', () => {
  const env = compose.services.auth.environment;
  const size = Number(env.GOTRUE_DB_MAX_POOL_SIZE), idle = Number(env.GOTRUE_DB_MAX_IDLE_POOL_SIZE);
  assert.ok(Number.isInteger(size) && size >= 4, `a pool of at least four connections: ${env.GOTRUE_DB_MAX_POOL_SIZE}`);
  // An idle pool smaller than the pool closes each connection beyond it after one use: the churn this guards.
  assert.equal(idle, size, 'every connection of the pool is kept idle for the next check');
});
