import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { caseInsensitive, caseSensitive, secretLike } from '../lib/secret-text.mjs';

// #1926: a password written in a sentence, a few words after the word, after ":", "is" or «هو», when it has a digit or
// a sign; and sentences about a password with none after it. Every engine runs them (supabase/tests/company_knowledge.sql
// holds the same lists for public.secret_like).
const sentencePasswords = ['باسورد صفحة الفيسبوك: Safwa@2027!', 'Facebook page password is Safwa#Page2027', 'الباسورد بتاع إيميل الشركة هو Mail_Safwa_88'];
const passwordSentences = ['Password reset: open Settings, then Security', 'لو نسيت الباسورد اضغط على نسيت كلمة السر', 'The password field must be 8 characters', 'Password reset:\nstep_1 open settings', 'Password reset\rstep_1: open_settings'];

// The form and the database refuse the same notes: every pattern of lib/secret-text.mjs is in public.secret_like, in
// the same list, and nothing else is.
test('the form and the database use the same secret patterns', () => {
  // The latest migration that defines it is the one the database runs.
  const sql = readdirSync('supabase/migrations').filter(name => !name.endsWith('.verify.sql')).sort().map(name => readFileSync(`supabase/migrations/${name}`, 'utf8')).filter(text => text.includes('function public.secret_like')).at(-1);
  const start = sql.search(/create (or replace )?function public\.secret_like/);
  const body = sql.slice(start, sql.indexOf('\n$$;', start));
  // Each array is one quoted pattern per line, closed by a line that starts with `]`.
  const list = marker => { const start = body.indexOf(marker) + marker.length; return [...body.slice(start, body.indexOf('\n  ]', start)).matchAll(/^\s*'((?:[^']|'')*)',?$/gm)].map(match => match[1].replaceAll("''", "'")); };
  assert.deepEqual(list('t ~ any(array['), caseSensitive);
  assert.deepEqual(list('t ~* any(array['), caseInsensitive);
});

// #1352: the main Agent's routine tool refuses the same names inside the Engine, before a task is made that the Activity
// log would refuse to record (lib/engine/gtmworks-plugin/routines.py).
test('the plugin\'s routine tool uses the same secret patterns', () => {
  const read = spawnSync('python3', ['-c', `import importlib.util, json, sys
spec = importlib.util.spec_from_file_location('routines', sys.argv[1]); module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
print(json.dumps([module.SECRET_CASE_SENSITIVE, module.SECRET_CASE_INSENSITIVE, [module.secret_like(t) for t in json.loads(sys.argv[2])]]))`,
   'lib/engine/gtmworks-plugin/routines.py', JSON.stringify(['sk-ant-api03-abcdefghijklmnopqrstuvwxyz', 'Password = hunter22', 'كلمه السر: abcd1234', ...sentencePasswords, 'Weekly marketing report', ...passwordSentences])], { encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  const [sensitive, insensitive, found] = JSON.parse(read.stdout);
  assert.deepEqual([sensitive, insensitive], [caseSensitive, caseInsensitive]);
  assert.deepEqual(found, [true, true, true, ...sentencePasswords.map(() => true), false, ...passwordSentences.map(() => false)]);
});

test('keys, tokens and passwords look like secrets; ordinary preferences do not', () => {
  for (const secret of ['sk-ant-api03-abcdefghijklmnopqrstuvwxyz', 'gtmw_run_abcdefghijklmnop1234', 'ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'AKIAABCDEFGHIJKLMNOP', 'Password = hunter22', 'my api key: 12345678', 'Bearer abcdefghijklmnopqrstuvwxyz.123', 'الباسورد: 12345678', '-----BEGIN RSA PRIVATE KEY-----',
   // Quoted names (JSON, YAML, .env) and credentials inside an address.
   '{"password":"hunter22"}', "{'api_key': 'abcd1234'}", 'password: "hunter22"', 'DB_PASSWORD=hunter22', 'client_secret = "s3cr3t-value"', 'postgresql://alice:hunter22@localhost/db', 'https://bob:pa55word@example.com/path',
   // Quoted values with spaces, and every form the first detector refused.
   'password: "abc def 123"', "token = 'a b c d'", 'password: "abc"', 'secret=abcd', 'pwd: x"yz',
   // Egyptian spellings of the Arabic words.
   'كلمه السر: abcd1234', 'الباسوورد: abcd1234', 'باسوورد = hunter22',
   // Quoted Arabic names, as in JSON, and quoted values.
   '{"كلمة السر":"hunter22"}', 'كلمة المرور: "abc def"',
   ...sentencePasswords, 'الرقم السري هو 123456', 'The pass is abc123', 'Passcode for the office: 4455_66'])
    assert.equal(secretLike(secret), true, secret);
  for (const note of ['Answer in short points, in Egyptian Arabic.', 'رد في نقط قصيرة، واقترح اختيارين قبل ما تكتب.', 'I never share my password with agents.', 'Use the brand token colours.',
   ...passwordSentences, 'Passport number is A1234567', 'Passwordless login is easy1234', 'Pass the report at 10:30', 'The password is secret.', 'The new password is 12345.'])
    assert.equal(secretLike(note), false, note);
});

// #1926: a password word repeated with no password after it costs no more than a bounded look at each word.
test('a long text of password words is read in time', () => {
  const started = performance.now();
  assert.equal(secretLike('pass:'.repeat(20000)), false);
  assert.ok(performance.now() - started < 1000, `${performance.now() - started} ms`);
});

// #2019: the address pattern's parts are bounded, so a run of letters with no `://` costs a look of the same length from
// each one, in the form and in the plugin, not a read of the rest of the text from each. Not one of the tests above is
// this slow: 600,000 letters here once took minutes.
test('a 600,000-character text with no address is read in well under a second', () => {
  const text = 'x pass is ' + 'a'.repeat(600000);
  const started = performance.now();
  assert.equal(secretLike(text), false, 'the form');
  const form = performance.now() - started;
  assert.ok(form < 1000, `the form read it in ${Math.round(form)} ms`);
  const read = spawnSync('python3', ['-c', `import importlib.util, json, sys, time
spec = importlib.util.spec_from_file_location('routines', sys.argv[1]); module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
text = sys.stdin.read(); at = time.perf_counter(); found = module.secret_like(text)
print(json.dumps([found, (time.perf_counter() - at) * 1000]))`, 'lib/engine/gtmworks-plugin/routines.py'],
   { input: text, encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  const [found, plugin] = JSON.parse(read.stdout);
  assert.equal(found, false, 'the plugin');
  assert.ok(plugin < 1000, `the plugin read it in ${Math.round(plugin)} ms`);
});
